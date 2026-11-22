-- Read access to one lesson and its course outline for the lesson page. The
-- content tables stay ungranted, so only this function, run by the API role,
-- can read them. The API checks stage access before it returns the data.
create schema lesson_read;
--> statement-breakpoint
revoke all on schema lesson_read from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Returns the lesson with the given key in the one published Front-End
-- version, with its stage's lessons in position order, or null.
create function lesson_read.get_lesson(lesson_key text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if (select count(*) from (select 1 from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' limit 2) published) > 1 then
    raise exception 'conflicting publications';
  end if;
  select jsonb_build_object(
    'versionId', i.content_version_id,
    'stageId', i.stage_version_id,
    'lesson', jsonb_build_object(
      'key', i.item_key, 'titleAr', i.title_ar, 'titleEn', i.title_en,
      'sourceUrl', (select s.url from public.source_links s
        where s.content_item_id = i.id and s.content_version_id = i.content_version_id
          and s.url ~ '^https://(www\.)?elzero\.org([/?#]|$)'
        order by s.url limit 1)),
    'course', jsonb_build_object(
      'key', sv.stage_key, 'titleAr', sv.title_ar, 'titleEn', sv.title_en),
    'outline', (select jsonb_agg(jsonb_build_object(
        'key', o.item_key, 'titleAr', o.title_ar, 'titleEn', o.title_en)
        order by o.position)
      from public.content_items o
      where o.stage_version_id = i.stage_version_id
        and o.content_version_id = i.content_version_id and o.kind = 'lesson')
  ) into result
  from public.content_items i
  join public.stage_versions sv
    on sv.id = i.stage_version_id and sv.content_version_id = i.content_version_id
  join public.content_versions v on v.id = i.content_version_id
  join public.tracks t on t.id = v.track_id
  where i.item_key = lesson_key and i.kind = 'lesson'
    and t.key = 'front-end' and v.status = 'published';
  return result;
end
$$;
--> statement-breakpoint
revoke all on all functions in schema lesson_read from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema lesson_read to elzero_api;
--> statement-breakpoint
grant execute on function lesson_read.get_lesson(text) to elzero_api;
