const mockSend = jest.fn();
jest.mock('@aws-sdk/client-sns', () => ({
  SNSClient: jest.fn(() => ({ send: mockSend })),
  PublishCommand: jest.fn((input) => ({ input })),
}));
const { SNSClient } = require('@aws-sdk/client-sns');
const publisher = require('../src/tenancy-lease/services/reminderPublisher');

describe('reminderPublisher', () => {
  const saved = { ...process.env };
  beforeEach(() => { mockSend.mockReset().mockResolvedValue({}); SNSClient.mockClear(); });
  afterEach(() => { process.env = { ...saved }; });

  test('is disabled until REMINDER_TOPIC_ARN is set', () => {
    delete process.env.REMINDER_TOPIC_ARN;
    expect(publisher.enabled()).toBe(false);
    process.env.REMINDER_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:rm-reminders';
    expect(publisher.enabled()).toBe(true);
  });

  test('publishes the reminder as JSON to the topic', async () => {
    process.env.REMINDER_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:rm-reminders';
    const msg = { leaseId: 'l1', propertyId: 'p1', tenantUserId: 'u1', type: 'lease_expiry', message: 'x', dedupeKey: 'expiry:l1:2026-11-26' };
    await publisher.publishReminder(msg);
    const { input } = mockSend.mock.calls[0][0];
    expect(input.TopicArn).toBe(process.env.REMINDER_TOPIC_ARN);
    expect(JSON.parse(input.Message)).toEqual(msg);
  });

  test('uses the emulator endpoint when AWS_ENDPOINT_URL is set', async () => {
    process.env.REMINDER_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:rm-reminders';
    process.env.AWS_ENDPOINT_URL = 'http://localhost:4566';
    await publisher.publishReminder({ dedupeKey: 'k' });
    expect(SNSClient.mock.calls[0][0].endpoint).toBe('http://localhost:4566');
  });

  test('a failed publish rejects, so the caller sees it', async () => {
    process.env.REMINDER_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:rm-reminders';
    mockSend.mockRejectedValue(new Error('boom'));
    await expect(publisher.publishReminder({})).rejects.toThrow('boom');
  });
});
