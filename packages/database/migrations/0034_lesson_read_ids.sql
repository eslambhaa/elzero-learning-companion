-- #81b: lesson_read.get_lesson (0010) is replaced with create or replace so it
-- also returns the content item id of the lesson ('id' in the lesson object)
-- and of every outline entry ('id' in each outline object). The API uses these
-- ids on the server only, to read the learner's own completions and to record
-- a completion by lesson key; it never sends them to the browser.
-- Same signature, return type, stable security definer, search_path = '',
-- conflicting-publication check and elzero.org source filter. The body is the
-- 0010 body byte for byte plus the two ids. create or replace keeps the
-- function's owner and its ACL (only elzero_api executes).
-- No table, index, policy, RLS flag, grant or other function changes.
--
-- Drizzle runs this file in one transaction: a failure changes nothing.
-- Down-path (explicit, in docs/environments.md "Lesson read ids migration"):
-- as the owner, create or replace the function with its 0010 body (copy it
-- from 0010_lesson_read.sql) before any older API is deployed, because an
-- API from before #81b answers 500 for a lesson that carries ids. Then delete
-- the migration record:
-- delete from drizzle.__drizzle_migrations where created_at = 1766620800000;
create or replace function lesson_read.get_lesson(lesson_key text)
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
      'id', i.id,
      'key', i.item_key, 'titleAr', i.title_ar, 'titleEn', i.title_en,
      'sourceUrl', (select s.url from public.source_links s
        where s.content_item_id = i.id and s.content_version_id = i.content_version_id
          and s.url ~ '^https://(www\.)?elzero\.org([/?#]|$)'
        order by s.url limit 1)),
    'course', jsonb_build_object(
      'key', sv.stage_key, 'titleAr', sv.title_ar, 'titleEn', sv.title_en),
    'outline', (select jsonb_agg(jsonb_build_object(
        'id', o.id,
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
