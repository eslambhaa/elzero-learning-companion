-- Audit ids become uuids (#115; owner questions 1 and 3 on the recommended
-- defaults, questions 2 and 4 decided by the lead for ordering, 2026-12-14;
-- the owner approves this before merge and applies it).
-- The four audit tables, content_admin.audit (0007),
-- public.manual_review_audit and manual_review_private.reviewer_audit (0017)
-- and admin_private.audit_events (0025), get a uuid id in place:
-- 1. the old column id (bigint generated always as identity) is renamed to
--    seq; it keeps its values, its identity and its sequence, and every index
--    that listed id now lists seq under the same name;
-- 2. a new column id uuid not null default gen_random_uuid() is added, which
--    gives every existing row its own uuid;
-- 3. the primary key <table>_pkey moves from seq to id (same name), and seq
--    stays unique (<table>_seq_key).
-- seq is a hidden ordering column: it never leaves the database. Rows written
-- in one transaction share their time, and seq keeps them in the order they
-- were written. Rows are never rewritten by DML, so the statement-level
-- append-only triggers are not fired.
--
-- Two functions change. content_admin.detail (0007) orders the events of an
-- import by occurred_at, then seq (was id alone); the rest of its body is
-- byte-identical and create or replace keeps its owner, security definer,
-- search_path and grant. admin_private.audit_feed (0027) is dropped and
-- recreated with a uuid cursor id (before_id) and a uuid id column. It finds
-- the seq of the cursor row in the table that before_src names, and pages and
-- orders by (occurred_at, src, seq), newest first; a cursor whose row is not
-- in that table is refused as admin_invalid, like a malformed one. Its
-- sources, columns, check and clamp are the 0027 ones, and only elzero_api
-- executes it, as before. No grant, policy, RLS flag, trigger or other
-- function changes.
--
-- Drizzle runs this file in one transaction: a failure changes nothing.
-- Down-path (explicit, in docs/environments.md "Audit ids migration"): deploy
-- the previous API and web first, then per table drop the primary key on id,
-- drop column id, drop the seq unique constraint, rename seq back to id and
-- add the primary key on it again (the old numbers come back), recreate the
-- 0007 content_admin.detail and the 0027 audit_feed with its revoke and
-- grant, and delete the migration record:
-- delete from drizzle.__drizzle_migrations where created_at = 1766275200000;
drop function admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer);
--> statement-breakpoint
alter table content_admin.audit rename column id to seq;
--> statement-breakpoint
alter table content_admin.audit drop constraint audit_pkey;
--> statement-breakpoint
alter table content_admin.audit
  add column id uuid not null default gen_random_uuid(),
  add constraint audit_pkey primary key (id),
  add constraint audit_seq_key unique (seq);
--> statement-breakpoint
alter table public.manual_review_audit rename column id to seq;
--> statement-breakpoint
alter table public.manual_review_audit drop constraint manual_review_audit_pkey;
--> statement-breakpoint
alter table public.manual_review_audit
  add column id uuid not null default gen_random_uuid(),
  add constraint manual_review_audit_pkey primary key (id),
  add constraint manual_review_audit_seq_key unique (seq);
--> statement-breakpoint
alter table manual_review_private.reviewer_audit rename column id to seq;
--> statement-breakpoint
alter table manual_review_private.reviewer_audit drop constraint reviewer_audit_pkey;
--> statement-breakpoint
alter table manual_review_private.reviewer_audit
  add column id uuid not null default gen_random_uuid(),
  add constraint reviewer_audit_pkey primary key (id),
  add constraint reviewer_audit_seq_key unique (seq);
--> statement-breakpoint
alter table admin_private.audit_events rename column id to seq;
--> statement-breakpoint
alter table admin_private.audit_events drop constraint audit_events_pkey;
--> statement-breakpoint
alter table admin_private.audit_events
  add column id uuid not null default gen_random_uuid(),
  add constraint audit_events_pkey primary key (id),
  add constraint audit_events_seq_key unique (seq);
--> statement-breakpoint
create or replace function content_admin.detail(actor uuid, target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  grants jsonb := content_admin.roles(actor);
  draft content_admin.imports%rowtype;
  status text;
  prior uuid;
  revision uuid;
  baseline_label text;
  baseline_snapshot jsonb;
  events jsonb;
  reviewed boolean;
begin
  if grants = '{"editor": false, "publisher": false}'::jsonb then
    return '{"outcome":"denied"}';
  end if;
  select * into draft from content_admin.imports where id = target;
  if not found then return '{"outcome":"missing"}'; end if;
  select v.status into status from public.content_versions v where v.id = target;
  if status is null then
    status := 'draft';
    prior := content_admin.baseline(draft.track_id);
    select r.revision into revision from content_admin.baseline_revisions r where r.track_id = draft.track_id;
  else
    select baseline_id, baseline_revision into strict prior, revision
      from content_admin.audit where import_id = target and action = 'publish';
  end if;
  if prior is not null then
    select v.label, i.snapshot into strict baseline_label, baseline_snapshot
    from public.content_versions v left join content_admin.imports i on i.id = v.id
    where v.id = prior;
  end if;
  select
    coalesce(jsonb_agg(jsonb_build_object('action', action, 'actor', actor_id,
      'at', occurred_at, 'baselineId', baseline_id, 'baselineRevision', baseline_revision) order by occurred_at, seq), '[]'),
    coalesce(bool_or(action = 'review' and baseline_id is not distinct from prior
      and baseline_revision is not distinct from revision), false)
    into events, reviewed
    from content_admin.audit where import_id = target;
  return jsonb_build_object('outcome', 'ok', 'data', jsonb_build_object(
    'roles', grants,
    'draft', jsonb_build_object('id', draft.id, 'label', draft.label,
      'trackKey', draft.snapshot #>> '{inventory,trackKey}', 'status', status),
    'snapshot', draft.snapshot,
    'baseline', case when prior is not null then jsonb_build_object(
      'id', prior, 'label', baseline_label, 'legacy', baseline_snapshot is null) end,
    'baselineRevision', revision,
    'baselineSnapshot', baseline_snapshot,
    'legacyEntities', case when prior is not null and baseline_snapshot is null
      then content_admin.legacy_entities(prior) end,
    'reviewed', reviewed,
    'events', events
  ));
end
$$;
--> statement-breakpoint
create function admin_private.audit_feed(
  actor uuid, before_at timestamptz, before_src integer, before_id uuid,
  page_size integer)
returns table (src integer, id uuid, occurred_at timestamptz, action text,
  actor_id uuid, by_operator boolean, target_user_id uuid, role text,
  content_version_id uuid, reason text, review_id uuid, xp_ledger_id uuid,
  xp_delta integer, rubric_version integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  wanted integer := greatest(1, least(100, coalesce(page_size, 50)));
  before_seq bigint;
begin
  perform admin_private.check_admin(actor);
  if before_at is not null and (before_src is null or before_id is null) then
    raise exception 'admin_invalid';
  end if;
  if before_at is not null then
    before_seq := case before_src
      when 4 then (select m.seq from public.manual_review_audit m where m.id = before_id)
      when 3 then (select e.seq from admin_private.audit_events e where e.id = before_id)
      when 2 then (select a.seq from content_admin.audit a where a.id = before_id)
      when 1 then (select r.seq from manual_review_private.reviewer_audit r where r.id = before_id)
    end;
    if before_seq is null then
      raise exception 'admin_invalid';
    end if;
  end if;
  return query
    select f.src, f.id, f.occurred_at, f.action, f.actor_id, f.by_operator,
      f.target_user_id, f.role, f.content_version_id, f.reason, f.review_id,
      f.xp_ledger_id, f.xp_delta, f.rubric_version
    from (
      select 4 as src, m.id, m.seq, m.at as occurred_at, 'review.' || m.action as action,
        case when m.action in ('claimed', 'scored', 'finalized', 'appeal_assigned')
            and not exists (select 1 from public.manual_reviews r
              where r.id = m.review_id and r.user_id = m.actor)
          then m.actor end as actor_id,
        false as by_operator, null::uuid as target_user_id,
        null::text as role, null::uuid as content_version_id, null::text as reason,
        m.review_id, null::uuid as xp_ledger_id, null::integer as xp_delta,
        null::integer as rubric_version
      from public.manual_review_audit m
      union all
      select 3, e.id, e.seq, e.occurred_at, e.action, e.actor_id,
        e.operator_name is not null, e.target_user_id, e.role,
        null::uuid, e.reason, null::uuid, e.xp_ledger_id, e.xp_delta,
        e.rubric_version
      from admin_private.audit_events e
      union all
      select 2, a.id, a.seq, a.occurred_at,
        case a.action
          when 'grant' then 'role.grant'
          when 'revoke' then 'role.revoke'
          else 'content.' || a.action
        end,
        a.actor_id, a.operator_name is not null, a.target_user_id,
        a.target_role, a.import_id, null::text, null::uuid, null::uuid,
        null::integer, null::integer
      from content_admin.audit a
      union all
      select 1, r.id, r.seq, r.at, 'role.' || r.action, null::uuid, true,
        r.target_user_id, 'reviewer'::text, null::uuid, null::text, null::uuid,
        null::uuid, null::integer, null::integer
      from manual_review_private.reviewer_audit r
    ) f
    where before_at is null
      or (f.occurred_at, f.src, f.seq) < (before_at, before_src, before_seq)
    order by f.occurred_at desc, f.src desc, f.seq desc
    limit wanted;
end
$$;
--> statement-breakpoint
revoke all on function admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)
  to elzero_api;
