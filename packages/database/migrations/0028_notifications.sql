-- In-app notifications (#38 scope 38a; owner questions 1-6 on their
-- recommended defaults). Three tables: notification_preferences holds the
-- three opt-in switches (no row means every switch is off, PRD F27);
-- notification_consent_events is the append-only log of every switch change
-- with its policy version; notifications holds the notices, built by the API
-- when the learner reads them (no scheduler), with one row per
-- (user_id, kind, dedup_key) so a notice is never made twice. Learners read
-- their own rows of the three tables and write none of them: a switch change
-- goes through notifications_private.set_preferences, which writes the row,
-- the consent event with the server's policy version, the withdrawal on
-- opt-out and the no-backfill baseline on opt-in in one call, so the consent
-- log cannot be skipped or forged through PostgREST (owner-changeable
-- decision, #38 round 2). Every write goes through notifications_private, a
-- schema of security-definer functions that only elzero_api may use (the
-- streak_private pattern of 0020). Deleting the learner cascades to all
-- three tables.
--
-- Down-path (explicit; nothing else depends on these objects, and dropping
-- them loses only the notices, the switches and the consent log):
--   drop schema notifications_private cascade;
--   drop table public.notifications;
--   drop table public.notification_consent_events;
--   drop table public.notification_preferences;
--   drop function public.notification_consent_events_guard();
-- and delete the 0028_notifications row from drizzle.__drizzle_migrations.
create table public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reminders boolean not null default false,
  milestones boolean not null default false,
  weekly_summary boolean not null default false,
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
create table public.notification_consent_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('reminders', 'milestones', 'weekly_summary')),
  granted boolean not null,
  policy_version integer not null check (policy_version > 0),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create index notification_consent_events_user
  on public.notification_consent_events (user_id, created_at);
--> statement-breakpoint
-- The payload is a small object of allow-listed keys: integer counts and the
-- milestone threshold, and one badge id in the badge-id shape (a lower-case
-- word, optionally ':' and a stage key, as 0002 checks stage keys). No other
-- key or value (note text, answers, URLs, emails, ids) can be stored. ord
-- orders the notices made in one evaluation (0 first, the highest priority),
-- so they list in a stable order under one created_at.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('reminder.daily_goal', 'milestone.full_track',
    'milestone.badge', 'weekly_summary')),
  dedup_key text not null check (length(dedup_key) between 1 and 200),
  payload jsonb not null default '{}'::jsonb check (
    jsonb_typeof(payload) = 'object'
    and (payload - array['threshold', 'badge', 'completedItems', 'timerMinutes',
      'selfReport', 'githubUrl', 'streakCurrent', 'streakLongest']) = '{}'::jsonb
    and (not payload ? 'badge' or (jsonb_typeof(payload -> 'badge') = 'string'
      and length(payload ->> 'badge') between 1 and 200
      and (payload ->> 'badge') ~ '^[a-z0-9_]{1,64}(:[a-z0-9]+([._-][a-z0-9]+)*)?$'))
    and (not payload ? 'threshold' or (jsonb_typeof(payload -> 'threshold') = 'number'
      and (payload ->> 'threshold') ~ '^[0-9]{1,3}$'))
    and (not payload ? 'completedItems' or (jsonb_typeof(payload -> 'completedItems') = 'number'
      and (payload ->> 'completedItems') ~ '^[0-9]{1,7}$'))
    and (not payload ? 'timerMinutes' or (jsonb_typeof(payload -> 'timerMinutes') = 'number'
      and (payload ->> 'timerMinutes') ~ '^[0-9]{1,7}$'))
    and (not payload ? 'selfReport' or (jsonb_typeof(payload -> 'selfReport') = 'number'
      and (payload ->> 'selfReport') ~ '^[0-9]{1,7}$'))
    and (not payload ? 'githubUrl' or (jsonb_typeof(payload -> 'githubUrl') = 'number'
      and (payload ->> 'githubUrl') ~ '^[0-9]{1,7}$'))
    and (not payload ? 'streakCurrent' or (jsonb_typeof(payload -> 'streakCurrent') = 'number'
      and (payload ->> 'streakCurrent') ~ '^[0-9]{1,7}$'))
    and (not payload ? 'streakLongest' or (jsonb_typeof(payload -> 'streakLongest') = 'number'
      and (payload ->> 'streakLongest') ~ '^[0-9]{1,7}$'))
  ),
  status text not null check (status in ('visible', 'read', 'withdrawn', 'suppressed')),
  created_at timestamptz not null default now(),
  ord smallint not null default 0 check (ord between 0 and 1000),
  read_at timestamptz,
  unique (user_id, kind, dedup_key)
);
--> statement-breakpoint
create index notifications_user_created
  on public.notifications (user_id, created_at desc, ord, id desc);
--> statement-breakpoint
-- Consent events are append-only for every role: the server clock stamps
-- each one (a learner cannot backdate an event), and UPDATE, DELETE and
-- TRUNCATE are rejected. Only the cascade from deleting the learner removes
-- rows, inside the foreign key's own trigger (depth > 1).
create function public.notification_consent_events_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := pg_catalog.now();
    return new;
  end if;
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'notification consent events are append-only' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger notification_consent_events_guard
  before insert or update or delete on public.notification_consent_events
  for each row execute function public.notification_consent_events_guard();
--> statement-breakpoint
create trigger notification_consent_events_truncate_guard
  before truncate on public.notification_consent_events
  for each statement execute function public.notification_consent_events_guard();
--> statement-breakpoint
revoke execute on function public.notification_consent_events_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.notification_preferences enable row level security;
--> statement-breakpoint
alter table public.notification_preferences force row level security;
--> statement-breakpoint
alter table public.notification_consent_events enable row level security;
--> statement-breakpoint
alter table public.notification_consent_events force row level security;
--> statement-breakpoint
alter table public.notifications enable row level security;
--> statement-breakpoint
alter table public.notifications force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants and any default privileges, including for
-- the role that bypasses RLS.
revoke all on public.notification_preferences, public.notification_consent_events,
  public.notifications from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- Learners only read their own rows; every write goes through
-- notifications_private below.
grant select on public.notification_preferences, public.notification_consent_events,
  public.notifications to authenticated;
--> statement-breakpoint
create policy notification_preferences_select_own on public.notification_preferences
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy notification_consent_events_select_own on public.notification_consent_events
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy notifications_select_own on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS. The consent
-- guard still rejects UPDATE and DELETE for the owner.
create policy notification_preferences_owner on public.notification_preferences
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy notification_consent_events_owner on public.notification_consent_events
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy notifications_owner on public.notifications
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema notifications_private;
--> statement-breakpoint
revoke all on schema notifications_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Stores one notice (status 'visible') or one baseline row ('suppressed') and
-- returns its id, or null when the (kind, key) already exists, so a notice is
-- never made twice. After a visible insert, the rows that are not suppressed
-- are cut to the newest keep_rows: the older ones are deleted, except a
-- milestone the learner still holds (named in held as 'kind key'), which
-- becomes suppressed instead, so its key stays and it is never announced a
-- second time.
create function notifications_private.insert_notice(actor uuid, notice_kind text,
  key text, body jsonb, notice_status text, at timestamptz, place integer,
  keep_rows integer, held text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  created uuid;
  extra uuid[];
begin
  if actor is null or at is null or notice_status is null
    or notice_status not in ('visible', 'suppressed')
    or place is null or place not between 0 and 1000
    or keep_rows is null or keep_rows not between 1 and 1000 then
    raise exception 'invalid notification';
  end if;
  insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at, ord)
    values (actor, notice_kind, key, coalesce(body, '{}'::jsonb), notice_status, at, place)
    on conflict (user_id, kind, dedup_key) do nothing
    returning id into created;
  if created is null or notice_status <> 'visible' then
    return created;
  end if;
  select pg_catalog.array_agg(o.id) into extra
    from (select n.id from public.notifications n
      where n.user_id = actor and n.status <> 'suppressed'
      order by n.created_at desc, n.ord, n.id desc offset keep_rows) o;
  if extra is not null then
    update public.notifications n set status = 'suppressed'
      where n.id = any(extra) and n.kind like 'milestone.%'
        and (n.kind || ' ' || n.dedup_key) = any(coalesce(held, '{}'::text[]));
    delete from public.notifications n
      where n.id = any(extra) and n.status <> 'suppressed';
  end if;
  return created;
end
$$;
--> statement-breakpoint
-- Marks one visible notice of the actor read. True for the actor's own notice
-- that is visible or already read (read_at is kept), false for anything else.
create function notifications_private.mark_read(actor uuid, notice uuid, at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or notice is null or at is null then
    return false;
  end if;
  update public.notifications n set status = 'read', read_at = at
    where n.id = notice and n.user_id = actor and n.status = 'visible';
  if found then
    return true;
  end if;
  return exists (select 1 from public.notifications n
    where n.id = notice and n.user_id = actor and n.status = 'read');
end
$$;
--> statement-breakpoint
-- Marks every visible notice of the actor read; returns how many changed.
create function notifications_private.mark_all_read(actor uuid, at timestamptz)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
begin
  if actor is null or at is null then
    return 0;
  end if;
  update public.notifications n set status = 'read', read_at = at
    where n.user_id = actor and n.status = 'visible';
  get diagnostics changed = row_count;
  return changed;
end
$$;
--> statement-breakpoint
-- The one way to change the switches. Under the learner's advisory lock it
-- reads the current row (no row means every switch is off), applies each
-- given switch (null keeps it), and when anything changes, in one call:
-- writes the row, appends one consent event per changed switch with the
-- server's policy version, withdraws the actor's unread notices of every
-- kind switched off (they are never shown again), and stores the baseline
-- rows of every kind switched on as suppressed, so nothing reached or
-- missed while off is backfilled. baseline is a jsonb array of
-- {kind, key, payload}; entries of kinds not switched on are ignored.
-- Returns how many switches changed.
create function notifications_private.set_preferences(actor uuid, want_reminders boolean,
  want_milestones boolean, want_weekly_summary boolean, policy integer, at timestamptz,
  baseline jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  old_reminders boolean := false;
  old_milestones boolean := false;
  old_weekly boolean := false;
  new_reminders boolean;
  new_milestones boolean;
  new_weekly boolean;
  turned_on text[] := '{}';
  turned_off text[] := '{}';
  changed integer := 0;
begin
  if actor is null or at is null or policy is null or policy < 1
    or (baseline is not null and pg_catalog.jsonb_typeof(baseline) <> 'array') then
    raise exception 'invalid notification preferences';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('notifications:' || actor::text, 0));
  select p.reminders, p.milestones, p.weekly_summary
    into old_reminders, old_milestones, old_weekly
    from public.notification_preferences p where p.user_id = actor;
  new_reminders := coalesce(want_reminders, old_reminders, false);
  new_milestones := coalesce(want_milestones, old_milestones, false);
  new_weekly := coalesce(want_weekly_summary, old_weekly, false);
  old_reminders := coalesce(old_reminders, false);
  old_milestones := coalesce(old_milestones, false);
  old_weekly := coalesce(old_weekly, false);
  if new_reminders = old_reminders and new_milestones = old_milestones
    and new_weekly = old_weekly then
    return 0;
  end if;
  insert into public.notification_preferences
      (user_id, reminders, milestones, weekly_summary, updated_at)
    values (actor, new_reminders, new_milestones, new_weekly, at)
    on conflict (user_id) do update set
      reminders = excluded.reminders,
      milestones = excluded.milestones,
      weekly_summary = excluded.weekly_summary,
      updated_at = excluded.updated_at;
  if new_milestones <> old_milestones then
    insert into public.notification_consent_events (user_id, kind, granted, policy_version)
      values (actor, 'milestones', new_milestones, policy);
    changed := changed + 1;
    if new_milestones then
      turned_on := turned_on || array['milestone.full_track', 'milestone.badge'];
    else
      turned_off := turned_off || array['milestone.full_track', 'milestone.badge'];
    end if;
  end if;
  if new_reminders <> old_reminders then
    insert into public.notification_consent_events (user_id, kind, granted, policy_version)
      values (actor, 'reminders', new_reminders, policy);
    changed := changed + 1;
    if new_reminders then
      turned_on := turned_on || array['reminder.daily_goal'];
    else
      turned_off := turned_off || array['reminder.daily_goal'];
    end if;
  end if;
  if new_weekly <> old_weekly then
    insert into public.notification_consent_events (user_id, kind, granted, policy_version)
      values (actor, 'weekly_summary', new_weekly, policy);
    changed := changed + 1;
    if new_weekly then
      turned_on := turned_on || array['weekly_summary'];
    else
      turned_off := turned_off || array['weekly_summary'];
    end if;
  end if;
  update public.notifications n set status = 'withdrawn'
    where n.user_id = actor and n.status = 'visible' and n.kind = any(turned_off);
  if baseline is not null then
    insert into public.notifications (user_id, kind, dedup_key, payload, status, created_at)
      select actor, e.item ->> 'kind', e.item ->> 'key',
          coalesce(e.item -> 'payload', '{}'::jsonb), 'suppressed', at
        from pg_catalog.jsonb_array_elements(baseline) as e(item)
       where (e.item ->> 'kind') = any(turned_on)
      on conflict (user_id, kind, dedup_key) do nothing;
  end if;
  return changed;
end
$$;
--> statement-breakpoint
revoke all on all functions in schema notifications_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema notifications_private to elzero_api;
--> statement-breakpoint
grant execute on function
  notifications_private.insert_notice(uuid, text, text, jsonb, text, timestamptz, integer,
    integer, text[]),
  notifications_private.mark_read(uuid, uuid, timestamptz),
  notifications_private.mark_all_read(uuid, timestamptz),
  notifications_private.set_preferences(uuid, boolean, boolean, boolean, integer,
    timestamptz, jsonb) to elzero_api;
