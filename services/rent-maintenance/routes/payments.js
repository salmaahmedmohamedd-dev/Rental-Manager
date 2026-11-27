const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/paymentsController');

const router = express.Router();
router.use(requireAuth);
router.post('/', requireRole('landlord', 'manager'), controller.create);
router.get('/', controller.list);
router.delete('/:id', requireRole('landlord'), controller.remove);

module.exports = router;
