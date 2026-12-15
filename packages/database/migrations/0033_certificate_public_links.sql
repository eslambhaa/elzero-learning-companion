-- Optional public share link for the certificate (#128, B036c).
-- The owner approved the four recommended defaults on 2026-12-15; the owner
-- approves this migration before merge and applies it. A learner may turn on one public
-- link for their certificate. The link is a separate random share code (24
-- characters of lower-case Crockford base32, generated in the API), never the
-- verification code, so verification by code keeps working whatever the
-- switch says. One row means the link is on; no row means it is off. Turning
-- it off names the link the page showed and deletes the row at once only if
-- it is still that link; turning it on again inserts a new code, so an old
-- link never comes back. Rows are never updated. A revoked
-- certificate's existing link keeps working and shows only the revoked
-- status and date; a link cannot be turned on for a revoked certificate.
-- Deleting the auth user cascades through the certificate to the link.
-- The learner reads only their own row (not certificate_id). Only the API
-- role writes and reads shared pages, through certificates_private.set_share
-- and view_shared, granted by name so issue and verify keep their grants.
-- No existing table, grant, policy or function changes, and nothing is
-- backfilled. Drizzle runs this file in one transaction, so a failure changes
-- nothing.
-- Down path (owner only): to stop new links and every shared page while
-- keeping the data,
--   revoke execute on function certificates_private.set_share(uuid, boolean, text), certificates_private.view_shared(text) from elzero_api;
-- To turn every link off at once: delete from public.certificate_public_links;
-- Dropping the table and functions needs a separate reviewed migration
-- (never drop the certificates_private schema), plus
--   delete from drizzle.__drizzle_migrations where created_at = 1766534400000;
create table public.certificate_public_links (
  certificate_id uuid primary key
    references public.certificates (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The same pattern as shareCodePattern in packages/shared.
  share_code text not null check (share_code ~ '^[0-9a-hjkmnp-tv-z]{24}$'),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create unique index certificate_public_links_one_per_user
  on public.certificate_public_links (user_id);
--> statement-breakpoint
create unique index certificate_public_links_share_code
  on public.certificate_public_links (share_code);
--> statement-breakpoint
-- Rows are inserted and deleted, never updated, for every role including the
-- table owner.
create function public.certificate_public_links_guard() returns trigger
  language plpgsql set search_path = '' as $$
begin
  raise exception 'certificates_immutable' using errcode = '55000';
end
$$;
--> statement-breakpoint
create trigger certificate_public_links_guard
  before update on public.certificate_public_links
  for each row execute function public.certificate_public_links_guard();
--> statement-breakpoint
revoke execute on function public.certificate_public_links_guard()
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
alter table public.certificate_public_links enable row level security;
--> statement-breakpoint
alter table public.certificate_public_links force row level security;
--> statement-breakpoint
-- Clear Supabase's automatic grants, including for the role that bypasses RLS.
revoke all on public.certificate_public_links
  from public, anon, authenticated, elzero_api, service_role;
--> statement-breakpoint
-- The learner reads only their own row, and never the certificate id.
grant select (user_id, share_code, created_at)
  on public.certificate_public_links to authenticated;
--> statement-breakpoint
create policy certificate_public_links_select_own on public.certificate_public_links
  for select to authenticated using (user_id = (select auth.uid()));
--> statement-breakpoint
-- The migration role owns the table. This policy lets the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy certificate_public_links_owner on public.certificate_public_links
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Turns the actor's public link on or off. When turning on, code is the new
-- share code; when turning off, it is the share code the learner's page
-- showed (the expected current link). It is required and canonical either
-- way. Raises certificates_invalid for a missing actor or switch, or a
-- missing or non-canonical code, certificates_not_found when the actor has no
-- certificate, certificates_revoked when turning on a revoked certificate
-- that has no link, and certificates_code_conflict when the new code is
-- already used. Turning on while on returns the existing link unchanged,
-- also after a revocation. Turning off deletes the link only when its code
-- equals the expected one and returns no row; with no link it is a no-op
-- (no row); when a different link is stored (made in another tab or device
-- after the page loaded) it changes nothing and raises
-- certificates_share_changed. The certificate row lock is the one 0027's
-- revocation functions take, so a switch change and a revocation never
-- interleave, and the link is read and deleted under it. Returns no id.
create function certificates_private.set_share(actor uuid, enabled boolean, code text)
returns table (share_code text, shared_at timestamptz)
language plpgsql volatile security definer set search_path = '' as $$
declare
  cert public.certificates%rowtype;
  existing public.certificate_public_links%rowtype;
begin
  if actor is null or enabled is null or code is null
    or code !~ '^[0-9a-hjkmnp-tv-z]{24}$' then
    raise exception 'certificates_invalid';
  end if;
  select * into cert from public.certificates c where c.user_id = actor for update;
  if not found then
    raise exception 'certificates_not_found';
  end if;
  select * into existing from public.certificate_public_links l
    where l.certificate_id = cert.id;
  if not enabled then
    if not found then
      return;
    end if;
    if existing.share_code <> code then
      raise exception 'certificates_share_changed';
    end if;
    delete from public.certificate_public_links l
      where l.certificate_id = cert.id and l.share_code = code;
    return;
  end if;
  if not found then
    if cert.status = 'revoked' then
      raise exception 'certificates_revoked';
    end if;
    begin
      insert into public.certificate_public_links (certificate_id, user_id, share_code)
        values (cert.id, actor, code)
        on conflict (certificate_id) do nothing;
    exception when unique_violation then
      raise exception 'certificates_code_conflict';
    end;
  end if;
  return query
    select l.share_code, l.created_at
    from public.certificate_public_links l where l.certificate_id = cert.id;
end
$$;
--> statement-breakpoint
-- A shared page by canonical share code, with the masking of verify (0024).
-- No row for a null, non-canonical, unknown or turned-off code (no
-- exception, so no format oracle). A revoked certificate withholds its name
-- and issue date.
create function certificates_private.view_shared(code text)
returns table (status text, printed_name text, issued_at timestamptz,
  revoked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.status,
    case when c.status = 'active' then c.printed_name end,
    case when c.status = 'active' then c.issued_at end,
    case when c.status = 'revoked' then c.revoked_at end
  from public.certificate_public_links l
  join public.certificates c on c.id = l.certificate_id
  where code ~ '^[0-9a-hjkmnp-tv-z]{24}$' and l.share_code = code
$$;
--> statement-breakpoint
-- By name: issue and verify keep their 0024 grants.
revoke all on function certificates_private.set_share(uuid, boolean, text),
  certificates_private.view_shared(text)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function certificates_private.set_share(uuid, boolean, text),
  certificates_private.view_shared(text) to elzero_api;
