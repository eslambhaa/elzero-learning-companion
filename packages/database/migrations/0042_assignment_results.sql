-- Check and review results for assignments (#41, part 41b; spec
-- .abdy/jobs/41b/spec.md; the owner approves this before merge and applies
-- it). Two changes, nothing else:
-- - manual_review_private.reviewer_review(uuid, uuid) is replaced with
--   create or replace (same owner, ACL, security definer and empty search
--   path): an assignment_submission review now also carries the newest
--   finished browser check job (passed, failed or needs_review) of its own
--   submission, as { attemptCount, criteria, status }, so the reviewer sees
--   the learner's check read-only. That result is unverified feedback from the
--   learner's browser: it never decides the review, unlocks a stage or awards
--   anything (owner decision #20). A check_failed review keeps its 0026
--   check exactly; project_submission and appeal reviews still get none.
-- - grading_private.check_target(uuid, uuid) is added: the assignment key and
--   course key of the actor's own submission, or null. The API uses it to
--   refuse a browser check job for an assignment that has no browser check
--   (until #125 adds one). It is stable, security definer with an empty
--   search path, revoked by signature from every role and granted to
--   elzero_api only.
-- No table, column, index, policy or grant on a table changes, and nothing
-- is backfilled. Drizzle runs this file in one transaction, so a failure
-- changes nothing.
-- Down path (owner only). To pause the check job refusal (check jobs then
-- answer 503 service_unavailable until it is granted again):
--   revoke execute on function grading_private.check_target(uuid, uuid) from elzero_api;
-- and the same statement with grant ... to elzero_api to restore it. The full
-- reversal script is in docs/environments.md, "Assignment results
-- migration": it puts back the 0026 reviewer_review, drops check_target and
-- removes the record with
--   delete from drizzle.__drizzle_migrations where created_at = 1767312000000;
create or replace function manual_review_private.reviewer_review(actor uuid, review uuid)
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
  elsif saved.reason = 'assignment_submission' then
    select * into latest from public.assignment_check_jobs j
      where j.submission_id = saved.submission_id
        and j.state in ('passed', 'failed', 'needs_review')
      order by j.updated_at desc, j.id desc limit 1;
    if found then
      check_data := pg_catalog.jsonb_build_object('attemptCount', latest.attempt_count,
        'criteria', latest.criteria, 'status', latest.state);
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
-- The assignment key and course (stage) key of the actor's own submission,
-- whatever the state of its content version; null when the id is unknown or
-- someone else's.
create function grading_private.check_target(actor uuid, sub_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  found_row jsonb;
begin
  if actor is null or sub_id is null then
    raise exception 'invalid check job request';
  end if;
  select pg_catalog.jsonb_build_object('assignmentKey', i.item_key,
      'courseKey', sv.stage_key) into found_row
    from public.assignment_submissions s
    join public.content_items i
      on i.id = s.content_item_id and i.content_version_id = s.content_version_id
    join public.stage_versions sv
      on sv.id = i.stage_version_id and sv.content_version_id = i.content_version_id
    where s.id = sub_id and s.user_id = actor;
  return found_row;
end
$$;
--> statement-breakpoint
revoke all on function grading_private.check_target(uuid, uuid)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function grading_private.check_target(uuid, uuid) to elzero_api;
