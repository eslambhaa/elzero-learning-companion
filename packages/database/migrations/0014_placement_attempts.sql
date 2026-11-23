-- Theory-only placement attempts. An attempt is pinned to one reviewed
-- assessment revision and one scoring config version when it starts; neither
-- pin changes afterwards. Submitting stores the theory component score once.
-- Practical grading, pass/fail, cooldown and appeals are not part of this
-- migration: practical waits on the isolated grading worker (ADR-T01) and the
-- pass rule on B026.

-- Versioned scoring config. Rows are never updated or deleted; a change is a
-- new version. Scoring code reads the version pinned on the attempt.
create table public.placement_scoring_config (
  version integer primary key check (version > 0),
  theory_weight numeric(5, 2) not null check (theory_weight between 0 and 100),
  practical_weight numeric(5, 2) not null check (practical_weight between 0 and 100),
  overall_pass_threshold numeric(5, 2) not null check (overall_pass_threshold between 0 and 100),
  theory_pass_threshold numeric(5, 2) not null check (theory_pass_threshold between 0 and 100),
  practical_pass_threshold numeric(5, 2) not null check (practical_pass_threshold between 0 and 100),
  calibration_status text not null check (calibration_status in ('uncalibrated', 'calibrated')),
  note text null check (char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  check (theory_weight + practical_weight = 100)
);
--> statement-breakpoint
-- PRD DEC-04 approves the 80/60/70 thresholds. The 40/60 weights are the
-- ADR-T02 candidate and stay uncalibrated until measured on real attempts.
insert into public.placement_scoring_config (version, theory_weight, practical_weight,
  overall_pass_threshold, theory_pass_threshold, practical_pass_threshold, calibration_status, note)
values (1, 40, 60, 80, 60, 70, 'uncalibrated',
  'ADR-T02 candidate weights; calibrate against real learner attempts before production.');
--> statement-breakpoint
create function public.placement_scoring_config_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  raise exception 'placement scoring config versions are immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger placement_scoring_config_guard
  before update or delete on public.placement_scoring_config
  for each row execute function public.placement_scoring_config_guard();
--> statement-breakpoint
create trigger placement_scoring_config_truncate_guard
  before truncate on public.placement_scoring_config
  for each statement execute function public.placement_scoring_config_guard();
--> statement-breakpoint
alter table public.placement_scoring_config enable row level security;
--> statement-breakpoint
alter table public.placement_scoring_config force row level security;
--> statement-breakpoint
revoke all on public.placement_scoring_config from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create policy placement_scoring_config_owner on public.placement_scoring_config
  to current_user using (true) with check (true);
--> statement-breakpoint
-- One row per attempt. theory_score and submitted_at are null while open and
-- set together, once, on submit. practical_score stays null until the grading
-- worker exists.
create table public.placement_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  assessment_key text not null,
  assessment_revision integer not null,
  config_version integer not null references public.placement_scoring_config (version),
  theory_score numeric(5, 2) null check (theory_score between 0 and 100),
  created_at timestamptz not null default now(),
  submitted_at timestamptz null,
  check ((theory_score is null) = (submitted_at is null)),
  foreign key (assessment_key, assessment_revision)
    references placement_private.assessment_revisions (assessment_key, revision)
);
--> statement-breakpoint
create index placement_attempts_user on public.placement_attempts (user_id, created_at desc);
--> statement-breakpoint
-- Pins never change, and a submitted attempt never changes again. This applies
-- to every role, including the owner.
create function public.placement_attempts_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if (new.id, new.user_id, new.assessment_key, new.assessment_revision, new.config_version, new.created_at)
    is distinct from
    (old.id, old.user_id, old.assessment_key, old.assessment_revision, old.config_version, old.created_at) then
    raise exception 'placement attempt pins are immutable' using errcode = '55000';
  end if;
  if old.submitted_at is not null then
    raise exception 'placement attempt is already submitted' using errcode = '55000';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger placement_attempts_guard
  before update on public.placement_attempts
  for each row execute function public.placement_attempts_guard();
--> statement-breakpoint
revoke execute on function public.placement_attempts_guard(), public.placement_scoring_config_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.placement_attempts enable row level security;
--> statement-breakpoint
alter table public.placement_attempts force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.placement_attempts from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (id, user_id, assessment_key, assessment_revision, config_version,
  theory_score, created_at, submitted_at)
  on public.placement_attempts to authenticated;
--> statement-breakpoint
create policy placement_attempts_select_own on public.placement_attempts
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The API role may read attempt rows (pins and scores only; no question text,
-- answers or expected answers live here). Writes go through the functions below.
grant select (id, user_id, assessment_key, assessment_revision, config_version,
  theory_score, created_at, submitted_at)
  on public.placement_attempts to elzero_api;
--> statement-breakpoint
create policy placement_attempts_api_read on public.placement_attempts
  for select to elzero_api using (true);
--> statement-breakpoint
-- The migration role owns the table. This policy lets the functions below work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy placement_attempts_owner on public.placement_attempts
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema placement_attempts_private;
--> statement-breakpoint
revoke all on schema placement_attempts_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create function placement_attempts_private.reject_change() returns trigger
  language plpgsql set search_path = '' as $$
begin
  raise exception 'placement attempt answers are immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
-- Per-question theory results of a submitted attempt. Learners never read this
-- table directly. Rows are written once, in the submit transaction.
create table placement_attempts_private.attempt_answers (
  attempt_id uuid not null references public.placement_attempts (id) on delete cascade,
  question_key text not null,
  question_revision integer not null,
  answer text not null check (char_length(answer) <= 2000),
  correct boolean not null,
  primary key (attempt_id, question_key),
  foreign key (question_key, question_revision)
    references placement_private.question_revisions (question_key, revision)
);
--> statement-breakpoint
create trigger attempt_answers_guard
  before update or delete on placement_attempts_private.attempt_answers
  for each row execute function placement_attempts_private.reject_change();
--> statement-breakpoint
alter table placement_attempts_private.attempt_answers enable row level security;
--> statement-breakpoint
alter table placement_attempts_private.attempt_answers force row level security;
--> statement-breakpoint
create policy attempt_answers_owner on placement_attempts_private.attempt_answers
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Theory answers compare equal when they match after trimming, collapsing
-- runs of whitespace to one space and lowercasing. There is no partial credit.
create function placement_attempts_private.normalize_answer(value text) returns text
  language sql immutable set search_path = '' as $$
  select lower(btrim(regexp_replace(value, '\s+', ' ', 'g')))
$$;
--> statement-breakpoint
-- The public shape of an attempt: pins and theory score only.
create function placement_attempts_private.attempt_json(attempt uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'stageKey', s.skill_scope -> 'inventory' ->> 'courseKey',
    'assessmentRevision', a.assessment_revision,
    'configVersion', a.config_version, 'theoryScore', a.theory_score,
    'startedAt', a.created_at, 'submittedAt', a.submitted_at)
  from public.placement_attempts a
  join placement_private.assessment_revisions s
    on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
  where a.id = attempt
$$;
--> statement-breakpoint
-- Starts an attempt for a stage of the one published Front-End version. The
-- assessment is the newest reviewed revision whose skill scope names that
-- course; the config is the newest version. No cooldown is enforced (B026).
create function placement_attempts_private.start_attempt(actor uuid, stage_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  chosen_key text;
  chosen_revision integer;
  chosen_config integer;
  created uuid;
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
-- The theory prompts of an owned attempt in pinned order, or null. Expected
-- answers, rubrics, skill keys and practical questions are never returned.
create function placement_attempts_private.get_questions(actor uuid, attempt uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('questions', coalesce((
    select jsonb_agg(jsonb_build_object('questionKey', q.question_key, 'prompt', q.prompt)
      order by m.position)
    from placement_private.assessment_questions m
    join placement_private.question_revisions q
      on q.question_key = m.question_key and q.revision = m.question_revision
    where m.assessment_key = a.assessment_key and m.assessment_revision = a.assessment_revision
      and q.kind = 'theory'), '[]'::jsonb))
  from public.placement_attempts a
  where a.id = attempt and a.user_id = actor
$$;
--> statement-breakpoint
-- Scores theory answers against the attempt's pinned revision and freezes the
-- attempt. answers is a JSON array of {questionKey, answer}. Unknown or
-- repeated keys are invalid; an unanswered question scores as incorrect. The
-- score is the share of correct theory answers, 0-100, rounded to 2 places.
create function placement_attempts_private.submit_attempt(actor uuid, attempt uuid, answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stored public.placement_attempts%rowtype;
  total integer;
  correct integer;
  score numeric(5, 2);
begin
  if actor is null or attempt is null or answers is null or jsonb_typeof(answers) <> 'array' then
    raise exception 'invalid placement request';
  end if;
  select * into stored from public.placement_attempts a
    where a.id = attempt and a.user_id = actor for update;
  if stored.id is null then return jsonb_build_object('outcome', 'not_found'); end if;
  if stored.submitted_at is not null then
    return jsonb_build_object('outcome', 'already_submitted');
  end if;
  if exists (
    select 1 from jsonb_array_elements(answers) as given
    where jsonb_typeof(given) <> 'object'
      or jsonb_typeof(given -> 'questionKey') <> 'string'
      or jsonb_typeof(given -> 'answer') <> 'string'
      or char_length(given ->> 'answer') > 2000
  ) or (select count(*) <> count(distinct given ->> 'questionKey')
    from jsonb_array_elements(answers) as given)
  or exists (
    select 1 from jsonb_array_elements(answers) as given
    where not exists (
      select 1 from placement_private.assessment_questions m
      join placement_private.question_revisions q
        on q.question_key = m.question_key and q.revision = m.question_revision
      where m.assessment_key = stored.assessment_key
        and m.assessment_revision = stored.assessment_revision
        and q.kind = 'theory' and q.question_key = given ->> 'questionKey')
  ) then
    return jsonb_build_object('outcome', 'invalid_answers');
  end if;
  insert into placement_attempts_private.attempt_answers (attempt_id, question_key, question_revision, answer, correct)
    select stored.id, q.question_key, q.revision, given ->> 'answer',
      placement_attempts_private.normalize_answer(given ->> 'answer')
        = placement_attempts_private.normalize_answer(q.expected_answer)
    from jsonb_array_elements(answers) as given
    join placement_private.assessment_questions m
      on m.assessment_key = stored.assessment_key
      and m.assessment_revision = stored.assessment_revision
      and m.question_key = given ->> 'questionKey'
    join placement_private.question_revisions q
      on q.question_key = m.question_key and q.revision = m.question_revision;
  select count(*) into total
    from placement_private.assessment_questions m
    join placement_private.question_revisions q
      on q.question_key = m.question_key and q.revision = m.question_revision
    where m.assessment_key = stored.assessment_key
      and m.assessment_revision = stored.assessment_revision and q.kind = 'theory';
  select count(*) into correct from placement_attempts_private.attempt_answers r
    where r.attempt_id = stored.id and r.correct;
  score := case when total = 0 then 0 else round(100.0 * correct / total, 2) end;
  update public.placement_attempts set theory_score = score, submitted_at = now()
    where id = stored.id;
  return jsonb_build_object('outcome', 'ok', 'attempt', placement_attempts_private.attempt_json(stored.id));
end
$$;
--> statement-breakpoint
-- An owned attempt with its pins and theory score, or null.
create function placement_attempts_private.get_attempt(actor uuid, attempt uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select placement_attempts_private.attempt_json(a.id)
  from public.placement_attempts a
  where a.id = attempt and a.user_id = actor
$$;
--> statement-breakpoint
revoke all on all tables in schema placement_attempts_private
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
revoke all on all functions in schema placement_attempts_private
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- placement_private stays closed to every API and learner role; only these
-- functions, owned by the migration role, read the bank.
grant usage on schema placement_attempts_private to elzero_api;
--> statement-breakpoint
grant execute on function placement_attempts_private.start_attempt(uuid, text),
  placement_attempts_private.get_questions(uuid, uuid),
  placement_attempts_private.submit_attempt(uuid, uuid, jsonb),
  placement_attempts_private.get_attempt(uuid, uuid) to elzero_api;
