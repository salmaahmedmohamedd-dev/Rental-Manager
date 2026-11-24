-- Tenancy & Lease service (owner: Salma). Everything lives in its own schema.
-- No foreign keys point at other services' tables: user_id, created_by, unit_id and
-- property_id are plain UUIDs that belong to the access/property service.

create schema if not exists tenancy;

create table tenancy.tenants (
  id                      uuid primary key default gen_random_uuid(),
  full_name               text not null check (btrim(full_name) <> ''),
  phone                   text not null check (btrim(phone) <> ''),
  email                   text not null check (email = lower(email)),
  emergency_name          text not null check (btrim(emergency_name) <> ''),
  emergency_phone         text not null check (btrim(emergency_phone) <> ''),
  emergency_relationship  text,
  user_id                 uuid,              -- optional login account (access service)
  created_by              uuid not null,     -- staff user who registered the tenant
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (created_by, email)
);
create index tenants_full_name_lower_idx on tenancy.tenants (lower(full_name));

create table tenancy.leases (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references tenancy.tenants (id),
  unit_id               uuid not null,       -- unit owned by the access/property service
  property_id           uuid not null,
  start_date            timestamptz not null,
  end_date              timestamptz not null,
  monthly_rent          numeric(12,2) not null check (monthly_rent > 0),
  due_day               smallint not null check (due_day between 1 and 28),
  deposit               numeric(12,2) not null default 0 check (deposit >= 0),
  status                text not null default 'Active' check (status in ('Active', 'Terminated', 'Expired')),
  document_url          text,
  document_key          text,
  document_uploaded_at  timestamptz,
  created_by            uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (end_date > start_date)
);
-- Only ONE active lease per unit: duplicate prevention enforced by the database itself.
create unique index leases_one_active_per_unit on tenancy.leases (unit_id) where status = 'Active';
create index leases_tenant_status_idx on tenancy.leases (tenant_id, status);
create index leases_end_status_idx on tenancy.leases (end_date, status);
create index leases_property_idx on tenancy.leases (property_id);

create table tenancy.lease_history (
  id                bigint generated always as identity primary key,
  lease_id          uuid not null references tenancy.leases (id) on delete cascade,
  action            text not null check (action in ('created', 'renewed', 'terminated')),
  reason            text,
  previous_end_date timestamptz,
  new_end_date      timestamptz,
  by_user           uuid,
  at                timestamptz not null default now()
);
create index lease_history_lease_idx on tenancy.lease_history (lease_id, at, id);

create table tenancy.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  type        text not null check (type in ('rent_due', 'rent_overdue', 'lease_expiry', 'maintenance', 'general')),
  message     text not null,
  read        boolean not null default false,
  dedupe_key  text,                          -- stops the daily job sending the same reminder twice
  meta        jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index notifications_dedupe_idx on tenancy.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index notifications_user_created_idx on tenancy.notifications (user_id, created_at desc);
