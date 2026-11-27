CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('landlord', 'manager', 'tenant')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS properties (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  landlord_id uuid NOT NULL REFERENCES users(id),
  name        text NOT NULL,
  address     text NOT NULL,
  type        text NOT NULL DEFAULT 'Apartment building',
  archived    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS property_managers (
  property_id uuid NOT NULL REFERENCES properties(id),
  manager_id  uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (property_id, manager_id)
);

CREATE TABLE IF NOT EXISTS units (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  uuid NOT NULL REFERENCES properties(id),
  unit_number  text NOT NULL,
  floor        integer,
  rooms        integer,
  monthly_rent numeric(12,2) NOT NULL CHECK (monthly_rent > 0),
  status       text NOT NULL DEFAULT 'Vacant' CHECK (status IN ('Vacant', 'Occupied', 'Under Maintenance')),
  UNIQUE (property_id, unit_number)
);

CREATE TABLE IF NOT EXISTS tenants (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid REFERENCES users(id),
  full_name       text NOT NULL,
  phone           text,
  email           text,
  emergency_name  text,
  emergency_phone text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS leases (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        uuid NOT NULL REFERENCES units(id),
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  start_date     date NOT NULL,
  end_date       date NOT NULL,
  monthly_rent   numeric(12,2) NOT NULL CHECK (monthly_rent > 0),
  payment_day    integer NOT NULL CHECK (payment_day BETWEEN 1 AND 28),
  deposit        numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  status         text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Terminated', 'Expired')),
  signed_pdf_key text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS leases_one_active_per_unit ON leases (unit_id) WHERE status = 'Active';

CREATE TABLE IF NOT EXISTS notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id),
  type       text NOT NULL,
  message    text NOT NULL,
  read       boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rent_charges (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lease_id    uuid NOT NULL REFERENCES leases(id),
  period      date NOT NULL CHECK (extract(day FROM period) = 1),
  due_date    date NOT NULL,
  amount_due  numeric(12,2) NOT NULL CHECK (amount_due > 0),
  amount_paid numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  status      text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Partially Paid', 'Paid', 'Overdue')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lease_id, period),
  CHECK (amount_paid <= amount_due)
);
CREATE INDEX IF NOT EXISTS rent_charges_period ON rent_charges (period);

CREATE TABLE IF NOT EXISTS payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rent_charge_id uuid NOT NULL REFERENCES rent_charges(id),
  amount         numeric(12,2) NOT NULL CHECK (amount > 0),
  paid_on        date NOT NULL,
  method         text NOT NULL CHECK (method IN ('Cash', 'Transfer', 'Cheque')),
  reference      text CHECK (reference IS NULL OR length(reference) <= 100),
  recorded_by    uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_charge ON payments (rent_charge_id);

CREATE TABLE IF NOT EXISTS maintenance_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id          uuid NOT NULL REFERENCES units(id),
  tenant_id        uuid REFERENCES tenants(id),
  requested_by     uuid NOT NULL REFERENCES users(id),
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
CREATE INDEX IF NOT EXISTS maintenance_unit_status ON maintenance_requests (unit_id, status);

CREATE TABLE IF NOT EXISTS maintenance_status_history (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES maintenance_requests(id),
  from_status text,
  to_status   text NOT NULL,
  note        text,
  changed_by  uuid NOT NULL REFERENCES users(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS maintenance_history_request ON maintenance_status_history (request_id);

CREATE TABLE IF NOT EXISTS stored_files (
  kind         text NOT NULL CHECK (kind IN ('photos', 'reports')),
  key          text NOT NULL,
  content_type text NOT NULL,
  body         bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, key)
);

CREATE TABLE IF NOT EXISTS report_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type         text NOT NULL CHECK (type IN ('rent', 'maintenance')),
  params       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'Queued' CHECK (status IN ('Queued', 'Running', 'Done', 'Failed')),
  file_key     text,
  error        text,
  requested_by uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
