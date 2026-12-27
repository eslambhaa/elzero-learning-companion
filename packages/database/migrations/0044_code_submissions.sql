-- Code submissions (solve the lesson assignments on the platform, phase 1;
-- plan in the assignment inventory report, section 3; the owner approves
-- this before merge and applies it). A learner can submit the code written
-- in the in-app editor as an assignment submission; a GitHub link becomes
-- optional. The changes, nothing else:
-- - public.assignment_submissions: evidence_source also takes 'code';
--   github_url becomes nullable, and a new check ties it to the evidence
--   (a github_url submission has a link, a code submission has none). The
--   link format check is kept. Existing rows are all github_url with a link,
--   so they satisfy both checks; nothing is backfilled.
-- - public.assignment_submission_code (new): the code of one code
--   submission (html, css, script, at most 50,000 characters each, the
--   code draft limit), inert text the server never runs. RLS enabled and
--   forced; every automatic grant revoked; authenticated reads its columns
--   only for the learner's own submissions; only the write function below
--   inserts. Rows go with their submission (on delete cascade).
-- - assignment_private.idempotency_keys: github_url becomes nullable and a
--   code_digest column (sha256 of the submitted code) is added, with a
--   check that a key holds exactly one of the two, so a replayed key returns
--   its submission and a key reused for other code is a conflict.
-- - assignment_private.submit_code(uuid, text, text, text, text, text)
--   (new): records one submitted, unverified code submission and its code,
--   like record_submission (0031): the same published-version lock, the
--   same per-learner key lock, retention (24 hours, 100 keys) and replay
--   rules. It refuses new code (storage_full, nothing kept) once the
--   learner's stored code would pass 10 MB, so that one learner cannot fill
--   the database. The API checks stage access first, as for links, and opens the
--   human review in the same transaction. Security definer with an empty
--   search path, revoked from every role and granted to elzero_api only.
-- - manual_review_private.reviewer_review(uuid, uuid) is replaced with
--   create or replace (same owner, ACL, security definer and search path):
--   the reviewer's view of a submission now carries its code (or null), so
--   a reviewer can read code submissions. Nothing else in it changes.
-- - manual_review_private.open_review(uuid, text) is replaced the same way:
--   the learner's waiting unclaimed assignment_submission review moves to
--   their newest submission of the assignment, instead of staying on the
--   first one (0036). Code is a frozen copy, so the reviewer would otherwise
--   grade old code. This changes link resubmissions too: the reviewer now
--   sees the newest link. The review keeps its id, due date and place in the
--   queue. A claimed or finalized review, an appeal and the other reasons
--   never move. Reviews already waiting stay as they are until the learner's
--   next submission of that assignment.
-- Check jobs keep their submission_id foreign key: a code submission takes
-- check jobs like a link submission. Drizzle runs this file in one
-- transaction, so a failure changes nothing.
-- Down path (owner only), before any code submission exists: the reversal
-- script in docs/environments.md, "Code submissions migration", puts back
-- the 0036 open_review and the 0042 reviewer_review, drops submit_code, the
-- code table, the code_digest column and the new checks, restores both not
-- null columns and the 'github_url' only check, and removes the record with
--   delete from drizzle.__drizzle_migrations where created_at = 1767484800000;
alter table public.assignment_submissions
  drop constraint assignment_submissions_evidence_source_check,
  add constraint assignment_submissions_evidence_source_check
    check (evidence_source in ('github_url', 'code')),
  alter column github_url drop not null,
  add constraint assignment_submissions_evidence_link_check
    check ((evidence_source = 'github_url') = (github_url is not null));
--> statement-breakpoint
create table public.assignment_submission_code (
  submission_id uuid primary key
    references public.assignment_submissions (id) on delete cascade,
  html text not null check (char_length(html) <= 50000),
  css text not null check (char_length(css) <= 50000),
  script text not null check (char_length(script) <= 50000),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.assignment_submission_code enable row level security;
--> statement-breakpoint
alter table public.assignment_submission_code force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.assignment_submission_code from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (submission_id, html, css, script, created_at)
  on public.assignment_submission_code to authenticated;
--> statement-breakpoint
-- A learner reads the code of their own submissions only (the submissions
-- table's own-row policy applies inside the subquery too).
create policy assignment_submission_code_select_own on public.assignment_submission_code
  for select to authenticated using (exists (select 1 from public.assignment_submissions s
    where s.id = submission_id and s.user_id = (select auth.uid())));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the definer functions
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy assignment_submission_code_owner on public.assignment_submission_code
  to current_user using (true) with check (true);
--> statement-breakpoint
alter table assignment_private.idempotency_keys
  alter column github_url drop not null,
  add column code_digest text null,
  add constraint idempotency_keys_one_evidence_check
    check ((github_url is null) <> (code_digest is null));
--> statement-breakpoint
-- Records one submitted, unverified code submission with its code and
-- returns it, as record_submission (0031) does for a link. FOR SHARE keeps
-- the version published until commit. A replayed key returns its
-- submission; a key reused for another assignment, a link or other code is
-- a conflict. It writes nothing else.
create function assignment_private.submit_code(actor uuid, assignment_key text,
  code_html text, code_css text, code_script text, request_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  version uuid;
  item uuid;
  stage uuid;
  digest text;
  stored assignment_private.idempotency_keys%rowtype;
  created uuid;
  key_ttl constant interval := interval '24 hours';
  key_cap constant integer := 100;
  storage_cap constant bigint := 10485760; -- bytes of code per learner
begin
  if actor is null or assignment_key is null or request_key is null
    or code_html is null or code_css is null or code_script is null
    or request_key !~ '^[A-Za-z0-9_-]{8,128}$'
    or char_length(code_html) > 50000 or char_length(code_css) > 50000
    or char_length(code_script) > 50000 then
    raise exception 'invalid submission request';
  end if;
  digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(code_html, code_css, code_script)::text, 'UTF8')), 'hex');
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  version := published[1];
  select i.id, i.stage_version_id into item, stage from public.content_items i
    where i.item_key = assignment_key and i.content_version_id = version and i.kind = 'assignment';
  if item is null then return jsonb_build_object('outcome', 'not_found'); end if;
  -- The same retention and lock as record_submission (0031): both write the
  -- learner's keys in this one table.
  perform pg_catalog.pg_advisory_xact_lock(1010002, pg_catalog.hashtext(actor::text));
  delete from assignment_private.idempotency_keys k
    where k.user_id = actor
      and (k.created_at <= now() - key_ttl
        or (k.idempotency_key <> request_key
          and k.idempotency_key not in (select o.idempotency_key
            from assignment_private.idempotency_keys o
            where o.user_id = actor and o.idempotency_key <> request_key
              and o.created_at > now() - key_ttl
            order by o.created_at desc, o.idempotency_key desc
            limit key_cap - 1)));
  insert into assignment_private.idempotency_keys
    (user_id, idempotency_key, content_item_id, content_version_id, code_digest)
    values (actor, request_key, item, version, digest) on conflict do nothing;
  select * into stored from assignment_private.idempotency_keys k
    where k.user_id = actor and k.idempotency_key = request_key;
  if stored.content_item_id is distinct from item or stored.content_version_id is distinct from version
    or stored.code_digest is distinct from digest then
    return jsonb_build_object('outcome', 'key_conflict');
  end if;
  if stored.submission_id is null then
    -- The learner's key lock above is held, so parallel submits cannot pass
    -- the cap together. A replay stores nothing and is never refused.
    if (select coalesce(sum(octet_length(c.html) + octet_length(c.css) + octet_length(c.script)), 0)
        from public.assignment_submission_code c
        join public.assignment_submissions s on s.id = c.submission_id
        where s.user_id = actor)
      + octet_length(code_html) + octet_length(code_css) + octet_length(code_script)
      > storage_cap then
      delete from assignment_private.idempotency_keys k
        where k.user_id = actor and k.idempotency_key = request_key;
      return jsonb_build_object('outcome', 'storage_full');
    end if;
    insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
      values (actor, version, item, stage, 'submitted', 'code', 'unverified', null)
      returning id into created;
    insert into public.assignment_submission_code (submission_id, html, css, script)
      values (created, code_html, code_css, code_script);
    update assignment_private.idempotency_keys set submission_id = created
      where user_id = actor and idempotency_key = request_key;
  else
    created := stored.submission_id;
  end if;
  return jsonb_build_object('outcome', 'ok', 'submission',
    assignment_private.submission_json(created));
end
$$;
--> statement-breakpoint
revoke all on function assignment_private.submit_code(uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function assignment_private.submit_code(uuid, text, text, text, text, text)
  to elzero_api;
--> statement-breakpoint
-- As 0042, with the submission's code (or null) in the assignment object.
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
            'submittedAt', s.created_at,
            'code', (select pg_catalog.jsonb_build_object('html', c.html,
                'css', c.css, 'script', c.script)
              from public.assignment_submission_code c
              where c.submission_id = s.id))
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
-- As 0036, except for an assignment submission: only the learner's newest
-- submission of the assignment key (by created_at, then id, as the
-- assignment page picks it) opens a review or takes over the unclaimed one.
-- An older one (a replayed key) returns the review of the newest and opens
-- none. Removing a reviewer's account can leave two unclaimed reviews; the
-- newest moves, which is the one the learner's results show. A move writes
-- no audit row.
create or replace function manual_review_private.open_review(submission uuid, review_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  assignment_key text;
  newest uuid;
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
    select s.id into newest from public.assignment_submissions s
      join public.content_items i
        on i.id = s.content_item_id and i.content_version_id = s.content_version_id
      where s.user_id = owner_id and i.item_key = assignment_key
      order by s.created_at desc, s.id desc
      limit 1;
    if newest <> submission then
      submission := newest;
      select * into saved from public.manual_reviews r
        where r.submission_id = submission and r.reason = review_reason;
      if found then return to_jsonb(saved); end if;
    end if;
    select r.* into saved from public.manual_reviews r
      join public.assignment_submissions s on s.id = r.submission_id
      join public.content_items i
        on i.id = s.content_item_id and i.content_version_id = s.content_version_id
      where r.user_id = owner_id and r.reason = 'assignment_submission'
        and r.state = 'review_needed' and r.reviewer_id is null
        and i.item_key = assignment_key
      order by r.created_at desc, r.id desc
      limit 1
      for update of r;
    if found then
      update public.manual_reviews r set submission_id = submission
        where r.id = saved.id returning * into saved;
      return to_jsonb(saved);
    end if;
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
