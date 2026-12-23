import { sql } from 'drizzle-orm';
import type { Database } from './index.js';

// Project showcase and moderation queue (#124, migration 0039). Every call
// runs one community_private function as the API role. Raised messages
// become ShowcaseError (learner calls) or ModerationError (moderator calls);
// a missing function or table (before 0039 is applied) or a revoked execute
// (the pause) is 'unavailable'. Every other database detail is dropped, so no
// user id, alias or text leaks through an error.
export type ShowcaseFailure =
  | 'community_not_joined'
  | 'community_invalid'
  | 'showcase_not_eligible'
  | 'showcase_removed'
  | 'showcase_hidden'
  | 'showcase_on_hold'
  | 'showcase_entry_not_found'
  | 'unavailable';
export type ModerationFailure =
  | 'moderation_forbidden'
  | 'moderation_invalid'
  | 'moderation_not_found'
  | 'moderation_resolved'
  | 'moderation_self'
  | 'moderation_not_applicable'
  | 'unavailable';

export class ShowcaseError extends Error {
  constructor(readonly code: ShowcaseFailure) {
    super(code);
  }
}
export class ModerationError extends Error {
  constructor(readonly code: ModerationFailure) {
    super(code);
  }
}

const showcaseFailures: ShowcaseFailure[] = [
  'community_not_joined',
  'community_invalid',
  'showcase_not_eligible',
  'showcase_removed',
  'showcase_hidden',
  'showcase_on_hold',
  'showcase_entry_not_found',
];
const moderationFailures: ModerationFailure[] = [
  'moderation_forbidden',
  'moderation_invalid',
  'moderation_not_found',
  'moderation_resolved',
  'moderation_self',
  'moderation_not_applicable',
];
// 42883 undefined function, 42P01 undefined table, 42501 a revoked execute.
const unavailableCodes = new Set(['42883', '42P01', '42501']);

function failureOf<T extends string>(
  error: unknown,
  known: readonly T[],
): T | 'unavailable' | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const match = known.find((code) => e.message === code);
    if (match) return match;
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && unavailableCodes.has(code))
      return 'unavailable';
  }
  return null;
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function checkId(userId: string) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

type Raw = Record<string, unknown>;
const text = (value: unknown) => (value == null ? null : String(value));
const date = (value: unknown) =>
  value instanceof Date ? value : new Date(String(value));
const maybeDate = (value: unknown) => (value == null ? null : date(value));
const rowsOf = (result: unknown): Raw[] =>
  Array.isArray(result)
    ? (result as Raw[])
    : ((result as { rows?: Raw[] }).rows ?? []);

export type ShowcaseListRow = {
  entryId: string;
  alias: string;
  titleAr: string | null;
  titleEn: string | null;
  url: string;
  publishedAt: Date;
  mine: boolean;
};
export type ShowcaseMineRow = {
  submissionId: string;
  titleAr: string | null;
  titleEn: string | null;
  reviewedAt: Date;
  entryId: string | null;
  entryState: 'visible' | 'hidden' | null;
  publishedAt: Date | null;
  removed: boolean;
};
export type ModerationQueueRow = {
  reportId: string;
  createdAt: Date;
  targetKind: 'member' | 'showcase_entry';
  reportReason: string;
  reportDetails: string | null;
  reportedAlias: string;
  currentAlias: string | null;
  entryId: string | null;
  entryTitleAr: string | null;
  entryTitleEn: string | null;
  entryUrl: string | null;
  entryState: 'visible' | 'hidden' | 'gone' | null;
  openReports: number;
  memberSuspended: boolean;
};
export type ModerationHoldRow = {
  kind: 'entry' | 'member';
  entryId: string | null;
  alias: string;
  titleAr: string | null;
  titleEn: string | null;
  since: Date;
};

export function createShowcaseStore(db: Database) {
  const learner = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const code = failureOf(error, showcaseFailures);
      if (code) throw new ShowcaseError(code);
      throw new Error('Showcase call failed.');
    }
  };
  const moderator = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      const code = failureOf(error, moderationFailures);
      if (code) throw new ModerationError(code);
      throw new Error('Moderation call failed.');
    }
  };
  const query = async (statement: ReturnType<typeof sql>) =>
    rowsOf(await db.execute(statement));
  // An id that is not a uuid cannot exist; the functions answer it like an
  // unknown id, so it never reaches SQL as a cast error.
  const nullUuid = '00000000-0000-0000-0000-000000000000';
  const idOrNull = (value: string) =>
    typeof value === 'string' && uuid.test(value) ? value : nullUuid;

  return {
    async showcaseList(
      userId: string,
      limit: number,
      offset: number,
    ): Promise<ShowcaseListRow[]> {
      checkId(userId);
      const rows = await learner(() =>
        query(
          sql`select * from community_private.showcase_list(${userId}::uuid, ${limit}::integer, ${offset}::integer)`,
        ),
      );
      return rows.map((row) => ({
        entryId: String(row.entry_id),
        alias: String(row.alias),
        titleAr: text(row.title_ar),
        titleEn: text(row.title_en),
        url: String(row.url),
        publishedAt: date(row.published_at),
        mine: row.mine === true,
      }));
    },
    async showcaseMine(userId: string): Promise<ShowcaseMineRow[]> {
      checkId(userId);
      const rows = await learner(() =>
        query(
          sql`select * from community_private.showcase_mine(${userId}::uuid)`,
        ),
      );
      return rows.map((row) => ({
        submissionId: String(row.submission_id),
        titleAr: text(row.title_ar),
        titleEn: text(row.title_en),
        reviewedAt: date(row.reviewed_at),
        entryId: text(row.entry_id),
        entryState:
          row.entry_state === 'visible' || row.entry_state === 'hidden'
            ? row.entry_state
            : null,
        publishedAt: maybeDate(row.published_at),
        removed: row.removed === true,
      }));
    },
    async showcasePublish(userId: string, submissionId: string) {
      checkId(userId);
      const [row] = await learner(() =>
        query(
          sql`select community_private.showcase_publish(${userId}::uuid, ${idOrNull(submissionId)}::uuid) as id`,
        ),
      );
      if (!row?.id) throw new Error('Showcase call failed.');
      return String(row.id);
    },
    async showcaseUnpublish(userId: string, entryId: string) {
      checkId(userId);
      await learner(() =>
        query(
          sql`select community_private.showcase_unpublish(${userId}::uuid, ${idOrNull(entryId)}::uuid)`,
        ),
      );
    },
    async reportShowcaseEntry(
      userId: string,
      entryId: string,
      reason: string,
      details: string | null,
    ) {
      checkId(userId);
      await learner(() =>
        query(
          sql`select community_private.report_showcase_entry(${userId}::uuid, ${idOrNull(entryId)}::uuid, ${reason}::text, ${details}::text)`,
        ),
      );
    },
    async suspended(userId: string): Promise<boolean> {
      checkId(userId);
      const [row] = await learner(() =>
        query(
          sql`select community_private.suspended(${userId}::uuid) as suspended`,
        ),
      );
      return row?.suspended === true;
    },
    async moderationQueue(
      userId: string,
      limit: number,
      offset: number,
    ): Promise<ModerationQueueRow[]> {
      checkId(userId);
      const rows = await moderator(() =>
        query(
          sql`select * from community_private.moderation_queue(${userId}::uuid, ${limit}::integer, ${offset}::integer)`,
        ),
      );
      return rows.map((row) => ({
        reportId: String(row.report_id),
        createdAt: date(row.created_at),
        targetKind:
          row.target_kind === 'showcase_entry' ? 'showcase_entry' : 'member',
        reportReason: String(row.report_reason),
        reportDetails: text(row.report_details),
        reportedAlias: String(row.reported_alias),
        currentAlias: text(row.current_alias),
        entryId: text(row.entry_id),
        entryTitleAr: text(row.entry_title_ar),
        entryTitleEn: text(row.entry_title_en),
        entryUrl: text(row.entry_url),
        entryState:
          row.entry_state === 'visible' ||
          row.entry_state === 'hidden' ||
          row.entry_state === 'gone'
            ? row.entry_state
            : null,
        openReports: Number(row.open_reports),
        memberSuspended: row.member_suspended === true,
      }));
    },
    async moderate(
      userId: string,
      reportId: string,
      action: string,
      reason: string,
    ): Promise<'actioned' | 'dismissed'> {
      checkId(userId);
      const [row] = await moderator(() =>
        query(
          sql`select community_private.moderate(${userId}::uuid, ${idOrNull(reportId)}::uuid, ${action}::text, ${reason}::text) as state`,
        ),
      );
      if (row?.state === 'actioned' || row?.state === 'dismissed')
        return row.state;
      throw new Error('Moderation call failed.');
    },
    async moderationHolds(userId: string): Promise<ModerationHoldRow[]> {
      checkId(userId);
      const rows = await moderator(() =>
        query(
          sql`select * from community_private.moderation_holds(${userId}::uuid)`,
        ),
      );
      return rows.map((row) => ({
        kind: row.kind === 'entry' ? 'entry' : 'member',
        entryId: text(row.entry_id),
        alias: String(row.alias),
        titleAr: text(row.title_ar),
        titleEn: text(row.title_en),
        since: date(row.since),
      }));
    },
    async restoreEntry(userId: string, entryId: string, reason: string) {
      checkId(userId);
      await moderator(() =>
        query(
          sql`select community_private.restore_entry(${userId}::uuid, ${idOrNull(entryId)}::uuid, ${reason}::text)`,
        ),
      );
    },
    async liftSuspension(userId: string, alias: string, reason: string) {
      checkId(userId);
      await moderator(() =>
        query(
          sql`select community_private.lift_suspension(${userId}::uuid, ${alias}::text, ${reason}::text)`,
        ),
      );
    },
  };
}
export type ShowcaseStore = ReturnType<typeof createShowcaseStore>;
