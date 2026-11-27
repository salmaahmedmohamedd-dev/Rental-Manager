const express = require('express');
const { requireAuth, requireRole } = require('../middleware/auth');
const controller = require('../controllers/reportsController');

const router = express.Router();
const staffOnly = [requireAuth, requireRole('landlord', 'manager')];

router.get('/dashboard', staffOnly, controller.getDashboard);
router.get('/reports/rent', staffOnly, controller.getRentReport);
router.get('/reports/maintenance', staffOnly, controller.getMaintenanceReport);
router.post('/reports/export', staffOnly, controller.exportReport);
router.get('/reports/jobs/:id', staffOnly, controller.getExportJob);

module.exports = router;
