const { mockClient } = require('aws-sdk-client-mock');
const { S3Client, PutObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');

const s3Mock = mockClient(S3Client);
let storage;

beforeAll(() => {
  Object.assign(process.env, {
    PHOTOS_BUCKET: 'rental-photos',
    REPORTS_BUCKET: 'rental-reports',
    S3_PUBLIC_ENDPOINT: 'http://localhost:4566',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test'
  });
  storage = require('../lib/storage');
});
afterEach(() => s3Mock.reset());

test('S3 mode is used when both buckets are set', () => {
  expect(storage.isLocal()).toBe(false);
});

test('upload links are pre-signed for the address the browser can reach', async () => {
  const url = await storage.createUploadUrl({ kind: 'photos', key: 'maintenance/a.png', contentType: 'image/png' });
  expect(url.startsWith('http://localhost:4566/rental-photos/maintenance/a.png?')).toBe(true);
  expect(url).toContain('X-Amz-Signature=');
});

test('upload links sign the file type and size, and carry no empty-body checksum (review fix)', async () => {
  const url = await storage.createUploadUrl({ kind: 'photos', key: 'maintenance/b.png', contentType: 'image/png', size: 1234 });
  const params = new URL(url).searchParams;
  expect(params.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
  expect(url).not.toMatch(/x-amz-checksum|x-amz-sdk-checksum-algorithm/i);
});

test('download links point at the right bucket', async () => {
  const url = await storage.createDownloadUrl({ kind: 'reports', key: 'reports/r.pdf' });
  expect(url.startsWith('http://localhost:4566/rental-reports/reports/r.pdf?')).toBe(true);
});

test('putObject and objectExists call S3', async () => {
  s3Mock.on(PutObjectCommand).resolves({});
  await storage.putObject({ kind: 'reports', key: 'reports/r.pdf', body: Buffer.from('%PDF'), contentType: 'application/pdf' });
  expect(s3Mock.commandCalls(PutObjectCommand)[0].args[0].input)
    .toMatchObject({ Bucket: 'rental-reports', Key: 'reports/r.pdf', ContentType: 'application/pdf' });

  s3Mock.on(HeadObjectCommand).resolves({});
  expect(await storage.objectExists({ kind: 'photos', key: 'maintenance/a.png' })).toBe(true);
  s3Mock.on(HeadObjectCommand).rejects(Object.assign(new Error('NotFound'), { name: 'NotFound' }));
  expect(await storage.objectExists({ kind: 'photos', key: 'maintenance/b.png' })).toBe(false);
});
