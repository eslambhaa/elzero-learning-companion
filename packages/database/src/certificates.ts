import { eq, sql } from 'drizzle-orm';
import { verificationCodePattern } from '@elzero/shared';
import { withUserContext, type Database } from './index.js';
import { certificates } from './schema.js';

// Unofficial Full Track certificate (#36, 36a). Reads of the learner's own
// row go through RLS; issuance and public verification go through
// certificates_private (migration 0024), which only the API role executes.
// Nothing here returns a user id or a certificate id.
export type CertificateFailure = 'invalid' | 'not_eligible' | 'code_conflict';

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
export type CertificateIssueResult = CertificateRecord & { created: boolean };
export type CertificateVerification =
  | { status: 'active'; printedName: string; issuedAt: Date }
  | { status: 'revoked'; revokedAt: Date };

export type CertificateStore = {
  get(userId: string): Promise<CertificateRecord | null>;
  issue(
    userId: string,
    code: string,
    name: string,
  ): Promise<CertificateIssueResult>;
  verify(code: string): Promise<CertificateVerification | null>;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const failures: CertificateFailure[] = [
  'invalid',
  'not_eligible',
  'code_conflict',
];

// Maps the fixed messages raised by certificates_private and drops
// everything else, so no database detail (or user id) leaks.
function failureOf(error: unknown): CertificateFailure | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const match = failures.find((code) => e.message === `certificates_${code}`);
    if (match) return match;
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
      const [row] = await withUserContext(db, userId, (tx) =>
        tx
          .select({
            verificationCode: certificates.verificationCode,
            printedName: certificates.printedName,
            status: certificates.status,
            issuedAt: certificates.issuedAt,
            revokedAt: certificates.revokedAt,
          })
          .from(certificates)
          .where(eq(certificates.userId, userId)),
      );
      if (!row) return null;
      return {
        verificationCode: row.verificationCode,
        printedName: row.printedName,
        status: status(row.status),
        issuedAt: date(row.issuedAt),
        revokedAt: row.revokedAt === null ? null : date(row.revokedAt),
      };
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
      const [row] = await guard(() =>
        db
          .select({
            status: sql<string>`status`,
            printedName: sql<string | null>`printed_name`,
            issuedAt: sql<string | Date | null>`issued_at`,
            revokedAt: sql<string | Date | null>`revoked_at`,
          })
          .from(sql`certificates_private.verify(${code}::text)`),
      );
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
    },
  };
}
