-- Placement projects (#41; the owner asked on 2026-12-29 that every placement
-- test end with one practical project that covers its course and the courses
-- before it, in place of two small tasks). A project is still one practical
-- question and one text answer; it needs two things the tables lacked:
-- - an answer may hold 60 000 characters (20 000 before), enough for the pages,
--   the style and the script of a small site: the check of
--   public.placement_practical_answers.answer and submit_practical (0045).
-- - practical_detail (0046) also returns, for a rubric item that has them,
--   "checks" (how the site can check it, data for the reviewer's page) and
--   "person" (it needs a person's judgment). Only the reviewer who holds the
--   review reads them; the learner's functions never return the rubric.
-- Both functions are replaced with create or replace (same owner, ACL, security
-- definer and search path). No stored answer changes, loads no question.
-- Drizzle runs this file in one transaction.
-- Down path (owner only): docs/environments.md, "Placement projects migration".
alter table public.placement_practical_answers
  drop constraint placement_practical_answers_answer_check;
--> statement-breakpoint
alter table public.placement_practical_answers
  add constraint placement_practical_answers_answer_check
  check (char_length(answer) between 1 and 60000 and btrim(answer) <> '');
--> statement-breakpoint
-- The 0045 body, with the higher limit.
create or replace function placement_attempts_private.submit_practical(actor uuid, attempt uuid, answers jsonb)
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
    from placement_attempts_private.attempt_questions d
   where d.attempt_id = stored.id and d.kind = 'practical';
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
     where pg_catalog.char_length(given ->> 'answer') not between 1 and 60000
        or (given ->> 'answer') !~ '\S')
    or (select pg_catalog.count(distinct given ->> 'questionKey')
          from pg_catalog.jsonb_array_elements(answers) as given) <> wanted
    or exists (
      select 1 from pg_catalog.jsonb_array_elements(answers) as given
       where not exists (
         select 1 from placement_attempts_private.attempt_questions d
          where d.attempt_id = stored.id
            and d.kind = 'practical' and d.question_key = given ->> 'questionKey')) then
    return pg_catalog.jsonb_build_object('outcome', 'invalid');
  end if;
  insert into public.placement_practical_answers
    (attempt_id, user_id, question_key, question_revision, answer)
    select stored.id, stored.user_id, d.question_key, d.question_revision, given ->> 'answer'
      from pg_catalog.jsonb_array_elements(answers) as given
      join placement_attempts_private.attempt_questions d
        on d.attempt_id = stored.id and d.question_key = given ->> 'questionKey';
  insert into public.placement_practical_reviews (attempt_id, user_id, due_at)
    values (stored.id, stored.user_id, now() + interval '72 hours');
  insert into placement_attempts_private.practical_audit (attempt_id, actor, action)
    values (stored.id, actor, 'submitted');
  return pg_catalog.jsonb_build_object('outcome', 'ok');
end
$$;
--> statement-breakpoint
-- The 0046 body, with the checks of a rubric item that has some.
create or replace function placement_attempts_private.practical_detail(actor uuid, attempt uuid)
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
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'questionKey', q.question_key, 'prompt', q.prompt, 'promptEn', q.prompt_en,
      'rubric', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'key', c.item ->> 'key', 'observation', c.item ->> 'observation',
            'observationEn', c.item ->> 'observationEn',
            'checks', c.item -> 'checks', 'person', c.item ->> 'person')
            order by c.ord), '[]'::jsonb)
          from pg_catalog.jsonb_array_elements(q.rubric) with ordinality as c (item, ord)),
      'answer', p.answer)) order by d.position), '[]'::jsonb)
    into questions
    from public.placement_practical_answers p
    join placement_attempts_private.attempt_questions d
      on d.attempt_id = p.attempt_id and d.question_key = p.question_key
    join placement_private.question_revisions q
      on q.question_key = p.question_key and q.revision = p.question_revision
   where p.attempt_id = saved.attempt_id;
  return pg_catalog.jsonb_build_object('attemptId', saved.attempt_id, 'stageKey', stage,
    'dueAt', saved.due_at, 'questions', questions);
end
$$;
