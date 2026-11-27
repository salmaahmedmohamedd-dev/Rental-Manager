const secrets = require('./secrets');
const settings = require('./settings');
const log = require('./log');
const { AppError } = require('./errors');

let pending = null;

async function loadAll() {
  try {
    await secrets.load();
  } catch (error) {
    log.warn(`[config] could not read the app secret: ${error.message}`);
    throw new AppError(500, 'CONFIG_UNAVAILABLE', 'The service settings could not be loaded. Please try again shortly.');
  }
  await settings.load();
}

function ready() {
  if (!pending) pending = loadAll().catch((error) => { pending = null; throw error; });
  return pending.then(() => settings.load());
}

function resetReady() {
  pending = null;
}

module.exports = { ready, resetReady };
