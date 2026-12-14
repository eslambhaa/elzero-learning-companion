-- Server-side code editor drafts (#126, B035c; owner questions 1-3 on the
-- recommended defaults, 2026-12-14; the owner approves this before merge and
-- applies it). One private HTML/CSS draft per learner and assignment key, so
-- the editor draft follows the learner across devices. Keyed by the stable
-- item key, like lesson notes (0012), so a draft survives new releases.
-- A learner can read only their own row. Only the API role writes, through
-- code_drafts_private.save_draft, after the server has checked stage access.
-- Each field holds at most 50,000 characters. Emptying both fields keeps the
-- row with empty text and the next version, so versions only ever go up for a
-- learner and assignment and a stale base can never match again. There are no
-- revisions and no expiry: the row lasts until the auth user is deleted
-- (cascade). Drafts are inert text: nothing here parses or runs them.
-- No existing table, grant, policy or function changes, and nothing is
-- backfilled. Drizzle runs this file in one transaction, so a failure changes
-- nothing.
-- Down path (owner only): deploy the previous API, then
--   revoke execute on function code_drafts_private.save_draft(uuid, text, text, text, integer) from elzero_api;
-- Dropping the table deletes every learner's drafts and needs a separate
-- reviewed migration, plus
--   delete from drizzle.__drizzle_migrations where created_at = 1766448000000;
create table public.code_drafts (
  user_id uuid not null references auth.users (id) on delete cascade,
  assignment_key text not null check (
    char_length(assignment_key) between 1 and 100
    and assignment_key ~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
  ),
  -- PostgreSQL text cannot hold NUL, so the API rejects it before it gets here.
  html text not null check (char_length(html) <= 50000),
  css text not null check (char_length(css) <= 50000),
  version integer not null check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, assignment_key)
);
--> statement-breakpoint
alter table public.code_drafts enable row level security;
--> statement-breakpoint
alter table public.code_drafts force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.code_drafts
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select (user_id, assignment_key, html, css, version, created_at, updated_at)
  on public.code_drafts to authenticated;
--> statement-breakpoint
create policy code_drafts_select_own on public.code_drafts
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the write function work
-- under forced RLS if that owner does not have BYPASSRLS.
create policy code_drafts_owner on public.code_drafts
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema code_drafts_private;
--> statement-breakpoint
revoke all on schema code_drafts_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Saves the actor's draft for an assignment of the one published Front-End
-- version when base_version matches the stored version (0 when there is
-- none). A mismatch is a conflict that returns the stored draft and writes
-- nothing. An identical save changes nothing. Otherwise the version goes up
-- by one, also when both fields are emptied: the row is kept with empty text,
-- so a version number is never reused. An empty first save stores nothing.
-- FOR SHARE keeps the version published until commit.
create function code_drafts_private.save_draft(actor uuid, assignment_key text,
  html text, css text, base_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  published_version uuid;
  stored public.code_drafts%rowtype;
  saved public.code_drafts%rowtype;
  empty_draft constant jsonb := jsonb_build_object(
    'html', '', 'css', '', 'version', 0, 'updatedAt', null);
begin
  if actor is null or assignment_key is null or html is null or css is null
    or base_version is null or base_version < 0
    or char_length(assignment_key) not between 1 and 100
    or assignment_key !~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
    or char_length(html) > 50000 or char_length(css) > 50000 then
    raise exception 'invalid draft request';
  end if;
  select array_agg(locked.id) into published from (select v.id from public.content_versions v
    join public.tracks t on t.id = v.track_id
    where t.key = 'front-end' and v.status = 'published' for share of v) locked;
  if cardinality(published) > 1 then raise exception 'conflicting publications'; end if;
  published_version := published[1];
  if not exists (select 1 from public.content_items i
    where i.item_key = save_draft.assignment_key and i.content_version_id = published_version
      and i.kind = 'assignment') then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  select * into stored from public.code_drafts d
    where d.user_id = actor and d.assignment_key = save_draft.assignment_key for update;
  if not found then
    if base_version <> 0 then
      return jsonb_build_object('outcome', 'conflict', 'draft', empty_draft);
    end if;
    if save_draft.html = '' and save_draft.css = '' then
      return jsonb_build_object('outcome', 'ok', 'draft', empty_draft);
    end if;
    -- A concurrent first save may have inserted the row; that one wins.
    insert into public.code_drafts (user_id, assignment_key, html, css, version)
      values (actor, save_draft.assignment_key, save_draft.html, save_draft.css, 1)
      on conflict do nothing returning * into saved;
    if not found then
      select * into stored from public.code_drafts d
        where d.user_id = actor and d.assignment_key = save_draft.assignment_key;
      if not found then
        return jsonb_build_object('outcome', 'conflict', 'draft', empty_draft);
      end if;
      return jsonb_build_object('outcome', 'conflict', 'draft', jsonb_build_object(
        'html', stored.html, 'css', stored.css,
        'version', stored.version, 'updatedAt', stored.updated_at));
    end if;
  elsif stored.version <> base_version then
    return jsonb_build_object('outcome', 'conflict', 'draft', jsonb_build_object(
      'html', stored.html, 'css', stored.css,
      'version', stored.version, 'updatedAt', stored.updated_at));
  elsif stored.html = save_draft.html and stored.css = save_draft.css then
    saved := stored;
  else
    update public.code_drafts d set html = save_draft.html, css = save_draft.css,
      version = stored.version + 1, updated_at = now()
      where d.user_id = actor and d.assignment_key = save_draft.assignment_key
      returning * into saved;
  end if;
  return jsonb_build_object('outcome', 'ok', 'draft', jsonb_build_object(
    'html', saved.html, 'css', saved.css,
    'version', saved.version, 'updatedAt', saved.updated_at));
end
$$;
--> statement-breakpoint
revoke all on all functions in schema code_drafts_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema code_drafts_private to elzero_api;
--> statement-breakpoint
grant execute on function code_drafts_private.save_draft(uuid, text, text, text, integer)
  to elzero_api;
