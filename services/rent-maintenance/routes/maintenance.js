const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/maintenanceController');

const router = express.Router();
router.use(requireAuth);
router.post('/photo-url', controller.photoUrl);
router.post('/', controller.create);
router.get('/', controller.list);
router.get('/:id', controller.getOne);
router.patch('/:id/status', requireRole('landlord', 'manager'), controller.changeStatus);

module.exports = router;
