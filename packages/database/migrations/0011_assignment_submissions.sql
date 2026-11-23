-- Official Elzero assignment groups per content version, written when a release
-- is published, and learners' GitHub link submissions for assignments. A
-- submission is a self-reported, unverified link: nothing here reviews it,
-- awards XP, writes stage progress or unlocks a stage.
create table public.assignment_groups (
  id uuid primary key default gen_random_uuid(),
  content_version_id uuid not null,
  stage_version_id uuid not null,
  group_key text not null check (
    char_length(group_key) between 1 and 100
    and group_key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
  ),
  position integer not null check (position > 0),
  first_lesson integer not null check (first_lesson > 0),
  last_lesson integer not null,
  title_ar text null check (char_length(title_ar) between 1 and 300),
  title_en text null check (char_length(title_en) between 1 and 300),
  check (last_lesson >= first_lesson),
  check (title_ar is not null or title_en is not null),
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete cascade,
  unique (content_version_id, group_key),
  unique (stage_version_id, position),
  unique (id, content_version_id)
);
--> statement-breakpoint
create table public.assignment_group_sources (
  id uuid primary key default gen_random_uuid(),
  assignment_group_id uuid not null,
  content_version_id uuid not null,
  url text not null check (
    url like 'https://%' and char_length(url) <= 2048
  ),
  source_name text not null check (char_length(source_name) between 1 and 200),
  retrieved_on date not null,
  attribution_note text null check (char_length(attribution_note) <= 2000),
  foreign key (assignment_group_id, content_version_id)
    references public.assignment_groups (id, content_version_id) on delete cascade,
  unique (assignment_group_id, url)
);
--> statement-breakpoint
-- Each assignment item belongs to exactly one group of its own stage and version.
create table public.assignment_group_items (
  content_item_id uuid primary key,
  content_version_id uuid not null,
  assignment_group_id uuid not null,
  foreign key (content_item_id, content_version_id)
    references public.content_items (id, content_version_id) on delete cascade,
  foreign key (assignment_group_id, content_version_id)
    references public.assignment_groups (id, content_version_id) on delete cascade
);
--> statement-breakpoint
create index assignment_group_items_group on public.assignment_group_items (assignment_group_id);
--> statement-breakpoint
create function public.assignment_group_items_check() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.content_items i
    join public.assignment_groups g
      on g.id = new.assignment_group_id and g.content_version_id = i.content_version_id
    where i.id = new.content_item_id and i.content_version_id = new.content_version_id
      and i.kind = 'assignment' and g.stage_version_id = i.stage_version_id
  ) then
    raise exception 'an assignment group member must be an assignment of the same stage and version';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger assignment_group_items_check
  before insert or update on public.assignment_group_items
  for each row execute function public.assignment_group_items_check();
--> statement-breakpoint
create trigger assignment_groups_guard
  before insert or update or delete on public.assignment_groups
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
create trigger assignment_group_sources_guard
  before insert or update or delete on public.assignment_group_sources
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
create trigger assignment_group_items_guard
  before insert or update or delete on public.assignment_group_items
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
revoke execute on function public.assignment_group_items_check()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.assignment_groups enable row level security;
--> statement-breakpoint
alter table public.assignment_groups force row level security;
--> statement-breakpoint
alter table public.assignment_group_sources enable row level security;
--> statement-breakpoint
alter table public.assignment_group_sources force row level security;
--> statement-breakpoint
alter table public.assignment_group_items enable row level security;
--> statement-breakpoint
alter table public.assignment_group_items force row level security;
--> statement-breakpoint
revoke all on public.assignment_groups, public.assignment_group_sources,
  public.assignment_group_items from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Unchanged from 0007 except that it also projects assignment groups, their
-- sources and item membership, and refuses a release with an ungrouped
-- assignment. Courses without groups (null) are skipped.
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
-- One row per submission attempt. A learner reads only their own rows; only the
-- API role writes them, through the functions below, after the server has
-- checked stage access. The three state columns are pinned to the only values
-- this release can produce; later migrations widen them.
create table public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content_version_id uuid not null,
  content_item_id uuid not null,
  stage_version_id uuid not null,
  status text not null check (status = 'submitted'),
  evidence_source text not null check (evidence_source = 'github_url'),
  verification_status text not null check (verification_status = 'unverified'),
  github_url text not null check (
    char_length(github_url) <= 500
    and github_url ~ '^https://github\.com/[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}(/[A-Za-z0-9._~!$&()*+,;=:@%-]+)*$'
  ),
  created_at timestamptz not null default now(),
  foreign key (content_item_id, content_version_id)
    references public.content_items (id, content_version_id) on delete restrict,
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete restrict
);
--> statement-breakpoint
create index assignment_submissions_latest on public.assignment_submissions
  (user_id, content_item_id, content_version_id, created_at desc);
--> statement-breakpoint
alter table public.assignment_submissions enable row level security;
--> statement-breakpoint
alter table public.assignment_submissions force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.assignment_submissions from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (id, user_id, content_version_id, content_item_id, stage_version_id,
  status, evidence_source, verification_status, github_url, created_at)
  on public.assignment_submissions to authenticated;
--> statement-breakpoint
create policy assignment_submissions_select_own on public.assignment_submissions
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the write functions work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy assignment_submissions_owner on public.assignment_submissions
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema assignment_private;
--> statement-breakpoint
revoke all on schema assignment_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- A key is scoped to its learner and names the one assignment and normalized
-- URL it may submit, and the submission it created.
create table assignment_private.idempotency_keys (
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key text not null,
  content_item_id uuid not null,
  content_version_id uuid not null,
  github_url text not null,
  submission_id uuid null references public.assignment_submissions (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, idempotency_key)
);
--> statement-breakpoint
alter table assignment_private.idempotency_keys enable row level security;
--> statement-breakpoint
alter table assignment_private.idempotency_keys force row level security;
--> statement-breakpoint
create policy idempotency_keys_owner on assignment_private.idempotency_keys
  to current_user using (true) with check (true);
--> statement-breakpoint
-- The public shape of one submission, without item, stage or version ids.
create function assignment_private.submission_json(submission uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'assignmentKey', i.item_key,
    'status', s.status, 'evidenceSource', s.evidence_source,
    'verificationStatus', s.verification_status, 'githubUrl', s.github_url,
    'submittedAt', s.created_at)
  from public.assignment_submissions s
  join public.content_items i
    on i.id = s.content_item_id and i.content_version_id = s.content_version_id
  where s.id = submission
$$;
--> statement-breakpoint
-- Returns the version, stage and item of an assignment key in the one
-- published Front-End version, or no row.
create function assignment_private.resolve_assignment(assignment_key text)
returns table (version_id uuid, stage_id uuid, item_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select count(*) from (select 1 from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' limit 2) published) > 1 then
    raise exception 'conflicting publications';
  end if;
  return query select i.content_version_id, i.stage_version_id, i.id
    from public.content_items i
    join public.content_versions v on v.id = i.content_version_id
    join public.tracks t on t.id = v.track_id
    where i.item_key = assignment_key and i.kind = 'assignment'
      and t.key = 'front-end' and v.status = 'published';
end
$$;
--> statement-breakpoint
-- Records one submitted, unverified GitHub link and returns it. FOR SHARE keeps
-- the version published until commit. A replayed key returns its submission; a
-- key reused for another assignment or URL is a conflict. It writes nothing else.
create function assignment_private.record_submission(actor uuid, assignment_key text,
  url text, request_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  version uuid;
  item uuid;
  stage uuid;
  stored assignment_private.idempotency_keys%rowtype;
  created uuid;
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
-- Returns one submission when the actor owns it, or null. Submissions of an
-- archived version stay readable by their owner.
create function assignment_private.get_submission(actor uuid, submission uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select assignment_private.submission_json(s.id)
  from public.assignment_submissions s
  where s.id = submission and s.user_id = actor
$$;
--> statement-breakpoint
-- Returns an assignment of the one published Front-End version with its
-- course, group, elzero.org source and the actor's latest submission in that
-- version, or null. The ids are for the API's stage check only.
create function assignment_private.get_assignment(actor uuid, assignment_key text)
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
    'assignment', jsonb_build_object(
      'key', i.item_key, 'titleAr', i.title_ar, 'titleEn', i.title_en,
      'source', (select jsonb_build_object('url', l.url, 'sourceName', l.source_name,
          'retrievedOn', l.retrieved_on, 'attributionNote', l.attribution_note)
        from public.source_links l
        where l.content_item_id = i.id and l.content_version_id = i.content_version_id
          and l.url ~ '^https://(www\.)?elzero\.org([/?#]|$)'
        order by l.url limit 1)),
    'course', jsonb_build_object(
      'key', sv.stage_key, 'titleAr', sv.title_ar, 'titleEn', sv.title_en),
    'group', (select jsonb_build_object('key', g.group_key, 'position', g.position,
        'titleAr', g.title_ar, 'titleEn', g.title_en,
        'firstLesson', g.first_lesson, 'lastLesson', g.last_lesson)
      from public.assignment_group_items m
      join public.assignment_groups g
        on g.id = m.assignment_group_id and g.content_version_id = m.content_version_id
      where m.content_item_id = i.id and m.content_version_id = i.content_version_id),
    'latestSubmission', (select assignment_private.submission_json(s.id)
      from public.assignment_submissions s
      where s.user_id = actor and s.content_item_id = i.id
        and s.content_version_id = i.content_version_id
      order by s.created_at desc, s.id desc limit 1)
  ) into result
  from public.content_items i
  join public.stage_versions sv
    on sv.id = i.stage_version_id and sv.content_version_id = i.content_version_id
  join public.content_versions v on v.id = i.content_version_id
  join public.tracks t on t.id = v.track_id
  where i.item_key = assignment_key and i.kind = 'assignment'
    and t.key = 'front-end' and v.status = 'published';
  return result;
end
$$;
--> statement-breakpoint
revoke all on all tables in schema assignment_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on all functions in schema assignment_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema assignment_private to elzero_api;
--> statement-breakpoint
grant execute on function assignment_private.resolve_assignment(text),
  assignment_private.record_submission(uuid, text, text, text),
  assignment_private.get_submission(uuid, uuid),
  assignment_private.get_assignment(uuid, text) to elzero_api;
