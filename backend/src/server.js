require('dotenv').config();
const app = require('./app');
const db = require('./db/pool');
const { startScheduler } = require('./tenancy-lease/services/scheduler');

const PORT = process.env.PORT || 5000;
db.query('select 1').then(() => {
  startScheduler();
  app.listen(PORT, () => console.log(`API listening on ${PORT}`));
}).catch((e) => { console.error('DB connection failed:', e.code || e.name); process.exit(1); });
