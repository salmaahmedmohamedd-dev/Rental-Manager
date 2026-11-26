const mockRun = jest.fn();
jest.mock('../src/db/pool', () => ({ init: jest.fn().mockResolvedValue() }));
jest.mock('../src/tenancy-lease/services/notificationService', () => ({ runDailyReminders: mockRun }));
const job = require('../src/workers/dailyJob');

describe('daily job (Step Functions target)', () => {
  beforeEach(() => mockRun.mockReset());

  test('runs the daily reminders and reports how many were published', async () => {
    mockRun.mockResolvedValue(3);
    expect(await job.handler({}, {})).toEqual({ ok: true, published: 3 });
  });

  test('lets an error escape, so Step Functions can retry it', async () => {
    mockRun.mockRejectedValue(new Error('database down'));
    await expect(job.handler({}, {})).rejects.toThrow('database down');
  });
});
