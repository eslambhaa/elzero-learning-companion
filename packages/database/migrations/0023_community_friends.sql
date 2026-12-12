-- Friends, blocks and member reports (#34 scope 34a, owner approved
-- 2026-12-08). Friendship needs an explicit request and acceptance; a block
-- hides each side from the other everywhere in the community and ends any
-- friendship or pending request between them; a report is stored for the
-- moderation queue (34c) and causes no automatic action. Every row holds
-- another learner's user id, so no client role reads these tables: all reads
-- and writes go through community_private, which returns aliases, percents,
-- timestamps and request ids only. "Not visible" is answered exactly like
-- "does not exist", so a blocked learner cannot detect the block.
create table public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'pending'
    check (state in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz null,
  check (requester_id <> addressee_id),
  check ((state = 'pending') = (responded_at is null))
);
--> statement-breakpoint
-- At most one pending request per pair, either direction.
create unique index friend_requests_pending_pair on public.friend_requests
  (least(requester_id, addressee_id), greatest(requester_id, addressee_id))
  where state = 'pending';
--> statement-breakpoint
-- Not partial: they serve the pending lookups and the foreign-key cascades
-- when an account is deleted (declined and cancelled rows are kept).
create index friend_requests_addressee on public.friend_requests (addressee_id, state);
--> statement-breakpoint
create index friend_requests_requester on public.friend_requests (requester_id, state);
--> statement-breakpoint
create table public.friendships (
  user_low uuid not null references auth.users (id) on delete cascade,
  user_high uuid not null references auth.users (id) on delete cascade,
  request_id uuid null references public.friend_requests (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);
--> statement-breakpoint
create index friendships_user_high on public.friendships (user_high);
--> statement-breakpoint
create index friendships_request on public.friendships (request_id)
  where request_id is not null;
--> statement-breakpoint
create table public.member_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
--> statement-breakpoint
create index member_blocks_blocked on public.member_blocks (blocked_id);
--> statement-breakpoint
-- Report queue, read and resolved by 34c (#124). 34a only inserts 'open' rows.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid null references auth.users (id) on delete set null,
  reported_user_id uuid not null references auth.users (id) on delete cascade,
  target_kind text not null default 'member' check (target_kind in ('member')),
  target_ref uuid null,
  reported_alias text not null, -- alias at report time (aliases can change)
  reason text not null
    check (reason in ('harassment', 'spam', 'inappropriate', 'impersonation', 'other')),
  -- Optional free text, 1 to 500 characters, not only whitespace, and no
  -- control or format character: every Unicode 17 Cc and Cf code point except
  -- line feed (C0, C1, bidi controls, zero-width, Arabic and astral format
  -- characters, tags), the set the API's [\p{Cc}\p{Cf}] refuses.
  details text null check (details is null or (
    char_length(details) between 1 and 500
    and details ~ '\S'
    and details !~ '[\x01-\x09\x0b-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]')),
  state text not null default 'open' check (state in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz null,
  resolved_by uuid null references auth.users (id) on delete set null,
  check (reporter_id is null or reporter_id <> reported_user_id),
  check (target_kind <> 'member' or target_ref is null),
  check ((state = 'open') = (resolved_at is null))
);
--> statement-breakpoint
-- One open report per reporter and member; a repeat is a no-op.
create unique index reports_open_member on public.reports (reporter_id, reported_user_id)
  where state = 'open' and target_kind = 'member';
--> statement-breakpoint
create index reports_queue on public.reports (state, created_at);
--> statement-breakpoint
create index reports_reported on public.reports (reported_user_id);
--> statement-breakpoint
create index reports_reporter on public.reports (reporter_id);
--> statement-breakpoint
create index reports_resolved_by on public.reports (resolved_by)
  where resolved_by is not null;
--> statement-breakpoint
alter table public.friend_requests enable row level security;
--> statement-breakpoint
alter table public.friend_requests force row level security;
--> statement-breakpoint
alter table public.friendships enable row level security;
--> statement-breakpoint
alter table public.friendships force row level security;
--> statement-breakpoint
alter table public.member_blocks enable row level security;
--> statement-breakpoint
alter table public.member_blocks force row level security;
--> statement-breakpoint
alter table public.reports enable row level security;
--> statement-breakpoint
alter table public.reports force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
-- Unlike 0022 there is no select grant to authenticated: each row holds
-- another learner's user id, and a report must never be readable by learners.
revoke all on public.friend_requests, public.friendships, public.member_blocks, public.reports
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy friend_requests_owner on public.friend_requests
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy friendships_owner on public.friendships
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy member_blocks_owner on public.member_blocks
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy reports_owner on public.reports
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Internal helpers: no role gets EXECUTE.
-- An active member has an active consent and an alias row.
create function community_private.is_member(u uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.community_consent c
      where c.user_id = u and c.withdrawn_at is null
    )
    and exists (select 1 from public.public_aliases a where a.user_id = u)
$$;
--> statement-breakpoint
-- A block in either direction.
create function community_private.blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.member_blocks m
    where (m.blocker_id = a and m.blocked_id = b)
      or (m.blocker_id = b and m.blocked_id = a)
  )
$$;
--> statement-breakpoint
-- Serializes every change to one pair of learners until the transaction ends.
create function community_private.lock_pair(a uuid, b uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'community_private.pair:' || least(a, b)::text || ':' || greatest(a, b)::text, 0));
end
$$;
--> statement-breakpoint
-- The user id behind an alias (case-insensitive) when that learner is a
-- visible member for the actor: an active member, not the actor, and no
-- block either way. Null otherwise.
create function community_private.visible_member(actor uuid, target_alias text)
returns uuid language sql stable security definer set search_path = '' as $$
  select a.user_id from public.public_aliases a
  where lower(a.alias) = lower(target_alias)
    and a.user_id <> actor
    and community_private.is_member(a.user_id)
    and not community_private.blocked_between(actor, a.user_id)
$$;
--> statement-breakpoint
-- Exact alias search. No row when the alias is not visible (unknown,
-- withdrawn, blocked either way); community_self for the actor's own alias.
create function community_private.find_member(actor uuid, target_alias text)
returns table (alias text, full_track_pct float8, relation text, request_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  owner_id uuid;
  target uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id into owner_id from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id = actor then raise exception 'community_self'; end if;
  target := community_private.visible_member(actor, target_alias);
  if target is null then return; end if;
  return query
    select a.alias,
      round(coalesce(community_private.full_track_pct(target), 0)::numeric, 1)::float8,
      case
        when f.user_low is not null then 'friend'
        when r.requester_id = actor then 'outgoing'
        when r.requester_id = target then 'incoming'
        else 'none'
      end,
      case when f.user_low is null then r.id end
    from public.public_aliases a
    left join public.friendships f
      on f.user_low = least(actor, target) and f.user_high = greatest(actor, target)
    left join public.friend_requests r
      on r.state = 'pending'
      and ((r.requester_id = actor and r.addressee_id = target)
        or (r.requester_id = target and r.addressee_id = actor))
    where a.user_id = target;
end
$$;
--> statement-breakpoint
-- Sends a friend request, or returns the actor's pending one (idempotent).
-- A declined or cancelled history does not prevent a new request.
create function community_private.request_friend(actor uuid, target_alias text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  target uuid;
  existing uuid;
  existing_requester uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id into owner_id from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id = actor then raise exception 'community_self'; end if;
  target := community_private.visible_member(actor, target_alias);
  if target is null then raise exception 'community_member_not_found'; end if;
  -- The requester's own lock first, so parallel requests to different
  -- members cannot pass the 50 limit together; then the pair. No other
  -- function takes the requester lock, so the order cannot deadlock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'community_private.requester:' || actor::text, 0));
  perform community_private.lock_pair(actor, target);
  if community_private.blocked_between(actor, target) then
    raise exception 'community_member_not_found';
  end if;
  if exists (
    select 1 from public.friendships f
    where f.user_low = least(actor, target) and f.user_high = greatest(actor, target)
  ) then
    raise exception 'community_already_friends';
  end if;
  select r.id, r.requester_id into existing, existing_requester
    from public.friend_requests r
    where r.state = 'pending'
      and ((r.requester_id = actor and r.addressee_id = target)
        or (r.requester_id = target and r.addressee_id = actor));
  if existing is not null then
    if existing_requester = target then
      raise exception 'community_incoming_request_exists';
    end if;
    return existing;
  end if;
  -- Count only the requests relations() shows, so the learner can always
  -- cancel enough of them to get under the limit. A request made before its
  -- addressee withdrew stays uncounted after they re-join, as it was while
  -- they were away, so a re-join does not change the count.
  if (
    select count(*) from public.friend_requests r
    where r.requester_id = actor and r.state = 'pending'
      and community_private.is_member(r.addressee_id)
      and not community_private.blocked_between(actor, r.addressee_id)
      and exists (
        select 1 from public.community_consent c
        where c.user_id = r.addressee_id and c.withdrawn_at is null
          and c.consented_at <= r.created_at
      )
  ) >= 50 then
    raise exception 'community_request_limit';
  end if;
  insert into public.friend_requests (requester_id, addressee_id)
    values (actor, target) returning id into existing;
  return existing;
end
$$;
--> statement-breakpoint
-- Accepts or declines a pending request addressed to the actor. Repeating
-- the same answer is a no-op; anything else is community_request_not_found.
create function community_private.respond_friend(actor uuid, request uuid, accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  requester uuid;
  current_state text;
  wanted text;
begin
  if actor is null or request is null or accept is null then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select r.requester_id into requester from public.friend_requests r
    where r.id = request and r.addressee_id = actor;
  if requester is null then raise exception 'community_request_not_found'; end if;
  perform community_private.lock_pair(actor, requester);
  select r.state into current_state from public.friend_requests r
    where r.id = request for update;
  wanted := case when accept then 'accepted' else 'declined' end;
  if current_state = wanted then return; end if;
  if current_state is distinct from 'pending'
    or not community_private.is_member(requester)
    or community_private.blocked_between(actor, requester) then
    raise exception 'community_request_not_found';
  end if;
  update public.friend_requests r set state = wanted, responded_at = now()
    where r.id = request;
  if accept then
    insert into public.friendships (user_low, user_high, request_id)
      values (least(actor, requester), greatest(actor, requester), request)
      on conflict do nothing;
  end if;
end
$$;
--> statement-breakpoint
-- Cancels the actor's own pending request. Repeating is a no-op.
create function community_private.cancel_friend_request(actor uuid, request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  addressee uuid;
  current_state text;
begin
  if actor is null or request is null then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select r.addressee_id into addressee from public.friend_requests r
    where r.id = request and r.requester_id = actor;
  if addressee is null then raise exception 'community_request_not_found'; end if;
  perform community_private.lock_pair(actor, addressee);
  select r.state into current_state from public.friend_requests r
    where r.id = request for update;
  if current_state = 'cancelled' then return; end if;
  if current_state is distinct from 'pending' then
    raise exception 'community_request_not_found';
  end if;
  update public.friend_requests r set state = 'cancelled', responded_at = now()
    where r.id = request;
end
$$;
--> statement-breakpoint
-- Ends a friendship with the alias's owner, if there is one. Always succeeds,
-- so it reveals nothing about the alias.
create function community_private.remove_friend(actor uuid, target_alias text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id into owner_id from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id is null or owner_id = actor then return; end if;
  perform community_private.lock_pair(actor, owner_id);
  delete from public.friendships f
    where f.user_low = least(actor, owner_id) and f.user_high = greatest(actor, owner_id);
end
$$;
--> statement-breakpoint
-- Blocks a visible member: records the block, cancels every pending request
-- between the pair and ends their friendship.
create function community_private.block_member(actor uuid, target_alias text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  target uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id into owner_id from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id = actor then raise exception 'community_self'; end if;
  target := community_private.visible_member(actor, target_alias);
  if target is null then raise exception 'community_member_not_found'; end if;
  perform community_private.lock_pair(actor, target);
  -- Re-checked under the lock: if the target blocked the actor meanwhile,
  -- answer as for any member the actor cannot see.
  if exists (
    select 1 from public.member_blocks m
    where m.blocker_id = target and m.blocked_id = actor
  ) then
    raise exception 'community_member_not_found';
  end if;
  insert into public.member_blocks (blocker_id, blocked_id)
    values (actor, target) on conflict do nothing;
  update public.friend_requests r set state = 'cancelled', responded_at = now()
    where r.state = 'pending'
      and ((r.requester_id = actor and r.addressee_id = target)
        or (r.requester_id = target and r.addressee_id = actor));
  delete from public.friendships f
    where f.user_low = least(actor, target) and f.user_high = greatest(actor, target);
end
$$;
--> statement-breakpoint
-- Removes the actor's block of the alias's owner. Restores nothing and
-- always succeeds.
create function community_private.unblock_member(actor uuid, target_alias text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id into owner_id from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id is null or owner_id = actor then return; end if;
  perform community_private.lock_pair(actor, owner_id);
  delete from public.member_blocks m
    where m.blocker_id = actor and m.blocked_id = owner_id;
end
$$;
--> statement-breakpoint
-- Stores an open report about an active member or a member the actor
-- blocked, unless that member blocked the actor. A repeat open report is a
-- no-op. Changes nothing else; the reporter is never returned to anyone.
create function community_private.report_member(
  actor uuid, target_alias text, reason text, details text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid;
  snapshot text;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$'
    or report_member.reason is null
    or report_member.reason not in ('harassment', 'spam', 'inappropriate', 'impersonation', 'other')
    or (report_member.details is not null and (
      char_length(report_member.details) not between 1 and 500
      or report_member.details !~ '\S'
      or report_member.details ~ '[\x01-\x09\x0b-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]')) then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id, a.alias into owner_id, snapshot from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id = actor then raise exception 'community_self'; end if;
  if owner_id is null
    or not (community_private.is_member(owner_id) or exists (
      select 1 from public.member_blocks m
      where m.blocker_id = actor and m.blocked_id = owner_id
    ))
    or exists (
      select 1 from public.member_blocks m
      where m.blocker_id = owner_id and m.blocked_id = actor
    ) then
    raise exception 'community_member_not_found';
  end if;
  insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, details)
    values (actor, owner_id, snapshot, report_member.reason, report_member.details)
    on conflict do nothing;
end
$$;
--> statement-breakpoint
-- The actor's friends, pending incoming and outgoing requests and blocks.
-- Friend and request rows only for counterparts who are active members with
-- no block either way. Ordered by kind, then newest first.
create function community_private.relations(actor uuid)
returns table (kind text, request_id uuid, alias text, full_track_pct float8, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null then raise exception 'community_invalid'; end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  return query
    select x.kind, x.request_id, x.alias,
      case when x.other is null then null
        else round(coalesce(community_private.full_track_pct(x.other), 0)::numeric, 1)::float8
      end,
      x.at
    from (
      select 'friend'::text as kind, null::uuid as request_id, a.alias,
        o.other, f.created_at as at
      from public.friendships f
      cross join lateral (
        select case when f.user_low = actor then f.user_high else f.user_low end as other
      ) o
      join public.public_aliases a on a.user_id = o.other
      where (f.user_low = actor or f.user_high = actor)
        and community_private.is_member(o.other)
        and not community_private.blocked_between(actor, o.other)
      union all
      select 'incoming', r.id, a.alias, r.requester_id, r.created_at
      from public.friend_requests r
      join public.public_aliases a on a.user_id = r.requester_id
      where r.addressee_id = actor and r.state = 'pending'
        and community_private.is_member(r.requester_id)
        and not community_private.blocked_between(actor, r.requester_id)
      union all
      select 'outgoing', r.id, a.alias, r.addressee_id, r.created_at
      from public.friend_requests r
      join public.public_aliases a on a.user_id = r.addressee_id
      where r.requester_id = actor and r.state = 'pending'
        and community_private.is_member(r.addressee_id)
        and not community_private.blocked_between(actor, r.addressee_id)
      union all
      select 'blocked', null, a.alias, null, m.created_at
      from public.member_blocks m
      join public.public_aliases a on a.user_id = m.blocked_id
      where m.blocker_id = actor
    ) x
    order by x.kind, x.at desc;
end
$$;
--> statement-breakpoint
-- The 0022 leaderboard as one caller sees it: members blocked either way
-- with the caller are left out before ranking, so the ranks stay dense and
-- a blocked learner sees no gap. Open to any caller, like the 0022
-- leaderboard (the API keeps the eligibility gate); for a learner with no
-- blocks it is the 0022 leaderboard. Returns rank, alias and percent; never
-- a user id.
create function community_private.leaderboard_for(actor uuid, page_size integer, page_offset integer)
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
      ) m
    ) r
    order by r.rank limit page_size offset page_offset;
end
$$;
--> statement-breakpoint
revoke all on all functions in schema community_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- leaderboard(integer, integer) is no longer granted: the API reads the
-- leaderboard through leaderboard_for, which filters blocks for the caller.
grant execute on function community_private.join(uuid, text),
  community_private.withdraw(uuid), community_private.set_alias(uuid, text),
  community_private.find_member(uuid, text),
  community_private.request_friend(uuid, text),
  community_private.respond_friend(uuid, uuid, boolean),
  community_private.cancel_friend_request(uuid, uuid),
  community_private.remove_friend(uuid, text),
  community_private.block_member(uuid, text),
  community_private.unblock_member(uuid, text),
  community_private.report_member(uuid, text, text, text),
  community_private.relations(uuid),
  community_private.leaderboard_for(uuid, integer, integer) to elzero_api;
