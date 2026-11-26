const mockAccess = { getPropertyRecipients: jest.fn(), getUserEmail: jest.fn() };
const mockRepo = { createIfNew: jest.fn() };
const mockEmail = { sendEmail: jest.fn(), isConfigured: jest.fn() };
jest.mock('../src/db/pool', () => ({ init: jest.fn().mockResolvedValue() }));
jest.mock('../src/shared/accessClient', () => mockAccess);
jest.mock('../src/tenancy-lease/repositories/notificationRepo', () => mockRepo);
jest.mock('../src/tenancy-lease/services/emailService', () => mockEmail);

const inapp = require('../src/workers/inappWorker');
const email = require('../src/workers/emailWorker');

const msg = { leaseId: 'l1', propertyId: 'p1', tenantUserId: 't1', type: 'lease_expiry', message: 'Lease expires in 22 day(s).', dedupeKey: 'expiry:l1:2026-11-26' };
const event = (m) => ({ Records: [{ body: typeof m === 'string' ? m : JSON.stringify(m) }] });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  mockAccess.getPropertyRecipients.mockResolvedValue(['u1', 'u2']);
  mockAccess.getUserEmail.mockImplementation(async (id) => ({ u1: 'a@example.com', u2: 'b@example.com', t1: 't@example.com' }[id] || null));
  mockRepo.createIfNew.mockResolvedValue({});
  mockEmail.isConfigured.mockResolvedValue(true);
  mockEmail.sendEmail.mockResolvedValue(true);
});

describe('in-app worker', () => {
  test('creates one notification per recipient: landlord, manager, tenant', async () => {
    await inapp.handler(event(msg), {});
    expect(mockRepo.createIfNew).toHaveBeenCalledTimes(3);
    expect(mockRepo.createIfNew).toHaveBeenCalledWith({ userId: 'u1', type: 'lease_expiry', message: msg.message, dedupeKey: msg.dedupeKey });
  });

  test('a tenant who is also a manager is notified once', async () => {
    await inapp.handler(event({ ...msg, tenantUserId: 'u1' }), {});
    expect(mockRepo.createIfNew).toHaveBeenCalledTimes(2);
  });

  test('throws when a message fails, so the queue retries it', async () => {
    mockRepo.createIfNew.mockRejectedValue(new Error('db down'));
    await expect(inapp.handler(event(msg), {})).rejects.toThrow('1 message(s) failed');
  });

  test('a body that is not JSON counts as a failure', async () => {
    await expect(inapp.handler(event('not json'), {})).rejects.toThrow('1 message(s) failed');
  });
});

describe('email worker', () => {
  test('skips quietly when Brevo is not configured (nothing goes to the DLQ)', async () => {
    mockEmail.isConfigured.mockResolvedValue(false);
    await expect(email.handler(event(msg), {})).resolves.toBeUndefined();
    expect(mockEmail.sendEmail).not.toHaveBeenCalled();
  });

  test('sends one email per recipient with the reminder text', async () => {
    await email.handler(event(msg), {});
    expect(mockEmail.sendEmail).toHaveBeenCalledTimes(3);
    expect(mockEmail.sendEmail).toHaveBeenCalledWith({ to: 'a@example.com', subject: 'Property Rental Manager: lease expiry', text: msg.message });
  });

  test('skips a recipient who has no email address', async () => {
    mockAccess.getUserEmail.mockImplementation(async (id) => (id === 'u1' ? 'a@example.com' : null));
    await email.handler(event(msg), {});
    expect(mockEmail.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('throws when a send fails, so the queue retries it', async () => {
    mockEmail.sendEmail.mockResolvedValue(false);
    await expect(email.handler(event(msg), {})).rejects.toThrow('email(s) failed');
  });
});
