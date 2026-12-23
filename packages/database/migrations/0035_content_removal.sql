-- admin-unpublish (owner request 2026-12-22): an admin can withdraw a
-- published content version or discard a draft from /admin. Nothing is
-- deleted.
-- * content_admin.withdraw(actor, target): publisher grant. The track's
--   current published version (one with an import row) moves published ->
--   archived through the existing guard, with no replacement. Its rows, its
--   snapshot and every learner row stay. The existing trigger bumps the
--   baseline revision, so drafts reviewed against it are stale.
-- * content_admin.discard(actor, target): editor grant. A never-published
--   draft gets an append-only 'discard' audit row; catalog leaves it out,
--   detail answers missing and transition refuses it. Its import row stays.
-- * The two content_admin.audit check constraints are widened (same names) to
--   allow 'withdraw' and 'discard' with actor_id and import_id set; the unique
--   index content_admin_single_removal allows at most one removal per import.
-- * catalog and transition (0007), detail (0030), list_releases and
--   compare_releases (0008) are replaced with create or replace: each body is
--   the old one plus the discard check or the withdraw filter (a withdrawn
--   version leaves the learner release history). create or replace keeps each
--   function's owner, security definer, search_path and ACL.
-- * Only elzero_api executes the two new functions. No table, foreign key,
--   policy or other grant changes, and no data row is written.
--
-- Drizzle runs this file in one transaction: a failure changes nothing.
-- Down path (reversal, explicit in docs/environments.md "Content removal
-- migration"): count the withdraw and discard audit rows first, before any
-- deploy. Count 0: deploy the previous API and web first; then in one
-- transaction drop the two functions, recreate catalog and transition from
-- 0007, detail from 0030 and the two release_history functions from 0008,
-- drop the index, restore the 0007 checks and delete this migration's record.
-- Count > 0: do not roll the API and web back to a build from before
-- admin-unpublish (the old database functions accept the append-only rows,
-- but the old API and web reject them). Switch the feature off with
-- revoke execute on function content_admin.withdraw(uuid, uuid),
-- content_admin.discard(uuid, uuid) from elzero_api; and leave the
-- functions, the index and the wider checks in place. If an older build must
-- be deployed anyway, /admin/audit and the detail of those versions fail,
-- and discarded drafts become publishable again.
alter table content_admin.audit
  drop constraint audit_action_check,
  drop constraint audit_check,
  add constraint audit_action_check check (
    action in ('import', 'review', 'publish', 'grant', 'revoke', 'withdraw', 'discard')
  ),
  add constraint audit_check check (
    (action in ('grant', 'revoke') and operator_name is not null
      and target_user_id is not null and target_role is not null
      and actor_id is null and import_id is null and baseline_id is null and baseline_revision is null)
    or (action in ('import', 'review', 'publish', 'withdraw', 'discard') and actor_id is not null
      and import_id is not null and operator_name is null
      and target_user_id is null and target_role is null)
  );
--> statement-breakpoint
create unique index content_admin_single_removal
  on content_admin.audit (import_id) where action in ('withdraw', 'discard');
--> statement-breakpoint
create function content_admin.withdraw(actor uuid, target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  draft content_admin.imports%rowtype;
  current_status text;
  revision uuid;
  event content_admin.audit%rowtype;
begin
  if not content_admin.hold_grant(actor, 'publisher') then
    return '{"outcome":"denied"}';
  end if;
  select * into draft from content_admin.imports where id = target;
  if not found then return '{"outcome":"missing"}'; end if;
  perform 1 from public.tracks where id = draft.track_id for update;
  select v.status into current_status from public.content_versions v
    where v.id = target for update;
  if current_status is null or current_status <> 'published' then
    return '{"outcome":"conflict"}';
  end if;
  -- The guard sets archived_at; lock_version_track bumps the revision.
  update public.content_versions set status = 'archived' where id = target;
  select r.revision into revision from content_admin.baseline_revisions r
    where r.track_id = draft.track_id;
  insert into content_admin.audit (action, actor_id, import_id, baseline_id, baseline_revision)
    values ('withdraw', actor, target, target, revision) returning * into event;
  return jsonb_build_object('outcome', 'ok', 'data', jsonb_build_object(
    'action', event.action, 'actor', event.actor_id, 'at', event.occurred_at,
    'baselineId', event.baseline_id, 'baselineRevision', event.baseline_revision
  ));
end
$$;
--> statement-breakpoint
create function content_admin.discard(actor uuid, target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  draft content_admin.imports%rowtype;
  prior uuid;
  revision uuid;
  event content_admin.audit%rowtype;
begin
  if not content_admin.hold_grant(actor, 'editor') then
    return '{"outcome":"denied"}';
  end if;
  select * into draft from content_admin.imports where id = target;
  if not found then return '{"outcome":"missing"}'; end if;
  perform 1 from public.tracks where id = draft.track_id for update;
  if exists (select 1 from public.content_versions where id = target)
    or exists (select 1 from content_admin.audit where import_id = target and action = 'discard') then
    return '{"outcome":"conflict"}';
  end if;
  prior := content_admin.baseline(draft.track_id);
  select r.revision into revision from content_admin.baseline_revisions r
    where r.track_id = draft.track_id;
  insert into content_admin.audit (action, actor_id, import_id, baseline_id, baseline_revision)
    values ('discard', actor, target, prior, revision) returning * into event;
  return jsonb_build_object('outcome', 'ok', 'data', jsonb_build_object(
    'action', event.action, 'actor', event.actor_id, 'at', event.occurred_at,
    'baselineId', event.baseline_id, 'baselineRevision', event.baseline_revision
  ));
end
$$;
--> statement-breakpoint
create or replace function content_admin.catalog(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  grants jsonb := content_admin.roles(actor);
  versions jsonb;
begin
  if grants = '{"editor": false, "publisher": false}'::jsonb then
    return '{"outcome":"denied"}';
  end if;
  select coalesce(jsonb_agg(entry order by is_draft desc, created_at desc, id), '[]') into versions
  from (
    select i.id, i.created_at, v.id is null as is_draft,
      jsonb_build_object('id', i.id, 'label', i.label, 'trackKey', t.key,
        'status', coalesce(v.status, 'draft')) as entry
    from content_admin.imports i
    join public.tracks t on t.id = i.track_id
    left join public.content_versions v on v.id = i.id
    where not exists (select 1 from content_admin.audit d where d.import_id = i.id and d.action = 'discard')
    order by is_draft desc, i.created_at desc, i.id limit 100
  ) as recent;
  return jsonb_build_object('outcome', 'ok', 'data',
    jsonb_build_object('roles', grants, 'versions', versions));
end
$$;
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
  if exists (select 1 from content_admin.audit where import_id = target and action = 'discard') then
    return '{"outcome":"missing"}';
  end if;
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
create or replace function content_admin.transition(actor uuid, target uuid, expected uuid, expected_revision uuid, decision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  draft content_admin.imports%rowtype;
  prior uuid;
  revision uuid;
  reviewed boolean;
  event content_admin.audit%rowtype;
begin
  if decision is null or decision not in ('review', 'publish') then
    raise exception 'invalid content action';
  end if;
  if not content_admin.hold_grant(actor, case when decision = 'review' then 'editor' else 'publisher' end) then
    return '{"outcome":"denied"}';
  end if;
  select * into draft from content_admin.imports where id = target;
  if not found then return '{"outcome":"missing"}'; end if;
  perform 1 from public.tracks where id = draft.track_id for update;
  if exists (select 1 from content_admin.audit where import_id = target and action = 'discard') then
    return '{"outcome":"conflict"}';
  end if;
  prior := content_admin.baseline(draft.track_id);
  select r.revision into revision from content_admin.baseline_revisions r where r.track_id = draft.track_id;
  if prior is distinct from expected or revision is distinct from expected_revision
    or exists (select 1 from public.content_versions where id = target) then
    return '{"outcome":"conflict"}';
  end if;
  select exists (
    select 1 from content_admin.audit
    where import_id = target and action = 'review' and baseline_id is not distinct from prior
      and baseline_revision is not distinct from revision
  ) into reviewed;
  if reviewed = (decision = 'review') then
    return '{"outcome":"conflict"}';
  end if;
  if decision = 'publish' then
    if exists (select 1 from public.content_versions where track_id = draft.track_id and label = draft.label) then
      return '{"outcome":"conflict"}';
    end if;
    perform content_admin.project_release(draft);
    update public.content_versions set status = 'archived' where id = prior;
    update public.content_versions set status = 'published' where id = draft.id;
  end if;
  insert into content_admin.audit (action, actor_id, import_id, baseline_id, baseline_revision)
    values (decision, actor, target, prior, revision) returning * into event;
  return jsonb_build_object('outcome', 'ok', 'data', jsonb_build_object(
    'action', event.action, 'actor', event.actor_id, 'at', event.occurred_at,
    'baselineId', event.baseline_id, 'baselineRevision', event.baseline_revision
  ));
end
$$;
--> statement-breakpoint
create or replace function release_history.list_releases(before_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  current_count integer;
  current_release jsonb;
  prior_releases jsonb;
  anchor_time timestamptz;
  next_cursor uuid;
begin
  select count(*) into current_count from (select 1 from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' limit 2) published;
  if current_count > 1 then raise exception 'conflicting publications'; end if;
  select jsonb_build_object('id', v.id, 'label', v.label, 'publishedAt', v.published_at)
    into current_release from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published';
  if before_id is not null then
    select v.published_at into anchor_time from public.content_versions v
      join public.tracks t on t.id = v.track_id
      where t.key = 'front-end' and v.status = 'archived'
        and not exists (select 1 from content_admin.audit w where w.import_id = v.id and w.action = 'withdraw')
        and v.id = before_id;
    if anchor_time is null then raise exception 'invalid cursor'; end if;
  end if;
  with candidates as materialized (
    select v.id, v.label, v.published_at from public.content_versions v
      join public.tracks t on t.id = v.track_id
      where t.key = 'front-end' and v.status = 'archived'
        and not exists (select 1 from content_admin.audit w where w.import_id = v.id and w.action = 'withdraw')
        and (before_id is null or (v.published_at, v.id) < (anchor_time, before_id))
      order by v.published_at desc, v.id desc limit 11
  ), page as (
    select * from candidates order by published_at desc, id desc limit 10
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.label,
    'publishedAt', p.published_at) order by p.published_at desc, p.id desc), '[]'::jsonb),
    case when (select count(*) from candidates) > 10
      then (select id from page order by published_at asc, id asc limit 1) else null end
    into prior_releases, next_cursor from page p;
  return jsonb_build_object('current', current_release, 'prior', prior_releases,
    'nextCursor', next_cursor);
end
$$;
--> statement-breakpoint
create or replace function release_history.compare_releases(prior_id uuid, current_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actual_current uuid;
  current_count integer;
  prior_release jsonb;
  current_release jsonb;
  result jsonb;
begin
  select count(*), min(published.id::text)::uuid into current_count, actual_current
    from (select v.id from public.content_versions v join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' limit 2) published;
  if current_count > 1 then raise exception 'conflicting publications'; end if;
  select jsonb_build_object('id', v.id, 'label', v.label, 'publishedAt', v.published_at)
    into prior_release from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'archived'
        and not exists (select 1 from content_admin.audit w where w.import_id = v.id and w.action = 'withdraw')
        and v.id = prior_id;
  if prior_release is null then return jsonb_build_object('state', 'missing'); end if;
  if actual_current is distinct from current_id then
    return jsonb_build_object('state', 'stale');
  end if;
  if (select count(*) from (select 1 from public.stage_versions where content_version_id in (prior_id, current_id) limit 401) bounded_stages) > 400
    or (select count(*) from (select 1 from public.content_items where content_version_id in (prior_id, current_id) limit 10001) bounded_items) > 10000 then
    raise exception 'comparison too large';
  end if;
  select jsonb_build_object('id', v.id, 'label', v.label, 'publishedAt', v.published_at)
    into current_release from public.content_versions v where v.id = actual_current;
  select jsonb_build_object('state', 'ok', 'prior', prior_release, 'current', current_release,
    'stages', coalesce((select jsonb_agg(jsonb_build_object(
      'versionId', s.content_version_id, 'key', s.stage_key, 'position', s.position,
      'titleAr', s.title_ar, 'titleEn', s.title_en) order by s.position, s.stage_key)
      from public.stage_versions s where s.content_version_id in (prior_id, current_id)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
      'versionId', i.content_version_id, 'key', i.item_key, 'stageKey', s.stage_key,
      'position', i.position, 'kind', i.kind) order by i.item_key)
      from public.content_items i join public.stage_versions s on s.id = i.stage_version_id
      where i.content_version_id in (prior_id, current_id)), '[]'::jsonb)) into result;
  return result;
end
$$;
--> statement-breakpoint
revoke all on function content_admin.withdraw(uuid, uuid), content_admin.discard(uuid, uuid)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function content_admin.withdraw(uuid, uuid), content_admin.discard(uuid, uuid)
  to elzero_api;
