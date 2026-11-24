// Ids are UUIDs now (they were 24-character Mongo ObjectIds).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
exports.isUuid = (v) => UUID_RE.test(String(v));
