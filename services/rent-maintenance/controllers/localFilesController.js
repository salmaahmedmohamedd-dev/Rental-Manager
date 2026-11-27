const storage = require('../lib/storage');
const { AppError, validationError, notFound } = require('../lib/errors');

function readToken(req, op) {
  try {
    const payload = storage.verifyFileToken(String(req.query.token || ''));
    if (payload.op !== op) throw new Error('wrong operation');
    return payload;
  } catch {
    throw new AppError(403, 'FORBIDDEN', 'This file link is invalid or has expired.');
  }
}

async function upload(req, res, next) {
  try {
    const { kind, key, contentType } = readToken(req, 'put');
    if (req.get('Content-Type') !== contentType) {
      throw validationError({ contentType: `This link only accepts ${contentType}.` });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw validationError({ file: 'The file is empty.' });
    await storage.saveLocal(kind, key, req.body, contentType);
    res.status(200).json({ key });
  } catch (error) {
    next(error);
  }
}

async function download(req, res, next) {
  try {
    const { kind, key } = readToken(req, 'get');
    const file = await storage.readLocal(kind, key);
    if (!file) throw notFound('FILE_NOT_FOUND', 'This file does not exist.');
    res.type(file.contentType);
    res.send(file.body);
  } catch (error) {
    next(error);
  }
}

module.exports = { upload, download };
