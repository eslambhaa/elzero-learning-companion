-- One private note per learner and lesson key, with its last 20 text
-- revisions. A learner can read only their own rows. Only the API role writes
-- them, through the function below, after the server has checked stage
-- access. Notes are keyed by the stable item key, so they survive new releases.
create table public.lesson_notes (
  user_id uuid not null references auth.users (id) on delete cascade,
  lesson_key text not null check (
    char_length(lesson_key) between 1 and 100
    and lesson_key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
  ),
  -- PostgreSQL text cannot hold NUL, so the API rejects it before it gets here.
  body text not null check (char_length(body) <= 20000),
  version integer not null check (version > 0),
  review_later boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, lesson_key)
);
--> statement-breakpoint
create table public.lesson_note_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  lesson_key text not null,
  version integer not null check (version > 0),
  body text not null check (char_length(body) <= 20000),
  created_at timestamptz not null default now(),
  foreign key (user_id, lesson_key)
    references public.lesson_notes (user_id, lesson_key) on delete cascade,
  unique (user_id, lesson_key, version)
);
--> statement-breakpoint
alter table public.lesson_notes enable row level security;
--> statement-breakpoint
alter table public.lesson_notes force row level security;
--> statement-breakpoint
alter table public.lesson_note_revisions enable row level security;
--> statement-breakpoint
alter table public.lesson_note_revisions force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.lesson_notes, public.lesson_note_revisions
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (user_id, lesson_key, body, version, review_later, created_at, updated_at)
  on public.lesson_notes to authenticated;
--> statement-breakpoint
grant select (id, user_id, lesson_key, version, body, created_at)
  on public.lesson_note_revisions to authenticated;
--> statement-breakpoint
create policy lesson_notes_select_own on public.lesson_notes
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy lesson_note_revisions_select_own on public.lesson_note_revisions
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the tables. These policies let the write function
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy lesson_notes_owner on public.lesson_notes
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy lesson_note_revisions_owner on public.lesson_note_revisions
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema lesson_notes_private;
--> statement-breakpoint
revoke all on schema lesson_notes_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Saves the actor's note for a lesson of the one published Front-End version
-- when base_version matches the stored version (0 when there is none). A
-- mismatch is a conflict that returns the stored note and writes nothing. An
-- identical save changes nothing. Otherwise the version goes up by one, a
-- revision is kept when the text changed, and revisions beyond the newest 20
-- are deleted. FOR SHARE keeps the version published until commit.
create function lesson_notes_private.save_note(actor uuid, lesson_key text,
  body text, review_later boolean, base_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  published_version uuid;
  stored public.lesson_notes%rowtype;
  bumped integer;
  saved public.lesson_notes%rowtype;
begin
  if actor is null or lesson_key is null or body is null or review_later is null
    or base_version is null or base_version < 0
    or char_length(lesson_key) > 100 or lesson_key !~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
    or char_length(body) > 20000 then
    raise exception 'invalid note request';
  end if;
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  published_version := published[1];
  if not exists (select 1 from public.content_items i
    where i.item_key = save_note.lesson_key and i.content_version_id = published_version
      and i.kind = 'lesson') then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  select * into stored from public.lesson_notes n
    where n.user_id = actor and n.lesson_key = save_note.lesson_key for update;
  if not found then
    if base_version <> 0 then
      return jsonb_build_object('outcome', 'conflict', 'note', jsonb_build_object(
        'text', '', 'version', 0, 'reviewLater', false, 'updatedAt', null));
    end if;
    if body = '' and not review_later then
      return jsonb_build_object('outcome', 'ok', 'note', jsonb_build_object(
        'text', '', 'version', 0, 'reviewLater', false, 'updatedAt', null));
    end if;
    -- A concurrent first save may have inserted the row; that one wins.
    insert into public.lesson_notes (user_id, lesson_key, body, version, review_later)
      values (actor, save_note.lesson_key, save_note.body, 1, save_note.review_later)
      on conflict do nothing returning * into saved;
    if not found then
      select * into stored from public.lesson_notes n
        where n.user_id = actor and n.lesson_key = save_note.lesson_key;
      return jsonb_build_object('outcome', 'conflict', 'note', jsonb_build_object(
        'text', stored.body, 'version', stored.version,
        'reviewLater', stored.review_later, 'updatedAt', stored.updated_at));
    end if;
    if saved.body <> '' then
      insert into public.lesson_note_revisions (user_id, lesson_key, version, body)
        values (actor, saved.lesson_key, saved.version, saved.body);
    end if;
  elsif stored.version <> base_version then
    return jsonb_build_object('outcome', 'conflict', 'note', jsonb_build_object(
      'text', stored.body, 'version', stored.version,
      'reviewLater', stored.review_later, 'updatedAt', stored.updated_at));
  elsif stored.body = save_note.body and stored.review_later = save_note.review_later then
    saved := stored;
  else
    bumped := stored.version + 1;
    update public.lesson_notes n set body = save_note.body,
      review_later = save_note.review_later, version = bumped, updated_at = now()
      where n.user_id = actor and n.lesson_key = save_note.lesson_key
      returning * into saved;
    if stored.body <> save_note.body then
      insert into public.lesson_note_revisions (user_id, lesson_key, version, body)
        values (actor, saved.lesson_key, bumped, saved.body);
      delete from public.lesson_note_revisions r
        where r.user_id = actor and r.lesson_key = save_note.lesson_key
          and r.version not in (select k.version from public.lesson_note_revisions k
            where k.user_id = actor and k.lesson_key = save_note.lesson_key
            order by k.version desc limit 20);
    end if;
  end if;
  return jsonb_build_object('outcome', 'ok', 'note', jsonb_build_object(
    'text', saved.body, 'version', saved.version,
    'reviewLater', saved.review_later, 'updatedAt', saved.updated_at));
end
$$;
--> statement-breakpoint
revoke all on all functions in schema lesson_notes_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema lesson_notes_private to elzero_api;
--> statement-breakpoint
grant execute on function lesson_notes_private.save_note(uuid, text, text, boolean, integer)
  to elzero_api;
