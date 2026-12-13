import { sql } from 'drizzle-orm';
import { AdminRoleError, checkId, failureOf } from './admin-roles.js';
import type { ChallengeAdminReversal, ChallengeStore } from './challenges.js';
import type { Database } from './index.js';

// The admin actions of #37 (37c): a learner's XP ledger and the reversal of
// one award, a learner's certificate and its revocation, and the rubric
// versions. Every call goes through an admin_private function of migration
// 0027, which decides the admin again and writes the audit row in the same
// transaction. Known refusals come back as AdminRoleError with the 37a codes
// or 'not_found' | 'not_reversible'; anything else is one generic error, so
// no id or SQL reaches a log.

export type AdminXpEventKind =
  | 'assignment_pass'
  | 'project_accepted'
  | 'stage_complete'
  | 'challenge_verified';
export type AdminXpRow = {
  id: string;
  entryKind: 'award' | 'reversal';
  eventKind: AdminXpEventKind;
  sourceId: string;
  awardVersion: number;
  xp: number;
  createdAt: Date;
  reversesId: string | null;
  reversedAt: Date | null;
  reversible: boolean;
};
export type AdminXpLedger = {
  balance: number;
  rows: AdminXpRow[];
  more: boolean;
};
export type AdminCertificate = {
  userId: string;
  verificationCode: string;
  printedName: string;
  status: 'active' | 'revoked';
  issuedAt: Date;
  revokedAt: Date | null;
  contentVersionId: string;
};
export type AdminCertificateRevocation = {
  outcome: 'revoked' | 'unchanged';
  occurredAt: Date | null;
  revokedAt: Date;
};
export type AdminRubricVersion = {
  version: number;
  status: 'draft' | 'approved';
  createdAt: Date;
  total: number;
  criteria: { key: string; maxPoints: number; position: number }[];
  approval: {
    occurredAt: Date;
    by: 'operator' | 'admin';
    reason: string | null;
  } | null;
};

export type AdminActionStore = {
  xpLedger(actor: string, learner: string): Promise<AdminXpLedger>;
  reverseXp(
    actor: string,
    input: { userId: string; ledgerId: string; reason: string },
  ): Promise<ChallengeAdminReversal>;
  certificate(
    actor: string,
    input: { userId: string } | { code: string },
  ): Promise<AdminCertificate | null>;
  revokeCertificate(
    actor: string,
    input: { userId: string; reason: string },
  ): Promise<AdminCertificateRevocation>;
  rubrics(actor: string): Promise<AdminRubricVersion[]>;
};

// The canonical verification code (0011): 32 lowercase Crockford base32
// characters.
const canonicalCode = /^[0-9a-hjkmnp-tv-z]{32}$/;
const ledgerRows = 100;

const date = (value: unknown) =>
  value instanceof Date ? value : new Date(String(value));
const maybeDate = (value: unknown) =>
  value === null || value === undefined ? null : date(value);
// jsonb comes back parsed from postgres-js and as text from some drivers.
const json = (value: unknown): unknown =>
  typeof value === 'string' ? JSON.parse(value) : value;
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid admin record.');
  return value as Record<string, unknown>;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid admin record.');
  return value;
};

function ledgerRow(value: unknown): AdminXpRow {
  const row = record(value);
  return {
    id: String(row.id),
    entryKind: row.entryKind as AdminXpRow['entryKind'],
    eventKind: row.eventKind as AdminXpEventKind,
    sourceId: String(row.sourceId),
    awardVersion: Number(row.awardVersion),
    xp: Number(row.xp),
    createdAt: date(row.createdAt),
    reversesId: row.reversesId == null ? null : String(row.reversesId),
    reversedAt: maybeDate(row.reversedAt),
    reversible: row.reversible === true,
  };
}

function certificateOf(value: unknown): AdminCertificate {
  const row = record(value);
  return {
    userId: String(row.userId),
    verificationCode: String(row.verificationCode),
    printedName: String(row.printedName),
    status: row.status === 'revoked' ? 'revoked' : 'active',
    issuedAt: date(row.issuedAt),
    revokedAt: maybeDate(row.revokedAt),
    contentVersionId: String(row.contentVersionId),
  };
}

function rubricOf(value: unknown): AdminRubricVersion {
  const row = record(value);
  const approval = row.approval == null ? null : record(row.approval);
  return {
    version: Number(row.version),
    status: row.status === 'approved' ? 'approved' : 'draft',
    createdAt: date(row.createdAt),
    total: Number(row.total),
    criteria: list(row.criteria).map((item) => {
      const c = record(item);
      return {
        key: String(c.key),
        maxPoints: Number(c.maxPoints),
        position: Number(c.position),
      };
    }),
    approval: approval && {
      occurredAt: date(approval.occurredAt),
      by: approval.by === 'operator' ? 'operator' : 'admin',
      reason: approval.reason == null ? null : String(approval.reason),
    },
  };
}

export function createAdminActionStore(
  db: Database,
  challenges: ChallengeStore,
): AdminActionStore {
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      if (error instanceof AdminRoleError) throw error;
      const code = failureOf(error);
      if (code) throw new AdminRoleError(code);
      throw new Error('Admin action failed.');
    }
  };
  const ids = (...values: string[]) => {
    for (const value of values) checkId(value);
    return values.map((value) => value.toLowerCase());
  };
  return {
    async xpLedger(actor, learner) {
      const [a, u] = ids(actor, learner);
      const [row] = await guard(() =>
        db
          .select({ view: sql<unknown>`v.view` })
          .from(
            sql`admin_private.xp_ledger_of(${a}::uuid, ${u}::uuid, ${ledgerRows}::integer) as v(view)`,
          ),
      );
      const view = record(json(row?.view));
      return {
        balance: Number(view.balance),
        rows: list(view.rows).map(ledgerRow),
        more: view.more === true,
      };
    },
    async reverseXp(actor, input) {
      const [a, u, id] = ids(actor, input.userId, input.ledgerId);
      if (typeof input.reason !== 'string')
        throw new AdminRoleError('invalid');
      return guard(() => challenges.reverseAsAdmin(a, u, id, input.reason));
    },
    async certificate(actor, input) {
      const [a] = ids(actor);
      let learner: string | null = null;
      let code: string | null = null;
      if ('userId' in input) [learner] = ids(input.userId);
      else if (typeof input.code === 'string' && canonicalCode.test(input.code))
        code = input.code;
      else throw new AdminRoleError('invalid');
      const [row] = await guard(() =>
        db
          .select({ found: sql<unknown>`c.found` })
          .from(
            sql`admin_private.certificate_of(${a}::uuid, ${learner}::uuid, ${code}::text) as c(found)`,
          ),
      );
      const found = json(row?.found ?? null);
      return found === null ? null : certificateOf(found);
    },
    async revokeCertificate(actor, input) {
      const [a, u] = ids(actor, input.userId);
      if (typeof input.reason !== 'string')
        throw new AdminRoleError('invalid');
      const [row] = await guard(() =>
        db.transaction((tx) =>
          tx
            .select({
              outcome: sql<string>`r.outcome`,
              occurredAt: sql<Date | string | null>`r.occurred_at`,
              revokedAt: sql<Date | string>`r.revoked_at`,
            })
            .from(
              sql`admin_private.revoke_certificate(${a}::uuid, ${u}::uuid, ${input.reason}::text) as r`,
            ),
        ),
      );
      if (!row) throw new Error('Admin action failed.');
      return {
        outcome: row.outcome === 'revoked' ? 'revoked' : 'unchanged',
        occurredAt: maybeDate(row.occurredAt),
        revokedAt: date(row.revokedAt),
      };
    },
    async rubrics(actor) {
      const [a] = ids(actor);
      const [row] = await guard(() =>
        db
          .select({ versions: sql<unknown>`r.versions` })
          .from(
            sql`admin_private.rubric_versions(${a}::uuid) as r(versions)`,
          ),
      );
      return list(json(row?.versions ?? [])).map(rubricOf);
    },
  };
}
