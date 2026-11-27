require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { isLocalPostgres } = require('../lib/db');

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is empty. Put your database connection string in services/rent-maintenance/.env first.');
    process.exit(1);
  }
  const sqlDir = path.join(__dirname, '..', '..', '..', 'infra', 'db');
  const files = ['schema.sql'];

  const { Pool } = isLocalPostgres() ? require('pg') : require('@neondatabase/serverless');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows: [shared] } = await pool.query(
      "select to_regclass('access.users') is not null and to_regclass('tenancy.leases') is not null as ready"
    );
    if (!shared.ready) {
      console.error('The team tables (access.* and tenancy.*) are missing. Run Miriam\'s and Salma\'s migrations first.');
      process.exitCode = 1;
      return;
    }
    for (const file of files) {
      await pool.query(fs.readFileSync(path.join(sqlDir, file), 'utf8'));
      console.log(`Ran ${file}`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Migration failed:', error.message);
  process.exit(1);
});
