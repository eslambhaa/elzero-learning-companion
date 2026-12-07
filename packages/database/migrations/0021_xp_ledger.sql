-- XP ledger (B027, design owner-approved 2026-12-08). A trusted server path
-- awards XP for a verified event through xp_private.award; a correction is a
-- compensating reversal row tied to the original, with a reason and reviewer.
-- Rows are insert-only; balance and level are derived, never stored. Only
-- verified kinds exist, so lessons, videos and self-reports earn 0 XP by
-- construction. Learners only read their own rows.
create table public.xp_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_kind text not null check (entry_kind in ('award', 'reversal')),
  event_kind text not null
    check (event_kind in ('assignment_pass', 'project_accepted', 'placement_pass', 'challenge_verified')),
  source_id text not null check (length(source_id) between 1 and 200),
  award_version integer not null check (award_version > 0),
  xp integer not null,
  reverses_id uuid null unique references public.xp_ledger (id) on delete cascade,
  reason text null check (length(reason) between 1 and 1000),
  reviewer_id uuid null,
  created_at timestamptz not null default now(),
  check ((entry_kind = 'award') = (reverses_id is null)),
  check (entry_kind = 'reversal' or (xp > 0 and reason is null and reviewer_id is null)),
  check (entry_kind = 'award' or (xp < 0 and reason is not null and reviewer_id is not null))
);
--> statement-breakpoint
-- The idempotency key: a retry or re-tick of the same verified event adds nothing.
create unique index xp_ledger_award_once
  on public.xp_ledger (user_id, event_kind, source_id, award_version) where entry_kind = 'award';
--> statement-breakpoint
create index xp_ledger_user_created on public.xp_ledger (user_id, created_at desc);
--> statement-breakpoint
-- Rows never change, for every role. A direct DELETE is rejected too; only
-- the cascade from deleting the learner removes rows, which runs inside the
-- foreign key's own trigger (depth > 1).
create function public.xp_ledger_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'xp ledger is insert-only' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger xp_ledger_guard
  before update or delete on public.xp_ledger
  for each row execute function public.xp_ledger_guard();
--> statement-breakpoint
create trigger xp_ledger_truncate_guard
  before truncate on public.xp_ledger
  for each statement execute function public.xp_ledger_guard();
--> statement-breakpoint
revoke execute on function public.xp_ledger_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.xp_ledger enable row level security;
--> statement-breakpoint
alter table public.xp_ledger force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.xp_ledger from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
grant select on public.xp_ledger to authenticated;
--> statement-breakpoint
create policy xp_ledger_select_own on public.xp_ledger
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy xp_ledger_owner on public.xp_ledger
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema xp_private;
--> statement-breakpoint
revoke all on schema xp_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Awards xp once per (learner, kind, source, version): 'awarded' or
-- 'duplicate'. Unknown kinds and non-positive xp raise.
create function xp_private.award(actor uuid, event_kind text, source_id text,
  version integer, xp integer)
returns text language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if actor is null or award.source_id is null or length(award.source_id) not between 1 and 200
    or award.event_kind is null
    or award.event_kind not in ('assignment_pass', 'project_accepted', 'placement_pass', 'challenge_verified')
    or version is null or version <= 0 or award.xp is null or award.xp <= 0 then
    raise exception 'invalid xp award';
  end if;
  insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp)
    values (actor, 'award', award.event_kind, award.source_id, version, award.xp)
    on conflict (user_id, event_kind, source_id, award_version) where entry_kind = 'award'
    do nothing;
  return case when found then 'awarded' else 'duplicate' end;
end
$$;
--> statement-breakpoint
-- Reverses one award of the learner with an equal negative row, with a
-- required reason and reviewer: 'reversed',
-- 'already_reversed' or 'not_found' (also for another learner's row). A
-- reversal cannot be reversed. An advisory lock per original serializes
-- parallel calls; the unique reverses_id is the final guard.
create function xp_private.reverse(actor uuid, ledger_id uuid, reason text, reviewer uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  original public.xp_ledger%rowtype;
begin
  if actor is null or ledger_id is null or reviewer is null or reason is null
    or length(reason) not between 1 and 1000 then
    raise exception 'invalid xp reversal';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'xp_private.reverse:' || ledger_id::text, 0));
  select * into original from public.xp_ledger l where l.id = ledger_id and l.user_id = actor;
  if original.id is null then return 'not_found'; end if;
  if original.entry_kind <> 'award' then raise exception 'a reversal cannot be reversed'; end if;
  if exists (select 1 from public.xp_ledger l where l.reverses_id = original.id) then
    return 'already_reversed';
  end if;
  insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version,
    xp, reverses_id, reason, reviewer_id)
  values (actor, 'reversal', original.event_kind, original.source_id, original.award_version,
    -original.xp, original.id, reverse.reason, reviewer);
  return 'reversed';
end
$$;
--> statement-breakpoint
-- The learner's XP sum; the level is derived from it in app code.
create function xp_private.balance(actor uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.xp), 0)::bigint from public.xp_ledger l where l.user_id = actor
$$;
--> statement-breakpoint
revoke all on all functions in schema xp_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema xp_private to elzero_api;
--> statement-breakpoint
grant execute on function xp_private.award(uuid, text, text, integer, integer),
  xp_private.reverse(uuid, uuid, text, uuid), xp_private.balance(uuid) to elzero_api;
