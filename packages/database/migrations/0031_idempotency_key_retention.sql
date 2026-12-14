-- Idempotency key retention (#101; owner questions 1-5 on the recommended
-- defaults, 2026-12-14; the owner approves this before merge and applies it).
-- A stored idempotency key is honoured for 24 hours from its created_at, and
-- at most the newest 100 keys are kept per learner in each of the two key
-- tables, lesson_progress_private.idempotency_keys (0009) and
-- assignment_private.idempotency_keys (0011). There is no cron: each write
-- function prunes, right before its key insert, the actor's own expired keys
-- and the actor's keys beyond the newest 99 others. Before that prune it takes
-- a transaction advisory lock per learner and key table (two-int form, class
-- 1010001 for lessons and 1010002 for assignments, then hashtext(actor)), held
-- to commit: one learner's concurrent writes cannot together pass the cap,
-- and a replay's key cannot be pruned between its insert and its read-back
-- (which would answer key_conflict). The key of the current request is never
-- removed by the cap in its own call; it goes only if it has expired, and is
-- then stored again with a fresh created_at. Invalid input, not_found and
-- requests the stage gate refuses delete nothing and take no lock.
-- An expired or evicted key is a new request: a lesson completion returns the
-- same body as before (the completion row already exists), an assignment
-- submission records a new attempt with a new id (the earlier one is kept).
-- lesson_progress_private.record_completion (0009) and
-- assignment_private.record_submission (0011) are replaced with create or
-- replace: same signature, owner, security definer, search_path = '' and
-- ACL (only elzero_api executes); their bodies are the 0009 and 0011 ones
-- byte for byte plus two constants (key_ttl, key_cap), the lock and one
-- delete on their own key table. Then both key tables are trimmed once: every
-- learner's expired keys and keys beyond the newest 100 are deleted. Only key
-- rows are deleted; lesson_progress and assignment_submissions rows stay as
-- they are.
-- The first statement locks both key tables in share row exclusive mode until
-- this transaction commits, so an apply on a live database fences both write
-- paths. A recorder call that has already stored or no-op-inserted its key
-- holds row exclusive on that table until it commits: the apply waits for it,
-- and the trim then sees its key and its replay reads its key back. A call
-- that reaches a key table during the apply waits until the apply commits.
-- Plain reads are not blocked. A call that started on the old body before the
-- apply committed but had not yet touched its key table (it waits, then goes
-- on with the old body) can still store one key without pruning; that
-- learner's next write prunes it. Lock order: the recorders take
-- the version share row lock, then their advisory lock, then their one key
-- table; this file takes only the two key-table locks and never the version
-- or advisory locks, so a recorder it waits for never waits on it.
-- No table, index, policy, RLS flag, grant or other function changes.
--
-- Drizzle runs this file in one transaction: a failure changes nothing.
-- Down-path (explicit, in docs/environments.md "Idempotency key retention
-- migration"): as the owner, create or replace both functions with their 0009
-- and 0011 bodies (copy them from those files), then delete the migration
-- record. Deleted keys do not come back; a replay of one is a new request, as
-- after 0031. No app deploy is needed:
-- delete from drizzle.__drizzle_migrations where created_at = 1766361600000;
-- #101: fence both key tables for the whole apply (see the header).
lock table lesson_progress_private.idempotency_keys, assignment_private.idempotency_keys in share row exclusive mode;
--> statement-breakpoint
-- #101: record_completion (0009) with key retention.
create or replace function lesson_progress_private.record_completion(actor uuid, lesson_id uuid, request_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  version uuid;
  stage uuid;
  stored_item uuid;
  stored_version uuid;
  result jsonb;
  key_ttl constant interval := interval '24 hours';
  key_cap constant integer := 100;
begin
  if actor is null or lesson_id is null or request_key is null
    or request_key !~ '^[A-Za-z0-9_-]{8,128}$' then
    raise exception 'invalid completion request';
  end if;
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  version := published[1];
  select i.stage_version_id into stage from public.content_items i
    where i.id = lesson_id and i.content_version_id = version and i.kind = 'lesson';
  if stage is null then return jsonb_build_object('outcome', 'not_found'); end if;
  -- Keys are honoured for key_ttl, at most key_cap per learner (#101).
  -- A lock per learner and key table, held to commit, makes this learner's
  -- concurrent writes prune, insert and read their keys one after another.
  perform pg_catalog.pg_advisory_xact_lock(1010001, pg_catalog.hashtext(actor::text));
  -- Only the actor's keys go; this request's key goes only if expired.
  delete from lesson_progress_private.idempotency_keys k
    where k.user_id = actor
      and (k.created_at <= now() - key_ttl
        or (k.idempotency_key <> request_key
          and k.idempotency_key not in (select o.idempotency_key
            from lesson_progress_private.idempotency_keys o
            where o.user_id = actor and o.idempotency_key <> request_key
              and o.created_at > now() - key_ttl
            order by o.created_at desc, o.idempotency_key desc
            limit key_cap - 1)));
  insert into lesson_progress_private.idempotency_keys
    (user_id, idempotency_key, content_item_id, content_version_id)
    values (actor, request_key, lesson_id, version) on conflict do nothing;
  select k.content_item_id, k.content_version_id into stored_item, stored_version
    from lesson_progress_private.idempotency_keys k
    where k.user_id = actor and k.idempotency_key = request_key;
  if stored_item is distinct from lesson_id or stored_version is distinct from version then
    return jsonb_build_object('outcome', 'key_conflict');
  end if;
  insert into public.lesson_progress (user_id, content_version_id, content_item_id,
    stage_version_id, evidence_source, verification_status)
    values (actor, version, lesson_id, stage, 'self_report', 'unverified')
    on conflict do nothing;
  select jsonb_build_object('outcome', 'ok', 'lessonId', p.content_item_id,
    'evidenceSource', p.evidence_source, 'verificationStatus', p.verification_status,
    'completedAt', p.completed_at) into result
    from public.lesson_progress p
    where p.user_id = actor and p.content_item_id = lesson_id and p.content_version_id = version;
  if result is null then raise exception 'completion is not visible'; end if;
  return result;
end
$$;
--> statement-breakpoint
-- #101: record_submission (0011) with key retention.
create or replace function assignment_private.record_submission(actor uuid, assignment_key text,
  url text, request_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  version uuid;
  item uuid;
  stage uuid;
  stored assignment_private.idempotency_keys%rowtype;
  created uuid;
  key_ttl constant interval := interval '24 hours';
  key_cap constant integer := 100;
begin
  if actor is null or assignment_key is null or url is null or request_key is null
    or request_key !~ '^[A-Za-z0-9_-]{8,128}$' or char_length(url) > 500
    or url !~ '^https://github\.com/' then
    raise exception 'invalid submission request';
  end if;
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  version := published[1];
  select i.id, i.stage_version_id into item, stage from public.content_items i
    where i.item_key = assignment_key and i.content_version_id = version and i.kind = 'assignment';
  if item is null then return jsonb_build_object('outcome', 'not_found'); end if;
  -- Keys are honoured for key_ttl, at most key_cap per learner (#101).
  -- A lock per learner and key table, held to commit, makes this learner's
  -- concurrent writes prune, insert and read their keys one after another.
  perform pg_catalog.pg_advisory_xact_lock(1010002, pg_catalog.hashtext(actor::text));
  -- Only the actor's keys go; this request's key goes only if expired.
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
    (user_id, idempotency_key, content_item_id, content_version_id, github_url)
    values (actor, request_key, item, version, url) on conflict do nothing;
  select * into stored from assignment_private.idempotency_keys k
    where k.user_id = actor and k.idempotency_key = request_key;
  if stored.content_item_id is distinct from item or stored.content_version_id is distinct from version
    or stored.github_url is distinct from url then
    return jsonb_build_object('outcome', 'key_conflict');
  end if;
  if stored.submission_id is null then
    insert into public.assignment_submissions (user_id, content_version_id, content_item_id,
      stage_version_id, status, evidence_source, verification_status, github_url)
      values (actor, version, item, stage, 'submitted', 'github_url', 'unverified', url)
      returning id into created;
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
-- One-time trim (#101): expired keys and keys beyond the newest 100 per learner.
delete from lesson_progress_private.idempotency_keys k
  where k.created_at <= now() - interval '24 hours'
    or (k.user_id, k.idempotency_key) in (select r.user_id, r.idempotency_key from (
      select o.user_id, o.idempotency_key, row_number() over (partition by o.user_id
        order by o.created_at desc, o.idempotency_key desc) as n
      from lesson_progress_private.idempotency_keys o) r where r.n > 100);
--> statement-breakpoint
delete from assignment_private.idempotency_keys k
  where k.created_at <= now() - interval '24 hours'
    or (k.user_id, k.idempotency_key) in (select r.user_id, r.idempotency_key from (
      select o.user_id, o.idempotency_key, row_number() over (partition by o.user_id
        order by o.created_at desc, o.idempotency_key desc) as n
      from assignment_private.idempotency_keys o) r where r.n > 100);
