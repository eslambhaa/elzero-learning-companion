-- Community gate and opt-in pseudonym leaderboard (B033, design owner-approved
-- 2026-12-08). A learner joins only at >= 50% Full Track, computed here on the
-- server; consent and alias are written together through community_private.
-- Withdrawing hides the learner at once; the alias stays reserved to them so a
-- re-join can restore it. Learners read only their own rows; nobody writes
-- directly, and public output never carries a user id.
create table public.community_consent (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  consented_at timestamptz not null default now(),
  withdrawn_at timestamptz null
);
--> statement-breakpoint
create unique index community_consent_active
  on public.community_consent (user_id) where withdrawn_at is null;
--> statement-breakpoint
create table public.public_aliases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  alias text not null check (alias ~ '^[a-z][a-z0-9_]{2,19}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
--> statement-breakpoint
create unique index public_aliases_alias_lower on public.public_aliases (lower(alias));
--> statement-breakpoint
alter table public.community_consent enable row level security;
--> statement-breakpoint
alter table public.community_consent force row level security;
--> statement-breakpoint
alter table public.public_aliases enable row level security;
--> statement-breakpoint
alter table public.public_aliases force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.community_consent, public.public_aliases
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select on public.community_consent, public.public_aliases to authenticated;
--> statement-breakpoint
create policy community_consent_select_own on public.community_consent
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
create policy public_aliases_select_own on public.public_aliases
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy community_consent_owner on public.community_consent
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy public_aliases_owner on public.public_aliases
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema community_private;
--> statement-breakpoint
revoke all on schema community_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Full Track % of one learner on the published version, the same number as
-- calculateProgress (packages/database/src/progress.ts): distinct completed
-- lessons and submitted assignments over required lessons, assignments and
-- available quizzes, every item weight 1. Null without a version or items.
-- Internal: no role gets EXECUTE.
create function community_private.full_track_pct(actor uuid)
returns float8 language sql stable security definer set search_path = '' as $$
  with v as (
    select (s ->> 'versionId')::uuid as id, s -> 'stages' as stages
    from (select progress_read.version_structure() as s) x where s is not null
  ), required as (
    select sum((st ->> 'lessons')::integer + (st ->> 'assignments')::integer
      + case when st ->> 'quiz' = 'available' then 1 else 0 end) as n
    from v cross join lateral jsonb_array_elements(v.stages) st
  ), done as (
    select count(*) as n from (
      select p.content_item_id from public.lesson_progress p join v on p.content_version_id = v.id
        where p.user_id = actor
      union
      select a.content_item_id from public.assignment_submissions a join v on a.content_version_id = v.id
        where a.user_id = actor
    ) d
  )
  select case when required.n > 0 then (done.n * 100.0 / required.n)::float8 end
  from required, done
$$;
--> statement-breakpoint
-- Opts the learner in with an alias in one transaction. Raises
-- community_below_threshold under 50% Full Track (the same threshold as
-- communityJoinThresholdPct in packages/shared), community_already_joined
-- with an active consent and community_alias_taken when another learner
-- holds the alias in any case. Re-join adds a new consent row.
create function community_private.join(actor uuid, new_alias text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or new_alias is null or new_alias !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  if coalesce(community_private.full_track_pct(actor), 0) < 50 then
    raise exception 'community_below_threshold';
  end if;
  begin
    insert into public.community_consent (user_id) values (actor);
  exception when unique_violation then
    raise exception 'community_already_joined';
  end;
  begin
    insert into public.public_aliases (user_id, alias) values (actor, new_alias)
      on conflict (user_id) do update set alias = excluded.alias, updated_at = now();
  exception when unique_violation then
    raise exception 'community_alias_taken';
  end;
end
$$;
--> statement-breakpoint
-- Hides the learner from the leaderboard at once. Progress and the alias row
-- are kept. Idempotent.
create function community_private.withdraw(actor uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if actor is null then raise exception 'community_invalid'; end if;
  update public.community_consent c set withdrawn_at = now()
    where c.user_id = actor and c.withdrawn_at is null;
end
$$;
--> statement-breakpoint
-- Changes the alias of a learner who has one. Raises community_not_joined
-- without an alias row and community_alias_taken on a clash.
create function community_private.set_alias(actor uuid, new_alias text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if actor is null or new_alias is null or new_alias !~ '^[a-z][a-z0-9_]{2,19}$' then
    raise exception 'community_invalid';
  end if;
  begin
    update public.public_aliases a set alias = new_alias, updated_at = now()
      where a.user_id = actor;
  exception when unique_violation then
    raise exception 'community_alias_taken';
  end;
  if not found then raise exception 'community_not_joined'; end if;
end
$$;
--> statement-breakpoint
-- Active members only, ranked by Full Track % desc, then earliest consent.
-- Returns rank, alias and percent; never a user id.
-- shortcut: computes every member's percent per call; cache or snapshot it
-- when the community grows past a few thousand members.
create function community_private.leaderboard(page_size integer, page_offset integer)
returns table (rank integer, alias text, full_track_pct float8)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if page_size is null or page_size not between 1 and 100
    or page_offset is null or page_offset < 0 then
    raise exception 'community_invalid';
  end if;
  return query
    select r.rank, r.alias, r.pct from (
      select (row_number() over (order by m.pct desc, m.consented_at, m.id))::integer as rank,
        m.alias, round(m.pct::numeric, 1)::float8 as pct
      from (
        select c.id, c.consented_at, a.alias,
          coalesce(community_private.full_track_pct(c.user_id), 0) as pct
        from public.community_consent c
        join public.public_aliases a on a.user_id = c.user_id
        where c.withdrawn_at is null
      ) m
    ) r
    order by r.rank limit page_size offset page_offset;
end
$$;
--> statement-breakpoint
revoke all on all functions in schema community_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema community_private to elzero_api;
--> statement-breakpoint
grant execute on function community_private.join(uuid, text),
  community_private.withdraw(uuid), community_private.set_alias(uuid, text),
  community_private.leaderboard(integer, integer) to elzero_api;
