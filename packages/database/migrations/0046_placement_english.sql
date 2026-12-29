-- Placement questions in Arabic and English (#41; the owner asked on 2026-12-29
-- that every placement test have an English version). A question keeps one key,
-- one draw and one answer; only its text has a second language:
-- - placement_private.question_revisions.prompt_en (new, nullable): the English
--   text of a question whose prompt is Arabic. A practical question's rubric
--   items may hold "observationEn" beside "observation" the same way.
-- - placement_attempts_private.attempt_questions.prompt_en (new, nullable): the
--   English text as drawn for the attempt.
-- - shuffle_choices(text, text) is dropped for shuffle_choices(text, text, text),
--   executable by no client role: one shuffle orders the choices of both texts,
--   so a letter means the same choice in both. Texts whose choices do not match
--   in number are left as they are.
-- - draw_questions, get_questions, practical_questions (0045) and
--   practical_detail (0045) are replaced with create or replace (same owner,
--   ACL, security definer and search path): they carry the English text along
--   as "promptEn" and "observationEn", and leave the key out when there is none.
-- Both texts are given together, so the page can change language without asking
-- again: no new draw, no lost answer, and the 3 draws in 24 hours count the same.
-- Questions without an English text behave as before. Loads no question. Drizzle
-- runs this file in one transaction.
-- Down path (owner only): docs/environments.md, "Placement English migration".
alter table placement_private.question_revisions
  add column prompt_en text null check (btrim(prompt_en) <> '');
--> statement-breakpoint
alter table placement_attempts_private.attempt_questions
  add column prompt_en text null check (btrim(prompt_en) <> '');
--> statement-breakpoint
-- The lettered choices that end a prompt, or null: a question, then 2 to 8
-- "A) text" lines in order from A. The same reading as promptChoices in the web app.
create function placement_attempts_private.prompt_choices(
  prompt text, out head text[], out choices text[])
language plpgsql immutable set search_path = '' as $$
declare
  lines text[] := pg_catalog.string_to_array(prompt, E'\n');
  last integer := pg_catalog.cardinality(lines);
  first integer := last + 1;
begin
  while first > 1 and lines[first - 1] ~ '^[A-H]\) .*\S\s*$' loop
    first := first - 1;
  end loop;
  if prompt is null or first = 1 or last - first + 1 not between 2 and 8 then return; end if;
  for i in first..last loop
    if pg_catalog.ascii(lines[i]) <> 65 + i - first then return; end if;
  end loop;
  head := lines[1:first - 1];
  choices := lines[first:last];
end
$$;
--> statement-breakpoint
-- Reorders the lettered choices of both texts the same way and moves the
-- expected letter with them. A prompt without such choices, an expected answer
-- that is not one of the letters, or an English text with another number of
-- choices is returned as it is.
create function placement_attempts_private.shuffle_choices(
  inout prompt text, inout prompt_en text, inout expected text)
language plpgsql volatile set search_path = '' as $$
declare
  ar record;
  en record;
  total integer;
  answer integer := pg_catalog.ascii(pg_catalog.upper(pg_catalog.btrim(expected))) - 64;
  mixed integer[];
begin
  select * into ar from placement_attempts_private.prompt_choices(prompt);
  select * into en from placement_attempts_private.prompt_choices(prompt_en);
  total := pg_catalog.cardinality(ar.choices);
  if expected is null or total is null
    or pg_catalog.char_length(pg_catalog.btrim(expected)) <> 1
    or answer not between 1 and total
    or (prompt_en is not null and pg_catalog.cardinality(en.choices) is distinct from total) then
    return;
  end if;
  mixed := array(select n from pg_catalog.generate_series(1, total) as n
    order by pg_catalog.random());
  for i in 1..total loop
    ar.head := ar.head || (pg_catalog.chr(64 + i) || pg_catalog.substr(ar.choices[mixed[i]], 2));
    if prompt_en is not null then
      en.head := en.head || (pg_catalog.chr(64 + i) || pg_catalog.substr(en.choices[mixed[i]], 2));
    end if;
  end loop;
  prompt := pg_catalog.array_to_string(ar.head, E'\n');
  prompt_en := pg_catalog.array_to_string(en.head, E'\n');
  expected := pg_catalog.chr(64 + pg_catalog.array_position(mixed, answer));
end
$$;
--> statement-breakpoint
-- The 0045 body, with the English text.
create or replace function placement_attempts_private.draw_questions() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  draw jsonb;
begin
  select s.skill_scope -> 'draw' into draw from placement_private.assessment_revisions s
    where s.assessment_key = new.assessment_key and s.revision = new.assessment_revision;
  if draw is null then
    insert into placement_attempts_private.attempt_questions
      (attempt_id, position, question_key, question_revision, kind, prompt, prompt_en, expected_answer)
      select new.id, m.position, q.question_key, q.revision, q.kind, q.prompt, q.prompt_en, q.expected_answer
        from placement_private.assessment_questions m
        join placement_private.question_revisions q
          on q.question_key = m.question_key and q.revision = m.question_revision
       where m.assessment_key = new.assessment_key
         and m.assessment_revision = new.assessment_revision;
    return null;
  end if;
  insert into placement_attempts_private.attempt_questions
    (attempt_id, position, question_key, question_revision, kind, prompt, prompt_en, expected_answer)
    with pool as materialized (
      select q.question_key, q.revision, q.kind, q.skill_keys[1] as skill, q.prompt,
        q.prompt_en, q.expected_answer, pg_catalog.random() as chance,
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
      d.question_key, d.revision, d.kind, mixed.prompt, mixed.prompt_en, mixed.expected
      from drawn d
      cross join lateral placement_attempts_private.shuffle_choices(
        d.prompt, d.prompt_en, d.expected_answer) as mixed;
  insert into placement_attempts_private.attempt_draws (attempt_id) values (new.id);
  return null;
end
$$;
--> statement-breakpoint
drop function placement_attempts_private.shuffle_choices(text, text);
--> statement-breakpoint
revoke execute on function placement_attempts_private.prompt_choices(text),
  placement_attempts_private.shuffle_choices(text, text, text)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- The 0045 body, with the English text where there is one.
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
      jsonb_strip_nulls(jsonb_build_object('questionKey', d.question_key,
        'prompt', d.prompt, 'promptEn', d.prompt_en))
      order by d.position), '[]'::jsonb))
    from placement_attempts_private.attempt_questions d
    where d.attempt_id = attempt and d.kind = 'theory');
end
$$;
--> statement-breakpoint
-- The 0045 body, with the English text where there is one.
create or replace function placement_attempts_private.practical_questions(actor uuid, attempt uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'questions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
          'questionKey', d.question_key, 'prompt', d.prompt, 'promptEn', d.prompt_en))
          order by d.position)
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
-- The 0045 body, with the English prompt and observations where there are some.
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
            'observationEn', c.item ->> 'observationEn')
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
