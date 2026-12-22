-- Planner week schedule, spaced-review due dates and milestone badges (#84c).
-- The owner reviews this migration before merge and applies it.
-- public.study_week_plans holds one recurring template of minutes per ISO
-- weekday (minutes[1] Monday to minutes[7] Sunday) per learner; learners
-- write their own row under RLS, as they do for user_preferences.
-- public.lesson_review_schedule holds the review step and due date of a
-- lesson flagged "review later"; a flagged lesson with no row is due today at
-- step 0, and turning the flag off deletes the row (trigger below).
-- public.learner_milestones records each Full Track threshold (10, 25, 50,
-- 100 percent) once, with the time first recorded; rows are insert-only.
-- Learners only read the last two tables; only the API role writes them,
-- through planner_private.save_review and planner_private.record_milestones.
-- No existing table, column, grant, policy or function changes, and nothing
-- is backfilled. The one new object on an existing table is the trigger
-- lesson_notes_review_cleared. Drizzle runs this file in one transaction, so
-- a failure changes nothing.
-- Down path (owner only). To pause the writes and keep the reads,
--   revoke execute on function planner_private.save_review(uuid, text, integer, integer, date, date), planner_private.record_milestones(uuid, integer[], text) from elzero_api;
--   revoke insert, update, delete on public.study_week_plans from authenticated;
-- and to restore, the matching grants:
--   grant execute on function planner_private.save_review(uuid, text, integer, integer, date, date), planner_private.record_milestones(uuid, integer[], text) to elzero_api;
--   grant insert, update, delete on public.study_week_plans to authenticated;
-- Full removal needs a separate reviewed migration that runs
--   drop trigger lesson_notes_review_cleared on public.lesson_notes;
--   drop schema planner_private cascade;
--   drop table public.lesson_review_schedule, public.study_week_plans, public.learner_milestones;
--   drop function public.learner_milestones_guard();
--   delete from drizzle.__drizzle_migrations where created_at = 1766966400000;
-- It deletes the week plans, review dates and recorded milestones; notes,
-- flags, streak and XP are untouched.
create table public.study_week_plans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  minutes integer[] not null check (
    array_ndims(minutes) = 1
    and cardinality(minutes) = 7
    and array_position(minutes, null) is null
    and 0 <= all (minutes)
    and 480 >= all (minutes)
  ),
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.study_week_plans enable row level security;
--> statement-breakpoint
alter table public.study_week_plans force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.study_week_plans
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant select, insert, update, delete on public.study_week_plans to authenticated;
--> statement-breakpoint
create policy study_week_plans_select_own on public.study_week_plans
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy study_week_plans_insert_own on public.study_week_plans
  for insert to authenticated with check (user_id = (select auth.uid()));
--> statement-breakpoint
create policy study_week_plans_update_own on public.study_week_plans
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
--> statement-breakpoint
create policy study_week_plans_delete_own on public.study_week_plans
  for delete to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create table public.lesson_review_schedule (
  user_id uuid not null,
  lesson_key text not null,
  step smallint not null check (step between 0 and 10),
  due_on date not null,
  last_reviewed_on date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_key),
  foreign key (user_id, lesson_key)
    references public.lesson_notes (user_id, lesson_key) on delete cascade
);
--> statement-breakpoint
alter table public.lesson_review_schedule enable row level security;
--> statement-breakpoint
alter table public.lesson_review_schedule force row level security;
--> statement-breakpoint
revoke all on public.lesson_review_schedule
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant select (user_id, lesson_key, step, due_on, last_reviewed_on, created_at, updated_at)
  on public.lesson_review_schedule to authenticated;
--> statement-breakpoint
create policy lesson_review_schedule_select_own on public.lesson_review_schedule
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy lesson_review_schedule_owner on public.lesson_review_schedule
  to current_user using (true) with check (true);
--> statement-breakpoint
create table public.learner_milestones (
  user_id uuid not null references auth.users (id) on delete cascade,
  threshold smallint not null check (threshold in (10, 25, 50, 100)),
  version_label text not null check (char_length(version_label) between 1 and 100),
  recorded_at timestamptz not null default now(),
  primary key (user_id, threshold)
);
--> statement-breakpoint
-- Rows never change, for every role. A direct DELETE is rejected too; only
-- the cascade from deleting the learner removes rows, which runs inside the
-- foreign key's own trigger (depth > 1).
create function public.learner_milestones_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'milestones_immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger learner_milestones_guard
  before update or delete on public.learner_milestones
  for each row execute function public.learner_milestones_guard();
--> statement-breakpoint
create trigger learner_milestones_truncate_guard
  before truncate on public.learner_milestones
  for each statement execute function public.learner_milestones_guard();
--> statement-breakpoint
revoke execute on function public.learner_milestones_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.learner_milestones enable row level security;
--> statement-breakpoint
alter table public.learner_milestones force row level security;
--> statement-breakpoint
revoke all on public.learner_milestones
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant select on public.learner_milestones to authenticated;
--> statement-breakpoint
create policy learner_milestones_select_own on public.learner_milestones
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy learner_milestones_owner on public.learner_milestones
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema planner_private;
--> statement-breakpoint
revoke all on schema planner_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Moves the actor's review schedule of a flagged lesson when its current step
-- (0 with no row) is expected_step; otherwise it writes nothing and returns
-- the current item. FOR SHARE keeps the flag until commit, and FOR UPDATE
-- serializes saves of one row. A concurrent first insert that lost the race
-- reads the winner's row and answers changed.
create function planner_private.save_review(actor uuid, lesson_key text,
  expected_step integer, new_step integer, due_on date, reviewed_on date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  stored public.lesson_review_schedule%rowtype;
  saved public.lesson_review_schedule%rowtype;
begin
  if actor is null or lesson_key is null or expected_step is null
    or new_step is null or due_on is null
    or char_length(lesson_key) not between 1 and 100
    or lesson_key !~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
    or expected_step not between 0 and 10 or new_step not between 0 and 10
    or (reviewed_on is not null and reviewed_on > due_on) then
    raise exception 'invalid review request';
  end if;
  perform 1 from public.lesson_notes n
    where n.user_id = actor and n.lesson_key = save_review.lesson_key
      and n.review_later
    for share;
  if not found then
    return jsonb_build_object('outcome', 'not_flagged');
  end if;
  select * into stored from public.lesson_review_schedule s
    where s.user_id = actor and s.lesson_key = save_review.lesson_key
    for update;
  if not found then
    if expected_step <> 0 then
      return jsonb_build_object('outcome', 'changed', 'item', jsonb_build_object(
        'step', 0, 'dueOn', null, 'lastReviewedOn', null));
    end if;
    insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on,
      last_reviewed_on)
      values (actor, save_review.lesson_key, new_step, save_review.due_on,
        reviewed_on)
      on conflict do nothing returning * into saved;
    if not found then
      select * into stored from public.lesson_review_schedule s
        where s.user_id = actor and s.lesson_key = save_review.lesson_key;
      return jsonb_build_object('outcome', 'changed', 'item', jsonb_build_object(
        'step', stored.step, 'dueOn', stored.due_on,
        'lastReviewedOn', stored.last_reviewed_on));
    end if;
  elsif stored.step <> expected_step then
    return jsonb_build_object('outcome', 'changed', 'item', jsonb_build_object(
      'step', stored.step, 'dueOn', stored.due_on,
      'lastReviewedOn', stored.last_reviewed_on));
  else
    update public.lesson_review_schedule s set step = new_step,
      due_on = save_review.due_on,
      last_reviewed_on = coalesce(reviewed_on, stored.last_reviewed_on),
      updated_at = now()
      where s.user_id = actor and s.lesson_key = save_review.lesson_key
      returning * into saved;
  end if;
  return jsonb_build_object('outcome', 'ok', 'item', jsonb_build_object(
    'step', saved.step, 'dueOn', saved.due_on,
    'lastReviewedOn', saved.last_reviewed_on));
end
$$;
--> statement-breakpoint
-- Records each reached threshold once; a threshold already recorded keeps its
-- first time and version label.
create function planner_private.record_milestones(actor uuid,
  thresholds integer[], version_label text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or thresholds is null or version_label is null
    or char_length(version_label) not between 1 and 100
    or exists (select 1 from pg_catalog.unnest(thresholds) t(v)
      where t.v is null or t.v not in (10, 25, 50, 100)) then
    raise exception 'invalid milestone request';
  end if;
  insert into public.learner_milestones (user_id, threshold, version_label)
    select actor, t.v, record_milestones.version_label
      from (select distinct u.v from pg_catalog.unnest(thresholds) u(v)) t
    on conflict do nothing;
end
$$;
--> statement-breakpoint
-- Turning "review later" off deletes the lesson's schedule, so a lesson
-- flagged again starts at step 0.
create function planner_private.clear_review_schedule() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  delete from public.lesson_review_schedule s
    where s.user_id = old.user_id and s.lesson_key = old.lesson_key;
  return null;
end
$$;
--> statement-breakpoint
create trigger lesson_notes_review_cleared
  after update of review_later on public.lesson_notes
  for each row when (old.review_later and not new.review_later)
  execute function planner_private.clear_review_schedule();
--> statement-breakpoint
revoke all on all functions in schema planner_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema planner_private to elzero_api;
--> statement-breakpoint
grant execute on function planner_private.save_review(uuid, text, integer, integer, date, date),
  planner_private.record_milestones(uuid, integer[], text)
  to elzero_api;
