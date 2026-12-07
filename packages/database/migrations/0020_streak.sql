-- Daily streak (B030). A trusted server path records a server-verified event
-- (task, assessment or lesson) through record_activity, which attributes it
-- to one local day of the learner with the 12h grace rule (owner approved,
-- 2026-11-24) and stores the day, the event time zone and the rule version.
-- Rows are insert-only; streak totals are derived by summary, never stored,
-- so a break deletes or reduces nothing. Learners only read their own rows.
create table public.streak_days (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  attributed_date date not null,
  source_kind text not null check (source_kind in ('task', 'assessment', 'lesson')),
  source_ref text not null check (length(source_ref) between 1 and 200),
  event_at timestamptz not null,
  event_timezone text not null check (length(event_timezone) between 1 and 64),
  rule_version integer not null check (rule_version > 0),
  grace boolean not null,
  created_at timestamptz not null default now(),
  unique (user_id, attributed_date),
  -- One event never counts for two days.
  unique (user_id, source_kind, source_ref)
);
--> statement-breakpoint
-- Rows never change, for every role. A direct DELETE is rejected too; only
-- the cascade from deleting the learner removes rows, which runs inside the
-- foreign key's own trigger (depth > 1).
create function public.streak_days_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'streak days are insert-only' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger streak_days_guard
  before update or delete on public.streak_days
  for each row execute function public.streak_days_guard();
--> statement-breakpoint
create trigger streak_days_truncate_guard
  before truncate on public.streak_days
  for each statement execute function public.streak_days_guard();
--> statement-breakpoint
revoke execute on function public.streak_days_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.streak_days enable row level security;
--> statement-breakpoint
alter table public.streak_days force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.streak_days from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select on public.streak_days to authenticated;
--> statement-breakpoint
create policy streak_days_select_own on public.streak_days
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy streak_days_owner on public.streak_days
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema streak_private;
--> statement-breakpoint
revoke all on schema streak_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Attributes one event and returns 'attributed', 'grace' or 'duplicate'.
-- Same rule as attributeActivity in @elzero/shared: the local date comes from
-- the tz database (so DST days need no hour arithmetic); before grace_hours
-- local time the event goes to the previous day if that day has no row. Only
-- the earliest morning event gets grace: when the previous day's row is the
-- grace of an earlier event this same local morning, later morning events add
-- nothing, so one morning never credits two days. An
-- unknown zone (or a POSIX offset form, which Postgres would accept) is UTC.
-- An advisory lock per learner serializes parallel events, and a known
-- (kind, ref) is never attributed again, so a retry cannot move or double it.
create function streak_private.record_activity(actor uuid, kind text, ref text,
  occurred timestamptz, tz text, version integer, grace_hours integer)
returns text language plpgsql security definer set search_path = '' as $$
declare
  zone text := 'UTC';
  local_at timestamp;
  day date;
  graced boolean := false;
begin
  if actor is null or occurred is null or ref is null or length(ref) not between 1 and 200
    or kind is null or kind not in ('task', 'assessment', 'lesson')
    or version is null or version <= 0
    or grace_hours is null or grace_hours not between 0 and 23 then
    raise exception 'invalid streak activity';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'streak_private.record_activity:' || actor::text, 0));
  if exists (select 1 from public.streak_days s
      where s.user_id = actor and s.source_kind = kind and s.source_ref = ref) then
    return 'duplicate';
  end if;
  if tz ~ '^[A-Za-z]' and exists (select 1 from pg_catalog.pg_timezone_names n where n.name = tz) then
    zone := tz;
  end if;
  local_at := occurred at time zone zone;
  day := local_at::date;
  if local_at::time < pg_catalog.make_time(grace_hours, 0, 0)
    and exists (select 1 from public.streak_days s
      where s.user_id = actor and s.attributed_date = day - 1 and s.grace
        and (s.event_at at time zone s.event_timezone)::date = day) then
    return 'grace';
  end if;
  if local_at::time < pg_catalog.make_time(grace_hours, 0, 0)
    and not exists (select 1 from public.streak_days s
      where s.user_id = actor and s.attributed_date = day - 1) then
    day := day - 1;
    graced := true;
  end if;
  -- A day that already has a row keeps it; this event adds nothing.
  insert into public.streak_days (user_id, attributed_date, source_kind, source_ref,
    event_at, event_timezone, rule_version, grace)
    values (actor, day, kind, ref, occurred, zone, version, graced)
    on conflict do nothing;
  return case when graced then 'grace' else 'attributed' end;
end
$$;
--> statement-breakpoint
-- One row: the current run (ending today or yesterday, else 0), the longest
-- run and the last attributed day. Days after today (another zone) still
-- count as the current run.
create function streak_private.summary(actor uuid, today date)
returns table (current integer, longest integer, last_date date)
language sql stable security definer set search_path = '' as $$
  with runs as (
    select count(*)::integer as length, max(g.attributed_date) as last_day
    from (select s.attributed_date,
        s.attributed_date - (row_number() over (order by s.attributed_date))::integer as island
      from public.streak_days s where s.user_id = actor) g
    group by g.island
  )
  select coalesce((select r.length from runs r
      where r.last_day >= today - 1 order by r.last_day desc limit 1), 0),
    coalesce((select max(r.length) from runs r), 0),
    (select max(r.last_day) from runs r)
$$;
--> statement-breakpoint
revoke all on all functions in schema streak_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema streak_private to elzero_api;
--> statement-breakpoint
grant execute on function streak_private.record_activity(uuid, text, text, timestamptz, text, integer, integer),
  streak_private.summary(uuid, date) to elzero_api;
