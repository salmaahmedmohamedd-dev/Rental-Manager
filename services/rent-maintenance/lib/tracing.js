const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const { XRayClient, PutTraceSegmentsCommand } = require('@aws-sdk/client-xray');
const log = require('./log');

const current = new AsyncLocalStorage();
let client = null;

function xray() {
  if (!client) client = new XRayClient({ region: process.env.AWS_REGION || 'us-east-1' });
  return client;
}

function enabled() {
  return process.env.XRAY_ENABLED === 'true';
}

function now() {
  return Date.now() / 1000;
}

function newTraceId() {
  return `1-${Math.floor(now()).toString(16).padStart(8, '0')}-${crypto.randomBytes(12).toString('hex')}`;
}

function traceIdFrom(header) {
  const match = /Root=(1-[0-9a-f]{8}-[0-9a-f]{24})/.exec(header || '');
  return match ? match[1] : newTraceId();
}

async function send(segment) {
  try {
    await xray().send(new PutTraceSegmentsCommand({ TraceSegmentDocuments: [JSON.stringify(segment)] }));
  } catch (error) {
    log.warn(`[xray] trace not sent: ${error.message}`);
  }
}

function middleware(req, res, next) {
  if (!enabled()) return next();
  const segment = {
    name: 'rm-api',
    id: crypto.randomBytes(8).toString('hex'),
    trace_id: traceIdFrom(req.get('X-Amzn-Trace-Id')),
    start_time: now(),
    http: { request: { method: req.method, url: req.originalUrl } },
    subsegments: []
  };
  res.on('finish', () => {
    segment.end_time = now();
    segment.http.response = { status: res.statusCode };
    if (res.statusCode >= 500) segment.fault = true;
    else if (res.statusCode >= 400) segment.error = true;
    send(segment);
  });
  return current.run(segment, next);
}

async function subsegment(name, work) {
  const segment = current.getStore();
  if (!segment) return work();
  const entry = { id: crypto.randomBytes(8).toString('hex'), name, namespace: 'remote', start_time: now() };
  try {
    return await work();
  } catch (error) {
    entry.fault = true;
    throw error;
  } finally {
    entry.end_time = now();
    segment.subsegments.push(entry);
  }
}

module.exports = { middleware, subsegment };
