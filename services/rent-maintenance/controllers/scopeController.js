const { getScope } = require('../lib/access');
const scopeModel = require('../models/scope');

async function getMyScope(req, res, next) {
  try {
    const scope = await getScope(req.user);
    res.status(200).json({ properties: await scopeModel.listScope(scope) });
  } catch (error) {
    next(error);
  }
}

module.exports = { getMyScope };
