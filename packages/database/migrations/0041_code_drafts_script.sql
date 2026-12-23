-- JavaScript exercises in the code editor (#125, part 125a; spec
-- .abdy/jobs/125/spec.md §2.4, lead decision Dec 23; the owner approves this
-- before merge and applies it). A JavaScript exercise keeps the learner's
-- script in the same private draft as the HTML and CSS of #126 (0032), so it
-- follows the learner across devices. The script is inert text, never run
-- or parsed here or in the API; it runs only in the learner's own browser,
-- in a worker inside the sandboxed check frame, and its result is unverified
-- feedback that never unlocks a stage (owner decision #20).
-- Adds public.code_drafts.script (text, null when the draft has none, at
-- most 50,000 characters like html and css), the learner's column read of
-- it (select on that column for authenticated, as for the other columns),
-- and code_drafts_private.save_draft(uuid, text, text, text, text, integer),
-- the #126 save with a script: a null script keeps the stored one (an
-- HTML/CSS editor), a text script replaces it, and the version and conflict
-- rules of #126 count the script too. It is security definer with an empty
-- search path, revoked by signature from every role and granted to
-- elzero_api only. The #126 save_draft(uuid, text, text, text, integer)
-- stays as it is (an older API keeps working; it never touches the script),
-- and no existing table, column, grant, policy or function changes; forced
-- RLS and the select-own policy cover the new column as they are. Existing
-- drafts read back with script = null; nothing is backfilled. Drizzle runs
-- this file in one transaction, so a failure changes nothing.
-- Down path (owner only). To pause script saves and keep the data:
--   revoke execute on function code_drafts_private.save_draft(uuid, text, text, text, text, integer) from elzero_api;
-- and the same statement with grant ... to elzero_api to restore it. Full
-- reversal needs a separate reviewed migration that runs (it deletes every
-- learner's scripts; html and css stay):
--   drop function code_drafts_private.save_draft(uuid, text, text, text, text, integer);
--   alter table public.code_drafts drop column script;
--   delete from drizzle.__drizzle_migrations where created_at = 1767225600000;
alter table public.code_drafts
  add column script text null check (char_length(script) <= 50000);
--> statement-breakpoint
grant select (script) on public.code_drafts to authenticated;
--> statement-breakpoint
-- Saves the actor's draft as the #126 save_draft does, with the script: a
-- null script keeps the stored one. A first save with every field empty
-- stores nothing; an identical save (the script included) changes nothing.
create function code_drafts_private.save_draft(actor uuid, assignment_key text,
  html text, css text, script text, base_version integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  published uuid[];
  published_version uuid;
  stored public.code_drafts%rowtype;
  saved public.code_drafts%rowtype;
  next_script text;
  empty_draft constant jsonb := jsonb_build_object(
    'html', '', 'css', '', 'script', null, 'version', 0, 'updatedAt', null);
begin
  if actor is null or assignment_key is null or html is null or css is null
    or base_version is null or base_version < 0
    or char_length(assignment_key) not between 1 and 100
    or assignment_key !~ '^[a-z0-9]+([._-][a-z0-9]+)*$'
    or char_length(html) > 50000 or char_length(css) > 50000
    or char_length(script) > 50000 then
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
    if save_draft.html = '' and save_draft.css = ''
      and coalesce(save_draft.script, '') = '' then
      return jsonb_build_object('outcome', 'ok', 'draft', empty_draft);
    end if;
    -- A concurrent first save may have inserted the row; that one wins.
    insert into public.code_drafts (user_id, assignment_key, html, css, script, version)
      values (actor, save_draft.assignment_key, save_draft.html, save_draft.css,
        save_draft.script, 1)
      on conflict do nothing returning * into saved;
    if not found then
      select * into stored from public.code_drafts d
        where d.user_id = actor and d.assignment_key = save_draft.assignment_key;
      if not found then
        return jsonb_build_object('outcome', 'conflict', 'draft', empty_draft);
      end if;
      return jsonb_build_object('outcome', 'conflict', 'draft', jsonb_build_object(
        'html', stored.html, 'css', stored.css, 'script', stored.script,
        'version', stored.version, 'updatedAt', stored.updated_at));
    end if;
  elsif stored.version <> base_version then
    return jsonb_build_object('outcome', 'conflict', 'draft', jsonb_build_object(
      'html', stored.html, 'css', stored.css, 'script', stored.script,
      'version', stored.version, 'updatedAt', stored.updated_at));
  else
    next_script := coalesce(save_draft.script, stored.script);
    if stored.html = save_draft.html and stored.css = save_draft.css
      and stored.script is not distinct from next_script then
      saved := stored;
    else
      update public.code_drafts d set html = save_draft.html, css = save_draft.css,
        script = next_script, version = stored.version + 1, updated_at = now()
        where d.user_id = actor and d.assignment_key = save_draft.assignment_key
        returning * into saved;
    end if;
  end if;
  return jsonb_build_object('outcome', 'ok', 'draft', jsonb_build_object(
    'html', saved.html, 'css', saved.css, 'script', saved.script,
    'version', saved.version, 'updatedAt', saved.updated_at));
end
$$;
--> statement-breakpoint
revoke all on function code_drafts_private.save_draft(uuid, text, text, text, text, integer)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function code_drafts_private.save_draft(uuid, text, text, text, text, integer)
  to elzero_api;
