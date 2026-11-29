-- Plyde Autopilot (additive). Run in Supabase project ylivmfbngtrcfmrbjtuo.

create table if not exists autopilot_settings (
  owner_email text primary key,
  enabled boolean not null default false,
  killed boolean not null default false,
  paused_reason text,
  rt_enc text,
  daily_cap int not null default 20 check (daily_cap between 1 and 100),
  reviewed_count int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists autopilot_queue (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null,
  prospect_id uuid,
  to_email text not null,
  subject text not null,
  body text not null,
  status text not null default 'review'
    check (status in ('review','approved','sent','failed','skipped')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists autopilot_queue_pick
  on autopilot_queue (owner_email, status, created_at);

create table if not exists suppression (
  email text primary key,
  reason text,
  created_at timestamptz not null default now()
);

alter table autopilot_settings enable row level security;
alter table autopilot_queue enable row level security;
alter table suppression enable row level security;
revoke all on autopilot_settings, autopilot_queue, suppression from anon, authenticated;

notify pgrst, 'reload schema';
