-- Manual rubric review of assignment submissions (B021). Reviews are done by
-- people only: a user with the reviewer permission claims a review, scores it
-- on an approved rubric version and finalizes it. A finalized review never
-- changes; the learner may appeal once per submission and a different
-- reviewer handles the appeal. Learners read only safe columns of their own
-- rows. Only the API role writes, through the functions below, with the actor
-- supplied by the server. Grants and rubric approval are operator-only.
-- Deleting an account cascades: there is no delete-blocking trigger. The
-- threshold and rubric v1 mirror manualReviewConfig in @elzero/shared.
create table public.review_rubric_versions (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create table public.review_rubric_criteria (
  rubric_version_id uuid not null references public.review_rubric_versions (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{0,63}$'),
  max_points integer not null check (max_points between 1 and 100),
  position integer not null check (position > 0),
  primary key (rubric_version_id, key),
  unique (rubric_version_id, position)
);
--> statement-breakpoint
create table public.manual_review_config (
  version integer primary key check (version > 0),
  pass_threshold integer not null check (pass_threshold between 0 and 100),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create table public.manual_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  submission_id uuid not null references public.assignment_submissions (id) on delete cascade,
  reason text not null check (reason in ('project_submission', 'check_failed', 'appeal')),
  state text not null default 'review_needed'
    check (state in ('review_needed', 'audit', 'finalized')),
  -- A target only; nothing enforces it.
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz null,
  finalized_at timestamptz null,
  reviewer_id uuid null references auth.users (id) on delete set null,
  rubric_version_id uuid null references public.review_rubric_versions (id) on delete restrict,
  config_version integer null references public.manual_review_config (version) on delete restrict,
  scores jsonb null check (scores is null or jsonb_typeof(scores) = 'object'),
  feedback text null check (char_length(feedback) <= 10000),
  total integer null check (total between 0 and 100),
  verdict text null check (verdict in ('pass', 'fail')),
  original_review_id uuid null unique references public.manual_reviews (id) on delete cascade,
  check ((reason = 'appeal') = (original_review_id is not null)),
  check ((state = 'finalized') = (finalized_at is not null)),
  check (state <> 'finalized' or (total is not null and verdict is not null
    and config_version is not null)),
  check (state = 'review_needed' or (scores is not null and rubric_version_id is not null)),
  -- One review per submission and reason, so at most one appeal per attempt.
  unique (submission_id, reason)
);
--> statement-breakpoint
create index manual_reviews_user on public.manual_reviews (user_id, created_at);
--> statement-breakpoint
create index manual_reviews_queue on public.manual_reviews (state, due_at);
--> statement-breakpoint
create table public.manual_review_audit (
  id bigint generated always as identity primary key,
  review_id uuid not null references public.manual_reviews (id) on delete cascade,
  actor uuid null references auth.users (id) on delete set null,
  action text not null check (action in ('created', 'claimed', 'scored', 'finalized',
    'appeal_opened', 'appeal_assigned')),
  from_state text null,
  to_state text not null,
  at timestamptz not null default clock_timestamp()
);
--> statement-breakpoint
create index manual_review_audit_review on public.manual_review_audit (review_id, at, id);
--> statement-breakpoint
create schema manual_review_private;
--> statement-breakpoint
revoke all on schema manual_review_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create table manual_review_private.reviewers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now()
);
--> statement-breakpoint
create table manual_review_private.reviewer_audit (
  id bigint generated always as identity primary key,
  action text not null check (action in ('grant', 'revoke')),
  operator_name name not null,
  target_user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default clock_timestamp()
);
--> statement-breakpoint
-- Approved rubric versions and their criteria never change; a change is a
-- new version.
create function manual_review_private.guard_rubric_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'approved' then
    raise exception 'review_invalid: approved rubric versions are immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.id <> old.id or new.version <> old.version then
    raise exception 'review_invalid: rubric identity is immutable';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger review_rubric_versions_guard before update or delete
  on public.review_rubric_versions for each row
  execute function manual_review_private.guard_rubric_version();
--> statement-breakpoint
create function manual_review_private.guard_rubric_criteria() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.review_rubric_versions v
    where v.status = 'approved' and v.id in (
      case when tg_op = 'INSERT' then null else old.rubric_version_id end,
      case when tg_op = 'DELETE' then null else new.rubric_version_id end)) then
    raise exception 'review_invalid: approved rubric versions are immutable';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger review_rubric_criteria_guard before insert or update or delete
  on public.review_rubric_criteria for each row
  execute function manual_review_private.guard_rubric_criteria();
--> statement-breakpoint
create function manual_review_private.reject_config_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'review_invalid: review config versions are immutable';
end
$$;
--> statement-breakpoint
create trigger manual_review_config_immutable before update or delete
  on public.manual_review_config for each row
  execute function manual_review_private.reject_config_change();
--> statement-breakpoint
-- A finalized review is immutable, even for the owner. Updates only: deletes
-- (account cascades) pass. The one allowed change is the reviewer reference
-- becoming null when the reviewer's account is deleted.
create function manual_review_private.guard_finalized_review() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.state = 'finalized' and not (new.reviewer_id is null
    and (to_jsonb(new) - 'reviewer_id') = (to_jsonb(old) - 'reviewer_id')) then
    raise exception 'review_conflict: finalized reviews are immutable';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger manual_reviews_finalized_immutable before update
  on public.manual_reviews for each row
  execute function manual_review_private.guard_finalized_review();
--> statement-breakpoint
insert into public.review_rubric_versions (version, status) values (1, 'draft');
--> statement-breakpoint
insert into public.review_rubric_criteria (rubric_version_id, key, max_points, position)
  select v.id, c.key, c.max_points, c.position
  from public.review_rubric_versions v,
    (values ('correctness', 40, 1), ('structure_semantics', 25, 2),
      ('styling_responsive', 20, 3), ('code_quality', 15, 4)) as c (key, max_points, position)
  where v.version = 1;
--> statement-breakpoint
update public.review_rubric_versions set status = 'approved' where version = 1;
--> statement-breakpoint
insert into public.manual_review_config (version, pass_threshold) values (1, 70);
--> statement-breakpoint
alter table public.review_rubric_versions enable row level security;
--> statement-breakpoint
alter table public.review_rubric_versions force row level security;
--> statement-breakpoint
alter table public.review_rubric_criteria enable row level security;
--> statement-breakpoint
alter table public.review_rubric_criteria force row level security;
--> statement-breakpoint
alter table public.manual_review_config enable row level security;
--> statement-breakpoint
alter table public.manual_review_config force row level security;
--> statement-breakpoint
alter table public.manual_reviews enable row level security;
--> statement-breakpoint
alter table public.manual_reviews force row level security;
--> statement-breakpoint
alter table public.manual_review_audit enable row level security;
--> statement-breakpoint
alter table public.manual_review_audit force row level security;
--> statement-breakpoint
alter table manual_review_private.reviewers enable row level security;
--> statement-breakpoint
alter table manual_review_private.reviewers force row level security;
--> statement-breakpoint
alter table manual_review_private.reviewer_audit enable row level security;
--> statement-breakpoint
alter table manual_review_private.reviewer_audit force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.review_rubric_versions, public.review_rubric_criteria,
  public.manual_review_config, public.manual_reviews, public.manual_review_audit,
  manual_review_private.reviewers, manual_review_private.reviewer_audit
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- The rubric and threshold are public to signed-in learners.
grant select on public.review_rubric_versions, public.review_rubric_criteria,
  public.manual_review_config to authenticated;
--> statement-breakpoint
create policy review_rubric_versions_read on public.review_rubric_versions
  for select to authenticated using (true);
--> statement-breakpoint
create policy review_rubric_criteria_read on public.review_rubric_criteria
  for select to authenticated using (true);
--> statement-breakpoint
create policy manual_review_config_read on public.manual_review_config
  for select to authenticated using (true);
--> statement-breakpoint
-- Learners see the state of their own reviews, never scores, feedback or the
-- reviewer; the finalized result comes from learner_review.
grant select (id, user_id, submission_id, reason, state, due_at, created_at,
  finalized_at, original_review_id) on public.manual_reviews to authenticated;
--> statement-breakpoint
create policy manual_reviews_select_own on public.manual_reviews
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions and
-- triggers work under forced RLS if that owner does not have BYPASSRLS.
create policy review_rubric_versions_owner on public.review_rubric_versions
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy review_rubric_criteria_owner on public.review_rubric_criteria
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy manual_review_config_owner on public.manual_review_config
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy manual_reviews_owner on public.manual_reviews
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy manual_review_audit_owner on public.manual_review_audit
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy reviewers_owner on manual_review_private.reviewers
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy reviewer_audit_owner on manual_review_private.reviewer_audit
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Operator only: grants or revokes the reviewer permission, with an audit row.
create function manual_review_private.set_reviewer(target uuid, enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> current_user or target is null or enabled is null then
    raise exception 'review_invalid: invalid reviewer operation';
  end if;
  if enabled then
    insert into manual_review_private.reviewers (user_id)
      values (target) on conflict do nothing;
  else
    delete from manual_review_private.reviewers where user_id = target;
  end if;
  if not found then return false; end if;
  insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id)
    values (case when enabled then 'grant' else 'revoke' end, session_user, target);
  return true;
end
$$;
--> statement-breakpoint
-- Operator only: approves a draft rubric version, which then never changes.
create function manual_review_private.approve_rubric(target_version integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> current_user or target_version is null then
    raise exception 'review_invalid: invalid rubric operation';
  end if;
  update public.review_rubric_versions set status = 'approved'
    where version = target_version and status = 'draft';
  if not found then raise exception 'review_not_found: draft rubric version'; end if;
  return true;
end
$$;
--> statement-breakpoint
-- FOR SHARE keeps the permission valid through commit: a revoke waits for an
-- in-flight action, and any later action sees the revoke.
create function manual_review_private.hold_reviewer(actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from manual_review_private.reviewers where user_id = actor for share;
  if not found then raise exception 'review_forbidden: reviewer permission required'; end if;
end
$$;
--> statement-breakpoint
create function manual_review_private.write_audit(review uuid, actor uuid,
  act text, from_s text, to_s text) returns void
language sql set search_path = '' as $$
  insert into public.manual_review_audit (review_id, actor, action, from_state, to_state)
    values (review, actor, act, from_s, to_s)
$$;
--> statement-breakpoint
-- Opens a review for a submission (project submission or failed automated
-- check). The same submission and reason return the stored review.
create function manual_review_private.open_review(submission uuid, review_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  saved public.manual_reviews%rowtype;
begin
  if submission is null or review_reason is null
    or review_reason not in ('project_submission', 'check_failed') then
    raise exception 'review_invalid: invalid review request';
  end if;
  select s.user_id into owner_id from public.assignment_submissions s where s.id = submission;
  if not found then raise exception 'review_not_found: submission'; end if;
  insert into public.manual_reviews (user_id, submission_id, reason, due_at)
    values (owner_id, submission, review_reason, now() + interval '72 hours')
    on conflict (submission_id, reason) do nothing returning * into saved;
  if found then
    perform manual_review_private.write_audit(saved.id, null, 'created', null, saved.state);
    return to_jsonb(saved);
  end if;
  select * into saved from public.manual_reviews r
    where r.submission_id = submission and r.reason = review_reason;
  return to_jsonb(saved);
end
$$;
--> statement-breakpoint
-- Locks a review for a reviewer action after checking the permission.
create function manual_review_private.lock_for_reviewer(actor uuid, review uuid)
returns public.manual_reviews language plpgsql set search_path = '' as $$
declare
  saved public.manual_reviews%rowtype;
begin
  if actor is null or review is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.hold_reviewer(actor);
  select * into saved from public.manual_reviews r where r.id = review for update;
  if not found then raise exception 'review_not_found: review'; end if;
  if saved.user_id = actor then
    raise exception 'review_forbidden: reviewers cannot review their own submission';
  end if;
  return saved;
end
$$;
--> statement-breakpoint
-- Assigns the review to the reviewer and pins an approved rubric version
-- (null: the latest approved version). An appeal goes to a reviewer other
-- than the one who finalized the original review.
create function manual_review_private.claim_review(actor uuid, review uuid, rubric integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.manual_reviews%rowtype;
  rubric_id uuid;
begin
  saved := manual_review_private.lock_for_reviewer(actor, review);
  if saved.reason = 'appeal' and exists (select 1 from public.manual_reviews o
    where o.id = saved.original_review_id and o.reviewer_id = actor) then
    raise exception 'review_forbidden: an appeal needs a different reviewer';
  end if;
  if saved.state <> 'review_needed' then
    raise exception 'review_conflict: review is already in progress';
  end if;
  if saved.reviewer_id is not null then
    if saved.reviewer_id = actor then return to_jsonb(saved); end if;
    raise exception 'review_conflict: review is claimed by another reviewer';
  end if;
  select v.id into rubric_id from public.review_rubric_versions v
    where v.status = 'approved' and (rubric is null or v.version = rubric)
      and exists (select 1 from public.review_rubric_criteria c where c.rubric_version_id = v.id)
    order by v.version desc limit 1;
  if rubric_id is null then raise exception 'review_invalid: rubric is not approved'; end if;
  update public.manual_reviews r set reviewer_id = actor, rubric_version_id = rubric_id,
    claimed_at = now() where r.id = saved.id returning * into saved;
  perform manual_review_private.write_audit(saved.id, actor,
    case when saved.reason = 'appeal' then 'appeal_assigned' else 'claimed' end,
    saved.state, saved.state);
  return to_jsonb(saved);
end
$$;
--> statement-breakpoint
-- Saves a full score set on the pinned rubric and the feedback. The review
-- moves to audit (in progress); the learner sees none of it yet.
create function manual_review_private.save_scores(actor uuid, review uuid,
  review_scores jsonb, review_feedback text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.manual_reviews%rowtype;
  previous text;
begin
  saved := manual_review_private.lock_for_reviewer(actor, review);
  if saved.reviewer_id is distinct from actor then
    raise exception 'review_forbidden: review is not claimed by this reviewer';
  end if;
  if saved.state = 'finalized' then
    raise exception 'review_conflict: finalized reviews are immutable';
  end if;
  if review_feedback is null or char_length(review_feedback) > 10000
    or review_scores is null or jsonb_typeof(review_scores) <> 'object'
    or (select count(*) from jsonb_object_keys(review_scores))
      <> (select count(*) from public.review_rubric_criteria c
          where c.rubric_version_id = saved.rubric_version_id)
    or exists (select 1 from public.review_rubric_criteria c
      where c.rubric_version_id = saved.rubric_version_id and not coalesce(
        case when jsonb_typeof(review_scores -> c.key) = 'number' then
          (review_scores ->> c.key)::numeric = trunc((review_scores ->> c.key)::numeric)
          and (review_scores ->> c.key)::numeric between 0 and c.max_points
        end, false)) then
    raise exception 'review_invalid: scores do not match the rubric';
  end if;
  previous := saved.state;
  update public.manual_reviews r set scores = review_scores, feedback = review_feedback,
    state = 'audit' where r.id = saved.id returning * into saved;
  perform manual_review_private.write_audit(saved.id, actor, 'scored', previous, saved.state);
  return to_jsonb(saved);
end
$$;
--> statement-breakpoint
-- Totals the scores and applies the latest pass threshold. Final.
create function manual_review_private.finalize_review(actor uuid, review uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.manual_reviews%rowtype;
  config public.manual_review_config%rowtype;
  sum_points integer;
begin
  saved := manual_review_private.lock_for_reviewer(actor, review);
  if saved.reviewer_id is distinct from actor then
    raise exception 'review_forbidden: review is not claimed by this reviewer';
  end if;
  if saved.state = 'finalized' then
    raise exception 'review_conflict: review is already finalized';
  end if;
  if saved.state <> 'audit' or saved.scores is null then
    raise exception 'review_invalid: review has no scores';
  end if;
  select * into config from public.manual_review_config order by version desc limit 1;
  select sum((saved.scores ->> c.key)::integer) into sum_points
    from public.review_rubric_criteria c where c.rubric_version_id = saved.rubric_version_id;
  update public.manual_reviews r set state = 'finalized', finalized_at = now(),
    total = sum_points, config_version = config.version,
    verdict = case when sum_points >= config.pass_threshold then 'pass' else 'fail' end
    where r.id = saved.id returning * into saved;
  perform manual_review_private.write_audit(saved.id, actor, 'finalized', 'audit', saved.state);
  return to_jsonb(saved);
end
$$;
--> statement-breakpoint
-- The learner's single appeal of a finalized review: a new linked review.
create function manual_review_private.appeal_review(actor uuid, review uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  original public.manual_reviews%rowtype;
  saved public.manual_reviews%rowtype;
begin
  if actor is null or review is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  select * into original from public.manual_reviews r
    where r.id = review and r.user_id = actor for update;
  if not found then raise exception 'review_not_found: review'; end if;
  if original.state <> 'finalized' then
    raise exception 'review_conflict: only a finalized review can be appealed';
  end if;
  insert into public.manual_reviews (user_id, submission_id, reason, due_at, original_review_id)
    values (actor, original.submission_id, 'appeal', now() + interval '72 hours', original.id)
    on conflict do nothing returning * into saved;
  if not found then raise exception 'review_conflict: this submission was already appealed'; end if;
  perform manual_review_private.write_audit(original.id, actor, 'appeal_opened',
    original.state, original.state);
  perform manual_review_private.write_audit(saved.id, actor, 'created', null, saved.state);
  return to_jsonb(saved);
end
$$;
--> statement-breakpoint
-- The learner's view: only the state until the review is finalized.
create function manual_review_private.learner_review(actor uuid, review uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.manual_reviews%rowtype;
  result jsonb;
begin
  if actor is null or review is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  select * into saved from public.manual_reviews r where r.id = review and r.user_id = actor;
  if not found then raise exception 'review_not_found: review'; end if;
  result := jsonb_build_object('id', saved.id, 'reason', saved.reason, 'state', saved.state,
    'due_at', saved.due_at, 'created_at', saved.created_at,
    'original_review_id', saved.original_review_id);
  if saved.state = 'finalized' then
    result := result || jsonb_build_object('finalized_at', saved.finalized_at,
      'total', saved.total, 'verdict', saved.verdict, 'scores', saved.scores,
      'feedback', saved.feedback);
  end if;
  return result;
end
$$;
--> statement-breakpoint
revoke all on all functions in schema manual_review_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema manual_review_private to elzero_api;
--> statement-breakpoint
grant execute on function manual_review_private.open_review(uuid, text),
  manual_review_private.claim_review(uuid, uuid, integer),
  manual_review_private.save_scores(uuid, uuid, jsonb, text),
  manual_review_private.finalize_review(uuid, uuid),
  manual_review_private.appeal_review(uuid, uuid),
  manual_review_private.learner_review(uuid, uuid)
  to elzero_api;
