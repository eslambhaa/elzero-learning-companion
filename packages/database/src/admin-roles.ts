import { sql } from 'drizzle-orm';
import { adminAuditCursorSchema } from '@elzero/shared';
import type { Database } from './index.js';

// Admin roles and audit trail (#37, 37a). Every call goes through
// admin_private (migration 0025), which only the API role executes and which
// decides every authorization again. Known failures become an AdminRoleError
// with a fixed code; anything else becomes a generic error, so no database
// detail, user id or reason leaves this module in an error.
export type AdminRole =
  'admin' | 'editor' | 'publisher' | 'reviewer' | 'moderator';
export type AdminRoleFailure =
  | 'invalid'
  | 'forbidden'
  | 'self_change'
  | 'target_not_found'
  | 'not_grantable'
  // 37c: the row or certificate to act on does not exist, or the row is
  // not an award an admin may reverse.
  | 'not_found'
  | 'not_reversible';
export type AdminRoles = Record<AdminRole, boolean>;
export type AdminAuditAction =
  | 'role.grant'
  | 'role.revoke'
  | 'content.import'
  | 'content.review'
  | 'content.publish'
  | 'review.created'
  | 'review.claimed'
  | 'review.scored'
  | 'review.finalized'
  | 'review.appeal_opened'
  | 'review.appeal_assigned'
  | 'xp.reverse'
  | 'certificate.revoke'
  | 'rubric.approve';
export type AdminAuditEvent = {
  id: string;
  occurredAt: string;
  action: AdminAuditAction;
  actor:
    { kind: 'user'; userId: string } | { kind: 'operator' } | { kind: 'none' };
  targetUserId: string | null;
  role: AdminRole | null;
  contentVersionId: string | null;
  reason: string | null;
  reviewId: string | null;
  xpLedgerId: string | null;
  xpDelta: number | null;
  rubricVersion: number | null;
};
export type AdminRoleHolder = {
  userId: string;
  role: AdminRole;
  grantedAt: Date | null;
};
export type AdminRoleChange = {
  target: string;
  role: string;
  enabled: boolean;
  reason: string;
};
export type AdminRoleChangeResult = {
  outcome: 'changed' | 'unchanged';
  occurredAt: Date | null;
};
export type AdminAuditFeed = {
  events: AdminAuditEvent[];
  nextCursor: string | null;
};

export type AdminRoleStore = {
  myRoles(actor: string): Promise<AdminRoles>;
  holders(actor: string): Promise<AdminRoleHolder[]>;
  setRole(
    actor: string,
    change: AdminRoleChange,
  ): Promise<AdminRoleChangeResult>;
  auditFeed(
    actor: string,
    cursor: string | null,
    pageSize: number,
  ): Promise<AdminAuditFeed>;
};

export class AdminRoleError extends Error {
  constructor(readonly code: AdminRoleFailure) {
    super(code);
  }
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const roles: AdminRole[] = [
  'admin',
  'editor',
  'publisher',
  'reviewer',
  'moderator',
];
const actions: AdminAuditAction[] = [
  'role.grant',
  'role.revoke',
  'content.import',
  'content.review',
  'content.publish',
  'review.created',
  'review.claimed',
  'review.scored',
  'review.finalized',
  'review.appeal_opened',
  'review.appeal_assigned',
  'xp.reverse',
  'certificate.revoke',
  'rubric.approve',
];
// The fixed messages raised by admin_private, by store code.
const messages: Record<string, AdminRoleFailure> = {
  admin_invalid: 'invalid',
  admin_forbidden: 'forbidden',
  admin_self_change: 'self_change',
  admin_target_not_found: 'target_not_found',
  admin_role_not_grantable: 'not_grantable',
  admin_not_found: 'not_found',
  admin_not_reversible: 'not_reversible',
};

// Shared with the admin action store (#37, 37c).
export function failureOf(error: unknown): AdminRoleFailure | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if (Object.hasOwn(messages, e.message)) return messages[e.message];
  }
  return null;
}

export function checkId(id: string) {
  if (typeof id !== 'string' || !uuid.test(id))
    throw new Error('Invalid user id.');
}

// The cursor is the (occurred_at, src, id) key of the last event of a page,
// as base64url JSON. The time keeps microseconds so paging never skips
// events of the same millisecond.
function decodeCursor(cursor: string) {
  if (!/^[A-Za-z0-9_-]{1,512}$/.test(cursor))
    throw new AdminRoleError('invalid');
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new AdminRoleError('invalid');
  }
  const parsed = adminAuditCursorSchema.safeParse(value);
  if (!parsed.success) throw new AdminRoleError('invalid');
  return { ...parsed.data, id: String(parsed.data.id) };
}

const encodeCursor = (at: string, src: number, id: string) =>
  Buffer.from(JSON.stringify({ at, src, id })).toString('base64url');

const date = (value: unknown) =>
  value instanceof Date ? value : new Date(String(value));
const role = (value: unknown): AdminRole => {
  if (roles.includes(value as AdminRole)) return value as AdminRole;
  throw new Error('Invalid role record.');
};
const action = (value: unknown): AdminAuditAction => {
  if (actions.includes(value as AdminAuditAction))
    return value as AdminAuditAction;
  throw new Error('Invalid audit record.');
};

export function createAdminRoleStore(db: Database): AdminRoleStore {
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof AdminRoleError) throw error;
      const code = failureOf(error);
      if (code) throw new AdminRoleError(code);
      throw new Error('Admin role call failed.');
    }
  };
  const feedPage = (
    actor: string,
    after: { at: string; src: number; id: string } | null,
    size: number,
  ) =>
    guard(() =>
      db
        .select({
          src: sql<number>`f.src`,
          id: sql<string>`f.id::text`,
          occurredAt: sql<Date | string>`f.occurred_at`,
          cursorAt: sql<string>`to_char(f.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
          action: sql<string>`f.action`,
          actorId: sql<string | null>`f.actor_id`,
          byOperator: sql<boolean>`f.by_operator`,
          targetUserId: sql<string | null>`f.target_user_id`,
          role: sql<string | null>`f.role`,
          contentVersionId: sql<string | null>`f.content_version_id`,
          reason: sql<string | null>`f.reason`,
          reviewId: sql<string | null>`f.review_id`,
          xpLedgerId: sql<string | null>`f.xp_ledger_id`,
          xpDelta: sql<number | null>`f.xp_delta`,
          rubricVersion: sql<number | null>`f.rubric_version`,
        })
        .from(
          sql`admin_private.audit_feed(${actor}::uuid, ${after?.at ?? null}::timestamptz, ${after?.src ?? null}::integer, ${after?.id ?? null}::bigint, ${size}::integer) as f`,
        ),
    );
  return {
    async myRoles(actor) {
      checkId(actor);
      const [row] = await guard(() =>
        db
          .select({ roles: sql<unknown>`r.roles` })
          .from(sql`admin_private.my_roles(${actor}::uuid) as r(roles)`),
      );
      const value = (
        typeof row?.roles === 'string' ? JSON.parse(row.roles) : row?.roles
      ) as Record<string, unknown> | undefined;
      if (!value) throw new Error('Admin role call failed.');
      return Object.fromEntries(
        roles.map((name) => [name, value[name] === true]),
      ) as AdminRoles;
    },

    async holders(actor) {
      checkId(actor);
      const rows = await guard(() =>
        db
          .select({
            userId: sql<string>`h.user_id`,
            role: sql<string>`h.role`,
            grantedAt: sql<Date | string | null>`h.granted_at`,
          })
          .from(sql`admin_private.role_holders(${actor}::uuid) as h`),
      );
      return rows.map((row) => ({
        userId: String(row.userId),
        role: role(row.role),
        grantedAt: row.grantedAt === null ? null : date(row.grantedAt),
      }));
    },

    async setRole(actor, change) {
      checkId(actor);
      checkId(change.target);
      const [row] = await guard(() =>
        db
          .select({
            outcome: sql<string>`c.outcome`,
            occurredAt: sql<Date | string | null>`c.occurred_at`,
          })
          .from(
            sql`admin_private.set_role(${actor}::uuid, ${change.target}::uuid, ${change.role}::text, ${change.enabled}::boolean, ${change.reason}::text) as c`,
          ),
      );
      if (row?.outcome === 'changed' && row.occurredAt !== null)
        return { outcome: 'changed', occurredAt: date(row.occurredAt) };
      if (row?.outcome === 'unchanged')
        return { outcome: 'unchanged', occurredAt: null };
      throw new Error('Admin role call failed.');
    },

    async auditFeed(actor, cursor, pageSize) {
      checkId(actor);
      const after = cursor === null ? null : decodeCursor(cursor);
      const size = Math.max(1, Math.min(100, Math.trunc(pageSize) || 50));
      // One row more than the page shows whether an older page exists, so
      // a last page that is exactly full links to nothing. audit_feed
      // returns at most 100 rows: for a page of 100, one more row is asked
      // for after the last one.
      const limit = Math.min(size + 1, 100);
      const rows = await feedPage(actor, after, limit);
      let more = rows.length > size;
      const page = rows.slice(0, size);
      const last = page.at(-1);
      if (limit === size && last && page.length === size)
        more =
          (
            await feedPage(
              actor,
              { at: last.cursorAt, src: Number(last.src), id: String(last.id) },
              1,
            )
          ).length > 0;
      const events = page.map((row): AdminAuditEvent => {
        const byOperator = row.byOperator === true;
        const src = Number(row.src);
        // Only a review event (src 4) may have no actor: the review was
        // opened by the system, or the acting account was deleted.
        if (!byOperator && !row.actorId && src !== 4)
          throw new Error('Invalid audit record.');
        return {
          id: `${src}-${String(row.id)}`,
          occurredAt: date(row.occurredAt).toISOString(),
          action: action(row.action),
          actor: byOperator
            ? { kind: 'operator' }
            : row.actorId
              ? { kind: 'user', userId: String(row.actorId) }
              : { kind: 'none' },
          targetUserId: row.targetUserId ?? null,
          role: row.role === null ? null : role(row.role),
          contentVersionId: row.contentVersionId ?? null,
          reason: row.reason ?? null,
          reviewId: row.reviewId ?? null,
          xpLedgerId: row.xpLedgerId ?? null,
          xpDelta: row.xpDelta === null ? null : Number(row.xpDelta),
          rubricVersion:
            row.rubricVersion === null ? null : Number(row.rubricVersion),
        };
      });
      return {
        events,
        nextCursor:
          last && more
            ? encodeCursor(last.cursorAt, Number(last.src), String(last.id))
            : null,
      };
    },
  };
}
