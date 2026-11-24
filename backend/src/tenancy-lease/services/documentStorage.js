// Lease PDFs live in S3, encrypted with a KMS key.
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

function client(endpoint) {
  const ep = endpoint || process.env.AWS_ENDPOINT_URL;
  return new S3Client({
    region: process.env.AWS_REGION || 'us-east-1',
    forcePathStyle: true,
    ...(ep ? { endpoint: ep } : {}),
  });
}

function bucket() {
  if (!process.env.S3_BUCKET) throw new Error('S3_BUCKET is not set');
  return process.env.S3_BUCKET;
}

async function uploadLeaseDocument(buffer, leaseId, contentType) {
  const key = `leases/${leaseId}/lease.pdf`;
  await client().send(new PutObjectCommand({
    Bucket: bucket(),
    Key: key,
    Body: buffer,
    ContentType: contentType || 'application/pdf',
    ServerSideEncryption: 'aws:kms',
    SSEKMSKeyId: process.env.KMS_KEY_ID || 'alias/rental-manager-docs',
  }));
  return { key, url: `s3://${bucket()}/${key}` };
}

// A temporary download link (5 minutes). The browser uses the public address of S3.
async function getDownloadUrl(key) {
  const c = client(process.env.S3_PUBLIC_ENDPOINT);
  return getSignedUrl(c, new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn: 300 });
}

module.exports = { uploadLeaseDocument, getDownloadUrl, deleteLeaseDocument };

async function deleteLeaseDocument(key) {
  await client().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
