-- Pamela's Diary: one "household" (Pamela + David) shares one diary.
-- Every table has row level security on and no policies, so the public
-- API can't read anything. Only the `diary` edge function (service role)
-- reads and writes, after checking the family code.

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Our diary',
  code_hash text not null unique,
  tags jsonb not null default '[]'::jsonb,
  tags_updated_at timestamptz not null default now(),
  settings jsonb not null default '{}'::jsonb,
  settings_updated_at timestamptz not null default now(),
  calendars jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.entries (
  id uuid primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null,
  deleted boolean not null default false,
  server_updated_at timestamptz not null default clock_timestamp()
);
create index if not exists entries_household_changed on public.entries (household_id, server_updated_at);

create table if not exists public.photo_reads (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  created_at timestamptz not null default now(),
  ok boolean not null default false
);
create index if not exists photo_reads_household_time on public.photo_reads (household_id, created_at);

alter table public.households enable row level security;
alter table public.entries enable row level security;
alter table public.photo_reads enable row level security;

revoke all on public.households, public.entries, public.photo_reads from anon, authenticated;
