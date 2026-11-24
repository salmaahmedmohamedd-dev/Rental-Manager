# Tenancy & Lease service: MongoDB to Neon PostgreSQL

Owner: Salma. Status: code migrated and tested on a local Postgres 16. Not yet run against Neon or inside Floci.

## What changed

| Before (MongoDB / Mongoose) | After (Neon PostgreSQL) |
|---|---|
| 3 Mongoose models + 3 shared "minimal copy" models | Tables in schema `tenancy` (tenants, leases, lease_history, notifications) |
| `_id` = 24-char ObjectId | `id` = UUID (the API still returns it as `_id`, so the frontend is unchanged) |
| `history` array inside a lease | its own table `lease_history` (one row per renew / terminate) |
| `emergencyContact` object | three columns, rebuilt into the same object in the API response |
| partial unique index on `unit` | same rule: `leases_one_active_per_unit` |
| `dedupeKey` unique index | `notifications_dedupe_idx`, insert uses `ON CONFLICT DO NOTHING` |
| `mongoose.connect()` per container | one `pg` Pool created outside the handler and reused |
| `MONGODB_URI` | `DATABASE_URL` locally, Secrets Manager secret (`SECRET_NAME`) in Lambda |

## Where things live

- `migrations/001_tenancy_schema.sql`: this service's tables. No foreign keys to other services.
- `migrations/900_access_stub.sql`: **stub** of Miriam's tables (users, properties, property_managers, units) so the service runs alone. Delete it and run with `SKIP_ACCESS_STUB=1` when her service owns the `access` schema.
- `src/db/pool.js`: the pool, `query()`, and `tx()` for transactions.
- `src/shared/accessClient.js`: the **only** file that reads or changes Miriam's data. To connect to her real service, replace its function bodies with HTTP calls. Nothing else changes.
- `src/tenancy-lease/services/rentClient.js`: asks Mazen's service for overdue rent (contract is a proposal, see below).
- `src/tenancy-lease/repositories/`: all SQL for tenants, leases, notifications.
- `src/tenancy-lease/presenters.js`: turns rows back into the JSON the React pages already read.

## Design decisions, in simple words

1. **One service, one schema.** Tenancy owns `tenancy.*`. It only reads `access.*`, and only through `accessClient`.
2. **No cross-service foreign keys.** `unit_id`, `property_id`, `user_id` are plain UUIDs. Another service's table can change without breaking ours.
3. **The database guards the rules.** One active lease per unit, rent > 0, due day 1 to 28, end date after start date: all are constraints, not just code checks.
4. **No double booking.** Creating a lease first does an atomic `Vacant -> Occupied` update. Two people at the same moment: one gets 201, one gets 409. This is tested.
5. **Renew and terminate lock the lease row** (`SELECT ... FOR UPDATE`), so two actions at once can't both succeed.
6. **The pool lives outside the handler.** A warm Lambda reuses its connection instead of paying about 1 s of TLS + login to Neon on every request.

## Run it

```bash
cd backend
npm install
npm run migrate        # reads DATABASE_URL from backend/.env (dotenv); prints only file names
npm test               # needs TEST_DATABASE_URL, see below
```

Tests create and drop a throwaway database, so point them at a **local** Postgres, never at Neon:

```bash
docker run -d --name pg-test -p 5433:5432 -e POSTGRES_PASSWORD=test postgres:16
export TEST_DATABASE_URL=postgresql://postgres:PASSWORD@localhost:5433/postgres
npm test
```

Environment variables: `DATABASE_URL` (local), `SECRET_NAME` (Lambda, e.g. `neon/database-url`), `AWS_ENDPOINT_URL` (Floci only), `JWT_SECRET`, `INTERNAL_JOBS_SECRET`, `RENT_SERVICE_URL` (optional), `DB_POOL_MAX` (default 5).

## Least-privilege database role

Run once as the database owner (Neon SQL editor). Choose the password there; never put it in git.

```sql
create role tenancy_svc login password '<choose-one>';
grant usage on schema tenancy to tenancy_svc;
grant select, insert, update, delete on all tables in schema tenancy to tenancy_svc;
alter default privileges in schema tenancy grant select, insert, update, delete on tables to tenancy_svc;
grant usage on schema access to tenancy_svc;
grant select on all tables in schema access to tenancy_svc;
grant update (status, updated_at) on access.units to tenancy_svc;
```

Then put this role's connection string (not the owner's) in the Secrets Manager secret the Lambda reads. Run migrations with the owner string.

## Still open

- `accessClient` still uses SQL on the `access` stub. It becomes HTTP calls when Miriam's service exists (unit lookup, claim and release unit, property access, user email).
- **Contract to agree with Mazen:** `GET /internal/rent-charges?status=Overdue` returning `[{ id, month, leaseId }]`, header `x-internal-secret`. Until then overdue reminders are skipped.
- **Ids are UUIDs.** Miriam's and Mazen's tables must use UUIDs too.
- Lease documents still go to Cloudinary (planned: S3 presigned upload). `document_key` is ready for the S3 key.
- `node-cron` still starts in `server.js` for local runs. In Lambda the Step Functions loop calls `POST /internal/jobs/daily-reminders`.
- Emails are now awaited inside `notify()`, because a Lambda can freeze before an un-awaited send finishes.

## What was verified, and where

On a local Postgres 16: 28 Jest/Supertest tests, including parallel lease creation and parallel termination; the migration command (twice, so it's idempotent); the Lambda entry point with a fake API Gateway event and a fake Secrets Manager (one secret fetch, pool reused); and the app running as the least-privilege role above.
**Not verified yet:** against Neon, inside Floci, and with the React frontend.
