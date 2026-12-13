-- Product analytics (#39 scope 39a; owner questions 1-8 on their
-- recommended defaults, 2026-12-13). Activation, retention and stage dropout
-- are computed on read from records the app already keeps for its own
-- working (profiles, user_preferences, lesson_progress,
-- assignment_submissions, placement_attempts, study_sessions,
-- stage_progress), as listed in analyticsEventSchema
-- (packages/shared/src/analytics.ts). Nothing new is collected or stored:
-- this migration adds one schema of functions and no relation, and changes
-- no existing object, policy or grant.
--
-- analytics_private is a schema of security-definer functions that read
-- every learner's rows across RLS by design and return aggregates only:
-- counts and rates, never a user id, item id or time finer than a cohort's
-- week start. Each public function (activation, retention, stage_funnel)
-- first decides the admin again (admin_private.check_admin, admin_forbidden
-- for anyone else), then checks its arguments (analytics_invalid). The
-- minimum cell size is enforced here: a min_cell below 5 is refused, a count
-- from 1 to min_cell - 1 comes back as null with suppressed true, a group
-- (cohort or stage) smaller than min_cell has every cell suppressed, and a
-- rate is null when its numerator or denominator is below min_cell. Zero is
-- shown as 0. Secondary suppression keeps a hidden cell from being worked
-- out from shown ones: the activation total only adds up cohort cells that
-- are shown, and a stage with any of finished, inProgress or dropped
-- suppressed has all three suppressed. Staff (any row in admin_private.role_grants,
-- content_admin.grants or manual_review_private.reviewers) are left out of
-- every count. Only elzero_api uses the schema and executes the three public
-- functions; the helpers are executable by no client role.
--
-- Down-path (explicit; nothing depends on these objects and no learner data
-- is lost, because the schema holds no relation):
--   drop schema analytics_private cascade;
-- and delete the 0029_analytics row from drizzle.__drizzle_migrations.
create schema analytics_private;
--> statement-breakpoint
revoke all on schema analytics_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Every user holding a staff role of any kind: admin and moderator (0025),
-- editor and publisher (0007), reviewer (0017). Presence of a row only.
create function analytics_private.staff()
returns table (user_id uuid)
language sql stable security definer set search_path = '' as $$
  select g.user_id from admin_private.role_grants g
  union
  select c.user_id from content_admin.grants c
  union
  select r.user_id from manual_review_private.reviewers r
$$;
--> statement-breakpoint
-- Learners: every profile except staff, with its account_created time.
create function analytics_private.learners()
returns table (user_id uuid, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.created_at from public.profiles p
   where p.user_id not in (select s.user_id from analytics_private.staff() s)
$$;
--> statement-breakpoint
-- Every activity event of the catalog from since up to as_of, one row per
-- event, for every user (staff are removed by the callers through
-- learners()). since lets activation and retention skip history before
-- their first cohort; stage_funnel passes '-infinity'.
-- learning is true for lesson_completed and assignment_submitted, which
-- carry their content version and stage; the other events carry neither.
create function analytics_private.activity(since timestamptz, as_of timestamptz)
returns table (user_id uuid, happened_at timestamptz, learning boolean,
  version_id uuid, stage_id uuid, item_id uuid)
language sql stable security definer set search_path = '' as $$
  select l.user_id, l.completed_at, true, l.content_version_id,
      l.stage_version_id, l.content_item_id
    from public.lesson_progress l
   where l.completed_at >= since and l.completed_at <= as_of
  union all
  select s.user_id, s.created_at, true, s.content_version_id,
      s.stage_version_id, s.content_item_id
    from public.assignment_submissions s
   where s.created_at >= since and s.created_at <= as_of
  union all
  select a.user_id, a.created_at, false, null, null, null
    from public.placement_attempts a
   where a.created_at >= since and a.created_at <= as_of
  union all
  select a.user_id, a.submitted_at, false, null, null, null
    from public.placement_attempts a
   where a.submitted_at >= since and a.submitted_at <= as_of
  union all
  select t.user_id, t.started_at, false, null, null, null
    from public.study_sessions t
   where t.started_at >= since and t.started_at <= as_of
$$;
--> statement-breakpoint
-- The shared argument checks: a server time no more than 5 minutes ahead,
-- the weeks or inactive days within [low, high], and the minimum cell size
-- never below 5.
create function analytics_private.check_args(
  as_of timestamptz, amount integer, low integer, high integer, min_cell integer)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if as_of is null or as_of > now() + interval '5 minutes'
    or amount is null or amount < low or amount > high
    or min_cell is null or min_cell < 5 then
    raise exception 'analytics_invalid';
  end if;
end
$$;
--> statement-breakpoint
-- One count cell. A group of 0 shows 0 everywhere. Otherwise a group smaller
-- than min_cell suppresses every cell, zero included, and in a larger group
-- a count from 1 to min_cell - 1 is suppressed.
create function analytics_private.cell(n bigint, group_size bigint, min_cell integer)
returns jsonb language sql immutable security definer set search_path = '' as $$
  select case
    when group_size = 0 then jsonb_build_object('value', 0, 'suppressed', false)
    when group_size < min_cell then jsonb_build_object('value', null, 'suppressed', true)
    when n = 0 then jsonb_build_object('value', 0, 'suppressed', false)
    when n < min_cell then jsonb_build_object('value', null, 'suppressed', true)
    else jsonb_build_object('value', n, 'suppressed', false)
  end
$$;
--> statement-breakpoint
-- A rate, rounded to 4 places, or null when the numerator or the
-- denominator is below min_cell (so a rate of 0 is null too).
create function analytics_private.rate(n bigint, total bigint, min_cell integer)
returns double precision language sql immutable security definer set search_path = '' as $$
  select case
    when n < min_cell or total < min_cell then null
    else round(n::numeric / total, 4)::double precision
  end
$$;
--> statement-breakpoint
-- A total built only from cells that are shown (each 0 or at least
-- min_cell), so it never holds more than the shown cells already tell.
-- A total of 0 with a hidden cell behind it is suppressed, not 0.
create function analytics_private.shown_total(total bigint, hidden boolean)
returns jsonb language sql immutable security definer set search_path = '' as $$
  select case
    when coalesce(total, 0) = 0 and coalesce(hidden, false)
      then jsonb_build_object('value', null, 'suppressed', true)
    else jsonb_build_object('value', coalesce(total, 0), 'suppressed', false)
  end
$$;
--> statement-breakpoint
-- Activation per weekly signup cohort (UTC ISO weeks, the last `weeks`
-- complete ones) and in total. A member is activated when their first
-- learning action is less than 168 hours after account_created. The funnel
-- is signed up, any learning action ever, activated; onboarding completed is
-- reported beside it and is not a condition (a learner may skip
-- onboarding), so signed up >= any learning action >= activated and signed
-- up >= onboarding completed. A cohort with a member whose 168 hours have
-- not passed reports activated and its rate as null (pending).
-- The total is built only from cohort cells that are shown (not suppressed,
-- not pending), so subtracting the visible cohorts from it, or comparing two
-- totals for different `weeks`, gives nothing that is hidden. Its activated
-- and activationRate use only cohorts whose 168 hours have passed for every
-- member (activated null while every cohort is pending), and the rate's
-- denominator is the signups of the cohorts whose activated is shown.
create function analytics_private.activation(
  actor uuid, as_of timestamptz, weeks integer, min_cell integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  this_week timestamp;
  since timestamptz;
begin
  perform admin_private.check_admin(actor);
  perform analytics_private.check_args(as_of, weeks, 1, 26, min_cell);
  this_week := date_trunc('week', as_of at time zone 'UTC');
  since := (this_week - weeks * interval '7 days') at time zone 'UTC';
  return (
    with members as (
      select l.user_id, l.created_at,
          date_trunc('week', l.created_at at time zone 'UTC') as week_start
        from analytics_private.learners() l
       where (l.created_at at time zone 'UTC') >= this_week - weeks * interval '7 days'
         and (l.created_at at time zone 'UTC') < this_week
    ),
    firsts as (
      select a.user_id, min(a.happened_at) as first_at
        from analytics_private.activity(since, as_of) a
       where a.learning and a.user_id in (select m.user_id from members m)
       group by a.user_id
    ),
    flags as (
      select m.week_start, m.created_at,
          exists (select 1 from public.user_preferences u
            where u.user_id = m.user_id
              and u.onboarding_completed_at is not null
              and u.onboarding_completed_at <= as_of) as onboarded,
          f.first_at is not null as acted,
          coalesce(f.first_at < m.created_at + interval '168 hours', false) as activated
        from members m left join firsts f on f.user_id = m.user_id
    ),
    cohorts as (
      select x.week_start, count(*) as signed_up,
          count(*) filter (where x.onboarded) as onboarded,
          count(*) filter (where x.acted) as acted,
          count(*) filter (where x.activated) as activated,
          max(x.created_at) + interval '168 hours' > as_of as pending
        from flags x group by x.week_start
    ),
    shown as (
      select c.week_start,
          analytics_private.cell(c.signed_up, c.signed_up, min_cell) as signed_up,
          analytics_private.cell(c.onboarded, c.signed_up, min_cell) as onboarded,
          analytics_private.cell(c.acted, c.signed_up, min_cell) as acted,
          case when c.pending then null
            else analytics_private.cell(c.activated, c.signed_up, min_cell) end as activated,
          case when c.pending then null
            else analytics_private.rate(c.activated, c.signed_up, min_cell) end as activation_rate
        from cohorts c
    ),
    totals as (
      select count(*) as cohorts,
          sum((x.signed_up ->> 'value')::bigint)::bigint as signed_up,
          bool_or((x.signed_up ->> 'suppressed')::boolean) as signed_up_hidden,
          sum((x.onboarded ->> 'value')::bigint)::bigint as onboarded,
          bool_or((x.onboarded ->> 'suppressed')::boolean) as onboarded_hidden,
          sum((x.acted ->> 'value')::bigint)::bigint as acted,
          bool_or((x.acted ->> 'suppressed')::boolean) as acted_hidden,
          count(x.activated) as ready,
          sum((x.activated ->> 'value')::bigint)::bigint as activated,
          bool_or((x.activated ->> 'suppressed')::boolean) as activated_hidden,
          coalesce(sum((x.signed_up ->> 'value')::bigint)
            filter (where (x.activated ->> 'suppressed') = 'false'), 0)::bigint as rate_base
        from shown x
    )
    select jsonb_build_object(
      'total', (select jsonb_build_object(
          'signedUp', analytics_private.shown_total(t.signed_up, t.signed_up_hidden),
          'onboardingCompleted', analytics_private.shown_total(t.onboarded, t.onboarded_hidden),
          'anyLearningAction', analytics_private.shown_total(t.acted, t.acted_hidden),
          'activated', case when t.cohorts > 0 and t.ready = 0 then null
            else analytics_private.shown_total(t.activated, t.activated_hidden) end,
          'activationRate', analytics_private.rate(
            coalesce(t.activated, 0), t.rate_base, min_cell))
        from totals t),
      'cohorts', coalesce((select jsonb_agg(jsonb_build_object(
          'weekStart', to_char(x.week_start, 'YYYY-MM-DD'),
          'signedUp', x.signed_up,
          'onboardingCompleted', x.onboarded,
          'anyLearningAction', x.acted,
          'activated', x.activated,
          'activationRate', x.activation_rate)
          order by x.week_start)
        from shown x), '[]'::jsonb))
  );
end
$$;
--> statement-breakpoint
-- Retention per weekly signup cohort (the same cohorts as activation): for
-- each offset n in 1, 2, 4 and 8, the members with at least one activity in
-- days [7n, 7n + 7) after their own account_created (counted as 168-hour
-- spans, whatever the session time zone). An offset whose window has not
-- ended for every member is null (pending).
create function analytics_private.retention(
  actor uuid, as_of timestamptz, weeks integer, min_cell integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  this_week timestamp;
  since timestamptz;
begin
  perform admin_private.check_admin(actor);
  perform analytics_private.check_args(as_of, weeks, 1, 26, min_cell);
  this_week := date_trunc('week', as_of at time zone 'UTC');
  since := (this_week - weeks * interval '7 days') at time zone 'UTC';
  return (
    with members as (
      select l.user_id, l.created_at,
          date_trunc('week', l.created_at at time zone 'UTC') as week_start
        from analytics_private.learners() l
       where (l.created_at at time zone 'UTC') >= this_week - weeks * interval '7 days'
         and (l.created_at at time zone 'UTC') < this_week
    ),
    offsets as (
      select o.n from unnest(array[1, 2, 4, 8]) as o(n)
    ),
    cohorts as (
      select m.week_start, count(*) as size, max(m.created_at) as last_signup
        from members m group by m.week_start
    ),
    hits as (
      select m.week_start, o.n, count(distinct m.user_id) as retained
        from members m
        join analytics_private.activity(since, as_of) a on a.user_id = m.user_id
        join offsets o
          on a.happened_at >= m.created_at + o.n * interval '168 hours'
         and a.happened_at < m.created_at + (o.n + 1) * interval '168 hours'
       group by m.week_start, o.n
    ),
    cells as (
      select c.week_start, c.size, o.n,
          c.last_signup + (o.n + 1) * interval '168 hours' > as_of as pending,
          coalesce(h.retained, 0) as retained
        from cohorts c cross join offsets o
        left join hits h on h.week_start = c.week_start and h.n = o.n
    )
    select jsonb_build_object('cohorts', coalesce((select jsonb_agg(jsonb_build_object(
        'weekStart', to_char(c.week_start, 'YYYY-MM-DD'),
        'size', analytics_private.cell(c.size, c.size, min_cell),
        'weeks', (select jsonb_agg(jsonb_build_object(
            'offset', x.n,
            'retained', case when x.pending then null
              else analytics_private.cell(x.retained, x.size, min_cell) end,
            'rate', case when x.pending then null
              else analytics_private.rate(x.retained, x.size, min_cell) end)
            order by x.n)
          from cells x where x.week_start = c.week_start))
        order by c.week_start)
      from cohorts c), '[]'::jsonb))
  );
end
$$;
--> statement-breakpoint
-- Stage dropout for each stage of the one published Front-End version, in
-- order. reached: learners with a learning action in the stage of that
-- version. finished: reached learners who recorded every lesson and
-- assignment of the stage (quizzes excluded) or whose stage_progress
-- outcome is completed_learning or completed_alternative. dropped: reached,
-- not finished, the stage of their latest learning action in that version,
-- and no activity of any kind in the inactive_days before as_of.
-- inProgress: the rest. excludedOtherVersion: learners whose learning
-- actions are all on another content version. No published version gives
-- version null and no stages; conflicting publications raise in
-- progress_read.version_structure().
create function analytics_private.stage_funnel(
  actor uuid, as_of timestamptz, inactive_days integer, min_cell integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  structure jsonb;
  published_version uuid;
begin
  perform admin_private.check_admin(actor);
  perform analytics_private.check_args(as_of, inactive_days, 7, 90, min_cell);
  structure := progress_read.version_structure();
  published_version := (structure ->> 'versionId')::uuid;
  return (
    with act as materialized (
      select a.user_id, a.happened_at, a.learning, a.version_id, a.stage_id, a.item_id
        from analytics_private.activity('-infinity', as_of) a
        join analytics_private.learners() l on l.user_id = a.user_id
    ),
    excluded as (
      select count(*) as n from (
        select a.user_id from act a where a.learning
         group by a.user_id
        having bool_and(a.version_id is distinct from published_version)) x
    ),
    stages as (
      select (e.value ->> 'stageId')::uuid as stage_id, e.ordinality as ord,
          (e.value ->> 'lessons')::bigint + (e.value ->> 'assignments')::bigint as required
        from jsonb_array_elements(structure -> 'stages') with ordinality as e(value, ordinality)
    ),
    learn as (
      select a.user_id, a.happened_at, a.stage_id, a.item_id, s.ord
        from act a join stages s on s.stage_id = a.stage_id
       where a.learning and a.version_id = published_version
    ),
    latest as (
      select distinct on (l.user_id) l.user_id, l.stage_id
        from learn l order by l.user_id, l.happened_at desc, l.ord desc
    ),
    recent as (
      select distinct a.user_id from act a
       where a.happened_at > as_of - inactive_days * interval '24 hours'
    ),
    reached as (
      select l.user_id, l.stage_id, count(distinct l.item_id) as done
        from learn l group by l.user_id, l.stage_id
    ),
    flags as (
      select r.stage_id,
          (r.done >= s.required or exists (select 1 from public.stage_progress p
            where p.user_id = r.user_id and p.content_version_id = published_version
              and p.stage_version_id = r.stage_id
              and p.outcome in ('completed_learning', 'completed_alternative'))) as finished,
          exists (select 1 from latest t
            where t.user_id = r.user_id and t.stage_id = r.stage_id) as latest_here,
          r.user_id in (select c.user_id from recent c) as active
        from reached r join stages s on s.stage_id = r.stage_id
    ),
    counts as (
      select s.stage_id, s.ord,
          count(f.stage_id) as reached,
          count(*) filter (where f.finished) as finished,
          count(*) filter (where not f.finished and f.latest_here and not f.active) as dropped
        from stages s left join flags f on f.stage_id = s.stage_id
       group by s.stage_id, s.ord
    ),
    cells as (
      select c.stage_id, c.ord, c.reached, c.dropped,
          analytics_private.cell(c.reached, c.reached, min_cell) as reached_cell,
          analytics_private.cell(c.finished, c.reached, min_cell) as finished_cell,
          analytics_private.cell(
            c.reached - c.finished - c.dropped, c.reached, min_cell) as progress_cell,
          analytics_private.cell(c.dropped, c.reached, min_cell) as dropped_cell
        from counts c
    ),
    -- finished + inProgress + dropped = reached, so one hidden cell could be
    -- worked out from the other two: when any of the three is suppressed,
    -- all three are, and so is the dropout rate.
    guarded as (
      select x.*,
          (x.finished_cell ->> 'suppressed')::boolean
            or (x.progress_cell ->> 'suppressed')::boolean
            or (x.dropped_cell ->> 'suppressed')::boolean as hide
        from cells x
    )
    select case when structure is null then
      jsonb_build_object('version', null, 'stages', '[]'::jsonb,
        'excludedOtherVersion', analytics_private.cell(e.n, e.n, min_cell))
    else jsonb_build_object(
      'version', jsonb_build_object('label', structure ->> 'label'),
      'stages', coalesce((select jsonb_agg(jsonb_build_object(
          'key', v.stage_key,
          'titleAr', v.title_ar,
          'titleEn', v.title_en,
          'reached', g.reached_cell,
          'finished', case when g.hide
            then jsonb_build_object('value', null, 'suppressed', true)
            else g.finished_cell end,
          'inProgress', case when g.hide
            then jsonb_build_object('value', null, 'suppressed', true)
            else g.progress_cell end,
          'dropped', case when g.hide
            then jsonb_build_object('value', null, 'suppressed', true)
            else g.dropped_cell end,
          'dropoutRate', case when g.hide then null
            else analytics_private.rate(g.dropped, g.reached, min_cell) end)
          order by g.ord)
        from guarded g join public.stage_versions v on v.id = g.stage_id), '[]'::jsonb),
      'excludedOtherVersion', analytics_private.cell(e.n, e.n, min_cell))
    end
    from excluded e
  );
end
$$;
--> statement-breakpoint
revoke all on all functions in schema analytics_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema analytics_private to elzero_api;
--> statement-breakpoint
grant execute on function
  analytics_private.activation(uuid, timestamptz, integer, integer),
  analytics_private.retention(uuid, timestamptz, integer, integer),
  analytics_private.stage_funnel(uuid, timestamptz, integer, integer)
  to elzero_api;
