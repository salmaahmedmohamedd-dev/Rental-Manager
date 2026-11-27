const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/rentChargesController');

const router = express.Router();
router.use(requireAuth);
router.get('/', controller.list);
router.post('/generate', requireRole('landlord'), controller.generate);
router.post('/mark-overdue', requireRole('landlord'), controller.markOverdue);
router.get('/:id', controller.getOne);

module.exports = router;
