const express = require('express');
const { requireAuth } = require('../middleware/auth');
const controller = require('../controllers/scopeController');
const holidaysController = require('../controllers/holidaysController');

const router = express.Router();
router.get('/scope', requireAuth, controller.getMyScope);
router.get('/holidays', requireAuth, holidaysController.list);

module.exports = router;
