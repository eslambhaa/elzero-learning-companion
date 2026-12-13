-- Admin roles and audit trail (#37 scope 37a, owner approved 2026-12-12).
-- One role vocabulary over the existing grants: admin, editor, publisher,
-- reviewer and moderator. editor and publisher stay in content_admin.grants
-- (0007) and reviewer in manual_review_private.reviewers (0017), so content
-- administration and manual review authorize exactly as before; only the new
-- admin and moderator roles live in admin_private.role_grants. The owner
-- grants and revokes admin through SQL only (operator_set_role, also the
-- bootstrap for the first admin). An admin grants and revokes the other four
-- roles through the API, never their own, always with a reason. Every change
-- writes one admin_private.audit_events row in the same transaction; that
-- table is append-only, even for the owner, and keeps bare user ids so an
-- event outlives the accounts it names. The audit feed merges it with the
-- two legacy logs and never returns the operator's login name. Neither table
-- is readable by any client role: everything goes through admin_private,
-- whose four API functions only elzero_api can execute.
create schema admin_private;
--> statement-breakpoint
revoke all on schema admin_private from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
create table admin_private.role_grants (
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'moderator')),
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);
--> statement-breakpoint
-- action is a closed list; 37b, 37c and 34c widen it in their own migrations.
-- actor_id and target_user_id have no foreign key: the event outlives the
-- account. The reason is 3 to 500 characters, NFC, trimmed of Unicode
-- whitespace (not only ASCII space), not only whitespace, and holds no
-- control, format, line or paragraph separator character: the
-- reports.details class of 0023 plus line feed, U+2028 and U+2029 (the API's
-- [\p{Cc}\p{Cf}\p{Zl}\p{Zp}] after NFC and trim).
create table admin_private.audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  action text not null check (action in ('role.grant', 'role.revoke')),
  actor_id uuid null,
  operator_name name null,
  target_user_id uuid not null,
  role text not null
    check (role in ('admin', 'editor', 'publisher', 'reviewer', 'moderator')),
  reason text null check (reason is null or (
    char_length(reason) between 3 and 500
    and reason is nfc normalized
    and reason !~ '^[ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]|[ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$'
    and reason ~ '[^ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]'
    and reason !~ '[\x01-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2028\u2029\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]')),
  check ((actor_id is null) <> (operator_name is null)),
  check (actor_id is null or reason is not null)
);
--> statement-breakpoint
create index audit_events_feed on admin_private.audit_events (occurred_at desc, id desc);
--> statement-breakpoint
-- audit_feed pages the two legacy logs by the same key. Indexes only: no
-- 0007 or 0017 grant, function or row changes.
create index content_admin_audit_feed on content_admin.audit (occurred_at desc, id desc);
--> statement-breakpoint
create index reviewer_audit_feed on manual_review_private.reviewer_audit (at desc, id desc);
--> statement-breakpoint
create function admin_private.reject_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'admin_audit_append_only';
end
$$;
--> statement-breakpoint
-- A statement trigger: an update or delete that matches no row is refused too.
create trigger audit_events_append_only before update or delete or truncate
  on admin_private.audit_events for each statement
  execute function admin_private.reject_mutation();
--> statement-breakpoint
alter table admin_private.role_grants enable row level security;
--> statement-breakpoint
alter table admin_private.role_grants force row level security;
--> statement-breakpoint
alter table admin_private.audit_events enable row level security;
--> statement-breakpoint
alter table admin_private.audit_events force row level security;
--> statement-breakpoint
-- Clear any automatic grants, including for the role that bypasses RLS.
revoke all on admin_private.role_grants, admin_private.audit_events
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
revoke all on all sequences in schema admin_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
-- The migration role owns the tables. These policies let the functions below
-- work under forced RLS if that owner does not have BYPASSRLS.
create policy role_grants_owner on admin_private.role_grants
  to current_user using (true) with check (true);
--> statement-breakpoint
create policy audit_events_owner on admin_private.audit_events
  to current_user using (true) with check (true);
--> statement-breakpoint
-- Internal helpers: no role gets EXECUTE.
-- The five roles of a user, from the three tables that hold them.
create function admin_private.roles_of(u uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'admin', exists (select 1 from admin_private.role_grants g
      where g.user_id = u and g.role = 'admin'),
    'editor', exists (select 1 from content_admin.grants g
      where g.user_id = u and g.role = 'editor'),
    'publisher', exists (select 1 from content_admin.grants g
      where g.user_id = u and g.role = 'publisher'),
    'reviewer', exists (select 1 from manual_review_private.reviewers r
      where r.user_id = u),
    'moderator', exists (select 1 from admin_private.role_grants g
      where g.user_id = u and g.role = 'moderator')
  )
$$;
--> statement-breakpoint
-- FOR SHARE keeps the admin decision valid through commit, as hold_grant
-- does in 0007: a revoke waits for an in-flight action, and any later action
-- observes it.
create function admin_private.hold_admin(actor uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from admin_private.role_grants g
    where g.user_id = actor and g.role = 'admin' for share;
  if not found then
    raise exception 'admin_forbidden';
  end if;
end
$$;
--> statement-breakpoint
-- The admin check of the read-only functions. A read keeps nothing valid
-- through commit, so it takes no row lock and never waits behind a revoke.
create function admin_private.check_admin(actor uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from admin_private.role_grants g
      where g.user_id = actor and g.role = 'admin') then
    raise exception 'admin_forbidden';
  end if;
end
$$;
--> statement-breakpoint
-- The audit_events reason check, for a reason that must be present.
create function admin_private.valid_reason(reason text) returns boolean
language sql immutable security definer set search_path = '' as $$
  select reason is not null
    and char_length(reason) between 3 and 500
    and reason is nfc normalized
    and reason !~ '^[ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]|[ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$'
    and reason ~ '[^ \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]'
    and reason !~ '[\x01-\x1f\x7f-\x9f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890-\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2028\u2029\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]'
$$;
--> statement-breakpoint
-- Grants or revokes one role in the table that holds it, under a lock per
-- target and role, so concurrent changes of one pair serialize. True when a
-- row was inserted or deleted.
create function admin_private.apply_role(target uuid, target_role text, enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  touched integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'admin_private.set_role:' || target::text || ':' || target_role, 0));
  if target_role in ('editor', 'publisher') then
    if enabled then
      insert into content_admin.grants (user_id, role)
        values (target, target_role) on conflict do nothing;
    else
      delete from content_admin.grants g
        where g.user_id = target and g.role = target_role;
    end if;
  elsif target_role = 'reviewer' then
    if enabled then
      insert into manual_review_private.reviewers (user_id)
        values (target) on conflict do nothing;
    else
      delete from manual_review_private.reviewers r where r.user_id = target;
    end if;
  elsif target_role in ('admin', 'moderator') then
    if enabled then
      insert into admin_private.role_grants (user_id, role)
        values (target, target_role) on conflict do nothing;
    else
      delete from admin_private.role_grants g
        where g.user_id = target and g.role = target_role;
    end if;
  else
    raise exception 'admin_invalid';
  end if;
  get diagnostics touched = row_count;
  return touched > 0;
end
$$;
--> statement-breakpoint
-- The caller's own five roles. Any signed-in user may ask about themselves;
-- the API passes the verified token subject.
create function admin_private.my_roles(actor uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if actor is null then
    raise exception 'admin_invalid';
  end if;
  return admin_private.roles_of(actor);
end
$$;
--> statement-breakpoint
-- Every holder of every role, admins included (read-only in the UI).
-- editor and publisher store no grant date.
create function admin_private.role_holders(actor uuid)
returns table (user_id uuid, role text, granted_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform admin_private.check_admin(actor);
  return query
    select h.user_id, h.role, h.granted_at from (
      select g.user_id, g.role, g.granted_at from admin_private.role_grants g
      union all
      select c.user_id, c.role, null::timestamptz from content_admin.grants c
      union all
      select r.user_id, 'reviewer'::text, r.granted_at
        from manual_review_private.reviewers r
    ) h
    order by h.role collate "C", h.user_id;
end
$$;
--> statement-breakpoint
-- An admin grants or revokes editor, publisher, reviewer or moderator for
-- another user, with a reason. 'unchanged' writes no audit row.
create function admin_private.set_role(
  actor uuid, target uuid, role text, enabled boolean, reason text)
returns table (outcome text, occurred_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  at timestamptz;
begin
  if actor is null or target is null or role is null or enabled is null
    or reason is null then
    raise exception 'admin_invalid';
  end if;
  perform admin_private.hold_admin(actor);
  if role = 'admin' then
    raise exception 'admin_role_not_grantable';
  end if;
  if role not in ('editor', 'publisher', 'reviewer', 'moderator')
    or not admin_private.valid_reason(reason) then
    raise exception 'admin_invalid';
  end if;
  if actor = target then
    raise exception 'admin_self_change';
  end if;
  if not exists (select 1 from auth.users u where u.id = target) then
    raise exception 'admin_target_not_found';
  end if;
  if not admin_private.apply_role(target, role, enabled) then
    return query select 'unchanged'::text, null::timestamptz;
    return;
  end if;
  insert into admin_private.audit_events as e
    (action, actor_id, target_user_id, role, reason)
    values (case when enabled then 'role.grant' else 'role.revoke' end,
      actor, target, role, reason)
    returning e.occurred_at into at;
  return query select 'changed'::text, at;
end
$$;
--> statement-breakpoint
-- Owner only (the database owner connection): grants or revokes any of the
-- five roles, so it is also the bootstrap for the first admin. The reason is
-- optional. False when nothing changed, with no audit row.
create function admin_private.operator_set_role(
  target uuid, role text, enabled boolean, reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> current_user or target is null or role is null
    or enabled is null
    or role not in ('admin', 'editor', 'publisher', 'reviewer', 'moderator')
    or (reason is not null and not admin_private.valid_reason(reason)) then
    raise exception 'admin_invalid';
  end if;
  if enabled and not exists (select 1 from auth.users u where u.id = target) then
    raise exception 'admin_target_not_found';
  end if;
  if not admin_private.apply_role(target, role, enabled) then
    return false;
  end if;
  insert into admin_private.audit_events
    (action, operator_name, target_user_id, role, reason)
    values (case when enabled then 'role.grant' else 'role.revoke' end,
      session_user, target, role, reason);
  return true;
end
$$;
--> statement-breakpoint
-- The audit trail for admins, newest first: admin_private.audit_events
-- (src 3), content_admin.audit (src 2) and the reviewer log (src 1), ordered
-- by (occurred_at, src, id) descending and paged by a cursor on that key.
-- The operator's login name is reduced to by_operator.
create function admin_private.audit_feed(
  actor uuid, before_at timestamptz, before_src integer, before_id bigint,
  page_size integer)
returns table (src integer, id bigint, occurred_at timestamptz, action text,
  actor_id uuid, by_operator boolean, target_user_id uuid, role text,
  content_version_id uuid, reason text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  wanted integer := greatest(1, least(100, coalesce(page_size, 50)));
begin
  perform admin_private.check_admin(actor);
  if before_at is not null and (before_src is null or before_id is null) then
    raise exception 'admin_invalid';
  end if;
  return query
    select f.src, f.id, f.occurred_at, f.action, f.actor_id, f.by_operator,
      f.target_user_id, f.role, f.content_version_id, f.reason
    from (
      select 3 as src, e.id, e.occurred_at, e.action, e.actor_id,
        e.operator_name is not null as by_operator, e.target_user_id, e.role,
        null::uuid as content_version_id, e.reason
      from admin_private.audit_events e
      union all
      select 2, a.id, a.occurred_at,
        case a.action
          when 'grant' then 'role.grant'
          when 'revoke' then 'role.revoke'
          else 'content.' || a.action
        end,
        a.actor_id, a.operator_name is not null, a.target_user_id,
        a.target_role, a.import_id, null::text
      from content_admin.audit a
      union all
      select 1, r.id, r.at, 'role.' || r.action, null::uuid, true,
        r.target_user_id, 'reviewer'::text, null::uuid, null::text
      from manual_review_private.reviewer_audit r
    ) f
    where before_at is null
      or (f.occurred_at, f.src, f.id) < (before_at, before_src, before_id)
    order by f.occurred_at desc, f.src desc, f.id desc
    limit wanted;
end
$$;
--> statement-breakpoint
revoke all on all functions in schema admin_private
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant usage on schema admin_private to elzero_api;
--> statement-breakpoint
grant execute on function admin_private.my_roles(uuid),
  admin_private.role_holders(uuid),
  admin_private.set_role(uuid, uuid, text, boolean, text),
  admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  to elzero_api;
