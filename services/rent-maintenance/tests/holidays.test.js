const holidays = require('../lib/holidays');

const NAGER_2030 = [
  { date: '2030-01-07', name: 'Christmas Day (Orthodox)' },
  { date: '2030-01-25', name: 'Revolution Day 2011 / National Police Day' },
  { date: '2030-04-25', name: 'Sinai Liberation Day' },
  { date: '2030-12-31', name: 'Test Holiday' }
];
const NAGER_2031 = [{ date: '2031-01-01', name: 'New Year\'s Day' }];

function answer(body, status = 200) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
}

let fetchSpy;
beforeEach(() => {
  holidays.reset();
  process.env.HOLIDAYS_API = 'on';
  fetchSpy = jest.spyOn(global, 'fetch').mockImplementation((url) => answer(String(url).includes('/2031/') ? NAGER_2031 : NAGER_2030));
});
afterEach(() => {
  fetchSpy.mockRestore();
  process.env.HOLIDAYS_API = 'off';
});

describe('nextWorkingDay', () => {
  const days = new Map([['2030-01-07', 'Christmas Day (Orthodox)'], ['2030-01-08', 'Second Day']]);

  test('a normal weekday stays as it is', () => {
    expect(holidays.nextWorkingDay('2030-01-09', days)).toEqual({ dueDate: '2030-01-09', movedFrom: null, reason: null });
  });

  test('a public holiday moves to the next working day and says why', () => {
    expect(holidays.nextWorkingDay('2030-01-07', days))
      .toEqual({ dueDate: '2030-01-09', movedFrom: '2030-01-07', reason: 'Christmas Day (Orthodox), Second Day' });
  });

  test('a Friday moves to Saturday', () => {
    expect(holidays.nextWorkingDay('2030-01-04', new Map())).toEqual({ dueDate: '2030-01-05', movedFrom: '2030-01-04', reason: 'Friday' });
  });

  test('a holiday on a Thursday followed by a Friday moves past both', () => {
    const thursday = new Map([['2030-04-25', 'Sinai Liberation Day']]);
    expect(holidays.nextWorkingDay('2030-04-25', thursday))
      .toEqual({ dueDate: '2030-04-27', movedFrom: '2030-04-25', reason: 'Sinai Liberation Day, Friday' });
  });

  test('a move can cross into the next month and the next year', () => {
    const newYear = new Map([['2030-12-31', 'Test Holiday'], ['2031-01-01', 'New Year\'s Day']]);
    expect(holidays.nextWorkingDay('2030-12-31', newYear).dueDate).toBe('2031-01-02');
  });
});

describe('getHolidays', () => {
  test('asks Nager.Date for Egypt and keeps the English names', async () => {
    const result = await holidays.getHolidays(2030);
    expect(String(fetchSpy.mock.calls[0][0])).toBe('https://date.nager.at/api/v3/PublicHolidays/2030/EG');
    expect(result.source).toBe('nager.date');
    expect(result.holidays.get('2030-01-25')).toBe('Revolution Day 2011 / National Police Day');
  });

  test('the second call for the same year uses the saved copy', async () => {
    await holidays.getHolidays(2030);
    const again = await holidays.getHolidays(2030);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(again.source).toBe('cache');
  });

  test('when the API fails, nothing is saved and the answer is an empty list', async () => {
    fetchSpy.mockImplementation(() => answer({ error: 'down' }, 503));
    expect(await holidays.getHolidays(2030)).toMatchObject({ source: 'unavailable' });
    expect((await holidays.getHolidays(2030)).holidays.size).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  test('a network error or a strange answer is treated as unavailable', async () => {
    fetchSpy.mockImplementation(() => Promise.reject(new Error('offline')));
    expect((await holidays.getHolidays(2030)).source).toBe('unavailable');
    fetchSpy.mockImplementation(() => answer({ not: 'a list' }));
    expect((await holidays.getHolidays(2030)).source).toBe('unavailable');
  });

  test('HOLIDAYS_API=off makes no outside call', async () => {
    process.env.HOLIDAYS_API = 'off';
    expect(await holidays.getHolidays(2030)).toMatchObject({ source: 'off' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('HOLIDAY_COUNTRY and HOLIDAYS_API_URL change where it asks', async () => {
    process.env.HOLIDAY_COUNTRY = 'SA';
    process.env.HOLIDAYS_API_URL = 'https://example.test/api/v3/';
    try {
      await holidays.getHolidays(2030);
      expect(String(fetchSpy.mock.calls[0][0])).toBe('https://example.test/api/v3/PublicHolidays/2030/SA');
    } finally {
      delete process.env.HOLIDAY_COUNTRY;
      delete process.env.HOLIDAYS_API_URL;
    }
  });
});

describe('dueDateRule', () => {
  test('uses the holidays of the month and the next year in December', async () => {
    const rule = await holidays.dueDateRule('2030-12-01');
    expect(rule('2030-12-31')).toEqual({ dueDate: '2031-01-02', movedFrom: '2030-12-31', reason: 'Test Holiday, New Year\'s Day' });
  });

  test('when the feature is off, due dates never move', async () => {
    process.env.HOLIDAYS_API = 'off';
    const rule = await holidays.dueDateRule('2030-01-01');
    expect(rule('2030-01-04')).toEqual({ dueDate: '2030-01-04', movedFrom: null, reason: null });
  });

  test('when the API is down, due dates never move, not even Fridays', async () => {
    fetchSpy.mockImplementation(() => answer({}, 500));
    const rule = await holidays.dueDateRule('2030-01-01');
    expect(rule('2030-01-04').movedFrom).toBeNull();
  });
});
