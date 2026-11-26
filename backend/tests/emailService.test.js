const mockSecretSend = jest.fn();
const mockSsmSend = jest.fn();
jest.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: jest.fn(() => ({ send: mockSecretSend })),
  GetSecretValueCommand: jest.fn((input) => ({ input })),
}));
jest.mock('@aws-sdk/client-ssm', () => ({
  SSMClient: jest.fn(() => ({ send: mockSsmSend })),
  GetParameterCommand: jest.fn((input) => ({ input })),
}));

function load() {
  let mod;
  jest.isolateModules(() => { mod = require('../src/tenancy-lease/services/emailService'); });
  return mod;
}
const mail = { to: 'tenant@example.com', subject: 'Property Rental Manager: lease expiry', text: 'Lease expires in 22 day(s).' };

describe('emailService (Brevo)', () => {
  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    mockSecretSend.mockReset().mockResolvedValue({ SecretString: 'fake-key-for-tests' });
    mockSsmSend.mockReset().mockResolvedValue({ Parameter: { Value: 'sender@example.com' } });
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 201 });
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { process.env.NODE_ENV = 'test'; });

  test('sends through Brevo with the stored key and sender', async () => {
    expect(await load().sendEmail(mail)).toBe(true);
    const [url, opts] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(opts.headers['api-key']).toBe('fake-key-for-tests');
    const body = JSON.parse(opts.body);
    expect(body.sender.email).toBe('sender@example.com');
    expect(body.to[0].email).toBe('tenant@example.com');
    expect(body.subject).toBe(mail.subject);
    expect(body.textContent).toBe(mail.text);
  });

  test('returns false when Brevo rejects the request', async () => {
    global.fetch.mockResolvedValue({ ok: false, status: 401 });
    expect(await load().sendEmail(mail)).toBe(false);
  });

  test('returns false when the network fails', async () => {
    global.fetch.mockRejectedValue(new Error('offline'));
    expect(await load().sendEmail(mail)).toBe(false);
  });

  test('returns false without calling Brevo when the key is not in Secrets Manager', async () => {
    mockSecretSend.mockRejectedValue(Object.assign(new Error('missing'), { name: 'ResourceNotFoundException' }));
    const svc = load();
    expect(await svc.isConfigured()).toBe(false);
    expect(await svc.sendEmail(mail)).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('returns false when there is no recipient', async () => {
    expect(await load().sendEmail({ ...mail, to: null })).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('does nothing in test mode, so test runs never reach AWS or Brevo', async () => {
    process.env.NODE_ENV = 'test';
    expect(await load().sendEmail(mail)).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
