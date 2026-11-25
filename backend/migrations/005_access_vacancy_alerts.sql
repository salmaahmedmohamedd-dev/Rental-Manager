-- Access & Property service (owner: Miriam): vacancy alerts.
-- One row per unit per vacancy period, so the daily check never alerts twice for the same vacancy.
-- (A unit that becomes Occupied and then Vacant again gets a new vacant_since -> a new period.)
create table if not exists access.vacancy_alerts (
  unit_id       uuid not null references access.units (id) on delete cascade,
  vacant_since  timestamptz not null,
  days_vacant   integer not null,
  alerted_at    timestamptz not null default now(),
  primary key (unit_id, vacant_since)
);

create index if not exists rent_suggestions_unit_idx on access.rent_suggestions (unit_id, created_at desc);
