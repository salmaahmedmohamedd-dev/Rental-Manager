alter table access.users add column if not exists landlord_id uuid references access.users (id);
alter table access.properties
  add column if not exists area text,
  add column if not exists latitude numeric(9,6),
  add column if not exists longitude numeric(9,6);
alter table access.property_managers add column if not exists assigned_at timestamptz not null default now();
alter table access.units
  add column if not exists size_sqm numeric(8,2),
  add column if not exists vacant_since timestamptz default now();
