// External API #2: Cloudinary (signed lease PDFs).
const cloudinary = require('cloudinary').v2;

function configured() {
  return process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET;
}

function uploadLeaseDocument(buffer, leaseId) {
  if (!configured()) return Promise.reject(new Error('Cloudinary is not configured'));
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { folder: 'lease-documents', public_id: `lease-${leaseId}`, resource_type: 'auto', overwrite: true },
      (err, result) => (err ? reject(err) : resolve(result))
    ).end(buffer);
  });
}
module.exports = { uploadLeaseDocument };
