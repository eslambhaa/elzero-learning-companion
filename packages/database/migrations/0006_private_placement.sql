create schema placement_private;
--> statement-breakpoint
create table placement_private.assessment_revisions (
  assessment_key text not null check (assessment_key ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  revision integer not null check (revision > 0),
  skill_scope jsonb not null check (
    jsonb_typeof(skill_scope) = 'object'
    and skill_scope ? 'inventory' and jsonb_typeof(skill_scope -> 'inventory') = 'object'
    and skill_scope ? 'skills' and jsonb_typeof(skill_scope -> 'skills') = 'array'
    and skill_scope -> 'skills' <> '[]'::jsonb
  ),
  review_state text not null default 'draft' check (review_state in ('draft', 'reviewed')),
  primary key (assessment_key, revision)
);
--> statement-breakpoint
create table placement_private.question_revisions (
  question_key text not null check (question_key ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  revision integer not null check (revision > 0),
  kind text not null check (kind in ('theory', 'practical')),
  skill_keys text[] not null check (
    coalesce(array_ndims(skill_keys), 0) = 1 and array_position(skill_keys, null) is null
  ),
  prompt text not null check (btrim(prompt) <> ''),
  expected_answer text,
  rubric jsonb,
  primary key (question_key, revision),
  check (
    (kind = 'theory' and expected_answer is not null and btrim(expected_answer) <> '' and rubric is null)
    or (kind = 'practical' and expected_answer is null and rubric is not null
        and jsonb_typeof(rubric) = 'array' and rubric <> '[]'::jsonb)
  )
);
--> statement-breakpoint
create table placement_private.assessment_questions (
  assessment_key text not null,
  assessment_revision integer not null,
  position integer not null check (position > 0),
  question_key text not null,
  question_revision integer not null,
  primary key (assessment_key, assessment_revision, position),
  unique (assessment_key, assessment_revision, question_key),
  foreign key (assessment_key, assessment_revision)
    references placement_private.assessment_revisions (assessment_key, revision),
  foreign key (question_key, question_revision)
    references placement_private.question_revisions (question_key, revision)
);
--> statement-breakpoint
create function placement_private.guard_assessment_revision() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    if new.review_state <> 'draft' then
      raise exception 'placement assessment must start as a draft' using errcode = '55000';
    end if;
    return new;
  end if;

  if old.review_state = 'reviewed' or
    (new.assessment_key, new.revision, new.skill_scope) is distinct from
    (old.assessment_key, old.revision, old.skill_scope) then
    raise exception 'placement assessment revision is immutable' using errcode = '55000';
  end if;

  if new.review_state = 'reviewed' and not exists (
    select 1 from placement_private.assessment_questions
    where assessment_key = old.assessment_key and assessment_revision = old.revision
  ) then
    raise exception 'placement assessment has no questions' using errcode = '55000';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create function placement_private.attach_question_revision() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  -- A tuple update serializes this insert with review, even at Repeatable Read.
  -- The assessment guard rejects the update if review won. The FK checks existence.
  update placement_private.assessment_revisions
  set review_state = 'draft'
  where assessment_key = new.assessment_key and revision = new.assessment_revision;
  return new;
end
$$;
--> statement-breakpoint
create function placement_private.reject_revision_change() returns trigger
  language plpgsql set search_path = pg_catalog as $$
begin
  raise exception 'placement revision data is immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger assessment_review_guard
  before insert or update on placement_private.assessment_revisions
  for each row execute function placement_private.guard_assessment_revision();
--> statement-breakpoint
create trigger assessment_question_attachment
  before insert on placement_private.assessment_questions
  for each row execute function placement_private.attach_question_revision();
--> statement-breakpoint
create trigger assessment_delete_guard
  before delete on placement_private.assessment_revisions
  for each row execute function placement_private.reject_revision_change();
--> statement-breakpoint
create trigger question_revision_guard
  before update or delete on placement_private.question_revisions
  for each row execute function placement_private.reject_revision_change();
--> statement-breakpoint
create trigger assessment_membership_guard
  before update or delete on placement_private.assessment_questions
  for each row execute function placement_private.reject_revision_change();
--> statement-breakpoint
create trigger assessments_truncate_guard before truncate on placement_private.assessment_revisions
  for each statement execute function placement_private.reject_revision_change();
--> statement-breakpoint
create trigger questions_truncate_guard before truncate on placement_private.question_revisions
  for each statement execute function placement_private.reject_revision_change();
--> statement-breakpoint
create trigger membership_truncate_guard before truncate on placement_private.assessment_questions
  for each statement execute function placement_private.reject_revision_change();
--> statement-breakpoint
alter table placement_private.assessment_revisions enable row level security;
--> statement-breakpoint
alter table placement_private.assessment_revisions force row level security;
--> statement-breakpoint
alter table placement_private.question_revisions enable row level security;
--> statement-breakpoint
alter table placement_private.question_revisions force row level security;
--> statement-breakpoint
alter table placement_private.assessment_questions enable row level security;
--> statement-breakpoint
alter table placement_private.assessment_questions force row level security;
--> statement-breakpoint
-- The migration role owns the schema and tables. These policies also allow that
-- owner to work under forced RLS if it does not have BYPASSRLS.
create policy assessment_owner on placement_private.assessment_revisions
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy question_owner on placement_private.question_revisions
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy membership_owner on placement_private.assessment_questions
  to current_user using (true) with check (true);
--> statement-breakpoint
revoke all on schema placement_private
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
revoke all on all tables in schema placement_private
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
revoke all on all functions in schema placement_private
  from public, anon, authenticated, elzero_api, service_role;
