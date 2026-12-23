-- Placement practical part reviewed by people (#117, part 117a; the owner
-- delegated the open choices to the lead on Dec 22, who picked Q2 = B). After
-- the theory submit, the learner sends one plain-text answer per practical
-- question of the attempt's pinned revision. The answers are stored as text
-- and shown to a reviewer only: they are never run, parsed or auto-graded.
-- A person with the reviewer permission (manual_review_private.reviewers, the
-- same permission as assignment reviews), never the learner of the attempt,
-- claims the review, ticks every rubric criterion of every practical
-- question as met or not met and finalizes it. practical_score =
-- round(100 x met / total, 2); finalize then calls the existing
-- placement_attempts_private.record_result(attempt, score, 'manual_review',
-- true), which applies the pinned weights and thresholds, in the same
-- transaction. If record_result does not answer ok, the whole finalize rolls
-- back. The target is 72 hours after the submit; nothing enforces it.
-- Adds public.placement_practical_answers (insert-only),
-- public.placement_practical_reviews (a finalized row never changes) and
-- placement_attempts_private.practical_audit, each with forced RLS, an owner
-- policy and every privilege revoked from public, anon, authenticated,
-- service_role and elzero_api; a learner reads five columns of their own
-- review row (attempt_id, state, due_at, created_at, finalized_at). Adds
-- seven security definer functions with an empty search path, revoked by
-- name from every role and granted to elzero_api only, and two guard
-- functions granted to nobody. No existing table, column, function, grant or
-- policy changes (manual_reviews, record_result and record_activity are
-- untouched), and nothing is backfilled. Drizzle runs this file in one
-- transaction, so a failure changes nothing.
-- Lock order: the reviewer permission (hold_reviewer, for share), then the
-- review row (for update), then the attempt (record_result, for update). The
-- learner's submit locks only the attempt, before any review row exists.
-- Down path (owner only). To pause the feature and keep the data:
--   revoke execute on function placement_attempts_private.practical_questions(uuid, uuid), placement_attempts_private.submit_practical(uuid, uuid, jsonb), placement_attempts_private.practical_queue(uuid), placement_attempts_private.claim_practical(uuid, uuid), placement_attempts_private.release_practical(uuid, uuid), placement_attempts_private.practical_detail(uuid, uuid), placement_attempts_private.finalize_practical(uuid, uuid, jsonb, text) from elzero_api;
-- and the same statement with grant ... to elzero_api to restore it. Full
-- reversal needs a separate reviewed migration that runs (it deletes the
-- answers and reviews; results, unlocks and XP already recorded stay):
--   drop table public.placement_practical_reviews, public.placement_practical_answers, placement_attempts_private.practical_audit;
--   drop function placement_attempts_private.practical_questions(uuid, uuid), placement_attempts_private.submit_practical(uuid, uuid, jsonb), placement_attempts_private.practical_queue(uuid), placement_attempts_private.claim_practical(uuid, uuid), placement_attempts_private.release_practical(uuid, uuid), placement_attempts_private.practical_detail(uuid, uuid), placement_attempts_private.finalize_practical(uuid, uuid, jsonb, text);
--   drop function public.placement_practical_answers_guard(), public.placement_practical_reviews_guard();
--   delete from drizzle.__drizzle_migrations where created_at = 1767139200000;
create table public.placement_practical_answers (
  attempt_id uuid not null references public.placement_attempts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  question_key text not null,
  question_revision integer not null,
  answer text not null check (char_length(answer) between 1 and 20000 and btrim(answer) <> ''),
  submitted_at timestamptz not null default now(),
  primary key (attempt_id, question_key),
  foreign key (question_key, question_revision)
    references placement_private.question_revisions (question_key, revision)
);
--> statement-breakpoint
-- Answers never change, for every role. A direct DELETE is rejected too; only
-- the cascade from deleting the learner or the attempt removes rows, which
-- runs inside the foreign key's own trigger (depth > 1).
create function public.placement_practical_answers_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'placement practical answers are immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger placement_practical_answers_guard
  before update or delete on public.placement_practical_answers
  for each row execute function public.placement_practical_answers_guard();
--> statement-breakpoint
create trigger placement_practical_answers_truncate_guard
  before truncate on public.placement_practical_answers
  for each statement execute function public.placement_practical_answers_guard();
--> statement-breakpoint
alter table public.placement_practical_answers enable row level security;
--> statement-breakpoint
alter table public.placement_practical_answers force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.placement_practical_answers
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy placement_practical_answers_owner on public.placement_practical_answers
  to current_user using (true) with check (true);
--> statement-breakpoint
-- One review per attempt. criteria maps each practical question key to an
-- object of rubric criterion key -> met (boolean).
create table public.placement_practical_reviews (
  attempt_id uuid primary key references public.placement_attempts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'review_needed'
    check (state in ('review_needed', 'claimed', 'finalized')),
  -- A target only; nothing enforces it.
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz null,
  finalized_at timestamptz null,
  reviewer_id uuid null references auth.users (id) on delete set null,
  criteria jsonb null check (criteria is null or jsonb_typeof(criteria) = 'object'),
  feedback text null check (char_length(feedback) <= 10000),
  practical_score numeric(5, 2) null check (practical_score between 0 and 100),
  check ((state = 'finalized') = (finalized_at is not null)),
  check (state <> 'finalized' or (criteria is not null and practical_score is not null)),
  check (state = 'review_needed' or reviewer_id is not null or state = 'finalized')
);
--> statement-breakpoint
create index placement_practical_reviews_queue
  on public.placement_practical_reviews (state, due_at, created_at);
--> statement-breakpoint
-- A finalized review never changes, for every role, the owner included. The
-- one allowed change is the reviewer reference becoming null when the
-- reviewer's account is deleted. A claim whose reviewer account is deleted
-- goes back to the queue. Deletes (account and attempt cascades) pass.
create function public.placement_practical_reviews_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if old.state = 'finalized' then
    if new.reviewer_id is null
      and (pg_catalog.to_jsonb(new) - 'reviewer_id') = (pg_catalog.to_jsonb(old) - 'reviewer_id') then
      return new;
    end if;
    raise exception 'placement practical review is finalized and immutable' using errcode = '55000';
  end if;
  if old.state = 'claimed' and old.reviewer_id is not null and new.reviewer_id is null
    and new.state = 'claimed' then
    new.state := 'review_needed';
    new.claimed_at := null;
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger placement_practical_reviews_guard
  before update on public.placement_practical_reviews
  for each row execute function public.placement_practical_reviews_guard();
--> statement-breakpoint
revoke execute on function public.placement_practical_answers_guard(),
  public.placement_practical_reviews_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.placement_practical_reviews enable row level security;
--> statement-breakpoint
alter table public.placement_practical_reviews force row level security;
--> statement-breakpoint
revoke all on public.placement_practical_reviews
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Learners see the state of their own review, never the reviewer, the
-- criteria, the score or the feedback; the feedback comes from
-- practical_questions once the review is finalized.
grant select (attempt_id, state, due_at, created_at, finalized_at)
  on public.placement_practical_reviews to authenticated;
--> statement-breakpoint
create policy placement_practical_reviews_select_own on public.placement_practical_reviews
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy placement_practical_reviews_owner on public.placement_practical_reviews
  to current_user using (true) with check (true);
--> statement-breakpoint
create table placement_attempts_private.practical_audit (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references public.placement_attempts (id) on delete cascade,
  actor uuid null references auth.users (id) on delete set null,
  action text not null check (action in ('submitted', 'claimed', 'released', 'finalized')),
  at timestamptz not null default clock_timestamp()
);
--> statement-breakpoint
create index practical_audit_attempt
  on placement_attempts_private.practical_audit (attempt_id, at, id);
--> statement-breakpoint
alter table placement_attempts_private.practical_audit enable row level security;
--> statement-breakpoint
alter table placement_attempts_private.practical_audit force row level security;
--> statement-breakpoint
revoke all on placement_attempts_private.practical_audit
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create policy practical_audit_owner on placement_attempts_private.practical_audit
  to current_user using (true) with check (true);
--> statement-breakpoint
-- The learner's view of the practical part of an owned attempt, or null:
-- the practical prompts of the pinned revision in position order (never the
-- rubric), whether the answers were sent, and the review state. A claimed
-- review reads as review_needed (in the store), and the feedback appears only
-- once the review is finalized. The reviewer is never named.
create function placement_attempts_private.practical_questions(actor uuid, attempt uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'questions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'questionKey', q.question_key, 'prompt', q.prompt) order by m.position)
        from placement_private.assessment_questions m
        join placement_private.question_revisions q
          on q.question_key = m.question_key and q.revision = m.question_revision
       where m.assessment_key = a.assessment_key
         and m.assessment_revision = a.assessment_revision
         and q.kind = 'practical'), '[]'::jsonb),
    'submitted', exists (select 1 from public.placement_practical_answers p
      where p.attempt_id = a.id),
    'review', (select pg_catalog.jsonb_build_object('state', r.state, 'dueAt', r.due_at,
        'finalizedAt', r.finalized_at,
        'feedback', case when r.state = 'finalized' then r.feedback end)
      from public.placement_practical_reviews r where r.attempt_id = a.id))
  from public.placement_attempts a
  where a.id = attempt and a.user_id = actor
$$;
--> statement-breakpoint
-- Stores the learner's answers for exactly the practical questions of the
-- attempt's pinned revision, once, and opens the review (due in 72 hours)
-- with a 'submitted' audit row. answers is a JSON array of
-- { questionKey, answer }; each answer is 1 to 20 000 characters and not
-- only whitespace. Outcomes, in this order: not_found (not owned),
-- not_submitted (theory not submitted), already_recorded (a result exists),
-- already_submitted, unavailable (no practical question), invalid, ok.
create function placement_attempts_private.submit_practical(actor uuid, attempt uuid, answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stored public.placement_attempts%rowtype;
  wanted integer;
begin
  if actor is null or attempt is null then
    return pg_catalog.jsonb_build_object('outcome', 'not_found');
  end if;
  select * into stored from public.placement_attempts a
    where a.id = attempt and a.user_id = actor for update;
  if stored.id is null then return pg_catalog.jsonb_build_object('outcome', 'not_found'); end if;
  if stored.submitted_at is null or stored.theory_score is null then
    return pg_catalog.jsonb_build_object('outcome', 'not_submitted');
  end if;
  if exists (select 1 from public.placement_results r where r.attempt_id = stored.id) then
    return pg_catalog.jsonb_build_object('outcome', 'already_recorded');
  end if;
  if exists (select 1 from public.placement_practical_answers p where p.attempt_id = stored.id)
    or exists (select 1 from public.placement_practical_reviews r where r.attempt_id = stored.id) then
    return pg_catalog.jsonb_build_object('outcome', 'already_submitted');
  end if;
  select pg_catalog.count(*) into wanted
    from placement_private.assessment_questions m
    join placement_private.question_revisions q
      on q.question_key = m.question_key and q.revision = m.question_revision
   where m.assessment_key = stored.assessment_key
     and m.assessment_revision = stored.assessment_revision and q.kind = 'practical';
  if wanted = 0 then return pg_catalog.jsonb_build_object('outcome', 'unavailable'); end if;
  -- Checked step by step, so no step reads a value of the wrong JSON type.
  if answers is null or pg_catalog.jsonb_typeof(answers) <> 'array'
    or pg_catalog.jsonb_array_length(answers) <> wanted then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(answers) as given
     where pg_catalog.jsonb_typeof(given) <> 'object') then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(answers) as given
     where pg_catalog.jsonb_typeof(given -> 'questionKey') is distinct from 'string'
        or pg_catalog.jsonb_typeof(given -> 'answer') is distinct from 'string') then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;
  if exists (
    select 1 from pg_catalog.jsonb_array_elements(answers) as given
     where pg_catalog.char_length(given ->> 'answer') not between 1 and 20000
        or (given ->> 'answer') !~ '\S')
    or (select pg_catalog.count(distinct given ->> 'questionKey')
          from pg_catalog.jsonb_array_elements(answers) as given) <> wanted
    or exists (
      select 1 from pg_catalog.jsonb_array_elements(answers) as given
       where not exists (
         select 1 from placement_private.assessment_questions m
           join placement_private.question_revisions q
             on q.question_key = m.question_key and q.revision = m.question_revision
          where m.assessment_key = stored.assessment_key
            and m.assessment_revision = stored.assessment_revision
            and q.kind = 'practical' and q.question_key = given ->> 'questionKey')) then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;
  insert into public.placement_practical_answers
    (attempt_id, user_id, question_key, question_revision, answer)
    select stored.id, stored.user_id, m.question_key, m.question_revision, given ->> 'answer'
      from pg_catalog.jsonb_array_elements(answers) as given
      join placement_private.assessment_questions m
        on m.assessment_key = stored.assessment_key
       and m.assessment_revision = stored.assessment_revision
       and m.question_key = given ->> 'questionKey';
  insert into public.placement_practical_reviews (attempt_id, user_id, due_at)
    values (stored.id, stored.user_id, now() + interval '72 hours');
  insert into placement_attempts_private.practical_audit (attempt_id, actor, action)
    values (stored.id, actor, 'submitted');
  return pg_catalog.jsonb_build_object('outcome', 'ok');
end
$$;
--> statement-breakpoint
-- The reviewer's queue: waiting reviews and the caller's own claims, never
-- the caller's own attempts, by due date, at most 50. Rows name the attempt
-- and stage only: never the learner, an alias or the answers.
create function placement_attempts_private.practical_queue(actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  listed jsonb;
begin
  perform manual_review_private.hold_reviewer(actor);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'attemptId', l.attempt_id, 'stageKey', l.stage_key, 'state', l.state,
      'dueAt', l.due_at, 'createdAt', l.created_at,
      'claimedByMe', l.reviewer_id is not distinct from actor)
      order by l.due_at, l.created_at, l.attempt_id), '[]'::jsonb)
    into listed
    from (
      select r.attempt_id, r.state, r.due_at, r.created_at, r.reviewer_id,
        s.skill_scope -> 'inventory' ->> 'courseKey' as stage_key
        from public.placement_practical_reviews r
        join public.placement_attempts a on a.id = r.attempt_id
        join placement_private.assessment_revisions s
          on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
       where (r.state = 'review_needed' or (r.state = 'claimed' and r.reviewer_id = actor))
         and r.user_id <> actor
       order by r.due_at, r.created_at, r.attempt_id
       limit 50
    ) l;
  return listed;
end
$$;
--> statement-breakpoint
-- Claims a waiting review for the reviewer. The learner of the attempt
-- cannot claim it, a review held by someone else or finalized is a conflict,
-- and the claimer's own claim is returned as it is.
create function placement_attempts_private.claim_practical(actor uuid, attempt uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.placement_practical_reviews%rowtype;
begin
  if actor is null or attempt is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.hold_reviewer(actor);
  select * into saved from public.placement_practical_reviews r
    where r.attempt_id = attempt for update;
  if not found then raise exception 'review_not_found: practical review'; end if;
  if saved.user_id = actor then
    raise exception 'review_forbidden: reviewers cannot review their own placement attempt';
  end if;
  if saved.state = 'finalized' then
    raise exception 'review_conflict: practical review is already finalized';
  end if;
  if saved.state = 'claimed' then
    if saved.reviewer_id = actor then
      return pg_catalog.jsonb_build_object('state', saved.state);
    end if;
    raise exception 'review_conflict: practical review is claimed by another reviewer';
  end if;
  update public.placement_practical_reviews r set state = 'claimed', reviewer_id = actor,
    claimed_at = now() where r.attempt_id = saved.attempt_id;
  insert into placement_attempts_private.practical_audit (attempt_id, actor, action)
    values (saved.attempt_id, actor, 'claimed');
  return pg_catalog.jsonb_build_object('state', 'claimed');
end
$$;
--> statement-breakpoint
-- The claimer gives a claimed review back to the queue.
create function placement_attempts_private.release_practical(actor uuid, attempt uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.placement_practical_reviews%rowtype;
begin
  if actor is null or attempt is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.hold_reviewer(actor);
  select * into saved from public.placement_practical_reviews r
    where r.attempt_id = attempt for update;
  if not found then raise exception 'review_not_found: practical review'; end if;
  if saved.state = 'finalized' then
    raise exception 'review_conflict: practical review is already finalized';
  end if;
  if saved.state <> 'claimed' or saved.reviewer_id is distinct from actor then
    raise exception 'review_forbidden: practical review is not claimed by this reviewer';
  end if;
  update public.placement_practical_reviews r set state = 'review_needed', reviewer_id = null,
    claimed_at = null where r.attempt_id = saved.attempt_id;
  insert into placement_attempts_private.practical_audit (attempt_id, actor, action)
    values (saved.attempt_id, actor, 'released');
  return pg_catalog.jsonb_build_object('state', 'review_needed');
end
$$;
--> statement-breakpoint
-- What the current claimer reviews, or null for an unknown attempt: per
-- practical question its prompt, its rubric { key, observation } and the
-- learner's answer, with the stage and the due date. Never the learner.
create function placement_attempts_private.practical_detail(actor uuid, attempt uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.placement_practical_reviews%rowtype;
  stage text;
  questions jsonb;
begin
  if actor is null or attempt is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.hold_reviewer(actor);
  select * into saved from public.placement_practical_reviews r where r.attempt_id = attempt;
  if not found then return null; end if;
  if saved.state <> 'claimed' or saved.reviewer_id is distinct from actor then
    raise exception 'review_forbidden: practical review is not claimed by this reviewer';
  end if;
  select s.skill_scope -> 'inventory' ->> 'courseKey' into stage
    from public.placement_attempts a
    join placement_private.assessment_revisions s
      on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
   where a.id = saved.attempt_id;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'questionKey', q.question_key, 'prompt', q.prompt,
      'rubric', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'key', c.item ->> 'key', 'observation', c.item ->> 'observation')
            order by c.ord), '[]'::jsonb)
          from pg_catalog.jsonb_array_elements(q.rubric) with ordinality as c (item, ord)),
      'answer', p.answer) order by m.position), '[]'::jsonb)
    into questions
    from public.placement_practical_answers p
    join public.placement_attempts a on a.id = p.attempt_id
    join placement_private.assessment_questions m
      on m.assessment_key = a.assessment_key and m.assessment_revision = a.assessment_revision
     and m.question_key = p.question_key
    join placement_private.question_revisions q
      on q.question_key = p.question_key and q.revision = p.question_revision
   where p.attempt_id = saved.attempt_id;
  return pg_catalog.jsonb_build_object('attemptId', saved.attempt_id, 'stageKey', stage,
    'dueAt', saved.due_at, 'questions', questions);
end
$$;
--> statement-breakpoint
-- The claimer finalizes: criteria must name exactly every answered practical
-- question and, per question, exactly every rubric criterion key with a
-- boolean; feedback is null or at most 10 000 characters. The score is
-- round(100 x met / total, 2). record_result then stores the verdict with
-- source 'manual_review' (and on a pass the unlock) in this transaction; any
-- other answer than ok raises, so the whole finalize rolls back. userId,
-- stageKey and submittedAt are for the store only; the API never sends them.
create function placement_attempts_private.finalize_practical(actor uuid, attempt uuid,
  criteria jsonb, feedback text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.placement_practical_reviews%rowtype;
  total integer;
  met integer;
  score numeric(5, 2);
  recorded jsonb;
  stage text;
  sent timestamptz;
begin
  if actor is null or attempt is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.hold_reviewer(actor);
  select * into saved from public.placement_practical_reviews r
    where r.attempt_id = attempt for update;
  if not found then raise exception 'review_not_found: practical review'; end if;
  if saved.state = 'finalized' then
    raise exception 'review_conflict: practical review is already finalized';
  end if;
  if saved.state <> 'claimed' or saved.reviewer_id is distinct from actor then
    raise exception 'review_forbidden: practical review is not claimed by this reviewer';
  end if;
  -- Checked step by step, so no step reads a value of the wrong JSON type.
  if (feedback is not null and pg_catalog.char_length(feedback) > 10000)
    or criteria is null or pg_catalog.jsonb_typeof(criteria) <> 'object' then
    raise exception 'review_invalid: criteria do not match the rubric';
  end if;
  if exists (select k from pg_catalog.jsonb_object_keys(criteria) as k
      except select p.question_key from public.placement_practical_answers p
       where p.attempt_id = saved.attempt_id)
    or exists (select p.question_key from public.placement_practical_answers p
       where p.attempt_id = saved.attempt_id
      except select k from pg_catalog.jsonb_object_keys(criteria) as k) then
    raise exception 'review_invalid: criteria do not match the rubric';
  end if;
  if exists (select 1 from public.placement_practical_answers p
       where p.attempt_id = saved.attempt_id
         and pg_catalog.jsonb_typeof(criteria -> p.question_key) <> 'object') then
    raise exception 'review_invalid: criteria do not match the rubric';
  end if;
  if exists (select 1 from public.placement_practical_answers p
      join placement_private.question_revisions q
        on q.question_key = p.question_key and q.revision = p.question_revision
      cross join lateral pg_catalog.jsonb_each(criteria -> p.question_key) as given
     where p.attempt_id = saved.attempt_id
       and (pg_catalog.jsonb_typeof(given.value) <> 'boolean'
         or not exists (select 1 from pg_catalog.jsonb_array_elements(q.rubric) as c (item)
           where c.item ->> 'key' = given.key)))
    or exists (select 1 from public.placement_practical_answers p
      join placement_private.question_revisions q
        on q.question_key = p.question_key and q.revision = p.question_revision
      cross join lateral pg_catalog.jsonb_array_elements(q.rubric) as c (item)
     where p.attempt_id = saved.attempt_id
       and not ((criteria -> p.question_key) ? (c.item ->> 'key'))) then
    raise exception 'review_invalid: criteria do not match the rubric';
  end if;
  select pg_catalog.count(*), pg_catalog.count(*) filter (
      where (criteria -> p.question_key -> (c.item ->> 'key')) = 'true'::jsonb)
    into total, met
    from public.placement_practical_answers p
    join placement_private.question_revisions q
      on q.question_key = p.question_key and q.revision = p.question_revision
    cross join lateral pg_catalog.jsonb_array_elements(q.rubric) as c (item)
   where p.attempt_id = saved.attempt_id;
  if total = 0 then raise exception 'review_invalid: the rubric has no criterion'; end if;
  score := round(100.0 * met / total, 2);
  update public.placement_practical_reviews r set state = 'finalized', finalized_at = now(),
    criteria = finalize_practical.criteria, feedback = finalize_practical.feedback,
    practical_score = score
    where r.attempt_id = saved.attempt_id;
  insert into placement_attempts_private.practical_audit (attempt_id, actor, action)
    values (saved.attempt_id, actor, 'finalized');
  recorded := placement_attempts_private.record_result(saved.attempt_id, score,
    'manual_review', true);
  if recorded ->> 'outcome' is distinct from 'ok' then
    raise exception 'review_conflict: the placement result was not recorded';
  end if;
  select s.skill_scope -> 'inventory' ->> 'courseKey' into stage
    from public.placement_attempts a
    join placement_private.assessment_revisions s
      on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
   where a.id = saved.attempt_id;
  select pg_catalog.min(p.submitted_at) into sent from public.placement_practical_answers p
    where p.attempt_id = saved.attempt_id;
  return pg_catalog.jsonb_build_object('outcome', 'ok', 'verdict', recorded ->> 'verdict',
    'userId', saved.user_id, 'stageKey', stage, 'submittedAt', sent);
end
$$;
--> statement-breakpoint
revoke all on function placement_attempts_private.practical_questions(uuid, uuid),
  placement_attempts_private.submit_practical(uuid, uuid, jsonb),
  placement_attempts_private.practical_queue(uuid),
  placement_attempts_private.claim_practical(uuid, uuid),
  placement_attempts_private.release_practical(uuid, uuid),
  placement_attempts_private.practical_detail(uuid, uuid),
  placement_attempts_private.finalize_practical(uuid, uuid, jsonb, text)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function placement_attempts_private.practical_questions(uuid, uuid),
  placement_attempts_private.submit_practical(uuid, uuid, jsonb),
  placement_attempts_private.practical_queue(uuid),
  placement_attempts_private.claim_practical(uuid, uuid),
  placement_attempts_private.release_practical(uuid, uuid),
  placement_attempts_private.practical_detail(uuid, uuid),
  placement_attempts_private.finalize_practical(uuid, uuid, jsonb, text)
  to elzero_api;
