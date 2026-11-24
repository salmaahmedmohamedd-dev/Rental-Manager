-- STUB of the access/property service's tables (owner: Miriam).
-- It exists only so the Tenancy service can run and be tested on its own, exactly like the
-- old "minimal copy" Mongoose models did. When Miriam's service owns the `access` schema,
-- run the migrations with SKIP_ACCESS_STUB=1 and delete this file.

create schema if not exists access;

create table access.users (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  email          text not null unique check (email = lower(email)),
  password_hash  text,
  role           text not null check (role in ('landlord', 'manager', 'tenant')),
  status         text not null default 'active' check (status in ('active', 'suspended')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table access.properties (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  address      text,
  type         text,
  landlord_id  uuid not null references access.users (id),
  archived     boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table access.property_managers (
  property_id  uuid not null references access.properties (id) on delete cascade,
  user_id      uuid not null references access.users (id) on delete cascade,
  primary key (property_id, user_id)
);

create table access.units (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references access.properties (id),
  unit_number   text not null,
  floor         integer,
  rooms         integer,
  monthly_rent  numeric(12,2),
  status        text not null default 'Vacant' check (status in ('Vacant', 'Occupied', 'Under Maintenance')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (property_id, unit_number)
);
