const express = require('express');
const { requireInternalSecret } = require('../middleware/internalSecret');
const controller = require('../controllers/internalController');

const router = express.Router();
router.get('/rent-charges', requireInternalSecret, controller.overdueCharges);

module.exports = router;
