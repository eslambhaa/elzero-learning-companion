-- Focus timer sessions. Study time is an estimate, never evidence and never
-- XP. Each authenticated user can read, create and update only their own
-- rows; nobody deletes through the API role and anon gets no access. The API
-- sets every time from the server clock; the timer rules live in
-- studyTimerConfig (@elzero/shared).
create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 128),
  state text not null default 'running' check (state in ('running', 'paused', 'ended')),
  started_at timestamptz not null default now(),
  ended_at timestamptz null,
  -- Counted seconds of the closed running stretches.
  accumulated_seconds integer not null default 0 check (accumulated_seconds >= 0),
  -- Start of the current running stretch; set only while running.
  last_resumed_at timestamptz null,
  -- When the page was reported hidden during the current running stretch.
  hidden_at timestamptz null,
  -- Closed running stretches as [[startIso, endIso], ...], for daily totals.
  segments jsonb not null default '[]'::jsonb check (jsonb_typeof(segments) = 'array'),
  config_version integer not null default 1 check (config_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  check ((state = 'ended') = (ended_at is not null)),
  unique (user_id, idempotency_key)
);
--> statement-breakpoint
-- At most one running or paused session per learner, so time cannot be
-- started twice.
create unique index study_sessions_one_active
  on public.study_sessions (user_id) where state <> 'ended';
--> statement-breakpoint
create index study_sessions_user_started
  on public.study_sessions (user_id, started_at);
--> statement-breakpoint
alter table public.study_sessions enable row level security;
--> statement-breakpoint
alter table public.study_sessions force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.study_sessions
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select, insert, update on public.study_sessions to authenticated;
--> statement-breakpoint
create policy study_sessions_select_own on public.study_sessions
  for select to authenticated
  using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy study_sessions_insert_own on public.study_sessions
  for insert to authenticated
  with check (user_id = (select auth.uid()));
--> statement-breakpoint
create policy study_sessions_update_own on public.study_sessions
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
