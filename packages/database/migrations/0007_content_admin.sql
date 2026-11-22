-- The API verifies the actor. Only the API database role may execute workflow
-- functions; the operator connection alone manages grants.
create schema content_admin;
--> statement-breakpoint
create table content_admin.grants (
  user_id uuid not null references auth.users (id) on delete restrict,
  role text not null check (role in ('editor', 'publisher')),
  primary key (user_id, role)
);
--> statement-breakpoint
create table content_admin.imports (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks (id),
  label text not null check (char_length(label) between 1 and 100),
  snapshot jsonb not null check (
    jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 1048576
  ),
  created_at timestamptz not null default clock_timestamp(),
  unique (track_id, label)
);
--> statement-breakpoint
create table content_admin.baseline_revisions (
  track_id uuid primary key references public.tracks (id),
  revision uuid not null default gen_random_uuid()
);
--> statement-breakpoint
create table content_admin.audit (
  id bigint generated always as identity primary key,
  action text not null check (action in ('import', 'review', 'publish', 'grant', 'revoke')),
  actor_id uuid,
  operator_name name,
  target_user_id uuid,
  target_role text check (target_role in ('editor', 'publisher')),
  import_id uuid references content_admin.imports (id),
  baseline_id uuid references public.content_versions (id),
  baseline_revision uuid,
  occurred_at timestamptz not null default clock_timestamp(),
  check (
    (action in ('grant', 'revoke') and operator_name is not null
      and target_user_id is not null and target_role is not null
      and actor_id is null and import_id is null and baseline_id is null and baseline_revision is null)
    or (action in ('import', 'review', 'publish') and actor_id is not null
      and import_id is not null and operator_name is null
      and target_user_id is null and target_role is null)
  )
);
--> statement-breakpoint
create unique index content_admin_single_event
  on content_admin.audit (import_id, action) where action in ('import', 'publish');
--> statement-breakpoint
create index content_admin_audit_import on content_admin.audit (import_id, id);
--> statement-breakpoint
create function content_admin.reject_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'content snapshots and audit events are append-only';
end
$$;
--> statement-breakpoint
create trigger imports_append_only before update or delete or truncate
  on content_admin.imports for each statement execute function content_admin.reject_mutation();
--> statement-breakpoint
create trigger audit_append_only before update or delete or truncate
  on content_admin.audit for each statement execute function content_admin.reject_mutation();
--> statement-breakpoint
-- Registry writes by the operator must use the same track lock as the service.
create function content_admin.lock_version_track() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' or (tg_op = 'UPDATE' and old.status = 'published') then
    perform 1 from public.tracks where id = new.track_id for update;
    insert into content_admin.baseline_revisions (track_id) values (new.track_id)
      on conflict (track_id) do update set revision = gen_random_uuid();
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger content_versions_lock_track before insert or update of status
  on public.content_versions for each row execute function content_admin.lock_version_track();
--> statement-breakpoint
create function content_admin.set_grant(target uuid, permission text, enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> current_user or target is null
    or permission is null or permission not in ('editor', 'publisher') or enabled is null then
    raise exception 'invalid grant operation';
  end if;
  if enabled then
    insert into content_admin.grants (user_id, role)
      values (target, permission) on conflict do nothing;
  else
    delete from content_admin.grants where user_id = target and role = permission;
  end if;
  if not found then return false; end if;
  insert into content_admin.audit (action, operator_name, target_user_id, target_role)
    values (case when enabled then 'grant' else 'revoke' end, session_user, target, permission);
  return true;
end
$$;
--> statement-breakpoint
create function content_admin.roles(actor uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'editor', coalesce(bool_or(role = 'editor'), false),
    'publisher', coalesce(bool_or(role = 'publisher'), false)
  ) from content_admin.grants where user_id = actor
$$;
--> statement-breakpoint
create function content_admin.can_import(actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from content_admin.grants where user_id = actor and role = 'editor')
$$;
--> statement-breakpoint
-- FOR SHARE keeps the authorization decision valid through commit. Revocation
-- waits for an in-flight action, and any later operation observes the deletion.
create function content_admin.hold_grant(actor uuid, permission text) returns boolean
language plpgsql set search_path = '' as $$
begin
  perform 1 from content_admin.grants
    where user_id = actor and role = permission for share;
  return found;
end
$$;
--> statement-breakpoint
create function content_admin.baseline(track uuid) returns uuid
language sql stable set search_path = '' as $$
  select (select id from public.content_versions where track_id = track and status = 'published')
$$;
--> statement-breakpoint
create function content_admin.catalog(actor uuid) returns jsonb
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
    order by is_draft desc, i.created_at desc, i.id limit 100
  ) as recent;
  return jsonb_build_object('outcome', 'ok', 'data',
    jsonb_build_object('roles', grants, 'versions', versions));
end
$$;
--> statement-breakpoint
-- Older published versions have registry rows but no import provenance. Return
-- only the facts the registry actually stores, using the same logical keys.
create function content_admin.legacy_entities(version_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('entity', entity, 'key', key, 'facts', facts)
    order by entity, key)
  from (
    select 'snapshot' as entity, t.key, jsonb_build_object(
      'snapshotOn', v.source_snapshot_on, 'courseCount', v.source_course_count,
      'lessonCount', v.source_lesson_count, 'assignmentCount', v.source_assignment_count
    ) as facts
    from public.content_versions v join public.tracks t on t.id = v.track_id
    where v.id = version_id
    union all
    select 'course', s.stage_key, jsonb_build_object(
      'courseKey', s.stage_key, 'position', s.position, 'titleAr', s.title_ar, 'titleEn', s.title_en
    ) from public.stage_versions s where s.content_version_id = version_id
    union all
    select 'item', i.item_key, jsonb_build_object(
      'courseKey', s.stage_key, 'kind', i.kind, 'position', i.position,
      'titleAr', i.title_ar, 'titleEn', i.title_en, 'sources', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'url', l.url, 'sourceName', l.source_name, 'retrievedOn', l.retrieved_on,
          'attributionNote', l.attribution_note
        ) order by l.url), '[]')
        from public.source_links l where l.content_item_id = i.id
      )
    )
    from public.content_items i join public.stage_versions s on s.id = i.stage_version_id
    where i.content_version_id = version_id
  ) as rows
$$;
--> statement-breakpoint
create function content_admin.detail(actor uuid, target uuid) returns jsonb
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
      'at', occurred_at, 'baselineId', baseline_id, 'baselineRevision', baseline_revision) order by id), '[]'),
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
create function content_admin.import_snapshot(actor uuid, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  track_key text := payload #>> '{inventory,trackKey}';
  draft_label text := payload ->> 'label';
  track uuid;
  created uuid;
  prior uuid;
  revision uuid;
begin
  if not content_admin.hold_grant(actor, 'editor') then
    return '{"outcome":"denied"}';
  end if;
  insert into public.tracks (key) values (track_key) on conflict (key) do nothing;
  select id into strict track from public.tracks where key = track_key for update;
  if exists (select 1 from public.content_versions where track_id = track and label = draft_label) then
    return '{"outcome":"conflict"}';
  end if;
  insert into content_admin.imports (track_id, label, snapshot)
    values (track, draft_label, payload) on conflict (track_id, label) do nothing
    returning id into created;
  if not found then return '{"outcome":"conflict"}'; end if;
  prior := content_admin.baseline(track);
  select r.revision into revision from content_admin.baseline_revisions r where r.track_id = track;
  insert into content_admin.audit (action, actor_id, import_id, baseline_id, baseline_revision)
    values ('import', actor, created, prior, revision);
  return jsonb_build_object('outcome', 'ok', 'data', jsonb_build_object('id', created));
end
$$;
--> statement-breakpoint
create function content_admin.project_release(draft content_admin.imports) returns void
language plpgsql set search_path = '' as $$
declare
  inventory jsonb := draft.snapshot -> 'inventory';
  meta jsonb := inventory -> 'snapshot';
begin
  insert into public.content_versions (
    id, track_id, label, source_snapshot_on, source_course_count, source_lesson_count, source_assignment_count
  ) values (
    draft.id, draft.track_id, draft.label, (meta ->> 'snapshotOn')::date,
    (meta ->> 'courseCount')::integer, (meta ->> 'lessonCount')::integer,
    (meta ->> 'assignmentCount')::integer
  );
  insert into public.stage_versions (content_version_id, stage_key, position, title_en)
    select draft.id, course ->> 'courseKey', (course ->> 'position')::integer, course ->> 'titleEn'
    from jsonb_array_elements(inventory -> 'courses') as course;
  insert into public.content_items (
    stage_version_id, content_version_id, item_key, kind, position, title_ar, title_en
  ) select s.id, draft.id, item ->> 'itemKey', item ->> 'kind', (item ->> 'position')::integer,
      item ->> 'titleAr', item ->> 'titleEn'
    from jsonb_array_elements(inventory -> 'courses') as course
    join public.stage_versions s on s.content_version_id = draft.id and s.stage_key = course ->> 'courseKey'
    cross join lateral jsonb_array_elements(nullif(course -> 'items', 'null')) as item;
  insert into public.source_links (
    content_item_id, content_version_id, url, source_name, retrieved_on, attribution_note
  ) select i.id, draft.id, source ->> 'url', source ->> 'sourceName',
      (source ->> 'retrievedOn')::date, source ->> 'attributionNote'
    from jsonb_array_elements(inventory -> 'courses') as course
    cross join lateral jsonb_array_elements(nullif(course -> 'items', 'null')) as item
    join public.content_items i on i.content_version_id = draft.id and i.item_key = item ->> 'itemKey'
    cross join lateral jsonb_array_elements(item -> 'sources') as source;
end
$$;
--> statement-breakpoint
create function content_admin.transition(actor uuid, target uuid, expected uuid, expected_revision uuid, decision text)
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
revoke all on schema content_admin from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on all tables in schema content_admin from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on all sequences in schema content_admin from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on all functions in schema content_admin from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema content_admin to elzero_api;
--> statement-breakpoint
grant execute on function content_admin.can_import(uuid), content_admin.catalog(uuid),
  content_admin.detail(uuid, uuid),
  content_admin.import_snapshot(uuid, jsonb), content_admin.transition(uuid, uuid, uuid, uuid, text) to elzero_api;
--> statement-breakpoint
-- Supabase can give its service role default grants on public tables. Registry
-- writes are reserved for the operator and the workflow, not the Data API.
revoke all on public.tracks, public.content_versions, public.stage_versions,
  public.content_items, public.source_links from service_role, elzero_api;
