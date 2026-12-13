-- Audited admin actions (#37 scope 37c, owner approved 2026-12-12, questions
-- 1-3 on their recommended defaults). An admin reads a learner's XP ledger
-- and reverses one award with a reason (reverse_xp, through the 0021
-- xp_private.reverse), finds a certificate by learner or verification code
-- and revokes it with a reason (revoke_certificate), and reads every rubric
-- version (rubric_versions). Every change writes one admin_private.audit_events
-- row in the same transaction; a repeat answers 'unchanged' and writes none.
-- The admin's reason is stored in the audit row only: the learner-readable
-- reversal row of xp_ledger gets the fixed text 'admin reversal' (question 2).
-- Every admin function decides the admin again (check_admin for reads,
-- hold_admin for writes, both raising admin_forbidden for anyone else). An
-- admin never reverses their own XP or revokes their own certificate. A
-- reversal row and a challenge_verified award are not reversible here: a
-- challenge award is taken back by the challenge reconcile when its evidence
-- is reversed (question 3). The owner revokes a certificate through
-- operator_revoke_certificate (replacing the raw update in the docs) and
-- approves a rubric draft through approve_rubric, which now takes an
-- optional reason, refuses a draft whose criteria do not total exactly 100
-- and writes an audit row (question 1). Changes to existing objects:
-- admin_private.audit_events (0025) gets four nullable columns, nullable
-- target_user_id and role, a widened action check, a role check that allows
-- null and a per-action shape check; manual_review_private.approve_rubric
-- (0017) and admin_private.audit_feed (0026) are dropped and recreated;
-- audit_events gains one partial index, audit_events_rubric_approve, for the
-- approval lookup of rubric_versions. No other 0017, 0021, 0024, 0025 or
-- 0026 table, function, trigger, policy, index or grant changes. Lock order
-- everywhere: the caller's admin grant (FOR SHARE, hold_admin), then the
-- object (the per-original advisory lock of xp_private.reverse, or the
-- certificate row FOR UPDATE). In the API, reverseAsAdmin takes the
-- learner's challenge advisory locks (sorted) before reverse_xp, so its
-- order is challenge locks, admin grant, per-original lock. Only elzero_api
-- executes the five admin functions and audit_feed; operator_revoke_certificate
-- and approve_rubric are executable by no client role.
alter table admin_private.audit_events
  drop constraint audit_events_action_check,
  drop constraint audit_events_role_check,
  alter column target_user_id drop not null,
  alter column role drop not null,
  -- The reversed award. No foreign key: the event outlives the ledger row.
  add column xp_ledger_id uuid null,
  -- The reversal amount, always negative.
  add column xp_delta integer null,
  -- The revoked certificate. No foreign key; never returned by the API.
  add column certificate_id uuid null,
  add column rubric_version integer null,
  add constraint audit_events_action_check check (action in
    ('role.grant', 'role.revoke', 'xp.reverse', 'certificate.revoke', 'rubric.approve')),
  add constraint audit_events_role_check check (role is null
    or role in ('admin', 'editor', 'publisher', 'reviewer', 'moderator')),
  -- Each column is tested with IS NOT NULL first, so a missing value fails
  -- the check instead of making it unknown (which a check accepts).
  add constraint audit_events_shape check (coalesce(case
    when action in ('role.grant', 'role.revoke') then target_user_id is not null
      and role is not null and xp_ledger_id is null and xp_delta is null
      and certificate_id is null and rubric_version is null
    when action = 'xp.reverse' then actor_id is not null and target_user_id is not null
      and xp_ledger_id is not null and xp_delta is not null and xp_delta < 0
      and role is null and certificate_id is null and rubric_version is null
    when action = 'certificate.revoke' then target_user_id is not null
      and certificate_id is not null and reason is not null and role is null
      and xp_ledger_id is null and xp_delta is null and rubric_version is null
    when action = 'rubric.approve' then rubric_version is not null
      and rubric_version > 0 and target_user_id is null and role is null
      and xp_ledger_id is null and xp_delta is null and certificate_id is null
  end, false));
--> statement-breakpoint
-- rubric_versions reads the newest rubric.approve row of each version. Without
-- this index a version with no approval row (v1, forever) walks the whole
-- audit table; with it the lookup is one index probe.
create index audit_events_rubric_approve on admin_private.audit_events
  (rubric_version, occurred_at desc, id desc) where action = 'rubric.approve';
--> statement-breakpoint
-- A learner's XP for an admin: the balance over every row and at most
-- max_rows (1 to 100, default 100) rows newest first, with "more" when rows
-- were left out. reversedAt is the time of the row that reversed an award.
-- reversible says whether reverse_xp would accept the row for this admin.
-- Never the reversal reason or reviewer. An admin may read their own ledger.
create function admin_private.xp_ledger_of(actor uuid, learner uuid, max_rows integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  wanted integer := greatest(1, least(100, coalesce(max_rows, 100)));
  total bigint;
  listed jsonb;
  more boolean;
begin
  if actor is null or learner is null then
    raise exception 'admin_invalid';
  end if;
  perform admin_private.check_admin(actor);
  if not exists (select 1 from auth.users u where u.id = learner) then
    raise exception 'admin_target_not_found';
  end if;
  select coalesce(pg_catalog.sum(l.xp), 0) into total
    from public.xp_ledger l where l.user_id = learner;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', x.id, 'entryKind', x.entry_kind, 'eventKind', x.event_kind,
        'sourceId', x.source_id, 'awardVersion', x.award_version, 'xp', x.xp,
        'createdAt', x.created_at, 'reversesId', x.reverses_id,
        'reversedAt', x.reversed_at,
        'reversible', x.entry_kind = 'award'
          and x.event_kind <> 'challenge_verified'
          and x.reversed_at is null and learner <> actor)
        order by x.n) filter (where x.n <= wanted), '[]'::jsonb),
      pg_catalog.count(*) > wanted
    into listed, more
    from (
      select l.id, l.entry_kind, l.event_kind, l.source_id, l.award_version,
        l.xp, l.created_at, l.reverses_id, r.created_at as reversed_at,
        pg_catalog.row_number() over (order by l.created_at desc, l.id desc) as n
        from public.xp_ledger l
        left join public.xp_ledger r on r.reverses_id = l.id
       where l.user_id = learner
       order by l.created_at desc, l.id desc
       limit wanted + 1
    ) x;
  return pg_catalog.jsonb_build_object('balance', total, 'rows', listed,
    'more', more);
end
$$;
--> statement-breakpoint
-- An admin reverses one award of another learner with a reason. The
-- per-original lock is the key xp_private.reverse takes (re-entrant), so
-- the row read here cannot be reversed by anyone else before the call. The
-- ledger row gets the fixed reason 'admin reversal' and the admin as
-- reviewer; the admin's reason goes to the audit row only.
create function admin_private.reverse_xp(
  actor uuid, learner uuid, ledger_id uuid, reason text)
returns table (outcome text, occurred_at timestamptz, xp_delta integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  original public.xp_ledger%rowtype;
  result text;
  at timestamptz;
begin
  if actor is null or learner is null or ledger_id is null or reason is null then
    raise exception 'admin_invalid';
  end if;
  perform admin_private.hold_admin(actor);
  if not admin_private.valid_reason(reason) then
    raise exception 'admin_invalid';
  end if;
  if actor = learner then
    raise exception 'admin_self_change';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'xp_private.reverse:' || ledger_id::text, 0));
  select * into original from public.xp_ledger l
    where l.id = ledger_id and l.user_id = learner;
  if not found then
    raise exception 'admin_not_found';
  end if;
  if original.entry_kind <> 'award' or original.event_kind = 'challenge_verified' then
    raise exception 'admin_not_reversible';
  end if;
  result := xp_private.reverse(learner, ledger_id, 'admin reversal', actor);
  if result = 'already_reversed' then
    return query select 'unchanged'::text, null::timestamptz, null::integer;
    return;
  end if;
  if result <> 'reversed' then
    raise exception 'admin_not_found';
  end if;
  insert into admin_private.audit_events as e
    (action, actor_id, target_user_id, xp_ledger_id, xp_delta, reason)
    values ('xp.reverse', actor, learner, ledger_id, -original.xp, reason)
    returning e.occurred_at into at;
  return query select 'reversed'::text, at, -original.xp;
end
$$;
--> statement-breakpoint
-- A certificate for an admin, by exactly one of learner or canonical
-- verification code, or SQL null when there is none. Never the row id.
create function admin_private.certificate_of(actor uuid, learner uuid, code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  found_row public.certificates%rowtype;
begin
  perform admin_private.check_admin(actor);
  if (learner is null) = (code is null)
    or (code is not null and code !~ '^[0-9a-hjkmnp-tv-z]{32}$') then
    raise exception 'admin_invalid';
  end if;
  if learner is not null then
    select * into found_row from public.certificates c where c.user_id = learner;
  else
    select * into found_row from public.certificates c where c.verification_code = code;
  end if;
  if not found then
    return null;
  end if;
  return pg_catalog.jsonb_build_object('userId', found_row.user_id,
    'verificationCode', found_row.verification_code,
    'printedName', found_row.printed_name, 'status', found_row.status,
    'issuedAt', found_row.issued_at, 'revokedAt', found_row.revoked_at,
    'contentVersionId', found_row.content_version_id);
end
$$;
--> statement-breakpoint
-- An admin revokes another learner's certificate with a reason. Final:
-- certificates_guard (0024) allows only active -> revoked, and the learner
-- can never be issued another one. The row lock serializes two admins.
create function admin_private.revoke_certificate(
  actor uuid, learner uuid, reason text)
returns table (outcome text, occurred_at timestamptz, revoked_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  saved public.certificates%rowtype;
  at timestamptz;
  revoked timestamptz;
begin
  if actor is null or learner is null or reason is null then
    raise exception 'admin_invalid';
  end if;
  perform admin_private.hold_admin(actor);
  if not admin_private.valid_reason(reason) then
    raise exception 'admin_invalid';
  end if;
  if actor = learner then
    raise exception 'admin_self_change';
  end if;
  select * into saved from public.certificates c where c.user_id = learner for update;
  if not found then
    raise exception 'admin_not_found';
  end if;
  if saved.status = 'revoked' then
    return query select 'unchanged'::text, null::timestamptz, saved.revoked_at;
    return;
  end if;
  update public.certificates c set status = 'revoked', revoked_at = pg_catalog.now()
    where c.id = saved.id
    returning c.revoked_at into revoked;
  insert into admin_private.audit_events as e
    (action, actor_id, target_user_id, certificate_id, reason)
    values ('certificate.revoke', actor, learner, saved.id, reason)
    returning e.occurred_at into at;
  return query select 'revoked'::text, at, revoked;
end
$$;
--> statement-breakpoint
-- Owner only (the database owner connection): revokes a certificate by its
-- canonical code, with a required reason and an audit row naming the
-- operator. False when it was already revoked (no audit row).
create function admin_private.operator_revoke_certificate(code text, reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  saved public.certificates%rowtype;
begin
  if session_user <> current_user or code is null
    or code !~ '^[0-9a-hjkmnp-tv-z]{32}$'
    or not admin_private.valid_reason(reason) then
    raise exception 'admin_invalid';
  end if;
  select * into saved from public.certificates c
    where c.verification_code = code for update;
  if not found then
    raise exception 'admin_not_found';
  end if;
  if saved.status = 'revoked' then
    return false;
  end if;
  update public.certificates c set status = 'revoked', revoked_at = pg_catalog.now()
    where c.id = saved.id;
  insert into admin_private.audit_events
    (action, operator_name, target_user_id, certificate_id, reason)
    values ('certificate.revoke', session_user, saved.user_id, saved.id, reason);
  return true;
end
$$;
--> statement-breakpoint
drop function manual_review_private.approve_rubric(integer);
--> statement-breakpoint
-- Owner only, as in 0017: approves a draft rubric version whose criteria
-- total exactly 100, with an optional reason and a rubric.approve audit row
-- naming the operator. Reviews already claimed keep their pinned version;
-- new claims pin the newest approved version (claim_review, unchanged).
create function manual_review_private.approve_rubric(
  target_version integer, reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  draft public.review_rubric_versions%rowtype;
  criteria integer;
  total bigint;
begin
  if session_user <> current_user or target_version is null then
    raise exception 'review_invalid: invalid rubric operation';
  end if;
  if reason is not null and not admin_private.valid_reason(reason) then
    raise exception 'review_invalid: invalid rubric approval reason';
  end if;
  select * into draft from public.review_rubric_versions v
    where v.version = target_version and v.status = 'draft' for update;
  if not found then
    raise exception 'review_not_found: draft rubric version';
  end if;
  select pg_catalog.count(*), coalesce(pg_catalog.sum(c.max_points), 0)
    into criteria, total
    from public.review_rubric_criteria c where c.rubric_version_id = draft.id;
  if criteria = 0 or total <> 100 then
    raise exception 'review_invalid: rubric total must be 100';
  end if;
  update public.review_rubric_versions v set status = 'approved'
    where v.id = draft.id;
  insert into admin_private.audit_events
    (action, operator_name, rubric_version, reason)
    values ('rubric.approve', session_user, target_version, reason);
  return true;
end
$$;
--> statement-breakpoint
-- Every rubric version for an admin, newest first, with its criteria by
-- position, their total and the newest rubric.approve audit row (null for
-- v1, approved by 0017 without a record). The operator's login name is
-- reduced to by = 'operator'.
create function admin_private.rubric_versions(actor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform admin_private.check_admin(actor);
  return (
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'version', v.version, 'status', v.status, 'createdAt', v.created_at,
        'total', (select coalesce(pg_catalog.sum(c.max_points), 0)
          from public.review_rubric_criteria c where c.rubric_version_id = v.id),
        'criteria', (select coalesce(pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object('key', c.key, 'maxPoints', c.max_points,
              'position', c.position) order by c.position), '[]'::jsonb)
          from public.review_rubric_criteria c where c.rubric_version_id = v.id),
        'approval', (select pg_catalog.jsonb_build_object(
            'occurredAt', e.occurred_at,
            'by', case when e.operator_name is not null then 'operator' else 'admin' end,
            'reason', e.reason)
          from admin_private.audit_events e
          where e.action = 'rubric.approve' and e.rubric_version = v.version
          order by e.occurred_at desc, e.id desc limit 1))
        order by v.version desc), '[]'::jsonb)
    from public.review_rubric_versions v);
end
$$;
--> statement-breakpoint
drop function admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer);
--> statement-breakpoint
-- The 0026 audit trail with three more columns from admin_private.audit_events
-- (src 3): xp_ledger_id, xp_delta and rubric_version, null for the other
-- sources. certificate_id is never returned: a certificate is named by its
-- learner. Same check, order, cursor and clamp as 0026; the operator's login
-- name is still reduced to by_operator.
create function admin_private.audit_feed(
  actor uuid, before_at timestamptz, before_src integer, before_id bigint,
  page_size integer)
returns table (src integer, id bigint, occurred_at timestamptz, action text,
  actor_id uuid, by_operator boolean, target_user_id uuid, role text,
  content_version_id uuid, reason text, review_id uuid, xp_ledger_id uuid,
  xp_delta integer, rubric_version integer)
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
      f.target_user_id, f.role, f.content_version_id, f.reason, f.review_id,
      f.xp_ledger_id, f.xp_delta, f.rubric_version
    from (
      select 4 as src, m.id, m.at as occurred_at, 'review.' || m.action as action,
        case when m.action in ('claimed', 'scored', 'finalized', 'appeal_assigned')
            and not exists (select 1 from public.manual_reviews r
              where r.id = m.review_id and r.user_id = m.actor)
          then m.actor end as actor_id,
        false as by_operator, null::uuid as target_user_id,
        null::text as role, null::uuid as content_version_id, null::text as reason,
        m.review_id, null::uuid as xp_ledger_id, null::integer as xp_delta,
        null::integer as rubric_version
      from public.manual_review_audit m
      union all
      select 3, e.id, e.occurred_at, e.action, e.actor_id,
        e.operator_name is not null, e.target_user_id, e.role,
        null::uuid, e.reason, null::uuid, e.xp_ledger_id, e.xp_delta,
        e.rubric_version
      from admin_private.audit_events e
      union all
      select 2, a.id, a.occurred_at,
        case a.action
          when 'grant' then 'role.grant'
          when 'revoke' then 'role.revoke'
          else 'content.' || a.action
        end,
        a.actor_id, a.operator_name is not null, a.target_user_id,
        a.target_role, a.import_id, null::text, null::uuid, null::uuid,
        null::integer, null::integer
      from content_admin.audit a
      union all
      select 1, r.id, r.at, 'role.' || r.action, null::uuid, true,
        r.target_user_id, 'reviewer'::text, null::uuid, null::text, null::uuid,
        null::uuid, null::integer, null::integer
      from manual_review_private.reviewer_audit r
    ) f
    where before_at is null
      or (f.occurred_at, f.src, f.id) < (before_at, before_src, before_id)
    order by f.occurred_at desc, f.src desc, f.id desc
    limit wanted;
end
$$;
--> statement-breakpoint
revoke all on function admin_private.xp_ledger_of(uuid, uuid, integer),
  admin_private.reverse_xp(uuid, uuid, uuid, text),
  admin_private.certificate_of(uuid, uuid, text),
  admin_private.revoke_certificate(uuid, uuid, text),
  admin_private.operator_revoke_certificate(text, text),
  manual_review_private.approve_rubric(integer, text),
  admin_private.rubric_versions(uuid),
  admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  from public, anon, authenticated, service_role, elzero_api;
--> statement-breakpoint
grant execute on function admin_private.xp_ledger_of(uuid, uuid, integer),
  admin_private.reverse_xp(uuid, uuid, uuid, text),
  admin_private.certificate_of(uuid, uuid, text),
  admin_private.revoke_certificate(uuid, uuid, text),
  admin_private.rubric_versions(uuid),
  admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  to elzero_api;
