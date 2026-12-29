-- Random placement draws (#41; the owner asked on 2026-12-29 that every
-- attempt differ, so that a learner cannot look, leave and pass the questions
-- on). A reviewed assessment can now hold a larger pool and state how many
-- questions one attempt gets, in its skill scope:
--   "draw": { "theory": 20, "practical": 2 }
-- When an attempt starts, that many questions of each kind are drawn at
-- random, every first skill once before any skill twice, those the learner has
-- had least often first. Their order is random, and so is the order of a theory
-- question's lettered choices ("A) text" lines). The draw is stored with the
-- attempt and never changes.
-- Leaving changes the test (the owner's choice, same day): once the questions
-- of an open drawn attempt have been given, the next start closes that attempt
-- unscored and opens a new one with a new draw. An attempt whose questions were
-- never given (the answer to the start was lost) is still resumed. To keep a
-- learner from collecting the pool by restarting, a stage gives questions 3
-- times in 24 hours; then start_attempt answers retry_cooldown with the time
-- the oldest of the three is a day old, and the last attempt stays open.
-- An assessment without "draw" gives every question in its pinned order and
-- resumes its open attempt, as before. The changes, nothing else:
-- - placement_attempts_private.attempt_questions (new): the frozen questions
--   of each attempt, with the prompt as shown and the expected answer after
--   the shuffle. RLS enabled and forced, every grant revoked; only the
--   functions below read it. Rows go with their attempt (on delete cascade).
-- - placement_attempts_private.attempt_draws (new): one row per drawn attempt,
--   when its questions were first given and when it was closed by a restart.
--   The same RLS and grants.
-- - placement_attempts_private.shuffle_choices(text, text) (new) and
--   draw_questions() (new, the trigger function after an attempt is inserted),
--   executable by no client role.
-- - get_questions, submit_attempt (0014), practical_questions,
--   submit_practical and practical_detail (0040) are replaced with create or
--   replace (same owner, ACL, security definer and search path): they read the
--   attempt's own questions instead of every pinned one. get_questions also
--   notes the first time they are given, and both it and submit_attempt answer
--   not_found for a closed attempt. finalize_practical already works on the
--   answered questions.
-- - start_attempt (0019) is replaced the same way, with the restart above; its
--   result_pending answer now names the waiting attempt, so that the learner
--   can go back to its practical tasks.
-- Existing attempts are backfilled with every pinned question, unshuffled,
-- which is what they were shown. Drizzle runs this file in one transaction.
-- Down path (owner only): docs/environments.md, "Placement draw migration".
create table placement_attempts_private.attempt_questions (
  attempt_id uuid not null references public.placement_attempts (id) on delete cascade,
  position integer not null check (position > 0),
  question_key text not null,
  question_revision integer not null,
  kind text not null check (kind in ('theory', 'practical')),
  prompt text not null check (btrim(prompt) <> ''),
  expected_answer text null,
  primary key (attempt_id, question_key),
  unique (attempt_id, position),
  check ((kind = 'theory') = (expected_answer is not null)),
  foreign key (question_key, question_revision)
    references placement_private.question_revisions (question_key, revision)
);
--> statement-breakpoint
-- Update only: deleting a learner cascades through their attempts to these rows.
create trigger attempt_questions_guard
  before update on placement_attempts_private.attempt_questions
  for each row execute function placement_attempts_private.reject_change();
--> statement-breakpoint
alter table placement_attempts_private.attempt_questions enable row level security;
--> statement-breakpoint
alter table placement_attempts_private.attempt_questions force row level security;
--> statement-breakpoint
revoke all on placement_attempts_private.attempt_questions
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create policy attempt_questions_owner on placement_attempts_private.attempt_questions
  to current_user using (true) with check (true);
--> statement-breakpoint
create table placement_attempts_private.attempt_draws (
  attempt_id uuid primary key references public.placement_attempts (id) on delete cascade,
  given_at timestamptz null,
  closed_at timestamptz null check (closed_at is null or given_at is not null)
);
--> statement-breakpoint
alter table placement_attempts_private.attempt_draws enable row level security;
--> statement-breakpoint
alter table placement_attempts_private.attempt_draws force row level security;
--> statement-breakpoint
revoke all on placement_attempts_private.attempt_draws
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create policy attempt_draws_owner on placement_attempts_private.attempt_draws
  to current_user using (true) with check (true);
--> statement-breakpoint
insert into placement_attempts_private.attempt_questions
  (attempt_id, position, question_key, question_revision, kind, prompt, expected_answer)
  select a.id, m.position, q.question_key, q.revision, q.kind, q.prompt, q.expected_answer
    from public.placement_attempts a
    join placement_private.assessment_questions m
      on m.assessment_key = a.assessment_key and m.assessment_revision = a.assessment_revision
    join placement_private.question_revisions q
      on q.question_key = m.question_key and q.revision = m.question_revision;
--> statement-breakpoint
-- Reorders the lettered choices that end a theory prompt and moves the
-- expected letter with them. The same reading as promptChoices in the web app:
-- a question, then at least two "A) text" lines in order from A. Any other
-- prompt, or an expected answer that is not one of the letters, is returned
-- as it is.
create function placement_attempts_private.shuffle_choices(
  inout prompt text, inout expected text)
language plpgsql volatile set search_path = '' as $$
declare
  lines text[] := pg_catalog.string_to_array(prompt, E'\n');
  last integer := pg_catalog.cardinality(lines);
  first integer := last + 1;
  total integer;
  answer integer := pg_catalog.ascii(pg_catalog.upper(pg_catalog.btrim(expected))) - 64;
  mixed integer[];
  shuffled text[];
begin
  while first > 1 and lines[first - 1] ~ '^[A-H]\) .*\S\s*$' loop
    first := first - 1;
  end loop;
  total := last - first + 1;
  if expected is null or total < 2 or total > 8 or first = 1
    or pg_catalog.char_length(pg_catalog.btrim(expected)) <> 1
    or answer not between 1 and total then
    return;
  end if;
  for i in 1..total loop
    if pg_catalog.ascii(lines[first + i - 1]) <> 64 + i then return; end if;
  end loop;
  mixed := array(select n from pg_catalog.generate_series(1, total) as n
    order by pg_catalog.random());
  shuffled := lines[1:first - 1];
  for i in 1..total loop
    shuffled := shuffled || (pg_catalog.chr(64 + i)
      || pg_catalog.substr(lines[first + mixed[i] - 1], 2));
    if mixed[i] = answer then expected := pg_catalog.chr(64 + i); end if;
  end loop;
  prompt := pg_catalog.array_to_string(shuffled, E'\n');
end
$$;
--> statement-breakpoint
-- Draws the questions of a new attempt, in the transaction that starts it.
create function placement_attempts_private.draw_questions() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  draw jsonb;
begin
  select s.skill_scope -> 'draw' into draw from placement_private.assessment_revisions s
    where s.assessment_key = new.assessment_key and s.revision = new.assessment_revision;
  if draw is null then
    insert into placement_attempts_private.attempt_questions
      (attempt_id, position, question_key, question_revision, kind, prompt, expected_answer)
      select new.id, m.position, q.question_key, q.revision, q.kind, q.prompt, q.expected_answer
        from placement_private.assessment_questions m
        join placement_private.question_revisions q
          on q.question_key = m.question_key and q.revision = m.question_revision
       where m.assessment_key = new.assessment_key
         and m.assessment_revision = new.assessment_revision;
    return null;
  end if;
  insert into placement_attempts_private.attempt_questions
    (attempt_id, position, question_key, question_revision, kind, prompt, expected_answer)
    with pool as materialized (
      select q.question_key, q.revision, q.kind, q.skill_keys[1] as skill, q.prompt,
        q.expected_answer, pg_catalog.random() as chance,
        (select pg_catalog.count(*) from placement_attempts_private.attempt_questions d
          join public.placement_attempts a on a.id = d.attempt_id
         where a.user_id = new.user_id and d.question_key = q.question_key) as seen
        from placement_private.assessment_questions m
        join placement_private.question_revisions q
          on q.question_key = m.question_key and q.revision = m.question_revision
       where m.assessment_key = new.assessment_key
         and m.assessment_revision = new.assessment_revision
    ), turns as (
      select p.*, pg_catalog.row_number() over (
        partition by p.kind, p.skill order by p.seen, p.chance) as turn
        from pool p
    ), places as (
      select t.*, pg_catalog.row_number() over (
        partition by t.kind order by t.turn, t.seen, t.chance) as place
        from turns t
    ), drawn as materialized (
      select l.*, pg_catalog.random() as slot from places l
       where l.place <= (draw ->> l.kind)::integer
    )
    select new.id, pg_catalog.row_number() over (order by d.slot, d.question_key),
      d.question_key, d.revision, d.kind, mixed.prompt, mixed.expected
      from drawn d
      cross join lateral placement_attempts_private.shuffle_choices(
        d.prompt, d.expected_answer) as mixed;
  insert into placement_attempts_private.attempt_draws (attempt_id) values (new.id);
  return null;
end
$$;
--> statement-breakpoint
revoke execute on function placement_attempts_private.shuffle_choices(text, text),
  placement_attempts_private.draw_questions()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create trigger placement_attempts_draw
  after insert on public.placement_attempts
  for each row execute function placement_attempts_private.draw_questions();
--> statement-breakpoint
-- The theory prompts drawn for an owned attempt in their stored order, or null;
-- the first time is noted. Expected answers, rubrics, skill keys and practical
-- questions are never returned.
create or replace function placement_attempts_private.get_questions(actor uuid, attempt uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform 1 from public.placement_attempts a
    where a.id = attempt and a.user_id = actor
      and not exists (select 1 from placement_attempts_private.attempt_draws w
        where w.attempt_id = a.id and w.closed_at is not null);
  if not found then return null; end if;
  update placement_attempts_private.attempt_draws w set given_at = now()
    where w.attempt_id = attempt and w.given_at is null;
  return (select jsonb_build_object('questions', coalesce(jsonb_agg(
      jsonb_build_object('questionKey', d.question_key, 'prompt', d.prompt)
      order by d.position), '[]'::jsonb))
    from placement_attempts_private.attempt_questions d
    where d.attempt_id = attempt and d.kind = 'theory');
end
$$;
--> statement-breakpoint
-- The 0014 body, scoring against the attempt's own questions and letters.
create or replace function placement_attempts_private.submit_attempt(actor uuid, attempt uuid, answers jsonb)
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
  if exists (select 1 from placement_attempts_private.attempt_draws w
    where w.attempt_id = stored.id and w.closed_at is not null) then
    return jsonb_build_object('outcome', 'not_found');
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
      select 1 from placement_attempts_private.attempt_questions d
      where d.attempt_id = stored.id
        and d.kind = 'theory' and d.question_key = given ->> 'questionKey')
  ) then
    return jsonb_build_object('outcome', 'invalid_answers');
  end if;
  insert into placement_attempts_private.attempt_answers (attempt_id, question_key, question_revision, answer, correct)
    select stored.id, d.question_key, d.question_revision, given ->> 'answer',
      placement_attempts_private.normalize_answer(given ->> 'answer')
        = placement_attempts_private.normalize_answer(d.expected_answer)
    from jsonb_array_elements(answers) as given
    join placement_attempts_private.attempt_questions d
      on d.attempt_id = stored.id and d.question_key = given ->> 'questionKey';
  select count(*) into total
    from placement_attempts_private.attempt_questions d
    where d.attempt_id = stored.id and d.kind = 'theory';
  select count(*) into correct from placement_attempts_private.attempt_answers r
    where r.attempt_id = stored.id and r.correct;
  score := case when total = 0 then 0 else round(100.0 * correct / total, 2) end;
  update public.placement_attempts set theory_score = score, submitted_at = now()
    where id = stored.id;
  return jsonb_build_object('outcome', 'ok', 'attempt', placement_attempts_private.attempt_json(stored.id));
end
$$;
--> statement-breakpoint
-- The 0019 body: an open attempt whose questions were given is closed and a new
-- one drawn, at most 3 times in 24 hours.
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
  given timestamptz[];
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
      and not exists (select 1 from placement_attempts_private.attempt_draws w
        where w.attempt_id = a.id and w.closed_at is not null)
    order by a.created_at desc, a.id
    limit 1
    for update of a;
  if pending.id is not null then
    if pending.submitted_at is not null then
      return jsonb_build_object('outcome', 'result_pending', 'attemptId', pending.id);
    end if;
    if not exists (select 1 from placement_attempts_private.attempt_draws w
      where w.attempt_id = pending.id and w.given_at is not null) then
      return jsonb_build_object('outcome', 'ok', 'attempt', placement_attempts_private.attempt_json(pending.id));
    end if;
  end if;
  -- At most 3 draws given for this stage in 24 hours.
  select array_agg(w.given_at order by w.given_at desc) into given
    from placement_attempts_private.attempt_draws w
    join public.placement_attempts a on a.id = w.attempt_id
    join placement_private.assessment_revisions s
      on s.assessment_key = a.assessment_key and s.revision = a.assessment_revision
    where a.user_id = actor and w.given_at > now() - interval '24 hours'
      and s.skill_scope -> 'inventory' ->> 'courseKey' = start_attempt.stage_key;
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
  if cardinality(given) >= 3 then
    return jsonb_build_object('outcome', 'retry_cooldown',
      'retryEligibleAt', given[3] + interval '24 hours');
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
  update placement_attempts_private.attempt_draws w set closed_at = now()
    where w.attempt_id = pending.id;
  insert into public.placement_attempts (user_id, assessment_key, assessment_revision, config_version)
    values (actor, chosen_key, chosen_revision, chosen_config)
    returning id into created;
  return jsonb_build_object('outcome', 'ok', 'attempt', placement_attempts_private.attempt_json(created));
end
$$;
--> statement-breakpoint
-- The 0040 body, listing the attempt's own practical questions.
create or replace function placement_attempts_private.practical_questions(actor uuid, attempt uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'questions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'questionKey', d.question_key, 'prompt', d.prompt) order by d.position)
        from placement_attempts_private.attempt_questions d
       where d.attempt_id = a.id and d.kind = 'practical'), '[]'::jsonb),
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
-- The 0040 body, wanting exactly the attempt's own practical questions.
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
     where pg_catalog.char_length(given ->> 'answer') not between 1 and 20000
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
-- The 0040 body, in the attempt's own order.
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
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'questionKey', q.question_key, 'prompt', q.prompt,
      'rubric', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'key', c.item ->> 'key', 'observation', c.item ->> 'observation')
            order by c.ord), '[]'::jsonb)
          from pg_catalog.jsonb_array_elements(q.rubric) with ordinality as c (item, ord)),
      'answer', p.answer) order by d.position), '[]'::jsonb)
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
