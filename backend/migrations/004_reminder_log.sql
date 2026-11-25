create table if not exists tenancy.reminder_log (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null references tenancy.leases(id) on delete cascade,
  kind text not null,
  channel text not null,
  sent_for date not null,
  status text not null default 'queued',
  created_at timestamptz not null default now(),
  unique (lease_id, kind, channel, sent_for)
);
