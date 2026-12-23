-- Optional project showcase and moderation queue (#124, B034c; owner Q3 and
-- Q4 approved 2026-12-08). A learner may share, per project item, one
-- submission that a human reviewer passed (a finalized pass of a
-- project_submission review, or of an appeal of one). An entry shows the
-- project's own registry title, the learner's alias and that submission's
-- GitHub link, only to active community members with no block either way.
-- The learner can unpublish at any time, in any state, also while suspended
-- or after leaving the community, and can list their own projects and
-- entries (showcase_mine) in those states too, to find what to unpublish.
-- Moderators (the 'moderator' row of
-- admin_private.role_grants; admin alone is not enough) work a queue of open
-- reports with four manual actions: dismiss, hide the entry (restorable),
-- remove the entry (the learner cannot share that project again) and suspend
-- the member from the whole community (liftable). A hide puts a hold on the
-- learner and project: unpublishing the hidden entry keeps the hold, and the
-- learner cannot share that project again (showcase_on_hold) until a
-- moderator restores it. Remove acts on the learner and project the report
-- was about, so it still applies once the entry was unpublished.
-- Nothing happens automatically, and no function returns the reporter or any
-- user id. Every action needs a reason (admin_private.valid_reason) and
-- writes one row of the append-only community_private.moderation_actions.
-- Adds six private tables in community_private (showcase_entries,
-- showcase_removals, showcase_holds, showcase_report_items, suspensions,
-- moderation_actions) with forced RLS and no client privilege. The one change to an existing table: public.reports takes
-- target_kind 'showcase_entry' (with target_ref set) besides 'member' (with
-- no target_ref), and one open showcase report per reporter and entry.
-- Two helpers are replaced with create or replace, keeping signature, owner
-- and grants: community_private.is_member and community_private.leaderboard_for
-- also leave out suspended members, so a suspension applies everywhere the
-- community checks membership. With no suspension they return what 0023 did.
-- Lock order: the moderator grant (for share, hold_moderator), then the
-- report (for update), then, for hide and remove, the advisory transaction
-- lock on the reported learner, then the entry, then the hold; or the
-- suspension row. A learner's publish takes the same advisory lock first, so
-- a publish and a hide or remove of that learner run one after the other.
-- Unpublish locks only the entry, and restore the entry, then the hold.
-- The 11 new API functions are revoked by name from every client role and
-- granted to elzero_api only; the three helpers are granted to nobody.
-- Drizzle runs this file in one transaction, so a failure changes nothing.
-- Down path (owner only). To pause the feature and keep the data:
--   revoke execute on function community_private.showcase_list(uuid, integer, integer), community_private.showcase_mine(uuid), community_private.showcase_publish(uuid, uuid), community_private.showcase_unpublish(uuid, uuid), community_private.report_showcase_entry(uuid, uuid, text, text), community_private.suspended(uuid), community_private.moderation_queue(uuid, integer, integer), community_private.moderate(uuid, uuid, text, text), community_private.moderation_holds(uuid), community_private.restore_entry(uuid, uuid, text), community_private.lift_suspension(uuid, text, text) from elzero_api;
-- Existing suspensions keep applying through is_member. To lift every
-- suspension at once: delete from community_private.suspensions;
-- Full reversal needs a separate reviewed migration: restore the 0023 bodies
-- of is_member and leaderboard_for (create or replace), drop the 14 new
-- functions and the six tables, delete from public.reports where
-- target_kind = 'showcase_entry', drop index public.reports_open_showcase,
-- restore the two 0023 report checks, then
--   delete from drizzle.__drizzle_migrations where created_at = 1767052800000;
create table community_private.showcase_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content_item_id uuid not null,
  submission_id uuid not null unique
    references public.assignment_submissions (id) on delete cascade,
  state text not null default 'visible' check (state in ('visible', 'hidden')),
  hidden_at timestamptz null,
  published_at timestamptz not null default now(),
  unique (user_id, content_item_id),
  check ((state = 'hidden') = (hidden_at is not null))
);
--> statement-breakpoint
create index showcase_entries_listing
  on community_private.showcase_entries (state, published_at desc, id);
--> statement-breakpoint
-- A learner whose entry a moderator removed cannot share that project again.
create table community_private.showcase_removals (
  user_id uuid not null references auth.users (id) on delete cascade,
  content_item_id uuid not null,
  removed_at timestamptz not null default now(),
  primary key (user_id, content_item_id)
);
--> statement-breakpoint
-- A hold a moderator's hide puts on a learner and project item. It stays
-- when the learner unpublishes the hidden entry, so the learner cannot share
-- that project again until a moderator restores it (restore deletes it).
-- entry_id is the hidden entry, also once it is gone; no foreign key.
create table community_private.showcase_holds (
  user_id uuid not null references auth.users (id) on delete cascade,
  content_item_id uuid not null,
  entry_id uuid not null unique,
  held_at timestamptz not null default now(),
  primary key (user_id, content_item_id)
);
--> statement-breakpoint
-- The project item a showcase report was about, so a remove still bars the
-- learner and project once the entry is gone. Deleted with its report.
create table community_private.showcase_report_items (
  report_id uuid primary key references public.reports (id) on delete cascade,
  content_item_id uuid not null
);
--> statement-breakpoint
-- One row while a member is suspended; lifting deletes it (the history is
-- in moderation_actions).
create table community_private.suspensions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  suspended_at timestamptz not null default now(),
  suspended_by uuid null references auth.users (id) on delete set null
);
--> statement-breakpoint
-- Append-only. The user ids have no foreign key: the log outlives accounts,
-- as admin_private.audit_events does.
create table community_private.moderation_actions (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  moderator_id uuid not null,
  action text not null check (action in ('report.dismiss', 'entry.hide',
    'entry.remove', 'member.suspend', 'entry.restore', 'member.lift')),
  report_id uuid null,
  entry_id uuid null,
  target_user_id uuid not null,
  reason text not null check (admin_private.valid_reason(reason))
);
--> statement-breakpoint
create index moderation_actions_feed
  on community_private.moderation_actions (occurred_at desc, id desc);
--> statement-breakpoint
-- A statement trigger: an update or delete that matches no row is refused too.
create trigger moderation_actions_append_only before update or delete or truncate
  on community_private.moderation_actions for each statement
  execute function admin_private.reject_mutation();
--> statement-breakpoint
alter table community_private.showcase_entries enable row level security;
--> statement-breakpoint
alter table community_private.showcase_entries force row level security;
--> statement-breakpoint
alter table community_private.showcase_removals enable row level security;
--> statement-breakpoint
alter table community_private.showcase_removals force row level security;
--> statement-breakpoint
alter table community_private.showcase_holds enable row level security;
--> statement-breakpoint
alter table community_private.showcase_holds force row level security;
--> statement-breakpoint
alter table community_private.showcase_report_items enable row level security;
--> statement-breakpoint
alter table community_private.showcase_report_items force row level security;
--> statement-breakpoint
alter table community_private.suspensions enable row level security;
--> statement-breakpoint
alter table community_private.suspensions force row level security;
--> statement-breakpoint
alter table community_private.moderation_actions enable row level security;
--> statement-breakpoint
alter table community_private.moderation_actions force row level security;
--> statement-breakpoint
-- Clear any automatic grants, including for the role that bypasses RLS.
revoke all on community_private.showcase_entries, community_private.showcase_removals,
  community_private.showcase_holds, community_private.showcase_report_items,
  community_private.suspensions, community_private.moderation_actions
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on sequence community_private.moderation_actions_id_seq
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy showcase_entries_owner on community_private.showcase_entries
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy showcase_removals_owner on community_private.showcase_removals
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy showcase_holds_owner on community_private.showcase_holds
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy showcase_report_items_owner on community_private.showcase_report_items
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy suspensions_owner on community_private.suspensions
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy moderation_actions_owner on community_private.moderation_actions
  to current_user using (true) with check (true);
--> statement-breakpoint
-- public.reports: a showcase entry report names the entry in target_ref; a
-- member report has none. target_ref keeps no foreign key: a report outlives
-- an unpublished entry. Existing rows are member reports and stay valid.
alter table public.reports drop constraint reports_target_kind_check;
--> statement-breakpoint
alter table public.reports add constraint reports_target_kind_check
  check (target_kind in ('member', 'showcase_entry'));
--> statement-breakpoint
alter table public.reports drop constraint reports_check1;
--> statement-breakpoint
alter table public.reports add constraint reports_target_ref_check
  check ((target_kind = 'member') = (target_ref is null));
--> statement-breakpoint
-- One open report per reporter and entry; a repeat is a no-op.
create unique index reports_open_showcase on public.reports (reporter_id, target_ref)
  where state = 'open' and target_kind = 'showcase_entry';
--> statement-breakpoint
-- Replaced (0023): an active member has an active consent and an alias row,
-- and is not suspended.
create or replace function community_private.is_member(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.community_consent c
      where c.user_id = u and c.withdrawn_at is null
    )
    and exists (select 1 from public.public_aliases a where a.user_id = u)
    and not exists (select 1 from community_private.suspensions s where s.user_id = u)
$$;
--> statement-breakpoint
-- Replaced (0023): the same leaderboard, without suspended members.
create or replace function community_private.leaderboard_for(actor uuid, page_size integer, page_offset integer)
returns table (rank integer, alias text, full_track_pct float8)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null or page_size is null or page_size not between 1 and 100
    or page_offset is null or page_offset < 0 then
    raise exception 'community_invalid';
  end if;
  return query
    with hidden as (
      select m.blocked_id as user_id from public.member_blocks m where m.blocker_id = actor
      union
      select m.blocker_id from public.member_blocks m where m.blocked_id = actor
    )
    select r.rank, r.alias, r.pct from (
      select (row_number() over (order by m.pct desc, m.consented_at, m.id))::integer as rank,
        m.alias, round(m.pct::numeric, 1)::float8 as pct
      from (
        select c.id, c.consented_at, a.alias,
          coalesce(community_private.full_track_pct(c.user_id), 0) as pct
        from public.community_consent c
        join public.public_aliases a on a.user_id = c.user_id
        where c.withdrawn_at is null
          and not exists (select 1 from hidden h where h.user_id = c.user_id)
          and not exists (select 1 from community_private.suspensions s where s.user_id = c.user_id)
      ) m
    ) r
    order by r.rank limit page_size offset page_offset;
end
$$;
--> statement-breakpoint
-- Internal helpers: no role gets EXECUTE.
-- The moderator check of the read-only functions; takes no row lock.
create function community_private.check_moderator(actor uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if actor is null or not exists (select 1 from admin_private.role_grants g
      where g.user_id = actor and g.role = 'moderator') then
    raise exception 'moderation_forbidden';
  end if;
end
$$;
--> statement-breakpoint
-- FOR SHARE keeps the moderator decision valid through commit: a revoke waits
-- for an in-flight action, and any later action observes it.
create function community_private.hold_moderator(actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from admin_private.role_grants g
    where g.user_id = actor and g.role = 'moderator' for share;
  if not found then
    raise exception 'moderation_forbidden';
  end if;
end
$$;
--> statement-breakpoint
-- The actor's own submission of a project item that a human reviewer passed:
-- a finalized pass of its project_submission review, or of an appeal of one
-- (the XP rule of manual-review.ts).
create function community_private.passed_project(actor uuid, submission uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assignment_submissions s
    join public.content_items i on i.id = s.content_item_id and i.kind = 'project'
    join public.manual_reviews r on r.submission_id = s.id
    left join public.manual_reviews o on o.id = r.original_review_id
    where s.id = submission and s.user_id = actor
      and r.state = 'finalized' and r.verdict = 'pass'
      and (r.reason = 'project_submission'
        or (r.reason = 'appeal' and o.reason = 'project_submission'))
  )
$$;
--> statement-breakpoint
-- True while the learner is suspended from the community.
create function community_private.suspended(actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from community_private.suspensions s where s.user_id = actor)
$$;
--> statement-breakpoint
-- Visible entries of active members with no block either way with the
-- actor (the actor's own included), newest first. Never a user id.
create function community_private.showcase_list(actor uuid, page_size integer, page_offset integer)
returns table (entry_id uuid, alias text, title_ar text, title_en text, url text,
  published_at timestamptz, mine boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null or page_size is null or page_size not between 1 and 50
    or page_offset is null or page_offset < 0 then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  return query
    select e.id, a.alias, i.title_ar, i.title_en, s.github_url, e.published_at,
      e.user_id = actor
    from community_private.showcase_entries e
    join public.public_aliases a on a.user_id = e.user_id
    join public.content_items i on i.id = e.content_item_id
    join public.assignment_submissions s on s.id = e.submission_id
    where e.state = 'visible'
      and community_private.is_member(e.user_id)
      and not community_private.blocked_between(actor, e.user_id)
    order by e.published_at desc, e.id
    limit page_size offset page_offset;
end
$$;
--> statement-breakpoint
-- One row per project item the actor passed: the entry's submission when the
-- item has an entry, otherwise the latest passed submission. Only the
-- actor's own rows. Answers a member, and also a suspended learner or one
-- who left the community (a community_consent row, withdrawn or not), so
-- they can find their entry ids to unpublish; a learner who never joined
-- owns no entry and gets community_not_joined.
create function community_private.showcase_mine(actor uuid)
returns table (submission_id uuid, title_ar text, title_en text, reviewed_at timestamptz,
  entry_id uuid, entry_state text, published_at timestamptz, removed boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null then raise exception 'community_invalid'; end if;
  if not (community_private.is_member(actor)
      or community_private.suspended(actor)
      or exists (select 1 from public.community_consent c where c.user_id = actor)) then
    raise exception 'community_not_joined';
  end if;
  return query
    select x.submission_id, x.title_ar, x.title_en, x.reviewed_at, x.entry_id,
      x.entry_state, x.published_at, x.removed
    from (
      select distinct on (p.content_item_id) p.submission_id, i.title_ar, i.title_en,
        p.reviewed_at, e.id as entry_id, e.state as entry_state, e.published_at,
        exists (select 1 from community_private.showcase_removals m
          where m.user_id = actor and m.content_item_id = p.content_item_id) as removed
      from (
        select s.id as submission_id, s.content_item_id, max(r.finalized_at) as reviewed_at
        from public.assignment_submissions s
        join public.content_items ci on ci.id = s.content_item_id and ci.kind = 'project'
        join public.manual_reviews r on r.submission_id = s.id
        left join public.manual_reviews o on o.id = r.original_review_id
        where s.user_id = actor and r.state = 'finalized' and r.verdict = 'pass'
          and (r.reason = 'project_submission'
            or (r.reason = 'appeal' and o.reason = 'project_submission'))
        group by s.id, s.content_item_id
      ) p
      join public.content_items i on i.id = p.content_item_id
      left join community_private.showcase_entries e
        on e.user_id = actor and e.content_item_id = p.content_item_id
      order by p.content_item_id, (e.submission_id = p.submission_id) desc nulls last,
        p.reviewed_at desc, p.submission_id
    ) x
    order by x.reviewed_at desc, x.submission_id;
end
$$;
--> statement-breakpoint
-- Shares a passed project, or replaces the submission of the item's entry.
-- Returns the entry id. Refuses a removed item, a hidden entry and an item
-- on hold (its hidden entry was unpublished).
create function community_private.showcase_publish(actor uuid, submission uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  item uuid;
  existing_id uuid;
  existing_state text;
  result uuid;
begin
  if actor is null or submission is null then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'community_private.showcase:' || actor::text, 0));
  if not community_private.passed_project(actor, submission) then
    raise exception 'showcase_not_eligible';
  end if;
  select s.content_item_id into item from public.assignment_submissions s
    where s.id = submission;
  if exists (select 1 from community_private.showcase_removals m
      where m.user_id = actor and m.content_item_id = item) then
    raise exception 'showcase_removed';
  end if;
  select e.id, e.state into existing_id, existing_state
    from community_private.showcase_entries e
    where e.user_id = actor and e.content_item_id = item for update;
  if existing_state = 'hidden' then
    raise exception 'showcase_hidden';
  end if;
  if exists (select 1 from community_private.showcase_holds h
      where h.user_id = actor and h.content_item_id = item) then
    raise exception 'showcase_on_hold';
  end if;
  if existing_id is not null then
    update community_private.showcase_entries e
      set submission_id = submission, published_at = now()
      where e.id = existing_id;
    return existing_id;
  end if;
  insert into community_private.showcase_entries (user_id, content_item_id, submission_id)
    values (actor, item, submission)
    returning id into result;
  return result;
end
$$;
--> statement-breakpoint
-- Deletes the actor's own entry in any state, also while the actor is
-- suspended or not a member. An unknown or foreign id changes nothing and
-- raises nothing, so it never confirms another entry. A hold from a hide
-- stays (only a moderator's restore deletes it).
create function community_private.showcase_unpublish(actor uuid, entry uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or entry is null then
    raise exception 'community_invalid';
  end if;
  delete from community_private.showcase_entries e
    where e.id = entry and e.user_id = actor;
end
$$;
--> statement-breakpoint
-- Stores one open report about an entry visible to the actor (not their
-- own). A repeat open report is a no-op. Changes nothing else; the reporter
-- is never returned to anyone.
create function community_private.report_showcase_entry(
  actor uuid, entry uuid, reason text, details text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  owner_item uuid;
  snapshot text;
  stored uuid;
begin
  if actor is null or entry is null
    or report_showcase_entry.reason is null
    or report_showcase_entry.reason not in ('harassment', 'spam', 'inappropriate', 'impersonation', 'other')
    or (report_showcase_entry.details is not null and (
      char_length(report_showcase_entry.details) not between 1 and 500
      or report_showcase_entry.details !~ '\S'
      or report_showcase_entry.details ~ '[\x01-\x09\x0b-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]')) then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select e.user_id, e.content_item_id, a.alias into owner_id, owner_item, snapshot
    from community_private.showcase_entries e
    join public.public_aliases a on a.user_id = e.user_id
    where e.id = entry and e.state = 'visible' and e.user_id <> actor
      and community_private.is_member(e.user_id)
      and not community_private.blocked_between(actor, e.user_id);
  if owner_id is null then
    raise exception 'showcase_entry_not_found';
  end if;
  insert into public.reports (reporter_id, reported_user_id, reported_alias,
      target_kind, target_ref, reason, details)
    values (actor, owner_id, snapshot, 'showcase_entry', entry,
      report_showcase_entry.reason, report_showcase_entry.details)
    on conflict do nothing
    returning id into stored;
  if stored is not null then
    insert into community_private.showcase_report_items (report_id, content_item_id)
      values (stored, owner_item);
  end if;
end
$$;
--> statement-breakpoint
-- Open reports, oldest first, for moderators. Returns the report text, the
-- alias at report time and now, the entry and counts; never the reporter or
-- any user id. entry_state is gone when the entry no longer exists.
create function community_private.moderation_queue(actor uuid, page_size integer, page_offset integer)
returns table (report_id uuid, created_at timestamptz, target_kind text,
  report_reason text, report_details text, reported_alias text, current_alias text,
  entry_id uuid, entry_title_ar text, entry_title_en text, entry_url text,
  entry_state text, open_reports integer, member_suspended boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null or page_size is null or page_size not between 1 and 50
    or page_offset is null or page_offset < 0 then
    raise exception 'moderation_invalid';
  end if;
  perform community_private.check_moderator(actor);
  return query
    select r.id, r.created_at, r.target_kind, r.reason, r.details, r.reported_alias,
      a.alias,
      case when r.target_kind = 'showcase_entry' then r.target_ref end,
      i.title_ar, i.title_en, s.github_url,
      case when r.target_kind <> 'showcase_entry' then null
        when e.id is null then 'gone' else e.state end,
      (select count(*) from public.reports o
        where o.state = 'open' and o.reported_user_id = r.reported_user_id)::integer,
      exists (select 1 from community_private.suspensions m
        where m.user_id = r.reported_user_id)
    from public.reports r
    left join public.public_aliases a on a.user_id = r.reported_user_id
    left join community_private.showcase_entries e
      on r.target_kind = 'showcase_entry' and e.id = r.target_ref
    left join public.content_items i on i.id = e.content_item_id
    left join public.assignment_submissions s on s.id = e.submission_id
    where r.state = 'open'
    order by r.created_at, r.id
    limit page_size offset page_offset;
end
$$;
--> statement-breakpoint
-- One moderator action on one open report: dismiss, hide, remove or suspend.
-- Resolves only that report and writes one log row. Returns the new report
-- state. A moderator never acts on a report about themselves. Hide needs the
-- entry and puts a hold on its learner and project. Remove acts on the
-- learner and project the report was about, also once the entry is gone:
-- it deletes that learner's entry of that project (if any) and its hold, and
-- bars the pair.
create function community_private.moderate(actor uuid, report uuid, action text, reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  target public.reports%rowtype;
  entry_owner uuid;
  entry_item uuid;
  new_state text;
  logged text;
begin
  if actor is null or moderate.report is null or moderate.action is null
    or moderate.action not in ('dismiss', 'hide', 'remove', 'suspend')
    or not coalesce(admin_private.valid_reason(moderate.reason), false) then
    raise exception 'moderation_invalid';
  end if;
  perform community_private.hold_moderator(actor);
  select * into target from public.reports r where r.id = moderate.report for update;
  if not found then raise exception 'moderation_not_found'; end if;
  if target.state <> 'open' then raise exception 'moderation_resolved'; end if;
  if target.reported_user_id = actor then raise exception 'moderation_self'; end if;
  if moderate.action in ('hide', 'remove') then
    if target.target_kind <> 'showcase_entry' then
      raise exception 'moderation_not_applicable';
    end if;
    entry_owner := target.reported_user_id;
    select ri.content_item_id into entry_item
      from community_private.showcase_report_items ri where ri.report_id = target.id;
    if entry_item is null then raise exception 'moderation_not_applicable'; end if;
    -- The learner's publish takes the same lock, so it cannot slip in
    -- between this check and the write.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'community_private.showcase:' || entry_owner::text, 0));
    perform 1 from community_private.showcase_entries e
      where e.id = target.target_ref for update;
    if not found and moderate.action = 'hide' then
      raise exception 'moderation_not_applicable';
    end if;
  end if;
  if moderate.action = 'hide' then
    update community_private.showcase_entries e
      set state = 'hidden', hidden_at = coalesce(e.hidden_at, now())
      where e.id = target.target_ref;
    insert into community_private.showcase_holds (user_id, content_item_id, entry_id)
      values (entry_owner, entry_item, target.target_ref)
      on conflict (user_id, content_item_id) do nothing;
    logged := 'entry.hide';
  elsif moderate.action = 'remove' then
    delete from community_private.showcase_entries e
      where e.user_id = entry_owner and e.content_item_id = entry_item;
    delete from community_private.showcase_holds h
      where h.user_id = entry_owner and h.content_item_id = entry_item;
    insert into community_private.showcase_removals (user_id, content_item_id)
      values (entry_owner, entry_item) on conflict do nothing;
    logged := 'entry.remove';
  elsif moderate.action = 'suspend' then
    insert into community_private.suspensions (user_id, suspended_by)
      values (target.reported_user_id, actor) on conflict do nothing;
    logged := 'member.suspend';
  else
    logged := 'report.dismiss';
  end if;
  new_state := case when moderate.action = 'dismiss' then 'dismissed' else 'actioned' end;
  update public.reports r
    set state = new_state, resolved_at = now(), resolved_by = actor
    where r.id = moderate.report;
  insert into community_private.moderation_actions
      (moderator_id, action, report_id, entry_id, target_user_id, reason)
    values (actor, logged, moderate.report,
      case when target.target_kind = 'showcase_entry' then target.target_ref end,
      target.reported_user_id, moderate.reason);
  return new_state;
end
$$;
--> statement-breakpoint
-- Hidden entries, holds whose hidden entry the learner unpublished, and
-- suspended members, newest first, with no user id.
create function community_private.moderation_holds(actor uuid)
returns table (kind text, entry_id uuid, alias text, title_ar text, title_en text,
  since timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform community_private.check_moderator(actor);
  return query
    select x.kind, x.entry_id, x.alias, x.title_ar, x.title_en, x.since
    from (
      select 'entry'::text as kind, e.id as entry_id, a.alias, i.title_ar, i.title_en,
        e.hidden_at as since
      from community_private.showcase_entries e
      join public.public_aliases a on a.user_id = e.user_id
      join public.content_items i on i.id = e.content_item_id
      where e.state = 'hidden'
      union all
      select 'entry', h.entry_id, a.alias, i.title_ar, i.title_en, h.held_at
      from community_private.showcase_holds h
      join public.public_aliases a on a.user_id = h.user_id
      join public.content_items i on i.id = h.content_item_id
      where not exists (select 1 from community_private.showcase_entries e
        where e.user_id = h.user_id and e.content_item_id = h.content_item_id)
      union all
      select 'member', null, a.alias, null, null, m.suspended_at
      from community_private.suspensions m
      join public.public_aliases a on a.user_id = m.user_id
    ) x
    order by x.since desc, x.kind, x.alias;
end
$$;
--> statement-breakpoint
-- Makes a hidden entry visible again and deletes its hold, or, when the
-- learner unpublished the hidden entry, deletes the hold left for it (the
-- learner may then share that project again). Logs entry.restore.
create function community_private.restore_entry(actor uuid, entry uuid, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  entry_owner uuid;
  entry_item uuid;
begin
  if actor is null or entry is null
    or not coalesce(admin_private.valid_reason(restore_entry.reason), false) then
    raise exception 'moderation_invalid';
  end if;
  perform community_private.hold_moderator(actor);
  select e.user_id, e.content_item_id into entry_owner, entry_item
    from community_private.showcase_entries e
    where e.id = entry and e.state = 'hidden' for update;
  if entry_owner is not null then
    if entry_owner = actor then raise exception 'moderation_self'; end if;
    update community_private.showcase_entries e
      set state = 'visible', hidden_at = null where e.id = entry;
    delete from community_private.showcase_holds h
      where h.user_id = entry_owner and h.content_item_id = entry_item;
  else
    select h.user_id into entry_owner from community_private.showcase_holds h
      where h.entry_id = entry for update;
    if entry_owner is null then raise exception 'moderation_not_found'; end if;
    if entry_owner = actor then raise exception 'moderation_self'; end if;
    delete from community_private.showcase_holds h where h.entry_id = entry;
  end if;
  insert into community_private.moderation_actions
      (moderator_id, action, entry_id, target_user_id, reason)
    values (actor, 'entry.restore', entry, entry_owner, restore_entry.reason);
end
$$;
--> statement-breakpoint
-- Lifts the suspension of the member with this alias and logs member.lift.
create function community_private.lift_suspension(actor uuid, target_alias text, reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$'
    or not coalesce(admin_private.valid_reason(lift_suspension.reason), false) then
    raise exception 'moderation_invalid';
  end if;
  perform community_private.hold_moderator(actor);
  select a.user_id into target from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if target = actor then raise exception 'moderation_self'; end if;
  perform 1 from community_private.suspensions m where m.user_id = target for update;
  if target is null or not found then raise exception 'moderation_not_found'; end if;
  delete from community_private.suspensions m where m.user_id = target;
  insert into community_private.moderation_actions
      (moderator_id, action, target_user_id, reason)
    values (actor, 'member.lift', target, lift_suspension.reason);
end
$$;
--> statement-breakpoint
-- By name, so 0023's and 0037's grants stay whatever the merge order.
revoke all on function community_private.check_moderator(uuid),
  community_private.hold_moderator(uuid), community_private.passed_project(uuid, uuid),
  community_private.suspended(uuid),
  community_private.showcase_list(uuid, integer, integer),
  community_private.showcase_mine(uuid), community_private.showcase_publish(uuid, uuid),
  community_private.showcase_unpublish(uuid, uuid),
  community_private.report_showcase_entry(uuid, uuid, text, text),
  community_private.moderation_queue(uuid, integer, integer),
  community_private.moderate(uuid, uuid, text, text),
  community_private.moderation_holds(uuid),
  community_private.restore_entry(uuid, uuid, text),
  community_private.lift_suspension(uuid, text, text)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function community_private.showcase_list(uuid, integer, integer),
  community_private.showcase_mine(uuid), community_private.showcase_publish(uuid, uuid),
  community_private.showcase_unpublish(uuid, uuid),
  community_private.report_showcase_entry(uuid, uuid, text, text),
  community_private.suspended(uuid),
  community_private.moderation_queue(uuid, integer, integer),
  community_private.moderate(uuid, uuid, text, text),
  community_private.moderation_holds(uuid),
  community_private.restore_entry(uuid, uuid, text),
  community_private.lift_suspension(uuid, text, text) to elzero_api;
