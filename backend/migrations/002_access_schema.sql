-- Access & Property service (owner: Miriam) - the real `access` schema.
-- Same tables and columns as Salma's 900_access_stub.sql, plus the extra columns/tables
-- Miriam's features need. Once this runs, use SKIP_ACCESS_STUB=1 so the stub is skipped.
create extension if not exists pgcrypto;
create schema if not exists access;

create table if not exists access.users (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  email          text not null unique check (email = lower(email)),
  password_hash  text,
  role           text not null check (role in ('landlord', 'manager', 'tenant')),
  status         text not null default 'active' check (status in ('active', 'suspended')),
  landlord_id    uuid references access.users (id),          -- managers/tenants: the landlord they belong to
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table if not exists access.properties (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  address      text,
  type         text,
  landlord_id  uuid not null references access.users (id),
  area         text,                                         -- from the geocoding API (rent recommendation)
  latitude     numeric(9,6),
  longitude    numeric(9,6),
  archived     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists access.property_managers (
  property_id  uuid not null references access.properties (id) on delete cascade,
  user_id      uuid not null references access.users (id) on delete cascade,
  assigned_at  timestamptz not null default now(),           -- automatic manager assignment
  primary key (property_id, user_id)
);

create table if not exists access.units (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references access.properties (id),
  unit_number   text not null,
  floor         integer,
  rooms         integer,
  size_sqm      numeric(8,2),
  monthly_rent  numeric(12,2),
  status        text not null default 'Vacant' check (status in ('Vacant', 'Occupied', 'Under Maintenance')),
  vacant_since  timestamptz default now(),                    -- vacancy alerts
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (property_id, unit_number)
);

create table if not exists access.manager_settings (
  manager_id    uuid primary key references access.users (id) on delete cascade,
  max_workload  integer not null default 50
);

create table if not exists access.rent_suggestions (
  id              uuid primary key default gen_random_uuid(),
  unit_id         uuid not null references access.units (id) on delete cascade,
  suggested_min   numeric(12,2) not null,
  suggested_max   numeric(12,2) not null,
  comparable_ids  uuid[] not null default '{}',
  created_at      timestamptz not null default now()
);

create index if not exists units_property_idx   on access.units (property_id);
create index if not exists units_status_idx     on access.units (status);
create index if not exists props_landlord_idx   on access.properties (landlord_id);
create index if not exists pm_user_idx          on access.property_managers (user_id);
