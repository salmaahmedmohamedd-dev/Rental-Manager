const serverless = require('serverless-http');
const db = require('../db/pool');

// Wraps one Express app as a Lambda handler.
module.exports = function makeHandler(app) {
  const httpHandler = serverless(app);
  return async (event, context) => {
    context.callbackWaitsForEmptyEventLoop = false;
    try {
      await db.init(); // first call per container reads the secret and creates the pool
    } catch (err) {
      console.error('DB init failed:', err.code || err.name); // code only: the message can contain the host name
    }
    return httpHandler(event, context);
  };
};
