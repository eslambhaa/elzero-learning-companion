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
-- shown as 0. Staff (any row in admin_private.role_grants,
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
-- Every activity event of the catalog up to as_of, one row per event, for
-- every user (staff are removed by the callers through learners()).
-- learning is true for lesson_completed and assignment_submitted, which
-- carry their content version and stage; the other events carry neither.
create function analytics_private.activity(as_of timestamptz)
returns table (user_id uuid, happened_at timestamptz, learning boolean,
  version_id uuid, stage_id uuid, item_id uuid)
language sql stable security definer set search_path = '' as $$
  select l.user_id, l.completed_at, true, l.content_version_id,
      l.stage_version_id, l.content_item_id
    from public.lesson_progress l where l.completed_at <= as_of
  union all
  select s.user_id, s.created_at, true, s.content_version_id,
      s.stage_version_id, s.content_item_id
    from public.assignment_submissions s where s.created_at <= as_of
  union all
  select a.user_id, a.created_at, false, null, null, null
    from public.placement_attempts a where a.created_at <= as_of
  union all
  select a.user_id, a.submitted_at, false, null, null, null
    from public.placement_attempts a
   where a.submitted_at is not null and a.submitted_at <= as_of
  union all
  select t.user_id, t.started_at, false, null, null, null
    from public.study_sessions t where t.started_at <= as_of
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
-- Activation per weekly signup cohort (UTC ISO weeks, the last `weeks`
-- complete ones) and in total, as a funnel where each step counts only the
-- members who also passed every step before it: signed up, onboarding
-- completed, any learning action ever, activated (first learning action less
-- than 168 hours after account_created). A cohort with a member whose 168 hours have
-- not passed reports activated and its rate as null (pending). The total
-- counts every activation already recorded in the reported cohorts.
create function analytics_private.activation(
  actor uuid, as_of timestamptz, weeks integer, min_cell integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  this_week timestamp;
begin
  perform admin_private.check_admin(actor);
  perform analytics_private.check_args(as_of, weeks, 1, 26, min_cell);
  this_week := date_trunc('week', as_of at time zone 'UTC');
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
        from analytics_private.activity(as_of) a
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
          coalesce(f.first_at < m.created_at + interval '168 hours', false) as in_time
        from members m left join firsts f on f.user_id = m.user_id
    ),
    steps as (
      select x.week_start, x.created_at, x.onboarded,
          x.onboarded and x.acted as acted,
          x.onboarded and x.acted and x.in_time as activated
        from flags x
    ),
    cohorts as (
      select x.week_start, count(*) as signed_up,
          count(*) filter (where x.onboarded) as onboarded,
          count(*) filter (where x.acted) as acted,
          count(*) filter (where x.activated) as activated,
          max(x.created_at) + interval '168 hours' > as_of as pending
        from steps x group by x.week_start
    ),
    totals as (
      select count(*) as signed_up,
          count(*) filter (where x.onboarded) as onboarded,
          count(*) filter (where x.acted) as acted,
          count(*) filter (where x.activated) as activated
        from steps x
    )
    select jsonb_build_object(
      'total', (select jsonb_build_object(
          'signedUp', analytics_private.cell(t.signed_up, t.signed_up, min_cell),
          'onboardingCompleted', analytics_private.cell(t.onboarded, t.signed_up, min_cell),
          'anyLearningAction', analytics_private.cell(t.acted, t.signed_up, min_cell),
          'activated', analytics_private.cell(t.activated, t.signed_up, min_cell),
          'activationRate', analytics_private.rate(t.activated, t.signed_up, min_cell))
        from totals t),
      'cohorts', coalesce((select jsonb_agg(jsonb_build_object(
          'weekStart', to_char(c.week_start, 'YYYY-MM-DD'),
          'signedUp', analytics_private.cell(c.signed_up, c.signed_up, min_cell),
          'onboardingCompleted', analytics_private.cell(c.onboarded, c.signed_up, min_cell),
          'anyLearningAction', analytics_private.cell(c.acted, c.signed_up, min_cell),
          'activated', case when c.pending then null
            else analytics_private.cell(c.activated, c.signed_up, min_cell) end,
          'activationRate', case when c.pending then null
            else analytics_private.rate(c.activated, c.signed_up, min_cell) end)
          order by c.week_start)
        from cohorts c), '[]'::jsonb))
  );
end
$$;
--> statement-breakpoint
-- Retention per weekly signup cohort (the same cohorts as activation): for
-- each offset n in 1, 2, 4 and 8, the members with at least one activity in
-- days [7n, 7n + 7) after their own account_created. An offset whose window
-- has not ended for every member is null (pending).
create function analytics_private.retention(
  actor uuid, as_of timestamptz, weeks integer, min_cell integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  this_week timestamp;
begin
  perform admin_private.check_admin(actor);
  perform analytics_private.check_args(as_of, weeks, 1, 26, min_cell);
  this_week := date_trunc('week', as_of at time zone 'UTC');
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
        join analytics_private.activity(as_of) a on a.user_id = m.user_id
        join offsets o
          on a.happened_at >= m.created_at + o.n * interval '7 days'
         and a.happened_at < m.created_at + (o.n + 1) * interval '7 days'
       group by m.week_start, o.n
    ),
    cells as (
      select c.week_start, c.size, o.n,
          c.last_signup + (o.n + 1) * interval '7 days' > as_of as pending,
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
  excluded bigint;
begin
  perform admin_private.check_admin(actor);
  perform analytics_private.check_args(as_of, inactive_days, 7, 90, min_cell);
  structure := progress_read.version_structure();
  published_version := (structure ->> 'versionId')::uuid;
  select count(*) into excluded from (
    select a.user_id from analytics_private.activity(as_of) a
      join analytics_private.learners() l on l.user_id = a.user_id
     where a.learning
     group by a.user_id
    having bool_and(a.version_id is distinct from published_version)) x;
  if structure is null then
    return jsonb_build_object('version', null, 'stages', '[]'::jsonb,
      'excludedOtherVersion', analytics_private.cell(excluded, excluded, min_cell));
  end if;
  return (
    with act as materialized (
      select a.user_id, a.happened_at, a.learning, a.version_id, a.stage_id, a.item_id
        from analytics_private.activity(as_of) a
        join analytics_private.learners() l on l.user_id = a.user_id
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
       where a.happened_at > as_of - inactive_days * interval '1 day'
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
    )
    select jsonb_build_object(
      'version', jsonb_build_object('label', structure ->> 'label'),
      'stages', coalesce((select jsonb_agg(jsonb_build_object(
          'key', v.stage_key,
          'titleAr', v.title_ar,
          'titleEn', v.title_en,
          'reached', analytics_private.cell(c.reached, c.reached, min_cell),
          'finished', analytics_private.cell(c.finished, c.reached, min_cell),
          'inProgress', analytics_private.cell(
            c.reached - c.finished - c.dropped, c.reached, min_cell),
          'dropped', analytics_private.cell(c.dropped, c.reached, min_cell),
          'dropoutRate', analytics_private.rate(c.dropped, c.reached, min_cell))
          order by c.ord)
        from counts c join public.stage_versions v on v.id = c.stage_id), '[]'::jsonb),
      'excludedOtherVersion', analytics_private.cell(excluded, excluded, min_cell))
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
