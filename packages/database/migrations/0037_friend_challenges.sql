-- Friend challenges (#123, B034b; owner approval pending: this migration must
-- not be applied to the live database before the owner approves it, and the
-- approval date is written here when given). A member invites one accepted
-- friend to one of the #28 challenges (challengeSeeds); after the friend
-- accepts, both see their own and the friend's verified progress toward the
-- same target over the inviter's #28 period, fixed at invite time. Progress
-- is counted live from xp_ledger award rows of the #28 evidence kinds; no XP
-- is ever written.
--
-- What changes:
-- - new table public.friend_challenges (RLS enabled and forced, no client
--   grant, owner policy as 0023) with a partial unique index for open
--   challenges and two lookup indexes;
-- - community_private.are_friends and community_private.challenge_progress
--   (internal, executable by no role);
-- - community_private.create_challenge, respond_challenge, cancel_challenge
--   and challenges, executable by elzero_api only (granted by signature);
-- - community_private.remove_friend and community_private.block_member are
--   replaced with create or replace (same signature, owner and ACL): each
--   body is the 0023 body plus one statement that cancels the pair's pending
--   and accepted challenges.
-- No other table, function, grant or schema changes.
--
-- Drizzle runs this file in one transaction: a failure changes nothing.
-- Down path (also in docs/environments.md "Friend challenges migration"):
-- 1. deploy an API without the challenge routes and a web build without the
--    Challenges section;
-- 2. as the owner, create or replace community_private.remove_friend and
--    community_private.block_member with their 0023 bodies (copy them from
--    0023_community_friends.sql);
-- 3. drop function community_private.create_challenge(uuid, text, text, text,
--    integer, integer, date, timestamptz, timestamptz),
--    community_private.respond_challenge(uuid, uuid, boolean),
--    community_private.cancel_challenge(uuid, uuid),
--    community_private.challenges(uuid),
--    community_private.challenge_progress(uuid, timestamptz, timestamptz, integer),
--    community_private.are_friends(uuid, uuid);
-- 4. drop table public.friend_challenges; (challenge history only: no XP,
--    friendship or report is touched);
-- 5. delete from drizzle.__drizzle_migrations where created_at = 1766880000000;
create table public.friend_challenges (
  id uuid primary key default gen_random_uuid(),
  challenger_id uuid not null references auth.users (id) on delete cascade,
  challenged_id uuid not null references auth.users (id) on delete cascade,
  challenge_key text not null check (challenge_key ~ '^[a-z0-9_]{1,80}$'),
  kind text not null check (kind in ('weekly', 'monthly')),
  challenge_version integer not null check (challenge_version > 0),
  target integer not null check (target between 1 and 100),
  -- The inviter's local #28 period start, and the period's UTC window, fixed
  -- at invite time.
  period_start date not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  state text not null default 'pending'
    check (state in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz null,
  check (challenger_id <> challenged_id),
  check (starts_at < ends_at),
  -- A week or a calendar month, allowing for DST shifts.
  check (case kind
    when 'weekly' then ends_at - starts_at between interval '6 days 22 hours' and interval '7 days 2 hours'
    else ends_at - starts_at between interval '27 days 22 hours' and interval '31 days 2 hours' end),
  check ((state = 'pending') = (responded_at is null))
);
--> statement-breakpoint
-- Backstop for the one-open-challenge rule; the functions check overlap
-- under the pair lock.
create unique index friend_challenges_open_pair on public.friend_challenges
  (least(challenger_id, challenged_id), greatest(challenger_id, challenged_id), challenge_key, period_start)
  where state in ('pending', 'accepted');
--> statement-breakpoint
-- Not partial: they serve the lookups and the foreign-key cascades when an
-- account is deleted (as 0023).
create index friend_challenges_challenger on public.friend_challenges (challenger_id, state);
--> statement-breakpoint
create index friend_challenges_challenged on public.friend_challenges (challenged_id, state);
--> statement-breakpoint
alter table public.friend_challenges enable row level security;
--> statement-breakpoint
alter table public.friend_challenges force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses
-- RLS. No select grant: each row holds another learner's user id.
revoke all on public.friend_challenges
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- The migration role owns the table. This policy lets the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy friend_challenges_owner on public.friend_challenges
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Internal helpers: no role gets EXECUTE.
-- A friendships row exists for the pair.
create function community_private.are_friends(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.user_low = least(a, b) and f.user_high = greatest(a, b)
  )
$$;
--> statement-breakpoint
-- Verified events of u created in [from_at, to_at), capped at cap: live
-- award rows of the #28 evidence kinds (challengeEventKinds in
-- @elzero/shared), distinct by kind and source, never reversed. Returns a
-- number only. Reads xp_ledger through its 0021 owner policy.
create function community_private.challenge_progress(
  u uuid, from_at timestamptz, to_at timestamptz, cap integer
)
returns integer language sql stable security definer set search_path = '' as $$
  select least(count(distinct l.event_kind || ':' || l.source_id), cap)::integer
  from public.xp_ledger l
  where l.user_id = u
    and l.entry_kind = 'award'
    and l.event_kind in ('assignment_pass', 'project_accepted', 'placement_pass')
    and l.created_at >= from_at and l.created_at < to_at
    and not exists (select 1 from public.xp_ledger r where r.reverses_id = l.id)
$$;
--> statement-breakpoint
-- Invites a friend to a #28 challenge over the window the API computed from
-- the inviter's time zone, or returns the actor's own open invite for the
-- pair and key (idempotent).
create function community_private.create_challenge(
  actor uuid, target_alias text, challenge_key text, kind text,
  challenge_version integer, target integer, period_start date,
  starts_at timestamptz, ends_at timestamptz
)
returns uuid language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  owner_id uuid;
  friend uuid;
  existing uuid;
  existing_challenger uuid;
  existing_state text;
  created uuid;
begin
  if actor is null or target_alias is null
    or lower(target_alias) !~ '^[a-z][a-z0-9_]{2,19}$'
    or create_challenge.challenge_key is null
    or create_challenge.challenge_key !~ '^[a-z0-9_]{1,80}$'
    or create_challenge.kind is null
    or create_challenge.kind not in ('weekly', 'monthly')
    or create_challenge.challenge_version is null
    or create_challenge.challenge_version <= 0
    or create_challenge.target is null
    or create_challenge.target not between 1 and 100
    or create_challenge.period_start is null
    or create_challenge.starts_at is null
    or create_challenge.ends_at is null
    or not (create_challenge.starts_at <= now() and now() < create_challenge.ends_at)
    or not (case create_challenge.kind
      when 'weekly' then create_challenge.ends_at - create_challenge.starts_at
        between interval '6 days 22 hours' and interval '7 days 2 hours'
      else create_challenge.ends_at - create_challenge.starts_at
        between interval '27 days 22 hours' and interval '31 days 2 hours' end) then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select a.user_id into owner_id from public.public_aliases a
    where lower(a.alias) = lower(target_alias);
  if owner_id = actor then raise exception 'community_self'; end if;
  friend := community_private.visible_member(actor, target_alias);
  if friend is null then raise exception 'community_member_not_found'; end if;
  -- The inviter's own lock first, so parallel invites to different friends
  -- cannot pass the limit together; then the pair. Only create_challenge
  -- and respond_challenge take learner locks, always before the pair lock
  -- (respond_challenge takes both sides' in uuid order), so the order
  -- cannot deadlock.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'community_private.challenger:' || actor::text, 0));
  perform community_private.lock_pair(actor, friend);
  if community_private.blocked_between(actor, friend) then
    raise exception 'community_member_not_found';
  end if;
  if not community_private.are_friends(actor, friend) then
    raise exception 'community_not_friends';
  end if;
  select c.id, c.challenger_id, c.state
    into existing, existing_challenger, existing_state
    from public.friend_challenges c
    where c.challenge_key = create_challenge.challenge_key
      and c.state in ('pending', 'accepted') and c.ends_at > now()
      and ((c.challenger_id = actor and c.challenged_id = friend)
        or (c.challenger_id = friend and c.challenged_id = actor))
    order by c.created_at desc, c.id
    limit 1;
  if existing is not null then
    if existing_state = 'accepted' then
      raise exception 'community_challenge_exists';
    end if;
    if existing_challenger = friend then
      raise exception 'community_incoming_challenge_exists';
    end if;
    return existing;
  end if;
  -- Count only the invites challenges() shows, so the learner can always
  -- cancel enough of them to get under the limit.
  if (
    select count(*) from public.friend_challenges c
    where c.challenger_id = actor and c.state = 'pending' and c.ends_at > now()
      and community_private.is_member(c.challenged_id)
      and community_private.are_friends(actor, c.challenged_id)
      and not community_private.blocked_between(actor, c.challenged_id)
  ) >= 10 then
    raise exception 'community_challenge_limit';
  end if;
  -- The 20-active cap holds for the inviter too (respond_challenge checks it
  -- again for both sides at accept time).
  if (
    select count(*) from public.friend_challenges c
    cross join lateral (
      select case when c.challenger_id = actor then c.challenged_id
        else c.challenger_id end as other
    ) o
    where (c.challenger_id = actor or c.challenged_id = actor)
      and c.state = 'accepted' and c.ends_at > now()
      and community_private.is_member(o.other)
      and community_private.are_friends(actor, o.other)
      and not community_private.blocked_between(actor, o.other)
  ) >= 20 then
    raise exception 'community_challenge_limit';
  end if;
  insert into public.friend_challenges (challenger_id, challenged_id,
      challenge_key, kind, challenge_version, target, period_start,
      starts_at, ends_at)
    values (actor, friend, create_challenge.challenge_key,
      create_challenge.kind, create_challenge.challenge_version,
      create_challenge.target, create_challenge.period_start,
      create_challenge.starts_at, create_challenge.ends_at)
    on conflict do nothing
    returning id into created;
  if created is null then raise exception 'community_challenge_exists'; end if;
  return created;
end
$$;
--> statement-breakpoint
-- Accepts or declines a pending invite addressed to the actor. Repeating the
-- same answer is a no-op; anything else is community_challenge_not_found.
create function community_private.respond_challenge(actor uuid, challenge uuid, accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  challenger uuid;
  current_state text;
  current_end timestamptz;
  wanted text;
begin
  if actor is null or challenge is null or accept is null then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select c.challenger_id into challenger from public.friend_challenges c
    where c.id = challenge and c.challenged_id = actor;
  if challenger is null then raise exception 'community_challenge_not_found'; end if;
  -- Accepting counts toward both sides' 20-active cap: take both learner
  -- locks, lower uuid first, before the pair lock.
  if accept then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'community_private.challenger:' || least(actor, challenger)::text, 0));
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'community_private.challenger:' || greatest(actor, challenger)::text, 0));
  end if;
  perform community_private.lock_pair(actor, challenger);
  select c.state, c.ends_at into current_state, current_end
    from public.friend_challenges c where c.id = challenge for update;
  wanted := case when accept then 'accepted' else 'declined' end;
  if current_state = wanted then return; end if;
  if current_state is distinct from 'pending'
    or current_end <= now()
    or not community_private.is_member(challenger)
    or community_private.blocked_between(actor, challenger)
    or not community_private.are_friends(actor, challenger) then
    raise exception 'community_challenge_not_found';
  end if;
  if accept and exists (
    select 1 from (values (actor), (challenger)) side(u)
    where (
      select count(*) from public.friend_challenges c
      cross join lateral (
        select case when c.challenger_id = side.u then c.challenged_id
          else c.challenger_id end as other
      ) o
      where (c.challenger_id = side.u or c.challenged_id = side.u)
        and c.state = 'accepted' and c.ends_at > now()
        and community_private.is_member(o.other)
        and community_private.are_friends(side.u, o.other)
        and not community_private.blocked_between(side.u, o.other)
    ) >= 20
  ) then
    raise exception 'community_challenge_limit';
  end if;
  update public.friend_challenges c set state = wanted, responded_at = now()
    where c.id = challenge;
end
$$;
--> statement-breakpoint
-- The inviter cancels a pending invite, or either side leaves an accepted
-- challenge that is still running. Repeating is a no-op.
create function community_private.cancel_challenge(actor uuid, challenge uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  challenger uuid;
  other uuid;
  current_state text;
  current_end timestamptz;
begin
  if actor is null or challenge is null then
    raise exception 'community_invalid';
  end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  select c.challenger_id,
      case when c.challenger_id = actor then c.challenged_id else c.challenger_id end
    into challenger, other
    from public.friend_challenges c
    where c.id = challenge and (c.challenger_id = actor or c.challenged_id = actor);
  if other is null then raise exception 'community_challenge_not_found'; end if;
  perform community_private.lock_pair(actor, other);
  select c.state, c.ends_at into current_state, current_end
    from public.friend_challenges c where c.id = challenge for update;
  if current_state = 'cancelled' then return; end if;
  if not ((current_state = 'pending' and challenger = actor)
      or current_state = 'accepted')
    or current_end <= now() then
    raise exception 'community_challenge_not_found';
  end if;
  update public.friend_challenges c set state = 'cancelled', responded_at = now()
    where c.id = challenge;
end
$$;
--> statement-breakpoint
-- The actor's challenges with friends who are active members with no block
-- either way: pending invites both ways that have not ended, and accepted
-- challenges until 14 days after they end. Aliases, challenge ids and
-- numbers only; never a user id. The friend's progress only once accepted.
create function community_private.challenges(actor uuid)
returns table (challenge_id uuid, role text, alias text, challenge_key text,
  kind text, challenge_version integer, target integer, period_end date,
  ends_at timestamptz, state text, my_progress integer, friend_progress integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null then raise exception 'community_invalid'; end if;
  if not community_private.is_member(actor) then
    raise exception 'community_not_joined';
  end if;
  return query
    select x.id, x.role, x.alias, x.challenge_key, x.kind, x.challenge_version,
      x.target, x.period_end, x.ends_at, x.shown,
      community_private.challenge_progress(actor, x.starts_at, x.ends_at, x.target),
      case when x.state = 'accepted' then
        community_private.challenge_progress(x.other, x.starts_at, x.ends_at, x.target)
      end
    from (
      select c.id, c.challenge_key, c.kind, c.challenge_version, c.target,
        c.starts_at, c.ends_at, c.state, o.other, a.alias,
        case when c.challenger_id = actor then 'sent' else 'received' end as role,
        case when c.kind = 'weekly' then c.period_start + 7
          else (c.period_start + interval '1 month')::date end as period_end,
        case when c.state = 'pending' then 'pending'
          when c.ends_at > now() then 'active'
          else 'finished' end as shown
      from public.friend_challenges c
      cross join lateral (
        select case when c.challenger_id = actor then c.challenged_id
          else c.challenger_id end as other
      ) o
      join public.public_aliases a on a.user_id = o.other
      where (c.challenger_id = actor or c.challenged_id = actor)
        and ((c.state = 'pending' and c.ends_at > now())
          or (c.state = 'accepted' and c.ends_at > now() - interval '14 days'))
        and community_private.is_member(o.other)
        and community_private.are_friends(actor, o.other)
        and not community_private.blocked_between(actor, o.other)
    ) x
    order by case x.shown when 'active' then 0 when 'pending' then 1 else 2 end,
      x.ends_at, x.id
    limit 50;
end
$$;
--> statement-breakpoint
-- 0023 remove_friend plus one statement: ending the friendship also cancels
-- the pair's pending and accepted challenges.
create or replace function community_private.remove_friend(actor uuid, target_alias text)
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
  update public.friend_challenges c set state = 'cancelled', responded_at = now()
    where c.state in ('pending', 'accepted')
      and ((c.challenger_id = actor and c.challenged_id = owner_id)
        or (c.challenger_id = owner_id and c.challenged_id = actor));
end
$$;
--> statement-breakpoint
-- 0023 block_member plus one statement, still under the pair lock: the
-- block also cancels the pair's pending and accepted challenges. It names
-- owner_id, which equals target here, because target is also a column of
-- friend_challenges.
create or replace function community_private.block_member(actor uuid, target_alias text)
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
  update public.friend_challenges c set state = 'cancelled', responded_at = now()
    where c.state in ('pending', 'accepted')
      and ((c.challenger_id = actor and c.challenged_id = owner_id)
        or (c.challenger_id = owner_id and c.challenged_id = actor));
end
$$;
--> statement-breakpoint
-- Grants by signature only, so the 13 existing community_private ACLs stay
-- as they are. New functions get PUBLIC execute by default.
revoke all on function community_private.are_friends(uuid, uuid),
  community_private.challenge_progress(uuid, timestamptz, timestamptz, integer),
  community_private.create_challenge(uuid, text, text, text, integer, integer, date, timestamptz, timestamptz),
  community_private.respond_challenge(uuid, uuid, boolean),
  community_private.cancel_challenge(uuid, uuid),
  community_private.challenges(uuid)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function community_private.create_challenge(uuid, text, text, text, integer, integer, date, timestamptz, timestamptz),
  community_private.respond_challenge(uuid, uuid, boolean),
  community_private.cancel_challenge(uuid, uuid),
  community_private.challenges(uuid) to elzero_api;
