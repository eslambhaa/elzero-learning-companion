-- Unofficial Full Track certificate (#36 scope 36a, owner approved
-- 2026-12-08). One certificate per learner for life, issued on the learner's
-- request only at 100% Full Track: the API checks first and
-- certificates_private.issue checks again here, with the same formula as
-- calculateProgress. The printed name comes from the learner's request and
-- the verification code is random (generated in the API); neither ever
-- changes. Revocation sets status and revoked_at (no function in 36a does
-- it). The learner reads only their own row; every write goes through
-- certificates_private, which only the API role can execute. The public
-- verification returns status, name and issue date only, and for a revoked
-- certificate only its status and revocation date. There is no
-- cryptographic signature (owner decision 2). The certificate is never
-- presented as issued by Elzero Web School.
create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The published Front-End version the 100% was measured on (the edition).
  content_version_id uuid not null references public.content_versions (id),
  -- 32 characters of lower-case Crockford base32 (160 random bits); the same
  -- pattern as verificationCodePattern in packages/shared.
  verification_code text not null
    check (verification_code ~ '^[0-9a-hjkmnp-tv-z]{32}$'),
  -- 2 to 80 characters, trimmed, no double whitespace, and no control or
  -- format character: the reports.details class of 0023 plus line feed.
  -- The API applies the stricter printedNameSchema (letters only) first.
  printed_name text not null check (
    char_length(printed_name) between 2 and 80
    and printed_name = btrim(printed_name)
    and printed_name !~ '\s\s'
    and printed_name !~ '[\x01-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  issued_at timestamptz not null default now(),
  revoked_at timestamptz null,
  check ((status = 'revoked') = (revoked_at is not null))
);
--> statement-breakpoint
-- One certificate per learner for life, also after revocation.
create unique index certificates_one_per_user on public.certificates (user_id);
--> statement-breakpoint
create unique index certificates_verification_code on public.certificates (verification_code);
--> statement-breakpoint
create index certificates_content_version on public.certificates (content_version_id);
--> statement-breakpoint
-- The learner, edition, code, name and issue time never change, for every
-- role including the table owner. Only active -> revoked (with revoked_at)
-- is allowed.
create function public.certificates_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id
    or new.content_version_id is distinct from old.content_version_id
    or new.verification_code is distinct from old.verification_code
    or new.printed_name is distinct from old.printed_name
    or new.issued_at is distinct from old.issued_at then
    raise exception 'certificates_immutable' using errcode = '55000';
  end if;
  if old.status = 'revoked' and new.status is distinct from 'revoked' then
    raise exception 'certificates_immutable' using errcode = '55000';
  end if;
  if old.status = 'revoked' and new.revoked_at is distinct from old.revoked_at then
    raise exception 'certificates_immutable' using errcode = '55000';
  end if;
  return new;
end
$$;
--> statement-breakpoint
create trigger certificates_guard
  before update on public.certificates
  for each row execute function public.certificates_guard();
--> statement-breakpoint
revoke execute on function public.certificates_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.certificates enable row level security;
--> statement-breakpoint
alter table public.certificates force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.certificates
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- The learner reads only their own row, as in 0022.
grant select on public.certificates to authenticated;
--> statement-breakpoint
create policy certificates_select_own on public.certificates
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy certificates_owner on public.certificates
  to current_user using (true) with check (true);
--> statement-breakpoint
create schema certificates_private;
--> statement-breakpoint
revoke all on schema certificates_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- Issues the actor's certificate once. Raises certificates_invalid for a
-- missing actor, a non-canonical code or a name the table would refuse,
-- certificates_not_eligible below 100% Full Track (no published version, or
-- a version with 0 required items, never qualifies) and
-- certificates_code_conflict when the code is already used. When the actor
-- already has a certificate (any status) it is returned unchanged with
-- created = false and the code and name arguments are ignored. Returns no id.
create function certificates_private.issue(actor uuid, code text, name text)
returns table (verification_code text, printed_name text, status text,
  issued_at timestamptz, revoked_at timestamptz, created boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  structure jsonb;
  inserted boolean := false;
begin
  if actor is null or code is null or name is null
    or code !~ '^[0-9a-hjkmnp-tv-z]{32}$'
    or char_length(name) not between 2 and 80
    or name <> pg_catalog.btrim(name)
    or name ~ '\s\s'
    or name ~ '[\x01-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]' then
    raise exception 'certificates_invalid';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'certificates_private.issue:' || actor::text, 0));
  if not exists (select 1 from public.certificates c where c.user_id = actor) then
    structure := progress_read.version_structure();
    if structure is null then
      raise exception 'certificates_not_eligible';
    end if;
    -- full_track_pct reads the version structure again; kept so the Full
    -- Track formula lives in one helper (0022).
    if coalesce(community_private.full_track_pct(actor), 0) < 100 then
      raise exception 'certificates_not_eligible';
    end if;
    begin
      insert into public.certificates
        (user_id, content_version_id, verification_code, printed_name)
        values (actor, (structure ->> 'versionId')::uuid, code, name)
        on conflict (user_id) do nothing;
      inserted := found;
    exception when unique_violation then
      raise exception 'certificates_code_conflict';
    end;
  end if;
  return query
    select c.verification_code, c.printed_name, c.status, c.issued_at,
      c.revoked_at, inserted
    from public.certificates c where c.user_id = actor;
end
$$;
--> statement-breakpoint
-- Public verification by canonical code. No row for a null, non-canonical or
-- unknown code (no exception, so no format oracle). A revoked certificate
-- withholds its name and issue date.
create function certificates_private.verify(code text)
returns table (status text, printed_name text, issued_at timestamptz,
  revoked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.status,
    case when c.status = 'active' then c.printed_name end,
    case when c.status = 'active' then c.issued_at end,
    case when c.status = 'revoked' then c.revoked_at end
  from public.certificates c
  where code ~ '^[0-9a-hjkmnp-tv-z]{32}$' and c.verification_code = code
$$;
--> statement-breakpoint
revoke all on all functions in schema certificates_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema certificates_private to elzero_api;
--> statement-breakpoint
grant execute on function certificates_private.issue(uuid, text, text),
  certificates_private.verify(text) to elzero_api;
