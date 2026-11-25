// GET /api/units/:id/rent-suggestion (landlord, manager of that unit's property) - feature 1.
const express = require('express');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../shared/auth');
const { recommendForUnit } = require('./recommend');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/units/:id/rent-suggestion', authenticate, authorize('landlord', 'manager'), wrap(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).json({ message: 'Unit not found' });
  const ok = await db.query(
    `select 1 from access.units u join access.properties p on p.id = u.property_id and not p.archived
      where u.id = $1 and ((p.landlord_id = $2 and $3 = 'landlord')
         or ($3 = 'manager' and exists (select 1 from access.property_managers pm where pm.property_id = p.id and pm.user_id = $2)))`,
    [req.params.id, req.user.id, req.user.role]);
  if (!ok.rowCount) return res.status(404).json({ message: 'Unit not found' });
  res.json(await recommendForUnit(req.params.id));
}));

module.exports = router;
