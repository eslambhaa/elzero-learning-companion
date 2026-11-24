-- Placement pass rule (B026). A trusted server path (grading job or finalized
-- manual review) records the verified practical score of a submitted attempt
-- through record_result. In one transaction it stores the verdict, computed
-- from the attempt's pinned scoring config, and on a pass one unlock per
-- learner and stage with its evidence. Results and unlocks are insert-only.
-- start_attempt now enforces the 24h retry cooldown and the attempt cap with
-- its lock, both on the DB clock. Learners only read their own rows.

-- Cap and lock are versioned with the rest of the scoring config (owner
-- decision 2026-11-23: 3 failed attempts, then a 24h lock). Adding a column is
-- not a row update, so the immutability guard still holds.
alter table public.placement_scoring_config
  add column attempt_cap integer not null default 3 check (attempt_cap between 1 and 100),
  add column lock_hours integer not null default 24 check (lock_hours between 1 and 8760);
--> statement-breakpoint
-- One row per attempt, written once by record_result. failed_at and
-- retry_eligible_at are set only on a fail, in the verdict's transaction.
create table public.placement_results (
  attempt_id uuid primary key references public.placement_attempts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  verdict text not null check (verdict in ('pass', 'fail')),
  theory_score numeric(5, 2) not null check (theory_score between 0 and 100),
  practical_score numeric(5, 2) not null check (practical_score between 0 and 100),
  overall_score numeric(5, 2) not null check (overall_score between 0 and 100),
  config_version integer not null references public.placement_scoring_config (version),
  source text not null check (source in ('grading_job', 'manual_review')),
  recorded_at timestamptz not null default now(),
  failed_at timestamptz null,
  retry_eligible_at timestamptz null,
  check ((verdict = 'fail') = (failed_at is not null)),
  check ((failed_at is null) = (retry_eligible_at is null))
);
--> statement-breakpoint
create index placement_results_user_failed
  on public.placement_results (user_id, failed_at) where verdict = 'fail';
--> statement-breakpoint
-- One unlock per learner and stage, with the attempt that earned it.
create table public.placement_unlocks (
  user_id uuid not null references auth.users (id) on delete cascade,
  stage_key text not null,
  attempt_id uuid not null references public.placement_results (attempt_id) on delete cascade,
  assessment_revision integer not null,
  config_version integer not null references public.placement_scoring_config (version),
  created_at timestamptz not null default now(),
  primary key (user_id, stage_key)
);
--> statement-breakpoint
create index placement_unlocks_attempt on public.placement_unlocks (attempt_id);
--> statement-breakpoint
-- Rows never change, for every role. A direct DELETE is rejected too; only
-- the cascade from deleting the learner (or the attempt) removes rows, which
-- runs inside the foreign key's own trigger (depth > 1).
create function public.placement_results_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'placement results are immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger placement_results_guard
  before update or delete on public.placement_results
  for each row execute function public.placement_results_guard();
--> statement-breakpoint
create trigger placement_results_truncate_guard
  before truncate on public.placement_results
  for each statement execute function public.placement_results_guard();
--> statement-breakpoint
create trigger placement_unlocks_guard
  before update or delete on public.placement_unlocks
  for each row execute function public.placement_results_guard();
--> statement-breakpoint
create trigger placement_unlocks_truncate_guard
  before truncate on public.placement_unlocks
  for each statement execute function public.placement_results_guard();
--> statement-breakpoint
revoke execute on function public.placement_results_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.placement_results enable row level security;
--> statement-breakpoint
alter table public.placement_results force row level security;
--> statement-breakpoint
alter table public.placement_unlocks enable row level security;
--> statement-breakpoint
alter table public.placement_unlocks force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.placement_results, public.placement_unlocks
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select on public.placement_results, public.placement_unlocks to authenticated;
--> statement-breakpoint
create policy placement_results_select_own on public.placement_results
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy placement_unlocks_select_own on public.placement_unlocks
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy placement_results_owner on public.placement_results
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy placement_unlocks_owner on public.placement_unlocks
  to current_user using (true) with check (true);
--> statement-breakpoint
-- The public shape of an attempt: pins, scores, the pinned thresholds and,
-- once recorded, the verdict. Never question keys, answers or rubrics.
create or replace function placement_attempts_private.attempt_json(attempt uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'stageKey', s.skill_scope -> 'inventory' ->> 'courseKey',
    'assessmentRevision', a.assessment_revision,
    'configVersion', a.config_version, 'theoryScore', a.theory_score,
    'startedAt', a.created_at, 'submittedAt', a.submitted_at,
    'verdict', r.verdict, 'practicalScore', r.practical_score,
    'overallScore', r.overall_score, 'retryEligibleAt', r.retry_eligible_at,
    'thresholds', jsonb_build_object('overall', c.overall_pass_threshold,
      'theory', c.theory_pass_threshold, 'practical', c.practical_pass_threshold))
  from public.placement_attempts a
  join placement_private.assessment_revisions s
    on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
  join public.placement_scoring_config c on c.version = a.config_version
  left join public.placement_results r on r.attempt_id = a.id
  where a.id = attempt
$$;
--> statement-breakpoint
-- Starts an attempt for a stage of the one published Front-End version. The
-- assessment is the newest reviewed revision whose skill scope names that
-- course; the config is the newest version. Before that, the learner's failed
-- results in this stage are replayed in order: every attempt_cap failures (cap
-- from each failure's pinned config) lock the stage for lock_hours after the
-- last of them, and the count starts again after the lock. A lock wins over
-- the 24h cooldown of the latest failure. Unsubmitted or unrecorded attempts
-- do not count. Time is the DB clock. An advisory lock per learner and stage
-- makes parallel starts wait for each other. A learner has at most one
-- attempt without a recorded result per stage: an open one is resumed, and a
-- submitted one waiting for its practical result returns result_pending.
create or replace function placement_attempts_private.start_attempt(actor uuid, stage_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  chosen_key text;
  chosen_revision integer;
  chosen_config integer;
  created uuid;
  failure record;
  pending record;
  failures integer := 0;
  locked_until timestamptz;
  cooldown_until timestamptz;
begin
  if actor is null or stage_key is null then
    raise exception 'invalid placement request';
  end if;
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  if not exists (select 1 from public.stage_versions s
    where s.content_version_id = published[1] and s.stage_key = start_attempt.stage_key) then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'placement_attempts_private.start_attempt:' || actor::text || ':' || start_attempt.stage_key, 0));
  select a.id, a.submitted_at into pending
    from public.placement_attempts a
    join placement_private.assessment_revisions s
      on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
    where a.user_id = actor
      and s.skill_scope -> 'inventory' ->> 'courseKey' = start_attempt.stage_key
      and not exists (select 1 from public.placement_results r where r.attempt_id = a.id)
    order by a.created_at desc, a.id
    limit 1;
  if pending.id is not null then
    if pending.submitted_at is not null then
      return jsonb_build_object('outcome', 'result_pending');
    end if;
    return jsonb_build_object('outcome', 'ok', 'attempt', placement_attempts_private.attempt_json(pending.id));
  end if;
  for failure in
    select r.failed_at, r.retry_eligible_at, c.attempt_cap, c.lock_hours
    from public.placement_results r
    join public.placement_attempts a on a.id = r.attempt_id
    join placement_private.assessment_revisions s
      on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
    join public.placement_scoring_config c on c.version = r.config_version
    where r.user_id = actor and r.verdict = 'fail'
      and s.skill_scope -> 'inventory' ->> 'courseKey' = start_attempt.stage_key
    order by r.failed_at, r.attempt_id
  loop
    failures := failures + 1;
    cooldown_until := failure.retry_eligible_at;
    if failures >= failure.attempt_cap then
      locked_until := failure.failed_at + make_interval(hours => failure.lock_hours);
      failures := 0;
    end if;
  end loop;
  if locked_until > now() then
    return jsonb_build_object('outcome', 'attempt_locked', 'retryEligibleAt', locked_until);
  end if;
  if cooldown_until > now() then
    return jsonb_build_object('outcome', 'retry_cooldown', 'retryEligibleAt', cooldown_until);
  end if;
  select r.assessment_key, r.revision into chosen_key, chosen_revision
    from placement_private.assessment_revisions r
    where r.review_state = 'reviewed'
      and r.skill_scope -> 'inventory' ->> 'trackKey' = 'front-end'
      and r.skill_scope -> 'inventory' ->> 'courseKey' = start_attempt.stage_key
    order by r.revision desc, r.assessment_key
    limit 1;
  if chosen_key is null then return jsonb_build_object('outcome', 'not_found'); end if;
  select max(c.version) into chosen_config from public.placement_scoring_config c;
  if chosen_config is null then raise exception 'placement scoring config is missing'; end if;
  insert into public.placement_attempts (user_id, assessment_key, assessment_revision, config_version)
    values (actor, chosen_key, chosen_revision, chosen_config)
    returning id into created;
  return jsonb_build_object('outcome', 'ok', 'attempt', placement_attempts_private.attempt_json(created));
end
$$;
--> statement-breakpoint
-- Records the verified practical score of a submitted attempt. Only trusted
-- server sources call this; anything unverified, untrusted, unsubmitted or
-- without a practical score stores nothing. The verdict uses the exact
-- weighted score against the pinned thresholds (the stored overall is rounded
-- to 2 places). A fail starts the 24h cooldown (PRD DEC-04). A pass writes one
-- unlock per learner and stage in the same transaction. Recording again
-- returns already_recorded and changes nothing.
create function placement_attempts_private.record_result(
  attempt uuid, practical_score numeric, source text, verified boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stored public.placement_attempts%rowtype;
  config public.placement_scoring_config%rowtype;
  stage text;
  practical numeric(5, 2);
  exact numeric;
  passed boolean;
  failed timestamptz;
begin
  if attempt is null then raise exception 'invalid placement request'; end if;
  if source is null or source not in ('grading_job', 'manual_review') then
    return jsonb_build_object('outcome', 'untrusted_source');
  end if;
  if verified is not true then return jsonb_build_object('outcome', 'unverified'); end if;
  if practical_score is null then
    return jsonb_build_object('outcome', 'practical_pending');
  end if;
  if practical_score < 0 or practical_score > 100 then
    return jsonb_build_object('outcome', 'invalid_score');
  end if;
  select * into stored from public.placement_attempts a where a.id = attempt for update;
  if stored.id is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if stored.submitted_at is null or stored.theory_score is null then
    return jsonb_build_object('outcome', 'not_submitted');
  end if;
  if exists (select 1 from public.placement_results r where r.attempt_id = stored.id) then
    return jsonb_build_object('outcome', 'already_recorded');
  end if;
  select * into config from public.placement_scoring_config c where c.version = stored.config_version;
  select s.skill_scope -> 'inventory' ->> 'courseKey' into stage
    from placement_private.assessment_revisions s
    where s.assessment_key = stored.assessment_key and s.revision = stored.assessment_revision;
  if stage is null then raise exception 'placement assessment has no stage'; end if;
  practical := round(practical_score, 2);
  exact := (stored.theory_score * config.theory_weight + practical * config.practical_weight) / 100;
  passed := exact >= config.overall_pass_threshold
    and stored.theory_score >= config.theory_pass_threshold
    and practical >= config.practical_pass_threshold;
  failed := case when passed then null else now() end;
  insert into public.placement_results (attempt_id, user_id, verdict, theory_score,
    practical_score, overall_score, config_version, source, failed_at, retry_eligible_at)
  values (stored.id, stored.user_id, case when passed then 'pass' else 'fail' end,
    stored.theory_score, practical, round(exact, 2), stored.config_version, source,
    failed, failed + interval '24 hours');
  if passed then
    insert into public.placement_unlocks (user_id, stage_key, attempt_id, assessment_revision, config_version)
      values (stored.user_id, stage, stored.id, stored.assessment_revision, stored.config_version)
      on conflict (user_id, stage_key) do nothing;
  end if;
  return jsonb_build_object('outcome', 'ok', 'verdict', case when passed then 'pass' else 'fail' end);
end
$$;
--> statement-breakpoint
revoke all on function placement_attempts_private.record_result(uuid, numeric, text, boolean)
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant execute on function placement_attempts_private.record_result(uuid, numeric, text, boolean)
  to elzero_api;
