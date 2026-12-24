import { sql, type SQL } from 'drizzle-orm';
import { CommunityError, createCommunityStore } from './community.js';
import {
  withUserContext,
  type Database,
  type UserTransaction,
} from './index.js';
import { ShowcaseError, createShowcaseStore } from './showcase.js';

// #40 40f (AC-16): the learner's own data as one JSON object. Every table is
// read as the learner (withUserContext), so the existing own-row RLS policies
// and column grants decide what is visible; the explicit user_id filters are
// a second guard where that column is granted. The review result, community
// relations, friend challenges and the showcase list come from the existing
// learner-view definer reads, which never name the reviewer or another
// learner's id; the finalized placement practical feedback comes from the
// learner's practical_questions read. No migration and no grant: a column
// the authenticated role may not read is not exported. Internal keys (idempotency and dedup keys,
// queue order) and the ids of other people are left out; so is the reason
// and the author of an XP reversal, as on /v1/rewards.

export const dataExportSections = [
  'profile',
  'preferences',
  'notificationPreferences',
  'notificationConsentEvents',
  'lessonProgress',
  'stageProgress',
  'lessonReviewSchedule',
  'lessonNotes',
  'lessonNoteRevisions',
  'codeDrafts',
  'submissions',
  'submissionCode',
  'checkJobs',
  'manualReviews',
  'placementAttempts',
  'placementResults',
  'placementUnlocks',
  'placementPracticalReviews',
  'studySessions',
  'studyWeekPlan',
  'streakDays',
  'xpLedger',
  'milestones',
  'community',
  'certificates',
  'certificateLinks',
  'notifications',
] as const;

export type DataExportRow = Record<string, unknown>;
export type DataExportCommunity = {
  consent: DataExportRow[];
  alias: DataExportRow | null;
  relations: DataExportRow[];
  challenges: DataExportRow[];
  showcase: DataExportRow[];
};
type Single =
  'profile' | 'preferences' | 'notificationPreferences' | 'studyWeekPlan';
export type DataExport = {
  [K in (typeof dataExportSections)[number]]: K extends 'community'
    ? DataExportCommunity
    : K extends Single
      ? DataExportRow | null
      : DataExportRow[];
};
export type DataExportStore = {
  export(userId: string): Promise<DataExport>;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const camel = (key: string) =>
  key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
// A timestamptz as a raw query returns it as text (PGlite) or a Date
// (postgres-js), and inside jsonb as JSON text; all become the same ISO
// string.
const pgTimestamp =
  /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d(?:\.\d+)?)([+-]\d\d)(?::?(\d\d))?$/;
function isoText(value: string) {
  const match = pgTimestamp.exec(value);
  if (!match) return value;
  const [, day, time, hours, minutes = '00'] = match;
  const parsed = new Date(`${day}T${time}${hours}:${minutes}`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}
// One row as the learner stored it: only the row's own column names become
// camelCase, and only a Date or a timestamp column (a name ending in _at)
// becomes an ISO string. jsonb values (review scores, check criteria, study
// segments, notification payloads) and the learner's text (a note body that
// reads like a time) are left exactly as stored.
function plainRow(row: DataExportRow): DataExportRow {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      camel(key),
      value instanceof Date
        ? value.toISOString()
        : typeof value === 'string' && key.endsWith('_at')
          ? isoText(value)
          : value,
    ]),
  );
}
// The learner-view store reads already return camelCase objects; only their
// Dates become ISO strings, at any depth. Keys and strings are kept.
function isoDates(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(isoDates);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, isoDates(inner)]),
    );
  return value;
}
const rowsOf = (result: unknown): DataExportRow[] =>
  (Array.isArray(result)
    ? (result as DataExportRow[])
    : ((result as { rows?: DataExportRow[] }).rows ?? [])
  ).map(plainRow);
// A review that disappeared between the two reads is left out, not a 500.
const notFound = (error: unknown) => {
  for (let at = error, depth = 0; at && depth < 4; depth++) {
    if (/review_not_found/.test(String((at as Error).message))) return true;
    at = (at as { cause?: unknown }).cause;
  }
  return false;
};

// The learner's own rows, one statement per table. Dates (not timestamps)
// are read as text so they keep their calendar day.
function ownRows(userId: string): Record<string, SQL> {
  const me = sql`user_id = ${userId}::uuid`;
  return {
    profile: sql`select created_at, updated_at from public.profiles where ${me}`,
    preferences: sql`select locale, theme, time_zone, daily_minutes_goal,
      daily_tasks_goal, onboarding_completed_at, created_at, updated_at
      from public.user_preferences where ${me}`,
    notificationPreferences: sql`select reminders, milestones, weekly_summary,
      updated_at from public.notification_preferences where ${me}`,
    notificationConsentEvents: sql`select id, kind, granted, policy_version,
      created_at from public.notification_consent_events where ${me}
      order by created_at, id`,
    lessonProgress: sql`select content_version_id, stage_version_id,
      content_item_id, evidence_source, verification_status, completed_at
      from public.lesson_progress where ${me}
      order by completed_at, content_item_id`,
    stageProgress: sql`select content_version_id, stage_version_id, outcome,
      source from public.stage_progress where ${me}
      order by content_version_id, stage_version_id`,
    lessonReviewSchedule: sql`select lesson_key, step, due_on::text as due_on,
      last_reviewed_on::text as last_reviewed_on, created_at, updated_at
      from public.lesson_review_schedule where ${me} order by lesson_key`,
    lessonNotes: sql`select lesson_key, body, version, review_later,
      created_at, updated_at from public.lesson_notes where ${me}
      order by lesson_key`,
    lessonNoteRevisions: sql`select id, lesson_key, version, body, created_at
      from public.lesson_note_revisions where ${me}
      order by lesson_key, version, id`,
    codeDrafts: sql`select assignment_key, html, css, script, version,
      created_at, updated_at from public.code_drafts where ${me}
      order by assignment_key`,
    submissions: sql`select id, content_version_id, stage_version_id,
      content_item_id, github_url, evidence_source, status,
      verification_status, created_at from public.assignment_submissions
      where ${me} order by created_at, id`,
    // The code of the learner's code submissions (0044). The table has no
    // user_id column: RLS alone scopes it to their own submissions.
    submissionCode: sql`select submission_id, html, css, script, created_at
      from public.assignment_submission_code
      order by created_at, submission_id`,
    checkJobs: sql`select id, submission_id, content_item_id, state,
      attempt_count, criteria, result_source, verification_status, created_at,
      updated_at from public.assignment_check_jobs where ${me}
      order by created_at, id`,
    manualReviews: sql`select id, submission_id, original_review_id, reason,
      state, due_at, created_at, finalized_at from public.manual_reviews
      where ${me} order by created_at, id`,
    placementAttempts: sql`select id, assessment_key, assessment_revision,
      config_version, theory_score, created_at, submitted_at
      from public.placement_attempts where ${me} order by created_at, id`,
    placementResults: sql`select attempt_id, config_version, theory_score,
      practical_score, overall_score, verdict, source, failed_at,
      retry_eligible_at, recorded_at from public.placement_results
      where ${me} order by recorded_at, attempt_id`,
    placementUnlocks: sql`select attempt_id, stage_key, assessment_revision,
      config_version, created_at from public.placement_unlocks where ${me}
      order by created_at, stage_key`,
    // user_id is not granted on this table: RLS alone scopes it.
    placementPracticalReviews: sql`select attempt_id, state, due_at,
      created_at, finalized_at from public.placement_practical_reviews
      order by created_at, attempt_id`,
    studySessions: sql`select id, state, started_at, ended_at,
      last_resumed_at, accumulated_seconds, segments, config_version,
      hidden_at, created_at, updated_at from public.study_sessions
      where ${me} order by started_at, id`,
    studyWeekPlan: sql`select minutes, updated_at from public.study_week_plans
      where ${me}`,
    streakDays: sql`select id, attributed_date::text as attributed_date,
      source_kind, source_ref, event_at, event_timezone, grace, rule_version,
      created_at from public.streak_days where ${me}
      order by attributed_date, id`,
    xpLedger: sql`select id, entry_kind, event_kind, source_id, award_version,
      xp, reverses_id, created_at from public.xp_ledger where ${me}
      order by created_at, id`,
    milestones: sql`select threshold, version_label, recorded_at
      from public.learner_milestones where ${me} order by threshold`,
    certificates: sql`select id, content_version_id, status, printed_name,
      verification_code, issued_at, revoked_at from public.certificates
      where ${me} order by issued_at, id`,
    certificateLinks: sql`select share_code, created_at
      from public.certificate_public_links where ${me}`,
    notifications: sql`select id, kind, payload, status, read_at, created_at
      from public.notifications where ${me} order by created_at, id`,
    communityConsent: sql`select id, consented_at, withdrawn_at
      from public.community_consent where ${me} order by consented_at, id`,
    communityAlias: sql`select alias, created_at, updated_at
      from public.public_aliases where ${me}`,
  };
}

const singles: readonly string[] = [
  'profile',
  'preferences',
  'notificationPreferences',
  'studyWeekPlan',
  'communityAlias',
] satisfies readonly (Single | 'communityAlias')[];

async function readOwn(tx: UserTransaction, userId: string) {
  const read: Record<string, DataExportRow[] | DataExportRow | null> = {};
  for (const [name, statement] of Object.entries(ownRows(userId))) {
    const rows = rowsOf(await tx.execute(statement));
    read[name] = singles.includes(name) ? (rows[0] ?? null) : rows;
  }
  return read;
}

export function createDataExportStore(db: Database): DataExportStore {
  const community = createCommunityStore(db);
  const showcase = createShowcaseStore(db);
  return {
    async export(userId) {
      if (typeof userId !== 'string' || !uuid.test(userId))
        throw new Error('Invalid learner id.');
      const own = await withUserContext(
        db,
        userId,
        (tx) => readOwn(tx, userId),
        'repeatable read',
      );
      // The learner's view of each review (state, and the scores and
      // feedback once finalized), never the reviewer. Only the result's own
      // keys become camelCase; the scores keep their rubric criterion keys.
      const reviews = own.manualReviews as DataExportRow[];
      const manualReviews: DataExportRow[] = [];
      for (const review of reviews) {
        let result: unknown = null;
        try {
          const [row] = rowsOf(
            await db.execute(
              sql`select manual_review_private.learner_review(${userId}::uuid, ${String(review.id)}::uuid) as result`,
            ),
          );
          result = row?.result ?? null;
        } catch (error) {
          if (notFound(error)) continue;
          throw error;
        }
        manualReviews.push({
          ...review,
          result:
            result && typeof result === 'object' && !Array.isArray(result)
              ? plainRow(result as DataExportRow)
              : null,
        });
      }
      // The finalized feedback of each placement practical review, from the
      // learner's existing read (practical_questions, which elzero_api may
      // run); null until the review is finalized. The question prompts are
      // not read.
      const practical = own.placementPracticalReviews as DataExportRow[];
      const placementPracticalReviews: DataExportRow[] = [];
      for (const review of practical) {
        const [row] = rowsOf(
          await db.execute(
            sql`select placement_attempts_private.practical_questions(${userId}::uuid, ${String(review.attemptId)}::uuid)->'review'->>'feedback' as feedback`,
          ),
        );
        placementPracticalReviews.push({
          ...review,
          feedback: typeof row?.feedback === 'string' ? row.feedback : null,
        });
      }
      const consent = own.communityConsent as DataExportRow[];
      // Each learner-view list decides membership itself (is_member, which
      // also excludes a suspended member; the showcase also lets in a
      // suspended or withdrawn member). Its not-joined answer means the list
      // is empty, never a failed export; any other error still fails it.
      const orEmpty = async (read: () => Promise<unknown>) => {
        try {
          return isoDates(await read()) as DataExportRow[];
        } catch (error) {
          if (
            (error instanceof CommunityError && error.code === 'not_joined') ||
            (error instanceof ShowcaseError &&
              error.code === 'community_not_joined')
          )
            return [];
          throw error;
        }
      };
      const communityData: DataExportCommunity = {
        consent,
        alias: own.communityAlias as DataExportRow | null,
        relations: await orEmpty(() => community.relations(userId)),
        challenges: await orEmpty(() => community.challenges(userId)),
        showcase: await orEmpty(() => showcase.showcaseMine(userId)),
      };
      const result: Record<string, unknown> = {};
      for (const section of dataExportSections)
        result[section] =
          section === 'community'
            ? communityData
            : section === 'manualReviews'
              ? manualReviews
              : section === 'placementPracticalReviews'
                ? placementPracticalReviews
                : own[section];
      return result as DataExport;
    },
  };
}
