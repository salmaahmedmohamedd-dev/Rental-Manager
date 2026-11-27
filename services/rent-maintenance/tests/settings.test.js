const { mockClient } = require('aws-sdk-client-mock');
const { SSMClient, GetParametersByPathCommand } = require('@aws-sdk/client-ssm');
const settings = require('../lib/settings');

const ssm = mockClient(SSMClient);
beforeEach(() => { ssm.reset(); settings.reset(); delete process.env.SSM_PREFIX; });
afterAll(() => ssm.restore());

test('without SSM_PREFIX the defaults are used and SSM is not called', async () => {
  await settings.load();
  expect(settings.get('cacheTtlSeconds')).toBe(60);
  expect(settings.get('rateLimitPerMinute')).toBe(120);
  expect(settings.get('writeLimitPerMinute')).toBe(30);
  expect(settings.get('maxPhotoMb')).toBe(5);
  expect(settings.get('pdfExport')).toBe(true);
  expect(ssm.calls()).toHaveLength(0);
});

test('values are read from SSM under the prefix; a bad value keeps its default', async () => {
  process.env.SSM_PREFIX = '/rental/rm/';
  ssm.on(GetParametersByPathCommand).resolves({ Parameters: [
    { Name: '/rental/rm/cache-ttl-seconds', Value: '30' },
    { Name: '/rental/rm/rate-limit-per-minute', Value: '200' },
    { Name: '/rental/rm/max-photo-mb', Value: 'lots' },
    { Name: '/rental/rm/flags/pdf-export', Value: 'false' }
  ] });
  await settings.load();
  expect(ssm.commandCalls(GetParametersByPathCommand)[0].args[0].input).toMatchObject({ Path: '/rental/rm/', Recursive: true });
  expect(settings.get('cacheTtlSeconds')).toBe(30);
  expect(settings.get('rateLimitPerMinute')).toBe(200);
  expect(settings.get('maxPhotoMb')).toBe(5);
  expect(settings.get('pdfExport')).toBe(false);
});

test('SSM is read again only after five minutes', async () => {
  process.env.SSM_PREFIX = '/rental/rm/';
  ssm.on(GetParametersByPathCommand).resolves({ Parameters: [] });
  await settings.load();
  await settings.load();
  expect(ssm.calls()).toHaveLength(1);
});

test('when SSM cannot be reached the defaults stay in place', async () => {
  process.env.SSM_PREFIX = '/rental/rm/';
  ssm.on(GetParametersByPathCommand).rejects(new Error('timeout'));
  await settings.load();
  expect(settings.get('cacheTtlSeconds')).toBe(60);
});

test('an SSM call that never answers is given up on after the time limit, keeping the defaults', async () => {
  process.env.SSM_PREFIX = '/rental/rm/';
  ssm.on(GetParametersByPathCommand).callsFake(() => new Promise(() => {}));
  const started = Date.now();
  await settings.load();
  expect(Date.now() - started).toBeLessThan(4000);
  expect(settings.get('cacheTtlSeconds')).toBe(60);
});
