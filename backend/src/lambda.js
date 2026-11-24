const serverless = require('serverless-http');
const app = require('./app');
const db = require('./db/pool');

const httpHandler = serverless(app);

module.exports.handler = async (event, context) => {
  // Don't wait for open pool connections before returning the response.
  context.callbackWaitsForEmptyEventLoop = false;
  try {
    await db.init(); // first call per container reads the secret and creates the pool; later calls reuse it
  } catch (err) {
    // log the code only: the message can contain the database host name
    console.error('DB init failed:', err.code || err.name);
  }
  return httpHandler(event, context);
};
