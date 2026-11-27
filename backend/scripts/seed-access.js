// Demo data for the Access & Property service (Miriam) - fills the Properties, Managers,
// Vacancies and Tenant logins pages with realistic data for one landlord account.
//
//   cd backend
//   node scripts/seed-access.js you@example.com      (your landlord email - the data is added to your account)
//   node scripts/seed-access.js                      (creates demo@example.com / password123 instead)
//
// Safe to run twice: properties that already exist for the landlord (same name) are skipped.
// Units are created Vacant or Under Maintenance. Occupied only happens through a real lease
// (Tenancy service), so create 2-3 leases on the Leases page to see occupied units.
// Manager / tenant logins created here all use the password: password123
require('dotenv').config();
const db = require('../src/db/pool');
const { hashPassword } = require('../src/access-property/auth/password');
const { assignProperty } = require('../src/access-property/managers/assign');

const PROPERTIES = [
  { name: 'Nile View Residence', address: '15 Corniche El Nil, Maadi, Cairo', area: 'Maadi', lat: 29.9602, lon: 31.2569, type: 'Apartment building',
    units: [['101', 1, 2, 110, 14000], ['102', 1, 2, 105, 13500], ['201', 2, 3, 140, 18500, 'vacant', 65], ['202', 2, 3, 135, 17000], ['301', 3, 2, 100, 12500, 'maintenance']] },
  { name: 'Maadi Gardens', address: '9 Road 233, Degla, Maadi, Cairo', area: 'Maadi', lat: 29.9588, lon: 31.2721, type: 'Apartment building',
    units: [['A1', 0, 2, 95, 11500], ['A2', 0, 2, 100, 12000, 'vacant', 40], ['B1', 1, 3, 130, 16000], ['B2', 1, 1, 70, 8500]] },
  { name: 'Zamalek Court', address: '4 Abu El Feda St, Zamalek, Cairo', area: 'Zamalek', lat: 30.0626, lon: 31.2197, type: 'Apartment building',
    units: [['1', 1, 2, 120, 22000], ['2', 1, 3, 160, 30000, 'vacant', 95], ['3', 2, 2, 115, 21000], ['4', 2, 1, 80, 15000]] },
  { name: 'Heliopolis Towers', address: '22 El Merghany St, Heliopolis, Cairo', area: 'Heliopolis', lat: 30.0911, lon: 31.3307, type: 'Apartment building',
    units: [['11', 1, 2, 105, 10500], ['12', 1, 3, 125, 12500], ['21', 2, 2, 100, 10000, 'vacant', 33], ['22', 2, 2, 110, 11000, 'maintenance']] },
  { name: 'New Cairo Villas', address: '90th Street, Fifth Settlement, New Cairo', area: 'New Cairo', lat: 30.0287, lon: 31.4728, type: 'Villa compound',
    units: [['V1', 0, 4, 250, 35000], ['V2', 0, 4, 240, 33000], ['V3', 0, 5, 300, 45000, 'vacant', 120]] },
];
const MANAGERS = [['Sara Adel', 'sara.manager', 20], ['Karim Nabil', 'karim.manager', 15], ['Mona Fathy', 'mona.manager', 8]];
const TENANTS = [['Tamer Hassan', 'tamer.tenant'], ['Nour El Sayed', 'nour.tenant'], ['Omar Khaled', 'omar.tenant']];

async function main() {
  const email = (process.argv[2] || 'demo@example.com').trim().toLowerCase();
  const domain = 'example.com';   // reserved test domain: no real emails are ever sent to these demo accounts
  const pw = await hashPassword('password123');

  let r = await db.query("select id, role from access.users where email = $1", [email]);
  let landlordId;
  if (r.rowCount) {
    if (r.rows[0].role !== 'landlord') throw new Error(`${email} is a ${r.rows[0].role}, not a landlord`);
    landlordId = r.rows[0].id;
    console.log(`Adding demo data to landlord ${email}`);
  } else if (!process.argv[2]) {
    landlordId = (await db.query("insert into access.users (name, email, password_hash, role) values ('Demo Landlord', $1, $2, 'landlord') returning id", [email, pw])).rows[0].id;
    console.log(`Created landlord ${email} / password123`);
  } else {
    throw new Error(`No account with email ${email}. Register it on the website first, or run without an email.`);
  }
  const tag = landlordId.slice(0, 4);   // keeps manager/tenant emails unique per landlord

  // Managers (feature 3): created first, so the properties are shared out automatically.
  for (const [name, user, max] of MANAGERS) {
    const mEmail = `${user}.${tag}@${domain}`;
    const ex = await db.query('select id from access.users where email = $1', [mEmail]);
    if (ex.rowCount) { console.log(`  manager ${name}: exists`); continue; }
    const id = (await db.query(
      "insert into access.users (name, email, password_hash, role, landlord_id) values ($1, $2, $3, 'manager', $4) returning id", [name, mEmail, pw, landlordId])).rows[0].id;
    await db.query('insert into access.manager_settings (manager_id, max_workload) values ($1, $2)', [id, max]);
    console.log(`  manager ${name} (${mEmail}, limit ${max})`);
  }

  // Properties + units; then automatic manager assignment (now that the units exist).
  for (const p of PROPERTIES) {
    const ex = await db.query('select id from access.properties where landlord_id = $1 and name = $2 and not archived', [landlordId, p.name]);
    if (ex.rowCount) { console.log(`  property ${p.name}: exists, skipped`); continue; }
    const pid = (await db.query(
      `insert into access.properties (name, address, type, area, latitude, longitude, landlord_id)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`, [p.name, p.address, p.type, p.area, p.lat, p.lon, landlordId])).rows[0].id;
    for (const [num, floor, rooms, size, rent, state, daysVacant] of p.units) {
      await db.query(
        `insert into access.units (property_id, unit_number, floor, rooms, size_sqm, monthly_rent, status, vacant_since)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [pid, num, floor, rooms, size, rent, state === 'maintenance' ? 'Under Maintenance' : 'Vacant',
          state === 'maintenance' ? null : new Date(Date.now() - (daysVacant || Math.floor(Math.random() * 20)) * 86400000)]);
    }
    const a = await db.tx((c) => assignProperty(c, pid));
    console.log(`  property ${p.name}: ${p.units.length} units, manager: ${a.manager ? a.manager.name : `none (${a.reason})`}`);
  }

  // Tenant logins
  for (const [name, user] of TENANTS) {
    const tEmail = `${user}.${tag}@${domain}`;
    const ex = await db.query('select id from access.users where email = $1', [tEmail]);
    if (ex.rowCount) { console.log(`  tenant login ${name}: exists`); continue; }
    await db.query("insert into access.users (name, email, password_hash, role, landlord_id) values ($1, $2, $3, 'tenant', $4)", [name, tEmail, pw, landlordId]);
    console.log(`  tenant login ${name} (${tEmail})`);
  }
  console.log('\nDone. Log in and open Properties, Managers, Vacancies and Tenant logins.');
  console.log('Units vacant 33-120 days appear on Vacancies (threshold 30 days).');
}

main().catch((e) => { console.error('Seed failed:', e.code || '', e.message); process.exitCode = 1; }).finally(() => db.close());
