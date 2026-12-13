import { sql } from 'drizzle-orm';
import type { Database, UserTransaction } from './index.js';
import { evaluateStageAccess } from './stage-access.js';

type Titles = { titleAr: string | null; titleEn: string | null };
export type AssignmentSubmission = {
  id: string;
  assignmentKey: string;
  status: 'submitted';
  evidenceSource: 'github_url';
  verificationStatus: 'unverified';
  githubUrl: string;
  submittedAt: Date;
};
export type AssignmentRead = {
  assignment: Titles & {
    key: string;
    source: {
      url: string;
      sourceName: string;
      retrievedOn: string;
      attributionNote: string | null;
    } | null;
  };
  course: Titles & { key: string };
  group:
    | (Titles & {
        key: string;
        position: number;
        firstLesson: number;
        lastLesson: number;
      })
    | null;
  latestSubmission: AssignmentSubmission | null;
};
export type AssignmentReadResult =
  | { outcome: 'ok'; assignment: AssignmentRead }
  | { outcome: 'not_found' | 'locked' };
export type SubmissionResult =
  | { outcome: 'ok'; submission: AssignmentSubmission }
  | { outcome: 'not_found' | 'locked' | 'unknown' | 'key_conflict' };
export type SubmissionReadResult =
  | { outcome: 'ok'; submission: AssignmentSubmission }
  | { outcome: 'not_found' };

type StoredSubmission = Omit<AssignmentSubmission, 'submittedAt'> & {
  submittedAt: string;
};
type Resolved = Omit<AssignmentRead, 'latestSubmission'> & {
  versionId: string;
  stageId: string;
  latestSubmission: StoredSubmission | null;
};
type Recorded =
  | { outcome: 'not_found' | 'key_conflict' }
  | { outcome: 'ok'; submission: StoredSubmission };

// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const key = /^[A-Za-z0-9_-]{8,128}$/;

// Same rules as normalizeGithubRepositoryUrl in @elzero/shared, repeated so
// the store never records a link the API boundary would refuse.
const owner = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const repository = /^[A-Za-z0-9._-]{1,100}$/;
const segment = /^[A-Za-z0-9._~!$&()*+,;=:@%-]+$/;
const dotSegment = /^(?:\.|%2e){1,2}$/i;
function normalizeGithubUrl(value: string): string | null {
  if (value.length > 500 || !/^https:\/\/github\.com\//i.test(value))
    return null;
  if (/[\s\\\p{Cc}]/u.test(value) || /[?#]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.hostname !== 'github.com' || url.username || url.password)
    return null;
  if (url.port || url.search || url.hash) return null;
  let path = value.slice('https://github.com'.length);
  if (path.endsWith('/')) path = path.slice(0, -1);
  const [name, repo, ...rest] = path.slice(1).split('/');
  if (
    name === undefined ||
    repo === undefined ||
    !owner.test(name) ||
    !repository.test(repo) ||
    repo === '.' ||
    repo === '..' ||
    rest.some((part) => !segment.test(part) || dotSegment.test(part))
  )
    return null;
  return `https://github.com${path}`;
}

function isAssignmentKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 100 &&
    itemKeyFormat.test(value)
  );
}

function submission(stored: StoredSubmission): AssignmentSubmission {
  if (
    stored.status !== 'submitted' ||
    stored.evidenceSource !== 'github_url' ||
    stored.verificationStatus !== 'unverified'
  )
    throw new Error('Unexpected assignment submission record.');
  return { ...stored, submittedAt: new Date(stored.submittedAt) };
}

// Runs the stage gate as the learner, then returns to the API role.
async function stageAccess(
  tx: UserTransaction,
  userId: string,
  versionId: string,
  stageId: string,
) {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  await tx.execute(sql`set local role authenticated`);
  await tx.execute(
    sql`select set_config('request.jwt.claims', ${claims}, true)`,
  );
  const access = await evaluateStageAccess(tx, userId, versionId, stageId);
  await tx.execute(sql`reset role`);
  return access;
}

function checkUser(userId: string) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

// Thrown inside the transaction so that it rolls back and can be retried.
class VersionChanged extends Error {}

type ResolvedItem = { versionId: string; stageId: string; itemId: string };
async function resolveAssignment(
  tx: UserTransaction,
  assignmentKey: string,
): Promise<ResolvedItem | undefined> {
  const [row] = await tx
    .select({
      versionId: sql<string>`version_id`,
      stageId: sql<string>`stage_id`,
      itemId: sql<string>`item_id`,
    })
    .from(sql`assignment_private.resolve_assignment(${assignmentKey})`);
  return row;
}

// Checks the stage, records the link, then resolves the assignment again.
// When record_submission locks the published version FOR SHARE, that version
// stays published until commit, so a matching second lookup means the row was
// stored against the version whose stage was checked. A release that commits
// while record_submission waits for its lock leaves it no published version to
// lock: it records nothing and returns not_found. The second lookup must
// therefore run before the outcome check, so that this race is retried
// instead of telling the learner the assignment does not exist. Any mismatch
// throws the attempt away.
async function recordChecked(
  tx: UserTransaction,
  userId: string,
  assignmentKey: string,
  githubUrl: string,
  idempotencyKey: string,
): Promise<SubmissionResult> {
  const checked = await resolveAssignment(tx, assignmentKey);
  if (!checked) return { outcome: 'not_found' };
  const access = await stageAccess(
    tx,
    userId,
    checked.versionId,
    checked.stageId,
  );
  if (access !== 'available') return { outcome: access };

  const [row] = await tx
    .select({ result: sql<Recorded>`result` })
    .from(
      sql`assignment_private.record_submission(${userId}::uuid, ${assignmentKey}, ${githubUrl}, ${idempotencyKey}) as result`,
    );
  const recorded = row?.result;
  if (!recorded) throw new Error('Submission was not recorded.');
  const current = await resolveAssignment(tx, assignmentKey);
  if (
    current?.versionId !== checked.versionId ||
    current.itemId !== checked.itemId
  )
    throw new VersionChanged();
  // Only after the second lookup: a not_found here may be the race above.
  if (recorded.outcome !== 'ok') return { outcome: recorded.outcome };
  return { outcome: 'ok', submission: submission(recorded.submission) };
}

export function createAssignmentStore(db: Database) {
  return {
    // The server must supply the verified learner identity. The assignment is
    // read as the API role; the stage gate runs as that learner. Only a
    // locked stage is refused, as for lessons.
    async get(
      userId: string,
      assignmentKey: string,
    ): Promise<AssignmentReadResult> {
      checkUser(userId);
      if (!isAssignmentKey(assignmentKey)) return { outcome: 'not_found' };
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select({ result: sql<Resolved | null>`result` })
          .from(
            sql`assignment_private.get_assignment(${userId}::uuid, ${assignmentKey}) as result`,
          );
        const found = row?.result;
        if (!found) return { outcome: 'not_found' };
        const access = await stageAccess(
          tx,
          userId,
          found.versionId,
          found.stageId,
        );
        if (access === 'locked') return { outcome: 'locked' };
        return {
          outcome: 'ok',
          assignment: {
            assignment: found.assignment,
            course: found.course,
            group: found.group,
            latestSubmission:
              found.latestSubmission && submission(found.latestSubmission),
          },
        };
      });
    },
    // Records a submitted, unverified link only when the stage is available.
    async submit(
      userId: string,
      input: { assignmentKey: string; githubUrl: string },
      idempotencyKey: string,
    ): Promise<SubmissionResult> {
      checkUser(userId);
      if (typeof idempotencyKey !== 'string' || !key.test(idempotencyKey))
        throw new Error('Invalid idempotency key.');
      const githubUrl =
        typeof input.githubUrl === 'string'
          ? normalizeGithubUrl(input.githubUrl)
          : null;
      if (githubUrl === null) throw new Error('Invalid GitHub URL.');
      if (!isAssignmentKey(input.assignmentKey))
        return { outcome: 'not_found' };
      const assignmentKey = input.assignmentKey;
      // A release published between the stage check and the record rolls the
      // attempt back; the retry checks the stage of the new version.
      for (let attempt = 1; ; attempt += 1) {
        try {
          // The second lookup needs a fresh snapshot per statement.
          return await db.transaction(
            (tx) =>
              recordChecked(
                tx,
                userId,
                assignmentKey,
                githubUrl,
                idempotencyKey,
              ),
            { isolationLevel: 'read committed' },
          );
        } catch (error) {
          if (!(error instanceof VersionChanged)) throw error;
          if (attempt === 2)
            throw new Error(
              'The published version changed during the submission.',
            );
        }
      }
    },
    // Returns the submission only to its owner, including for archived versions.
    async getSubmission(
      userId: string,
      submissionId: string,
    ): Promise<SubmissionReadResult> {
      checkUser(userId);
      if (typeof submissionId !== 'string' || !uuid.test(submissionId))
        return { outcome: 'not_found' };
      const [row] = await db
        .select({ result: sql<StoredSubmission | null>`result` })
        .from(
          sql`assignment_private.get_submission(${userId}::uuid, ${submissionId}::uuid) as result`,
        );
      const found = row?.result;
      if (!found) return { outcome: 'not_found' };
      return { outcome: 'ok', submission: submission(found) };
    },
  };
}
export type AssignmentStore = ReturnType<typeof createAssignmentStore>;
