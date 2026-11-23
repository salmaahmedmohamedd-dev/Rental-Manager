-- Access & Property service (Miriam) - schema "access" in Neon
-- All ids are UUIDs, as agreed by the team.
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- for gen_random_uuid()
CREATE SCHEMA IF NOT EXISTS access;

CREATE TABLE IF NOT EXISTS access.users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text        NOT NULL,
  email         text        NOT NULL UNIQUE,
  password_hash text        NOT NULL,
  role          text        NOT NULL CHECK (role IN ('landlord','manager','tenant')),
  status        text        NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  landlord_id   uuid        REFERENCES access.users(id),   -- for managers/tenants: which landlord they belong to
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access.properties (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  landlord_id uuid        NOT NULL REFERENCES access.users(id),
  manager_id  uuid        REFERENCES access.users(id),     -- set by automatic manager assignment
  name        text        NOT NULL,
  address     text        NOT NULL,
  area        text,                                        -- from the geocoding API
  latitude    numeric(9,6),
  longitude   numeric(9,6),
  type        text,
  archived    boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access.units (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  uuid        NOT NULL REFERENCES access.properties(id),
  unit_number  text        NOT NULL,
  floor        int,
  rooms        int,
  size_sqm     numeric(8,2),
  monthly_rent numeric(12,2) NOT NULL,
  status       text        NOT NULL DEFAULT 'Vacant'
               CHECK (status IN ('Vacant','Occupied','Under Maintenance')),
  vacant_since timestamptz DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, unit_number)
);

CREATE TABLE IF NOT EXISTS access.manager_settings (
  manager_id    uuid PRIMARY KEY REFERENCES access.users(id),
  max_workload  int NOT NULL DEFAULT 50
);

CREATE TABLE IF NOT EXISTS access.rent_suggestions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        uuid        NOT NULL REFERENCES access.units(id),
  suggested_min  numeric(12,2) NOT NULL,
  suggested_max  numeric(12,2) NOT NULL,
  comparable_ids uuid[]      NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_units_property   ON access.units(property_id);
CREATE INDEX IF NOT EXISTS idx_units_status     ON access.units(status);
CREATE INDEX IF NOT EXISTS idx_units_number     ON access.units(unit_number);
CREATE INDEX IF NOT EXISTS idx_props_landlord   ON access.properties(landlord_id);
CREATE INDEX IF NOT EXISTS idx_props_manager    ON access.properties(manager_id);
