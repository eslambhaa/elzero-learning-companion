-- Audit ids become uuids (#115; owner questions 1-4 on the recommended
-- defaults, 2026-12-14; the owner approves this before merge and applies it).
-- The id of the four audit tables, content_admin.audit (0007),
-- public.manual_review_audit and manual_review_private.reviewer_audit (0017)
-- and admin_private.audit_events (0025), changes in place from bigint
-- generated always as identity to uuid default gen_random_uuid(). Dropping
-- the identity also drops its sequence. The type change rewrites each table
-- and gives every existing row its own new uuid; every other column of every
-- row is kept, and Postgres rebuilds the primary key and each index on id
-- with the same name and column list. The old numeric ids are not kept
-- (question 2): back the tables up first. Rows are never rewritten by DML,
-- so the statement-level append-only triggers are not fired.
--
-- Two functions change. content_admin.detail (0007) orders the events of an
-- import by occurred_at, then id (was id alone); the rest of its body is
-- byte-identical and create or replace keeps its owner, security definer,
-- search_path and grant. admin_private.audit_feed (0027) is dropped and
-- recreated with a uuid cursor id (before_id) and a uuid id column; its
-- sources, columns, check, clamp, cursor comparison and order are the 0027
-- ones, and only elzero_api executes it, as before. Two events of one source
-- in the same microsecond are ordered by their random id (question 4).
-- No grant, policy, RLS flag, trigger or other function changes.
--
-- Drizzle runs this file in one transaction: a failure changes nothing.
-- Down-path (explicit, in docs/environments.md "Audit ids migration"): deploy
-- the previous API and web first, then give each table numeric identity ids
-- again (rows kept, new numbers), recreate the 0007 content_admin.detail and
-- the 0027 audit_feed with its revoke and grant, and delete the
-- 0030_audit_uuid_ids row from drizzle.__drizzle_migrations.
drop function admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer);
--> statement-breakpoint
alter table content_admin.audit alter column id drop identity;
--> statement-breakpoint
alter table content_admin.audit alter column id set data type uuid using gen_random_uuid();
--> statement-breakpoint
alter table content_admin.audit alter column id set default gen_random_uuid();
--> statement-breakpoint
alter table public.manual_review_audit alter column id drop identity;
--> statement-breakpoint
alter table public.manual_review_audit alter column id set data type uuid using gen_random_uuid();
--> statement-breakpoint
alter table public.manual_review_audit alter column id set default gen_random_uuid();
--> statement-breakpoint
alter table manual_review_private.reviewer_audit alter column id drop identity;
--> statement-breakpoint
alter table manual_review_private.reviewer_audit alter column id set data type uuid using gen_random_uuid();
--> statement-breakpoint
alter table manual_review_private.reviewer_audit alter column id set default gen_random_uuid();
--> statement-breakpoint
alter table admin_private.audit_events alter column id drop identity;
--> statement-breakpoint
alter table admin_private.audit_events alter column id set data type uuid using gen_random_uuid();
--> statement-breakpoint
alter table admin_private.audit_events alter column id set default gen_random_uuid();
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
      'at', occurred_at, 'baselineId', baseline_id, 'baselineRevision', baseline_revision) order by occurred_at, id), '[]'),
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
begin
  perform admin_private.check_admin(actor);
  if before_at is not null and (before_src is null or before_id is null) then
    raise exception 'admin_invalid';
  end if;
  return query
    select f.src, f.id, f.occurred_at, f.action, f.actor_id, f.by_operator,
      f.target_user_id, f.role, f.content_version_id, f.reason, f.review_id,
      f.xp_ledger_id, f.xp_delta, f.rubric_version
    from (
      select 4 as src, m.id, m.at as occurred_at, 'review.' || m.action as action,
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
      select 3, e.id, e.occurred_at, e.action, e.actor_id,
        e.operator_name is not null, e.target_user_id, e.role,
        null::uuid, e.reason, null::uuid, e.xp_ledger_id, e.xp_delta,
        e.rubric_version
      from admin_private.audit_events e
      union all
      select 2, a.id, a.occurred_at,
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
      select 1, r.id, r.at, 'role.' || r.action, null::uuid, true,
        r.target_user_id, 'reviewer'::text, null::uuid, null::text, null::uuid,
        null::uuid, null::integer, null::integer
      from manual_review_private.reviewer_audit r
    ) f
    where before_at is null
      or (f.occurred_at, f.src, f.id) < (before_at, before_src, before_id)
    order by f.occurred_at desc, f.src desc, f.id desc
    limit wanted;
end
$$;
--> statement-breakpoint
revoke all on function admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)
  to elzero_api;
