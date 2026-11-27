const serverless = require('serverless-http');
const app = require('./app');

module.exports.handler = serverless(app, {
  request(req, event, context) {
    req.apiGateway = { event, context };
  }
});
