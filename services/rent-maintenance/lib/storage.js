const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const CONTENT_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };

function isLocal() {
  return !(process.env.PHOTOS_BUCKET && process.env.REPORTS_BUCKET);
}

function bucketFor(kind) {
  return kind === 'photos' ? process.env.PHOTOS_BUCKET : process.env.REPORTS_BUCKET;
}

function contentTypeFor(key) {
  return CONTENT_TYPES[path.extname(key).slice(1)] || 'application/octet-stream';
}

let s3Client = null;
let signerClient = null;
function region() {
  return process.env.AWS_REGION || 'us-east-1';
}
function s3() {
  if (!s3Client) s3Client = new S3Client({ region: region(), forcePathStyle: true });
  return s3Client;
}
function signer() {
  if (!signerClient) {
    const endpoint = process.env.S3_PUBLIC_ENDPOINT;
    signerClient = new S3Client({
      region: region(), forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED', ...(endpoint ? { endpoint } : {})
    });
  }
  return signerClient;
}

function localDir() {
  return process.env.UPLOADS_DIR || path.join(__dirname, '..', '.uploads');
}
function localPath(key) {
  const base = path.resolve(localDir());
  const full = path.resolve(base, key);
  if (!full.startsWith(base + path.sep)) throw new Error('Invalid file key');
  return full;
}
function useDatabase() {
  return process.env.FILE_STORAGE === 'database';
}
async function saveLocal(kind, key, body, contentType) {
  if (useDatabase()) {
    const { query } = require('./db');
    await query(
      `insert into rent_maintenance.stored_files (kind, key, content_type, body) values ($1, $2, $3, $4)
       on conflict (kind, key) do update set content_type = excluded.content_type, body = excluded.body`,
      [kind, key, contentType, Buffer.from(body)]
    );
    return;
  }
  const file = localPath(path.join(kind, key));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
async function readLocal(kind, key) {
  if (useDatabase()) {
    const { query } = require('./db');
    const [row] = await query('select content_type, body from rent_maintenance.stored_files where kind = $1 and key = $2', [kind, key]);
    return row ? { body: Buffer.from(row.body), contentType: row.content_type } : null;
  }
  const file = localPath(path.join(kind, key));
  return fs.existsSync(file) ? { body: fs.readFileSync(file), contentType: contentTypeFor(key) } : null;
}
async function existsLocal(kind, key) {
  if (useDatabase()) {
    const { query } = require('./db');
    return (await query('select 1 from rent_maintenance.stored_files where kind = $1 and key = $2', [kind, key])).length > 0;
  }
  return fs.existsSync(localPath(path.join(kind, key)));
}

function fileSecret() {
  return `${process.env.JWT_SECRET}:files`;
}
function signFileToken(payload, expiresIn) {
  return jwt.sign(payload, fileSecret(), { expiresIn });
}
function verifyFileToken(token) {
  return jwt.verify(token, fileSecret());
}
function apiBase() {
  return (process.env.PUBLIC_API_URL || 'http://localhost:3000').replace(/\/$/, '');
}

async function createUploadUrl({ kind, key, contentType, size, expiresIn = 300 }) {
  if (isLocal()) {
    const token = signFileToken({ kind, key, op: 'put', contentType }, expiresIn);
    return `${apiBase()}/api/files/upload?token=${encodeURIComponent(token)}`;
  }
  const command = new PutObjectCommand({ Bucket: bucketFor(kind), Key: key, ContentType: contentType, ContentLength: size });
  return getSignedUrl(signer(), command, { expiresIn, signableHeaders: new Set(['content-type', 'content-length']) });
}

async function createDownloadUrl({ kind, key, expiresIn = 600 }) {
  if (isLocal()) {
    const token = signFileToken({ kind, key, op: 'get' }, expiresIn);
    return `${apiBase()}/api/files/download?token=${encodeURIComponent(token)}`;
  }
  return getSignedUrl(signer(), new GetObjectCommand({ Bucket: bucketFor(kind), Key: key }), { expiresIn });
}

async function putObject({ kind, key, body, contentType }) {
  if (isLocal()) {
    await saveLocal(kind, key, body, contentType);
    return;
  }
  await s3().send(new PutObjectCommand({ Bucket: bucketFor(kind), Key: key, Body: body, ContentType: contentType }));
}

async function objectExists({ kind, key }) {
  if (isLocal()) return existsLocal(kind, key);
  try {
    await s3().send(new HeadObjectCommand({ Bucket: bucketFor(kind), Key: key }));
    return true;
  } catch (error) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) return false;
    throw error;
  }
}

module.exports = {
  isLocal, createUploadUrl, createDownloadUrl, putObject, objectExists,
  verifyFileToken, saveLocal, readLocal, contentTypeFor
};
