import {
  normalizeGithubRepositoryUrl,
  submissionCodeSchema,
  type SubmissionCode,
} from '@elzero/shared';
import { sql } from 'drizzle-orm';
import { readAssignmentResults } from './assignment-results.js';
import type { Database, UserTransaction } from './index.js';
import { evaluateStageAccess } from './stage-access.js';

type Titles = { titleAr: string | null; titleEn: string | null };
export type AssignmentSubmission = {
  id: string;
  assignmentKey: string;
  status: 'submitted';
  // 'code' (0044): written in the in-app editor; it has no link.
  evidenceSource: 'github_url' | 'code';
  verificationStatus: 'unverified';
  githubUrl: string | null;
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
  | { outcome: 'not_found' | 'locked' | 'key_conflict' | 'storage_full' };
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
  | { outcome: 'not_found' | 'key_conflict' | 'storage_full' }
  | { outcome: 'ok'; submission: StoredSubmission };

// Same format as contentKeySchema in @elzero/shared.
const itemKeyFormat = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const key = /^[A-Za-z0-9_-]{8,128}$/;

function isAssignmentKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 100 &&
    itemKeyFormat.test(value)
  );
}

function submission(stored: StoredSubmission): AssignmentSubmission {
  const linked =
    stored.evidenceSource === 'github_url' &&
    typeof stored.githubUrl === 'string';
  const coded = stored.evidenceSource === 'code' && stored.githubUrl === null;
  if (
    stored.status !== 'submitted' ||
    !(linked || coded) ||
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
// The link is refused only when the stage is locked, as lessons (#81b): an
// unknown stage records it too. A new submission opens one human review
// (assignment_submission) in the same transaction, unless the learner already
// has an unclaimed one for the same assignment: then open_review moves that
// review to the new submission (0044), so the queue holds one per learner and
// assignment, on the newest attempt, until a reviewer claims it.
// When record_submission locks the published version FOR SHARE, that version
// stays published until commit, so a matching second lookup means the row was
// stored against the version whose stage was checked. A release that commits
// while record_submission waits for its lock leaves it no published version to
// lock: it records nothing and returns not_found. The second lookup must
// therefore run before the outcome check, so that this race is retried
// instead of telling the learner the assignment does not exist. Any mismatch
// throws the attempt away.
// The write is the link (record_submission) or the code (submit_code, 0044).
type Evidence = { githubUrl: string } | { code: SubmissionCode };
function recordStatement(
  userId: string,
  assignmentKey: string,
  evidence: Evidence,
  idempotencyKey: string,
) {
  if ('githubUrl' in evidence)
    return sql`assignment_private.record_submission(${userId}::uuid, ${assignmentKey}, ${evidence.githubUrl}, ${idempotencyKey}) as result`;
  const { html, css, script } = evidence.code;
  return sql`assignment_private.submit_code(${userId}::uuid, ${assignmentKey}, ${html}, ${css}, ${script}, ${idempotencyKey}) as result`;
}
async function recordChecked(
  tx: UserTransaction,
  userId: string,
  assignmentKey: string,
  evidence: Evidence,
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
  if (access === 'locked') return { outcome: 'locked' };

  const [row] = await tx
    .select({ result: sql<Recorded>`result` })
    .from(recordStatement(userId, assignmentKey, evidence, idempotencyKey));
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
  // One unclaimed human review per learner and assignment, as the API role.
  // A replay opens and moves nothing. A failure here throws and rolls the
  // submission back.
  await tx.execute(
    sql`select manual_review_private.open_review(${recorded.submission.id}::uuid, 'assignment_submission')`,
  );
  return { outcome: 'ok', submission: submission(recorded.submission) };
}

export function createAssignmentStore(db: Database) {
  // Checks the stage and records the link or code. It is refused only when
  // the stage is locked, as lessons (#81b), and awards no XP, streak or
  // stage outcome.
  async function record(
    userId: string,
    assignmentKey: unknown,
    evidence: Evidence,
    idempotencyKey: string,
  ): Promise<SubmissionResult> {
    checkUser(userId);
    if (typeof idempotencyKey !== 'string' || !key.test(idempotencyKey))
      throw new Error('Invalid idempotency key.');
    if (!isAssignmentKey(assignmentKey)) return { outcome: 'not_found' };
    // A release published between the stage check and the record rolls the
    // attempt back; the retry checks the stage of the new version.
    for (let attempt = 1; ; attempt += 1) {
      try {
        // The second lookup needs a fresh snapshot per statement.
        return await db.transaction(
          (tx) =>
            recordChecked(tx, userId, assignmentKey, evidence, idempotencyKey),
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
  }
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
    // Records a submitted, unverified link. It is
    // refused only when the stage is locked, as lessons (#81b), and awards no
    // XP, streak or stage outcome.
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
          ? normalizeGithubRepositoryUrl(input.githubUrl)
          : null;
      if (githubUrl === null) throw new Error('Invalid GitHub URL.');
      return record(userId, input.assignmentKey, { githubUrl }, idempotencyKey);
    },
    // Records the code written in the in-app editor as a submitted,
    // unverified submission (0044), with the same stage rule, review and
    // replay as a link. The code is inert text: stored, never run here.
    async submitCode(
      userId: string,
      input: { assignmentKey: string; code: SubmissionCode },
      idempotencyKey: string,
    ): Promise<SubmissionResult> {
      checkUser(userId);
      if (typeof idempotencyKey !== 'string' || !key.test(idempotencyKey))
        throw new Error('Invalid idempotency key.');
      const code = submissionCodeSchema.safeParse(input.code);
      if (!code.success) throw new Error('Invalid submission code.');
      return record(
        userId,
        input.assignmentKey,
        { code: code.data },
        idempotencyKey,
      );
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
    // The learner's check and review results for their submission (#41
    // 41b): read as the learner, so only their own rows; empty for an
    // unknown or someone else's submission.
    results(userId: string, submissionId: string) {
      return readAssignmentResults(db, userId, submissionId);
    },
  };
}
// results is optional for stores that predate it (#41 41b): the API then
// answers without results, as an older API does. submitCode (0044) is
// optional the same way: without it the API refuses code submissions as
// unavailable.
export type AssignmentStore = Omit<
  ReturnType<typeof createAssignmentStore>,
  'results' | 'submitCode'
> &
  Partial<
    Pick<ReturnType<typeof createAssignmentStore>, 'results' | 'submitCode'>
  >;
