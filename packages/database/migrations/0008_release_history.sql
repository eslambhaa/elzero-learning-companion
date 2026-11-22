-- Only the API role can call these read-only, allowlisted projections.
create index content_versions_release_history on public.content_versions (track_id, published_at desc, id desc) where status = 'archived';
--> statement-breakpoint
create schema release_history;
--> statement-breakpoint
revoke all on schema release_history from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create function release_history.list_releases(before_id uuid)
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
      where t.key = 'front-end' and v.status = 'archived' and v.id = before_id;
    if anchor_time is null then raise exception 'invalid cursor'; end if;
  end if;
  with candidates as materialized (
    select v.id, v.label, v.published_at from public.content_versions v
      join public.tracks t on t.id = v.track_id
      where t.key = 'front-end' and v.status = 'archived'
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
create function release_history.compare_releases(prior_id uuid, current_id uuid)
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
    where t.key = 'front-end' and v.status = 'archived' and v.id = prior_id;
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
revoke all on all functions in schema release_history from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema release_history to elzero_api;
--> statement-breakpoint
grant execute on function release_history.list_releases(uuid), release_history.compare_releases(uuid, uuid) to elzero_api;
