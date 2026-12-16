import { eq, sql } from 'drizzle-orm';
import { shareCodePattern, verificationCodePattern } from '@elzero/shared';
import { withUserContext, type Database } from './index.js';
import { certificatePublicLinks, certificates } from './schema.js';

// Unofficial Full Track certificate (#36, 36a). Reads of the learner's own
// row go through RLS; issuance and public verification go through
// certificates_private (migration 0024), which only the API role executes.
// The optional share link (#128, 36c) is read with the learner's own row and
// written and viewed through certificates_private.set_share / view_shared
// (migration 0033). Nothing here returns a user id or a certificate id.
// 'unavailable' is a refused privilege (SQLSTATE 42501), such as the owner
// revoking execute on set_share / view_shared to stop sharing (#128).
// 'share_changed' is turning off a link other than the one the page showed.
// 'timeout' (#176) is set_share cancelled at SHARE_DB_TIMEOUT_MS (SQLSTATE
// 57014 query_canceled or 55P03 lock_not_available): it rolled back, so
// nothing was written.
export type CertificateFailure =
  | 'invalid'
  | 'not_eligible'
  | 'code_conflict'
  | 'not_found'
  | 'revoked'
  | 'share_changed'
  | 'unavailable'
  | 'timeout';

// #176: the longest set_share may run or wait on a lock. It is below the
// web's timeout for an API answer (3000 ms), so a share change either lands
// or is cancelled before the web gives up and reports the result as unknown.
const SHARE_DB_TIMEOUT_MS = 2000;

export class CertificateError extends Error {
  constructor(readonly code: CertificateFailure) {
    super(code);
  }
}

export type CertificateRecord = {
  verificationCode: string;
  printedName: string;
  status: 'active' | 'revoked';
  issuedAt: Date;
  revokedAt: Date | null;
};
export type CertificateShareRecord = { shareCode: string; sharedAt: Date };
export type CertificateRecordWithShare = CertificateRecord & {
  share: CertificateShareRecord | null;
};
export type CertificateIssueResult = CertificateRecord & { created: boolean };
export type CertificateVerification =
  | { status: 'active'; printedName: string; issuedAt: Date }
  | { status: 'revoked'; revokedAt: Date };

export type CertificateStore = {
  // The certificate and its share link (GET /v1/certificates/me).
  get(userId: string): Promise<CertificateRecordWithShare | null>;
  // The certificate alone, never certificate_public_links, so issuing works
  // before migration 0033 is applied.
  find(userId: string): Promise<CertificateRecord | null>;
  issue(
    userId: string,
    code: string,
    name: string,
  ): Promise<CertificateIssueResult>;
  verify(code: string): Promise<CertificateVerification | null>;
  // code: the new share code when enabling, the shown (expected current)
  // share code when disabling. Both must be canonical.
  setShare(
    userId: string,
    enabled: boolean,
    code: string | null,
  ): Promise<CertificateShareRecord | null>;
  viewShared(code: string): Promise<CertificateVerification | null>;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const failures: CertificateFailure[] = [
  'invalid',
  'not_eligible',
  'code_conflict',
  'not_found',
  'revoked',
  'share_changed',
];

// Maps the fixed messages raised by certificates_private, a refused
// privilege to 'unavailable' and a cancelled statement (#176) to 'timeout',
// and drops everything else, so no database detail (or user id) leaks.
function failureOf(error: unknown): CertificateFailure | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const match = failures.find((code) => e.message === `certificates_${code}`);
    if (match) return match;
    const sqlstate = (e as { code?: unknown }).code;
    if (sqlstate === '42501') return 'unavailable';
    if (sqlstate === '57014' || sqlstate === '55P03') return 'timeout';
  }
  return null;
}

function checkId(userId: string) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

const date = (value: unknown) =>
  value instanceof Date ? value : new Date(String(value));
const status = (value: unknown): 'active' | 'revoked' => {
  if (value === 'active' || value === 'revoked') return value;
  throw new Error('Invalid certificate record.');
};

const certificateColumns = {
  verificationCode: certificates.verificationCode,
  printedName: certificates.printedName,
  status: certificates.status,
  issuedAt: certificates.issuedAt,
  revokedAt: certificates.revokedAt,
};
function record(row: {
  verificationCode: string;
  printedName: string;
  status: unknown;
  issuedAt: unknown;
  revokedAt: unknown;
}): CertificateRecord {
  return {
    verificationCode: row.verificationCode,
    printedName: row.printedName,
    status: status(row.status),
    issuedAt: date(row.issuedAt),
    revokedAt: row.revokedAt === null ? null : date(row.revokedAt),
  };
}

export function createCertificateStore(db: Database): CertificateStore {
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const code = failureOf(error);
      if (code) throw new CertificateError(code);
      throw new Error('Certificate call failed.');
    }
  };
  return {
    async get(userId) {
      checkId(userId);
      // The certificate and its link are read in one transaction, both
      // through RLS (the learner's own rows only).
      const found = await withUserContext(db, userId, async (tx) => {
        const [row] = await tx
          .select(certificateColumns)
          .from(certificates)
          .where(eq(certificates.userId, userId));
        if (!row) return null;
        const [link] = await tx
          .select({
            shareCode: certificatePublicLinks.shareCode,
            createdAt: certificatePublicLinks.createdAt,
          })
          .from(certificatePublicLinks)
          .where(eq(certificatePublicLinks.userId, userId));
        return { row, link };
      });
      if (!found) return null;
      const { row, link } = found;
      return {
        ...record(row),
        share: link
          ? { shareCode: link.shareCode, sharedAt: date(link.createdAt) }
          : null,
      };
    },
    async find(userId) {
      checkId(userId);
      // The learner's own certificate through RLS, with no share link read.
      const [row] = await withUserContext(db, userId, (tx) =>
        tx
          .select(certificateColumns)
          .from(certificates)
          .where(eq(certificates.userId, userId)),
      );
      return row ? record(row) : null;
    },
    async issue(userId, code, name) {
      checkId(userId);
      if (typeof code !== 'string' || !verificationCodePattern.test(code))
        throw new CertificateError('invalid');
      if (typeof name !== 'string') throw new CertificateError('invalid');
      const [row] = await guard(() =>
        db
          .select({
            verificationCode: sql<string>`verification_code`,
            printedName: sql<string>`printed_name`,
            status: sql<string>`status`,
            issuedAt: sql<string | Date>`issued_at`,
            revokedAt: sql<string | Date | null>`revoked_at`,
            created: sql<boolean>`created`,
          })
          .from(
            sql`certificates_private.issue(${userId}::uuid, ${code}::text, ${name}::text)`,
          ),
      );
      if (!row) throw new Error('Certificate call failed.');
      return {
        verificationCode: row.verificationCode,
        printedName: row.printedName,
        status: status(row.status),
        issuedAt: date(row.issuedAt),
        revokedAt: row.revokedAt === null ? null : date(row.revokedAt),
        created: row.created === true,
      };
    },
    async verify(code) {
      // A code that is not canonical cannot exist: no SQL for it.
      if (typeof code !== 'string' || !verificationCodePattern.test(code))
        return null;
      return verification(
        await guard(() =>
          db
            .select(verificationColumns)
            .from(sql`certificates_private.verify(${code}::text)`),
        ),
      );
    },
    async setShare(userId, enabled, code) {
      checkId(userId);
      if (typeof enabled !== 'boolean') throw new CertificateError('invalid');
      // The new code when enabling, the shown link when disabling.
      if (typeof code !== 'string' || !shareCodePattern.test(code))
        throw new CertificateError('invalid');
      // #176: in its own transaction with local timeouts below the web's,
      // so a call stuck on the certificate row lock is cancelled and rolled
      // back instead of landing after the web gave up. `set local` ends with
      // the transaction: nothing stays on the pooled connection.
      const rows = await guard(() =>
        db.transaction(async (tx) => {
          await tx.execute(
            sql.raw(`set local statement_timeout = ${SHARE_DB_TIMEOUT_MS}`),
          );
          await tx.execute(
            sql.raw(`set local lock_timeout = ${SHARE_DB_TIMEOUT_MS}`),
          );
          return tx
            .select({
              shareCode: sql<string>`share_code`,
              sharedAt: sql<string | Date>`shared_at`,
            })
            .from(
              sql`certificates_private.set_share(${userId}::uuid, ${enabled}::boolean, ${code}::text)`,
            );
        }),
      );
      if (!enabled) return null;
      const [row] = rows;
      if (!row || !shareCodePattern.test(row.shareCode))
        throw new Error('Certificate call failed.');
      return { shareCode: row.shareCode, sharedAt: date(row.sharedAt) };
    },
    async viewShared(code) {
      // A code that is not canonical cannot exist: no SQL for it.
      if (typeof code !== 'string' || !shareCodePattern.test(code)) return null;
      return verification(
        await guard(() =>
          db
            .select(verificationColumns)
            .from(sql`certificates_private.view_shared(${code}::text)`),
        ),
      );
    },
  };
}

const verificationColumns = {
  status: sql<string>`status`,
  printedName: sql<string | null>`printed_name`,
  issuedAt: sql<string | Date | null>`issued_at`,
  revokedAt: sql<string | Date | null>`revoked_at`,
};

// The public shapes of verify and view_shared: a revoked certificate shows
// only its status and revocation date.
function verification(
  rows: {
    status: string;
    printedName: string | null;
    issuedAt: string | Date | null;
    revokedAt: string | Date | null;
  }[],
): CertificateVerification | null {
  const [row] = rows;
  if (!row) return null;
  if (row.status === 'active' && row.printedName && row.issuedAt)
    return {
      status: 'active',
      printedName: row.printedName,
      issuedAt: date(row.issuedAt),
    };
  if (row.status === 'revoked' && row.revokedAt)
    return { status: 'revoked', revokedAt: date(row.revokedAt) };
  throw new Error('Invalid certificate record.');
}
