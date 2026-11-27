// All public (JWT) routes of the Access & Property service except /api/auth, mounted at /api.
const express = require('express');

const router = express.Router();
router.use(require('./rent/routes'));         // /units/:id/rent-suggestion  (before /units/:id)
router.use(require('./managers/routes'));     // /managers, /properties/:id/manager
router.use(require('./vacancy/routes'));      // /vacancies
router.use(require('./accounts/routes'));     // /accounts/tenants (tenant logins)
router.use(require('./properties/routes'));   // /properties, /units
module.exports = router;
