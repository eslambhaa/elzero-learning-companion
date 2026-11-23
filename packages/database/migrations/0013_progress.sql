-- Main/extra classification of each stage, scoped to an immutable content
-- version. It is filled from the import snapshot's sourceLabel when a release
-- is published, and backfilled below for versions published before this
-- migration. Learners and the Data API never read it; only the progress read
-- function below, run by the API role, does.
create table public.stage_classifications (
  stage_version_id uuid not null,
  content_version_id uuid not null,
  classification text not null check (classification in ('main', 'extra')),
  primary key (stage_version_id, content_version_id),
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete cascade
);
--> statement-breakpoint
-- Backfill before the guard exists: the guard refuses rows of published versions.
insert into public.stage_classifications (stage_version_id, content_version_id, classification)
  select s.id, s.content_version_id, course ->> 'sourceLabel'
  from public.stage_versions s
  join content_admin.imports i on i.id = s.content_version_id
  cross join lateral jsonb_array_elements(i.snapshot -> 'inventory' -> 'courses') as course
  where course ->> 'courseKey' = s.stage_key
    and course ->> 'sourceLabel' in ('main', 'extra');
--> statement-breakpoint
create trigger stage_classifications_guard before insert or update or delete on public.stage_classifications
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
alter table public.stage_classifications enable row level security;
--> statement-breakpoint
alter table public.stage_classifications force row level security;
--> statement-breakpoint
revoke all on public.stage_classifications from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- The migration role owns the table. This policy lets the read function work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy stage_classifications_owner on public.stage_classifications
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Unchanged from 0011 except that it also records each course's main/extra
-- classification from its sourceLabel. A course with any other label gets none.
create or replace function content_admin.project_release(draft content_admin.imports) returns void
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
  insert into public.stage_classifications (stage_version_id, content_version_id, classification)
    select s.id, draft.id, course ->> 'sourceLabel'
    from jsonb_array_elements(inventory -> 'courses') as course
    join public.stage_versions s on s.content_version_id = draft.id and s.stage_key = course ->> 'courseKey'
    where course ->> 'sourceLabel' in ('main', 'extra');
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
  insert into public.assignment_groups (
    content_version_id, stage_version_id, group_key, position, first_lesson, last_lesson, title_ar, title_en
  ) select draft.id, s.id, grp ->> 'groupKey', (grp ->> 'position')::integer,
      (grp ->> 'firstLesson')::integer, (grp ->> 'lastLesson')::integer,
      grp ->> 'titleAr', grp ->> 'titleEn'
    from jsonb_array_elements(inventory -> 'courses') as course
    join public.stage_versions s on s.content_version_id = draft.id and s.stage_key = course ->> 'courseKey'
    cross join lateral jsonb_array_elements(nullif(course -> 'assignmentGroups', 'null')) as grp;
  insert into public.assignment_group_sources (
    assignment_group_id, content_version_id, url, source_name, retrieved_on, attribution_note
  ) select g.id, draft.id, source ->> 'url', source ->> 'sourceName',
      (source ->> 'retrievedOn')::date, source ->> 'attributionNote'
    from jsonb_array_elements(inventory -> 'courses') as course
    cross join lateral jsonb_array_elements(nullif(course -> 'assignmentGroups', 'null')) as grp
    join public.assignment_groups g on g.content_version_id = draft.id and g.group_key = grp ->> 'groupKey'
    cross join lateral jsonb_array_elements(grp -> 'sources') as source;
  insert into public.assignment_group_items (content_item_id, content_version_id, assignment_group_id)
    select i.id, draft.id, g.id
    from jsonb_array_elements(inventory -> 'courses') as course
    cross join lateral jsonb_array_elements(nullif(course -> 'items', 'null')) as item
    join public.content_items i on i.content_version_id = draft.id and i.item_key = item ->> 'itemKey'
    join public.assignment_groups g
      on g.content_version_id = draft.id and g.group_key = item ->> 'assignmentGroupKey'
    where i.kind = 'assignment';
  if exists (select 1 from public.content_items i
    where i.content_version_id = draft.id and i.kind = 'assignment'
      and not exists (select 1 from public.assignment_group_items m where m.content_item_id = i.id)) then
    raise exception 'every assignment must belong to an assignment group of its course';
  end if;
end
$$;
--> statement-breakpoint
-- Structure of the one published Front-End version for the progress
-- calculation. It returns no learner data.
create schema progress_read;
--> statement-breakpoint
revoke all on schema progress_read from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create function progress_read.version_structure()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  published uuid[];
begin
  select array_agg(v.id) into published from (select v2.id from public.content_versions v2
    join public.tracks t on t.id = v2.track_id
    where t.key = 'front-end' and v2.status = 'published' limit 2) v;
  if coalesce(array_length(published, 1), 0) > 1 then
    raise exception 'conflicting publications';
  end if;
  if published is null then
    return null;
  end if;
  return (select jsonb_build_object(
    'versionId', v.id,
    'label', v.label,
    'stages', coalesce((select jsonb_agg(jsonb_build_object(
        'stageId', s.id,
        'classification', c.classification,
        'lessons', (select count(*) from public.content_items i
          where i.stage_version_id = s.id and i.content_version_id = s.content_version_id and i.kind = 'lesson'),
        'assignments', (select count(*) from public.content_items i
          where i.stage_version_id = s.id and i.content_version_id = s.content_version_id and i.kind = 'assignment'),
        'quiz', q.state) order by s.position)
      from public.stage_versions s
      left join public.stage_classifications c
        on c.stage_version_id = s.id and c.content_version_id = s.content_version_id
      left join public.official_quiz_availability q
        on q.stage_version_id = s.id and q.content_version_id = s.content_version_id
      where s.content_version_id = v.id), '[]'::jsonb))
    from public.content_versions v where v.id = published[1]);
end
$$;
--> statement-breakpoint
revoke all on all functions in schema progress_read from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema progress_read to elzero_api;
--> statement-breakpoint
grant execute on function progress_read.version_structure() to elzero_api;
