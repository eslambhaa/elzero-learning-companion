-- Automated check jobs for assignments (B020). The first slice runs HTML/CSS
-- checks in the learner's browser (ADR-T03); no learner code runs on the
-- server and no worker exists (ADR-T01 deferred). A browser result is
-- unverified feedback only: nothing here changes submissions, stage progress
-- or XP, or unlocks a stage. A learner can read only their own rows. Only the
-- API role writes them, through the functions below, which decide every state
-- change (including needs_review). Limits come from gradingLimits
-- (@elzero/shared) as arguments, so the values live in one place.
create table public.assignment_check_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  submission_id uuid not null references public.assignment_submissions (id) on delete cascade,
  content_item_id uuid not null references public.content_items (id) on delete restrict,
  state text not null default 'queued' check (state in
    ('queued', 'running', 'passed', 'failed', 'needs_review', 'error_retryable')),
  -- Runs started (queued -> running and error_retryable -> running).
  attempt_count integer not null default 0 check (attempt_count between 0 and 100),
  -- A later worker migration widens these two checks.
  result_source text not null default 'browser' check (result_source = 'browser'),
  verification_status text not null default 'unverified'
    check (verification_status = 'unverified'),
  -- Short per-criterion results: [{ id, label, passed }], at most 50.
  criteria jsonb not null default '[]'::jsonb check (case
    when jsonb_typeof(criteria) = 'array' then jsonb_array_length(criteria) <= 50
    else false end),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
-- One queued or running job per learner and assignment, below the functions.
create unique index assignment_check_jobs_one_active
  on public.assignment_check_jobs (user_id, content_item_id)
  where state in ('queued', 'running');
--> statement-breakpoint
create index assignment_check_jobs_user_created
  on public.assignment_check_jobs (user_id, created_at);
--> statement-breakpoint
create index assignment_check_jobs_created
  on public.assignment_check_jobs (created_at);
--> statement-breakpoint
create index assignment_check_jobs_submission
  on public.assignment_check_jobs (submission_id);
--> statement-breakpoint
alter table public.assignment_check_jobs enable row level security;
--> statement-breakpoint
alter table public.assignment_check_jobs force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.assignment_check_jobs
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select on public.assignment_check_jobs to authenticated;
--> statement-breakpoint
create policy assignment_check_jobs_select_own on public.assignment_check_jobs
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the write functions work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy assignment_check_jobs_owner on public.assignment_check_jobs
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema grading_private;
--> statement-breakpoint
revoke all on schema grading_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- A queued or running job of the actor not updated for wall_seconds was
-- abandoned (closed tab, crash). It becomes error_retryable, never failed
-- (AC-10), or needs_review once max_attempts runs have started.
create function grading_private.expire_stale(actor uuid, wall_seconds integer,
  max_attempts integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or wall_seconds is null or wall_seconds < 1
    or max_attempts is null or max_attempts < 1 then
    raise exception 'invalid check job request';
  end if;
  update public.assignment_check_jobs j set
    state = case when j.attempt_count >= max_attempts then 'needs_review'
      else 'error_retryable' end,
    updated_at = now()
    where j.user_id = actor and j.state in ('queued', 'running')
      and j.updated_at < now() - make_interval(secs => wall_seconds);
end
$$;
--> statement-breakpoint
-- Creates a queued job for the actor's own submission. Every rejection
-- happens before the insert, in this order: too_large, not_found,
-- active_conflict, learner_limited, global_limited. The limits count rows by
-- created_at, in every state, so they survive restarts.
create function grading_private.create_job(actor uuid, sub_id uuid,
  content_bytes bigint, max_bytes integer, per_hour integer, per_day integer,
  wall_seconds integer, max_attempts integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  item uuid;
  saved public.assignment_check_jobs%rowtype;
  recent integer;
  oldest timestamptz;
begin
  if actor is null or sub_id is null or content_bytes is null or content_bytes < 0
    or max_bytes is null or max_bytes < 1 or per_hour is null or per_hour < 1
    or per_day is null or per_day < 1 then
    raise exception 'invalid check job request';
  end if;
  if content_bytes > max_bytes then
    return jsonb_build_object('outcome', 'too_large');
  end if;
  select s.content_item_id into item from public.assignment_submissions s
    where s.id = sub_id and s.user_id = actor;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  -- One create at a time per learner, so the hourly count cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('grading_private.create_job:' || actor::text, 0));
  perform grading_private.expire_stale(actor, wall_seconds, max_attempts);
  if exists (select 1 from public.assignment_check_jobs j
      where j.user_id = actor and j.content_item_id = item
        and j.state in ('queued', 'running')) then
    return jsonb_build_object('outcome', 'active_conflict');
  end if;
  select count(*), min(j.created_at) into recent, oldest
    from public.assignment_check_jobs j
    where j.user_id = actor and j.created_at > now() - interval '1 hour';
  if recent >= per_hour then
    return jsonb_build_object('outcome', 'learner_limited', 'retryAfterSeconds',
      greatest(1, ceil(extract(epoch from oldest + interval '1 hour' - now())))::integer);
  end if;
  select count(*), min(j.created_at) into recent, oldest
    from public.assignment_check_jobs j
    where j.created_at > now() - interval '1 day';
  if recent >= per_day then
    return jsonb_build_object('outcome', 'global_limited', 'retryAfterSeconds',
      greatest(1, ceil(extract(epoch from oldest + interval '1 day' - now())))::integer);
  end if;
  insert into public.assignment_check_jobs (user_id, submission_id, content_item_id)
    values (actor, sub_id, item)
    on conflict (user_id, content_item_id) where state in ('queued', 'running')
    do nothing
    returning * into saved;
  if not found then
    return jsonb_build_object('outcome', 'active_conflict');
  end if;
  return jsonb_build_object('outcome', 'ok', 'job', to_jsonb(saved));
end
$$;
--> statement-breakpoint
-- The actor's job, or null when the id is unknown or someone else's.
create function grading_private.get_job(actor uuid, job_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_row jsonb;
begin
  if actor is null or job_id is null then
    raise exception 'invalid check job request';
  end if;
  select to_jsonb(j) into found_row from public.assignment_check_jobs j
    where j.id = job_id and j.user_id = actor;
  return found_row;
end
$$;
--> statement-breakpoint
-- Applies a browser report to the actor's job. Allowed:
--   running: queued or error_retryable -> running (a run starts)
--   passed, failed: running -> passed or failed (unverified feedback)
--   error: queued or running -> error_retryable, or needs_review once
--          max_attempts runs have started (first run + retries)
-- passed, failed and needs_review are final. Anything else is
-- invalid_transition and changes nothing. The actor's abandoned jobs expire
-- first, so a result reported after the wall limit is refused.
create function grading_private.report_result(actor uuid, job_id uuid,
  report_outcome text, report_criteria jsonb, wall_seconds integer,
  max_attempts integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_row public.assignment_check_jobs%rowtype;
  saved public.assignment_check_jobs%rowtype;
  next_state text;
  next_attempts integer;
  next_criteria jsonb;
begin
  if actor is null or job_id is null or report_outcome is null
    or max_attempts is null or max_attempts < 1 then
    raise exception 'invalid check job request';
  end if;
  perform grading_private.expire_stale(actor, wall_seconds, max_attempts);
  select * into current_row from public.assignment_check_jobs j
    where j.id = job_id and j.user_id = actor for update;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  next_attempts := current_row.attempt_count;
  next_criteria := current_row.criteria;
  if report_outcome = 'running'
      and current_row.state in ('queued', 'error_retryable') then
    next_state := 'running';
    next_attempts := current_row.attempt_count + 1;
    next_criteria := '[]'::jsonb;
  elsif report_outcome in ('passed', 'failed') and current_row.state = 'running' then
    next_state := report_outcome;
    next_criteria := coalesce(report_criteria, '[]'::jsonb);
  elsif report_outcome = 'error' and current_row.state in ('queued', 'running') then
    next_state := case when current_row.attempt_count >= max_attempts
      then 'needs_review' else 'error_retryable' end;
  else
    return jsonb_build_object('outcome', 'invalid_transition');
  end if;
  update public.assignment_check_jobs j set state = next_state,
    attempt_count = next_attempts, criteria = next_criteria, updated_at = now()
    where j.id = job_id and j.user_id = actor
    returning * into saved;
  return jsonb_build_object('outcome', 'ok', 'job', to_jsonb(saved));
end
$$;
--> statement-breakpoint
revoke all on all functions in schema grading_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema grading_private to elzero_api;
--> statement-breakpoint
grant execute on function grading_private.expire_stale(uuid, integer, integer),
  grading_private.create_job(uuid, uuid, bigint, integer, integer, integer, integer, integer),
  grading_private.get_job(uuid, uuid),
  grading_private.report_result(uuid, uuid, text, jsonb, integer, integer)
  to elzero_api;
