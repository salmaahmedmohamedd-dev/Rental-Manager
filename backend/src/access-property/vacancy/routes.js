// GET /api/vacancies  (landlord, manager) -> { thresholdDays, units: [long-vacant units they can see] }
const express = require('express');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../shared/auth');
const { longVacantFor } = require('./engine');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

router.get('/vacancies', authenticate, authorize('landlord', 'manager'), wrap(async (req, res) => {
  const r = req.user.role === 'landlord'
    ? await db.query('select id from access.properties where landlord_id = $1 and not archived', [req.user.id])
    : await db.query(
      `select p.id from access.properties p join access.property_managers pm on pm.property_id = p.id
        where pm.user_id = $1 and not p.archived`, [req.user.id]);
  res.json(await longVacantFor(r.rows.map((x) => x.id)));
}));

module.exports = router;
