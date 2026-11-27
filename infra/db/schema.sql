CREATE SCHEMA IF NOT EXISTS rent_maintenance;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rent_charges', 'payments', 'maintenance_requests', 'maintenance_status_history', 'stored_files', 'report_jobs'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL AND to_regclass('rent_maintenance.' || t) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA rent_maintenance', t);
    END IF;
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS rent_maintenance.rent_charges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id    uuid NOT NULL REFERENCES tenancy.leases(id),
  period      date NOT NULL CHECK (extract(day FROM period) = 1),
  due_date    date NOT NULL,
  amount_due  numeric(12,2) NOT NULL CHECK (amount_due > 0),
  amount_paid numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  status      text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Partially Paid', 'Paid', 'Overdue')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lease_id, period),
  CHECK (amount_paid <= amount_due)
);
CREATE INDEX IF NOT EXISTS rent_charges_period ON rent_maintenance.rent_charges (period);
ALTER TABLE rent_maintenance.rent_charges ADD COLUMN IF NOT EXISTS original_due_date date;
ALTER TABLE rent_maintenance.rent_charges ADD COLUMN IF NOT EXISTS due_moved_reason text;

CREATE TABLE IF NOT EXISTS rent_maintenance.payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rent_charge_id uuid NOT NULL REFERENCES rent_maintenance.rent_charges(id),
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  paid_on        date NOT NULL,
  method         text NOT NULL CHECK (method IN ('Cash', 'Transfer', 'Cheque')),
  reference      text CHECK (reference IS NULL OR length(reference) <= 100),
  recorded_by    uuid NOT NULL REFERENCES access.users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_charge ON rent_maintenance.payments (rent_charge_id);

CREATE TABLE IF NOT EXISTS rent_maintenance.maintenance_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id          uuid NOT NULL REFERENCES access.units(id),
  tenant_id        uuid REFERENCES tenancy.tenants(id),
  requested_by     uuid NOT NULL REFERENCES access.users(id),
  category         text NOT NULL CHECK (category IN ('Plumbing', 'Electrical', 'Appliance', 'Structural', 'Pest', 'Other')),
  description      text NOT NULL CHECK (length(description) BETWEEN 10 AND 1000),
  priority         text NOT NULL CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  photo_key        text,
  status           text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'In Progress', 'Resolved', 'Closed')),
  contractor_name  text,
  contractor_phone text,
  cost             numeric(12,2) CHECK (cost IS NULL OR cost >= 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  resolved_at      timestamptz,
  closed_at        timestamptz
);
CREATE INDEX IF NOT EXISTS maintenance_unit_status ON rent_maintenance.maintenance_requests (unit_id, status);

CREATE TABLE IF NOT EXISTS rent_maintenance.maintenance_status_history (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES rent_maintenance.maintenance_requests(id),
  from_status text,
  to_status   text NOT NULL,
  note        text,
  changed_by  uuid NOT NULL REFERENCES access.users(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS maintenance_history_request ON rent_maintenance.maintenance_status_history (request_id);

CREATE TABLE IF NOT EXISTS rent_maintenance.stored_files (
  kind         text NOT NULL CHECK (kind IN ('photos', 'reports')),
  key          text NOT NULL,
  content_type text NOT NULL,
  body         bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, key)
);

CREATE TABLE IF NOT EXISTS rent_maintenance.report_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type         text NOT NULL CHECK (type IN ('rent', 'maintenance')),
  params       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'Queued' CHECK (status IN ('Queued', 'Running', 'Done', 'Failed')),
  file_key     text,
  error        text,
  requested_by uuid NOT NULL REFERENCES access.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
