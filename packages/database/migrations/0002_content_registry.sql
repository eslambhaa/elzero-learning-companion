-- Versioned content registry: a track has content versions, a version has
-- ordered stages, a stage has ordered items, and an item has source links.
-- Tracks, stages and items carry stable logical keys that repeat across
-- versions; every version row has its own id. A version moves
-- draft -> published -> archived, and the triggers below reject any change
-- to a published or archived version or its rows except the archive move.
-- No client role gets grants or policies yet.
create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (
    char_length(key) between 1 and 100
    and key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
  ),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create table public.content_versions (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks (id) on delete restrict,
  label text not null check (char_length(label) between 1 and 100),
  status text not null default 'draft' check (
    status in ('draft', 'published', 'archived')
  ),
  source_snapshot_on date null,
  source_course_count integer null check (source_course_count >= 0),
  source_lesson_count integer null check (source_lesson_count >= 0),
  source_assignment_count integer null check (source_assignment_count >= 0),
  published_at timestamptz null,
  archived_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (track_id, label),
  check (
    (status = 'draft' and published_at is null and archived_at is null)
    or (status = 'published' and published_at is not null and archived_at is null)
    or (status = 'archived' and published_at is not null and archived_at is not null)
  )
);
--> statement-breakpoint
create table public.stage_versions (
  id uuid primary key default gen_random_uuid(),
  content_version_id uuid not null
    references public.content_versions (id) on delete cascade,
  stage_key text not null check (
    char_length(stage_key) between 1 and 100
    and stage_key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
  ),
  position integer not null check (position > 0),
  title_ar text null check (char_length(title_ar) between 1 and 300),
  title_en text null check (char_length(title_en) between 1 and 300),
  check (title_ar is not null or title_en is not null),
  unique (content_version_id, stage_key),
  unique (content_version_id, position),
  unique (id, content_version_id)
);
--> statement-breakpoint
create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  stage_version_id uuid not null,
  content_version_id uuid not null,
  item_key text not null check (
    char_length(item_key) between 1 and 100
    and item_key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
  ),
  kind text not null check (
    kind in ('lesson', 'assignment', 'project', 'resource')
  ),
  position integer not null check (position > 0),
  title_ar text null check (char_length(title_ar) between 1 and 300),
  title_en text null check (char_length(title_en) between 1 and 300),
  check (title_ar is not null or title_en is not null),
  foreign key (stage_version_id, content_version_id)
    references public.stage_versions (id, content_version_id) on delete cascade,
  unique (content_version_id, item_key),
  unique (stage_version_id, position),
  unique (id, content_version_id)
);
--> statement-breakpoint
create table public.source_links (
  id uuid primary key default gen_random_uuid(),
  content_item_id uuid not null,
  content_version_id uuid not null,
  url text not null check (
    url like 'https://%' and char_length(url) <= 2048
  ),
  source_name text not null check (char_length(source_name) between 1 and 200),
  retrieved_on date not null,
  attribution_note text null check (char_length(attribution_note) <= 2000),
  foreign key (content_item_id, content_version_id)
    references public.content_items (id, content_version_id) on delete cascade,
  unique (content_item_id, url)
);
--> statement-breakpoint
create function public.tracks_keep_key() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if new.key is distinct from old.key then
    raise exception 'track key is immutable';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger tracks_keep_key
  before update on public.tracks
  for each row execute function public.tracks_keep_key();
--> statement-breakpoint
-- Allows draft edits, draft -> published and published -> archived, and
-- deleting only drafts. The archive move may change nothing but the status.
create function public.content_versions_guard() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'published content is immutable: cannot delete a % content version', old.status;
    end if;
    return old;
  end if;
  if old.status = 'draft' and new.status = 'draft' then
    return new;
  end if;
  if old.status = 'draft' and new.status = 'published' then
    new.published_at := now();
    return new;
  end if;
  if old.status = 'published' and new.status = 'archived' then
    if to_jsonb(new) - 'status' - 'archived_at'
       is distinct from to_jsonb(old) - 'status' - 'archived_at' then
      raise exception 'published content is immutable: archiving may only change the status';
    end if;
    new.archived_at := now();
    return new;
  end if;
  if old.status = 'draft' then
    raise exception 'invalid content version status change from draft to %', new.status;
  end if;
  raise exception 'published content is immutable: cannot change a % content version', old.status;
end
$$;
--> statement-breakpoint
create trigger content_versions_guard
  before update or delete on public.content_versions
  for each row execute function public.content_versions_guard();
--> statement-breakpoint
-- Rows of stages, items and links may change only while their version, and
-- for an update both the old and new version, is a draft. It fails closed: a
-- version that is missing or not visible rejects inserts and updates, and is
-- allowed only for a delete, which is the cascade from deleting a draft.
create function public.content_rows_guard() returns trigger
  language plpgsql
  set search_path = ''
as $$
declare
  version_status text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    select status into version_status
      from public.content_versions
      where id = old.content_version_id
      for share;
    if not found then
      if tg_op = 'DELETE' then
        return old;
      end if;
      raise exception 'content version % is missing or not visible', old.content_version_id;
    end if;
    if version_status <> 'draft' then
      raise exception 'published content is immutable: cannot change a row of a % content version', version_status;
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
  end if;
  select status into version_status
    from public.content_versions
    where id = new.content_version_id
    for share;
  if not found then
    raise exception 'content version % is missing or not visible', new.content_version_id;
  end if;
  if version_status <> 'draft' then
    raise exception 'published content is immutable: cannot change a row of a % content version', version_status;
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger stage_versions_guard
  before insert or update or delete on public.stage_versions
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
create trigger content_items_guard
  before insert or update or delete on public.content_items
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
create trigger source_links_guard
  before insert or update or delete on public.source_links
  for each row execute function public.content_rows_guard();
--> statement-breakpoint
revoke execute on function public.tracks_keep_key() from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.content_versions_guard() from public, anon, authenticated;
--> statement-breakpoint
revoke execute on function public.content_rows_guard() from public, anon, authenticated;
--> statement-breakpoint
alter table public.tracks enable row level security;
--> statement-breakpoint
alter table public.tracks force row level security;
--> statement-breakpoint
revoke all on public.tracks from public, anon, authenticated;
--> statement-breakpoint
alter table public.content_versions enable row level security;
--> statement-breakpoint
alter table public.content_versions force row level security;
--> statement-breakpoint
revoke all on public.content_versions from public, anon, authenticated;
--> statement-breakpoint
alter table public.stage_versions enable row level security;
--> statement-breakpoint
alter table public.stage_versions force row level security;
--> statement-breakpoint
revoke all on public.stage_versions from public, anon, authenticated;
--> statement-breakpoint
alter table public.content_items enable row level security;
--> statement-breakpoint
alter table public.content_items force row level security;
--> statement-breakpoint
revoke all on public.content_items from public, anon, authenticated;
--> statement-breakpoint
alter table public.source_links enable row level security;
--> statement-breakpoint
alter table public.source_links force row level security;
--> statement-breakpoint
revoke all on public.source_links from public, anon, authenticated;
