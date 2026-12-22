-- assignments-live (#41): every assignment submission reaches a human
-- reviewer. The owner asked (Dec 22) for Elzero's assignments to work on our
-- site. A plain submission never reached the review queue, and no existing
-- reason fits it: project_submission would award project XP and a badge, and
-- check_failed claims a check that never ran. Widening the reason check is the
-- only way to queue it under an honest reason, so this migration is
-- unavoidable for the reviewer path. It widens manual_reviews_reason_check and
-- replaces two functions:
-- - open_review also accepts 'assignment_submission', and opens one only when
--   the learner has no unclaimed one (review_needed, no reviewer) for the same
--   assignment: a resubmission while one waits is stored but opens no second
--   review, so one learner cannot flood the queue;
-- - review_queue (one changed predicate) hides a stuck check of a submission
--   that already has an assignment_submission review, so it is not listed
--   twice.
-- No table, column, grant, policy or data change; nothing is backfilled.
-- create or replace keeps the owners, ACLs and attributes of both functions.
alter table public.manual_reviews drop constraint manual_reviews_reason_check, add constraint manual_reviews_reason_check check (reason in ('project_submission', 'check_failed', 'appeal', 'assignment_submission'));
--> statement-breakpoint
-- Opens a review for a submission (project submission, failed automated
-- check or assignment submission). The same submission and reason return the
-- stored review. An assignment submission opens no second review while the
-- learner has an unclaimed one (review_needed, no reviewer) for the same
-- assignment key: that review is returned, and the newer submission stays
-- stored with no review of its own. A lock per learner and assignment key
-- serializes parallel submissions, and the open review is locked so that a
-- claim committed meanwhile is seen and a new review is opened.
create or replace function manual_review_private.open_review(submission uuid, review_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  assignment_key text;
  saved public.manual_reviews%rowtype;
begin
  if submission is null or review_reason is null
    or review_reason not in ('project_submission', 'check_failed', 'assignment_submission') then
    raise exception 'review_invalid: invalid review request';
  end if;
  select s.user_id into owner_id from public.assignment_submissions s where s.id = submission;
  if not found then raise exception 'review_not_found: submission'; end if;
  if review_reason = 'assignment_submission' then
    select i.item_key into assignment_key
      from public.assignment_submissions s
      join public.content_items i
        on i.id = s.content_item_id and i.content_version_id = s.content_version_id
      where s.id = submission;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'manual_review_private.open_review:' || owner_id::text || ':' || assignment_key, 0));
    select * into saved from public.manual_reviews r
      where r.submission_id = submission and r.reason = review_reason;
    if found then return to_jsonb(saved); end if;
    select r.* into saved from public.manual_reviews r
      join public.assignment_submissions s on s.id = r.submission_id
      join public.content_items i
        on i.id = s.content_item_id and i.content_version_id = s.content_version_id
      where r.user_id = owner_id and r.reason = 'assignment_submission'
        and r.state = 'review_needed' and r.reviewer_id is null
        and i.item_key = assignment_key
      order by r.created_at, r.id
      limit 1
      for update of r;
    if found then return to_jsonb(saved); end if;
  end if;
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
-- The reviewer's queue, as in 0026, except that the checks list also leaves
-- out a submission that already has an assignment_submission review.
create or replace function manual_review_private.review_queue(actor uuid, max_rows integer)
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
           where r.submission_id = j.submission_id
             and r.reason in ('check_failed', 'assignment_submission'))
       order by j.updated_at, j.id
       limit wanted + 1
    ) l;
  return pg_catalog.jsonb_build_object('reviews', reviews, 'reviewsMore', reviews_more,
    'checks', checks, 'checksMore', checks_more);
end
$$;
