-- Focus timer sessions. Study time is an estimate, never evidence and never
-- XP. A learner can read only their own rows. Only the API role writes them,
-- through the functions below, with every time taken from the server clock,
-- so the Data API cannot forge study time. Nobody deletes rows and anon gets
-- no access. The timer rules live in studyTimerConfig (@elzero/shared); the
-- 14400 cap below mirrors its maxSessionSeconds as a second guard.
create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 128),
  state text not null default 'running' check (state in ('running', 'paused', 'ended')),
  started_at timestamptz not null default now(),
  ended_at timestamptz null,
  -- Counted seconds of the closed running stretches.
  accumulated_seconds integer not null default 0 check (accumulated_seconds between 0 and 14400),
  -- Start of the current running stretch; set only while running.
  last_resumed_at timestamptz null,
  -- When the page was reported hidden during the current running stretch.
  hidden_at timestamptz null,
  -- Closed running stretches as [[startIso, endIso], ...], for daily totals.
  segments jsonb not null default '[]'::jsonb check (case
    when jsonb_typeof(segments) = 'array' then jsonb_array_length(segments) <= 1000
    else false end),
  config_version integer not null default 1 check (config_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  check ((state = 'ended') = (ended_at is not null)),
  check ((state = 'running') = (last_resumed_at is not null)),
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
grant select on public.study_sessions to authenticated;
--> statement-breakpoint
create policy study_sessions_select_own on public.study_sessions
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the write functions work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy study_sessions_owner on public.study_sessions
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema study_sessions_private;
--> statement-breakpoint
revoke all on schema study_sessions_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Starts a running session for the actor at the API's server time. The same
-- key returns the stored session ('replayed'); another running or paused
-- session is a 'conflict' and nothing is written.
create function study_sessions_private.start_session(actor uuid, idem_key text,
  at_time timestamptz, config integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.study_sessions%rowtype;
begin
  if actor is null or idem_key is null or char_length(idem_key) not between 1 and 128
    or at_time is null or config is null or config < 1 then
    raise exception 'invalid study session request';
  end if;
  insert into public.study_sessions (user_id, idempotency_key, state, started_at,
    last_resumed_at, config_version)
    values (actor, idem_key, 'running', at_time, at_time, config)
    on conflict do nothing returning * into saved;
  if found then
    return jsonb_build_object('outcome', 'created', 'session', to_jsonb(saved));
  end if;
  select * into saved from public.study_sessions s
    where s.user_id = actor and s.idempotency_key = idem_key;
  if found then
    return jsonb_build_object('outcome', 'replayed', 'session', to_jsonb(saved));
  end if;
  select * into saved from public.study_sessions s
    where s.user_id = actor and s.state <> 'ended';
  if found then
    return jsonb_build_object('outcome', 'conflict', 'session', to_jsonb(saved));
  end if;
  raise exception 'study session was not started';
end
$$;
--> statement-breakpoint
-- Locks and returns the actor's session until commit, or null when the id is
-- unknown or belongs to someone else.
create function study_sessions_private.lock_session(actor uuid, session_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_row jsonb;
begin
  if actor is null or session_id is null then
    raise exception 'invalid study session request';
  end if;
  select to_jsonb(s) into found_row from public.study_sessions s
    where s.id = session_id and s.user_id = actor for update;
  return found_row;
end
$$;
--> statement-breakpoint
-- Saves the state the API computed from server times for the actor's session.
-- An ended session never changes again.
create function study_sessions_private.save_session(actor uuid, session_id uuid,
  new_state text, accumulated integer, resumed_at timestamptz,
  hidden timestamptz, ended timestamptz, segs jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.study_sessions%rowtype;
begin
  if actor is null or session_id is null then
    raise exception 'invalid study session request';
  end if;
  update public.study_sessions s set state = new_state,
    accumulated_seconds = accumulated, last_resumed_at = resumed_at,
    hidden_at = hidden, ended_at = ended, segments = segs, updated_at = now()
    where s.id = session_id and s.user_id = actor and s.state <> 'ended'
    returning * into saved;
  if not found then raise exception 'study session was not saved'; end if;
  return to_jsonb(saved);
end
$$;
--> statement-breakpoint
revoke all on all functions in schema study_sessions_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema study_sessions_private to elzero_api;
--> statement-breakpoint
grant execute on function study_sessions_private.start_session(uuid, text, timestamptz, integer),
  study_sessions_private.lock_session(uuid, uuid),
  study_sessions_private.save_session(uuid, uuid, text, integer, timestamptz, timestamptz, timestamptz, jsonb)
  to elzero_api;
