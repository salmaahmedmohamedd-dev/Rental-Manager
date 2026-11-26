const mockQuery = jest.fn();
jest.mock('../src/db/pool', () => ({ query: mockQuery }));
const repo = require('../src/tenancy-lease/repositories/reminderLogRepo');

const slot = { leaseId: 'l1', kind: 'expiry:l1', channel: 'sns', sentFor: '2026-11-26' };

describe('reminderLogRepo', () => {
  beforeEach(() => mockQuery.mockReset());

  test('the first claim for a slot wins', async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    expect(await repo.claim(slot)).toBe(true);
    expect(mockQuery.mock.calls[0][0]).toMatch(/on conflict .* do nothing/s);
    expect(mockQuery.mock.calls[0][1]).toEqual(['l1', 'expiry:l1', 'sns', '2026-11-26']);
  });

  test('a second claim for the same slot is refused', async () => {
    mockQuery.mockResolvedValue({ rowCount: 0 });
    expect(await repo.claim(slot)).toBe(false);
  });

  test('release deletes exactly that slot', async () => {
    mockQuery.mockResolvedValue({ rowCount: 1 });
    await repo.release(slot);
    expect(mockQuery.mock.calls[0][0]).toMatch(/delete from tenancy\.reminder_log/);
    expect(mockQuery.mock.calls[0][1]).toEqual(['l1', 'expiry:l1', 'sns', '2026-11-26']);
  });
});
