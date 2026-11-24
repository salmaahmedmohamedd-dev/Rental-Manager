const express = require('express');
const multer = require('multer');
const { authenticate, authorize } = require('../../shared/auth');
const tenants = require('../controllers/tenantController');
const leases = require('../controllers/leaseController');
const notifications = require('../controllers/notificationController');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, f, cb) => (f.mimetype === 'application/pdf' ? cb(null, true) : cb(new Error('Only PDF files are allowed'))) });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const staff = authorize('landlord', 'manager');

const router = express.Router();
router.use(authenticate);

// Tenants
router.post('/tenants', staff, wrap(tenants.createTenant));
router.get('/tenants', staff, wrap(tenants.searchTenants));
router.get('/tenants/:id', staff, wrap(tenants.getTenant));
router.put('/tenants/:id', staff, wrap(tenants.updateTenant));
router.delete('/tenants/:id', staff, wrap(tenants.deleteTenant));

// Leases (/expiring must be declared before /:id)
router.post('/leases', staff, wrap(leases.createLease));
router.get('/leases', staff, wrap(leases.listLeases));
router.get('/leases/expiring', staff, wrap(leases.expiringLeases));
router.get('/leases/:id', staff, wrap(leases.getLease));
router.patch('/leases/:id', staff, wrap(leases.updateLease));
router.delete('/leases/:id', staff, wrap(leases.deleteLease));
router.post('/leases/:id/document', staff, upload.single('document'), wrap(leases.uploadDocument));
router.get('/leases/:id/document', staff, wrap(leases.getDocument));
router.delete('/leases/:id/document', staff, wrap(leases.deleteDocument));

// Notifications (all roles)
router.get('/notifications', wrap(notifications.list));
router.patch('/notifications/read-all', wrap(notifications.markAllRead));
router.patch('/notifications/:id/read', wrap(notifications.markRead));

module.exports = router;
