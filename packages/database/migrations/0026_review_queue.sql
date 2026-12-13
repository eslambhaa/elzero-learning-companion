-- Grading queue for reviewers (#37 scope 37b, owner approved 2026-12-12,
-- questions 1-5 on their recommended defaults). Three reviewer functions in
-- manual_review_private, all built on the 0017 functions, which this
-- migration calls and never changes: review_queue lists the reviews waiting
-- or in progress and the stuck automated checks (assignment_check_jobs in
-- needs_review); start_check_review turns a stuck check into a check_failed
-- review claimed by the caller in one step (open_review then claim_review);
-- reviewer_review is the working view of a review the caller holds. No
-- function returns the learner's user id, and a queue row carries no
-- submission id, score, feedback or GitHub URL (question 2). An appeal view
-- carries nothing of the original review (question 5). There is no unclaim
-- (question 4). The reviewer permission is decided here again on every call:
-- reads check it without a row lock (as check_admin in 0025), the write holds
-- it FOR SHARE through commit (hold_reviewer, 0017). admin_private.audit_feed
-- (0025) is replaced by the same function with one more source, the review
-- log (src 4), and one more column, review_id; the learner is not named and
-- scores, feedback, total and verdict never appear in it. Only elzero_api
-- executes the three reviewer functions and audit_feed; the two helpers are
-- executable by no client role. No 0016/0017 table, check, function or grant
-- changes.
create index assignment_check_jobs_needs_review
  on public.assignment_check_jobs (updated_at, id) where state = 'needs_review';
--> statement-breakpoint
create index manual_review_audit_feed on public.manual_review_audit (at desc, id desc);
--> statement-breakpoint
-- Internal helpers: no role gets EXECUTE.
-- The reviewer check of the read-only functions. A read keeps nothing valid
-- through commit, so it takes no row lock and never waits behind a revoke.
create function manual_review_private.check_reviewer(actor uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if actor is null or not exists (select 1 from manual_review_private.reviewers r
      where r.user_id = actor) then
    raise exception 'review_forbidden: reviewer permission required';
  end if;
end
$$;
--> statement-breakpoint
-- The assignment a submission answers: its key and both titles (a missing
-- title stays null). No user, submission or content id.
create function manual_review_private.assignment_of(submission uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('key', i.item_key, 'titleAr', i.title_ar,
      'titleEn', i.title_en)
    from public.assignment_submissions s
    join public.content_items i on i.id = s.content_item_id
   where s.id = submission
$$;
--> statement-breakpoint
-- The reviewer's queue, at most max_rows (1 to 100, default 100) of each
-- list. reviews: waiting and in-progress reviews by due_at, without the
-- reviews the caller could not claim (their own submissions, and appeals of
-- reviews they reviewed). An audit review whose reviewer account was
-- deleted cannot be claimed (claim_review refuses it), so it reads as
-- 'other', not 'none'. checks: the submissions whose latest job (any state)
-- is needs_review, with no check_failed review yet and not the caller's,
-- longest waiting first. The two "More" flags say whether rows were left out.
create function manual_review_private.review_queue(actor uuid, max_rows integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  wanted integer := greatest(1, least(100, coalesce(max_rows, 100)));
  reviews jsonb;
  reviews_more boolean;
  checks jsonb;
  checks_more boolean;
begin
  perform manual_review_private.check_reviewer(actor);
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', l.id, 'reason', l.reason, 'state', l.state, 'dueAt', l.due_at,
        'createdAt', l.created_at,
        'claim', case when l.reviewer_id = actor then 'self'
          when l.reviewer_id is null and l.state = 'review_needed' then 'none'
          else 'other' end,
        'assignment', manual_review_private.assignment_of(l.submission_id))
        order by l.n) filter (where l.n <= wanted), '[]'::jsonb),
      pg_catalog.count(*) > wanted
    into reviews, reviews_more
    from (
      select r.id, r.reason, r.state, r.due_at, r.created_at, r.reviewer_id,
        r.submission_id, pg_catalog.row_number() over (order by r.due_at, r.id) as n
        from public.manual_reviews r
       where r.state in ('review_needed', 'audit')
         and r.user_id <> actor
         and not (r.reason = 'appeal' and exists (select 1 from public.manual_reviews o
           where o.id = r.original_review_id and o.reviewer_id = actor))
       order by r.due_at, r.id
       limit wanted + 1
    ) l;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'jobId', l.id, 'waitingSince', l.updated_at, 'attemptCount', l.attempt_count,
        'assignment', manual_review_private.assignment_of(l.submission_id))
        order by l.n) filter (where l.n <= wanted), '[]'::jsonb),
      pg_catalog.count(*) > wanted
    into checks, checks_more
    from (
      select j.id, j.updated_at, j.attempt_count, j.submission_id,
        pg_catalog.row_number() over (order by j.updated_at, j.id) as n
        from (
          select distinct on (k.submission_id) k.id, k.user_id, k.submission_id,
            k.updated_at, k.attempt_count
            from public.assignment_check_jobs k
           where k.state = 'needs_review'
           order by k.submission_id, k.updated_at desc, k.id desc
        ) j
       where j.user_id <> actor
         and not exists (select 1 from public.assignment_check_jobs n
           where n.submission_id = j.submission_id
             and (n.updated_at, n.id) > (j.updated_at, j.id))
         and not exists (select 1 from public.manual_reviews r
           where r.submission_id = j.submission_id and r.reason = 'check_failed')
       order by j.updated_at, j.id
       limit wanted + 1
    ) l;
  return pg_catalog.jsonb_build_object('reviews', reviews, 'reviewsMore', reviews_more,
    'checks', checks, 'checksMore', checks_more);
end
$$;
--> statement-breakpoint
-- Turns a stuck check into a check_failed review claimed by the caller, with
-- the 0017 functions only (question 1). The job row lock serializes two
-- reviewers starting the same job: one gets the review, the other
-- review_conflict from claim_review. The job stays needs_review (final in
-- 0016); the queue hides it through the review. Repeating it returns the
-- same claimed review.
create function manual_review_private.start_check_review(actor uuid, job uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.assignment_check_jobs%rowtype;
  opened jsonb;
begin
  if actor is null or job is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.hold_reviewer(actor);
  select * into saved from public.assignment_check_jobs j where j.id = job for update;
  if not found then raise exception 'review_not_found: check job'; end if;
  if saved.state <> 'needs_review' then
    raise exception 'review_conflict: the check is not waiting for a reviewer';
  end if;
  if saved.user_id = actor then
    raise exception 'review_forbidden: reviewers cannot review their own submission';
  end if;
  opened := manual_review_private.open_review(saved.submission_id, 'check_failed');
  return manual_review_private.claim_review(actor, (opened ->> 'id')::uuid, null::integer);
end
$$;
--> statement-breakpoint
-- The working view of a review the caller holds, in any state: the 0017 row
-- without user_id and original_review_id (question 5), the assignment with its GitHub URL, the pinned rubric,
-- the latest pass threshold and, for a check_failed review, the latest
-- needs_review check job of the submission (the check that stopped). Unclaimed reviews and reviews held by someone else
-- are refused.
create function manual_review_private.reviewer_review(actor uuid, review uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  saved public.manual_reviews%rowtype;
  latest public.assignment_check_jobs%rowtype;
  check_data jsonb := null;
begin
  if actor is null or review is null then
    raise exception 'review_invalid: invalid review request';
  end if;
  perform manual_review_private.check_reviewer(actor);
  select * into saved from public.manual_reviews r where r.id = review;
  if not found then raise exception 'review_not_found: review'; end if;
  if saved.reviewer_id is distinct from actor then
    raise exception 'review_forbidden: review is not claimed by this reviewer';
  end if;
  if saved.reason = 'check_failed' then
    select * into latest from public.assignment_check_jobs j
      where j.submission_id = saved.submission_id and j.state = 'needs_review'
      order by j.updated_at desc, j.id desc limit 1;
    if found then
      check_data := pg_catalog.jsonb_build_object('attemptCount', latest.attempt_count,
        'criteria', latest.criteria);
    end if;
  end if;
  return pg_catalog.jsonb_build_object(
    'review', pg_catalog.to_jsonb(saved) - 'user_id' - 'original_review_id',
    'assignment', manual_review_private.assignment_of(saved.submission_id)
      || (select pg_catalog.jsonb_build_object('githubUrl', s.github_url,
            'submittedAt', s.created_at)
          from public.assignment_submissions s where s.id = saved.submission_id),
    'rubric', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'key', c.key, 'maxPoints', c.max_points, 'position', c.position)
          order by c.position)
        from public.review_rubric_criteria c
        where c.rubric_version_id = saved.rubric_version_id), '[]'::jsonb),
    'passThreshold', (select m.pass_threshold from public.manual_review_config m
      order by m.version desc limit 1),
    'check', check_data);
end
$$;
--> statement-breakpoint
drop function admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer);
--> statement-breakpoint
-- The audit trail for admins, newest first: the review log (src 4),
-- admin_private.audit_events (src 3), content_admin.audit (src 2) and the
-- reviewer log (src 1), ordered by (occurred_at, src, id) descending and
-- paged by a cursor on that key. The operator's login name is reduced to
-- by_operator. A review event names the review and, for a reviewer action
-- (claimed, scored, finalized, appeal_assigned), its reviewer. The actor is
-- null for every other review event (created, appeal_opened: 0017
-- appeal_review writes the learner there), for any row whose actor owns the
-- review, and after an account deletion. The learner, scores, feedback, total
-- and verdict never appear.
create function admin_private.audit_feed(
  actor uuid, before_at timestamptz, before_src integer, before_id bigint,
  page_size integer)
returns table (src integer, id bigint, occurred_at timestamptz, action text,
  actor_id uuid, by_operator boolean, target_user_id uuid, role text,
  content_version_id uuid, reason text, review_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  wanted integer := greatest(1, least(100, coalesce(page_size, 50)));
begin
  perform admin_private.check_admin(actor);
  if before_at is not null and (before_src is null or before_id is null) then
    raise exception 'admin_invalid';
  end if;
  return query
    select f.src, f.id, f.occurred_at, f.action, f.actor_id, f.by_operator,
      f.target_user_id, f.role, f.content_version_id, f.reason, f.review_id
    from (
      select 4 as src, m.id, m.at as occurred_at, 'review.' || m.action as action,
        case when m.action in ('claimed', 'scored', 'finalized', 'appeal_assigned')
            and not exists (select 1 from public.manual_reviews r
              where r.id = m.review_id and r.user_id = m.actor)
          then m.actor end as actor_id,
        false as by_operator, null::uuid as target_user_id,
        null::text as role, null::uuid as content_version_id, null::text as reason,
        m.review_id
      from public.manual_review_audit m
      union all
      select 3, e.id, e.occurred_at, e.action, e.actor_id,
        e.operator_name is not null, e.target_user_id, e.role,
        null::uuid, e.reason, null::uuid
      from admin_private.audit_events e
      union all
      select 2, a.id, a.occurred_at,
        case a.action
          when 'grant' then 'role.grant'
          when 'revoke' then 'role.revoke'
          else 'content.' || a.action
        end,
        a.actor_id, a.operator_name is not null, a.target_user_id,
        a.target_role, a.import_id, null::text, null::uuid
      from content_admin.audit a
      union all
      select 1, r.id, r.at, 'role.' || r.action, null::uuid, true,
        r.target_user_id, 'reviewer'::text, null::uuid, null::text, null::uuid
      from manual_review_private.reviewer_audit r
    ) f
    where before_at is null
      or (f.occurred_at, f.src, f.id) < (before_at, before_src, before_id)
    order by f.occurred_at desc, f.src desc, f.id desc
    limit wanted;
end
$$;
--> statement-breakpoint
revoke all on function manual_review_private.check_reviewer(uuid),
  manual_review_private.assignment_of(uuid),
  manual_review_private.review_queue(uuid, integer),
  manual_review_private.start_check_review(uuid, uuid),
  manual_review_private.reviewer_review(uuid, uuid),
  admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function manual_review_private.review_queue(uuid, integer),
  manual_review_private.start_check_review(uuid, uuid),
  manual_review_private.reviewer_review(uuid, uuid),
  admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  to elzero_api;
