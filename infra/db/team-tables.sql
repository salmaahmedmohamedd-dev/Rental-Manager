CREATE SCHEMA IF NOT EXISTS access;
CREATE SCHEMA IF NOT EXISTS tenancy;

CREATE TABLE IF NOT EXISTS access.users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text,
  role          text NOT NULL CHECK (role IN ('landlord', 'manager', 'tenant')),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  landlord_id   uuid REFERENCES access.users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access.properties (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  address     text,
  type        text,
  landlord_id uuid NOT NULL REFERENCES access.users (id),
  area        text,
  latitude    numeric(9,6),
  longitude   numeric(9,6),
  archived    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access.property_managers (
  property_id uuid NOT NULL REFERENCES access.properties (id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES access.users (id) ON DELETE CASCADE,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (property_id, user_id)
);

CREATE TABLE IF NOT EXISTS access.units (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  uuid NOT NULL REFERENCES access.properties (id),
  unit_number  text NOT NULL,
  floor        integer,
  rooms        integer,
  size_sqm     numeric(8,2),
  monthly_rent numeric(12,2),
  status       text NOT NULL DEFAULT 'Vacant' CHECK (status IN ('Vacant', 'Occupied', 'Under Maintenance')),
  vacant_since timestamptz DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, unit_number)
);

CREATE TABLE IF NOT EXISTS tenancy.tenants (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name              text NOT NULL CHECK (btrim(full_name) <> ''),
  phone                  text NOT NULL CHECK (btrim(phone) <> ''),
  email                  text NOT NULL CHECK (email = lower(email)),
  emergency_name         text NOT NULL CHECK (btrim(emergency_name) <> ''),
  emergency_phone        text NOT NULL CHECK (btrim(emergency_phone) <> ''),
  emergency_relationship text,
  user_id                uuid,
  created_by             uuid NOT NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (created_by, email)
);

CREATE TABLE IF NOT EXISTS tenancy.leases (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenancy.tenants (id),
  unit_id              uuid NOT NULL,
  property_id          uuid NOT NULL,
  start_date           timestamptz NOT NULL,
  end_date             timestamptz NOT NULL,
  monthly_rent         numeric(12,2) NOT NULL CHECK (monthly_rent > 0),
  due_day              smallint NOT NULL CHECK (due_day BETWEEN 1 AND 28),
  deposit              numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  status               text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Terminated', 'Expired')),
  document_url         text,
  document_key         text,
  document_uploaded_at timestamptz,
  created_by           uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
CREATE UNIQUE INDEX IF NOT EXISTS leases_one_active_per_unit ON tenancy.leases (unit_id) WHERE status = 'Active';
