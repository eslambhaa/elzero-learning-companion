import { sql, type SQL } from 'drizzle-orm';
import { createCommunityStore } from './community.js';
import {
  withUserContext,
  type Database,
  type UserTransaction,
} from './index.js';
import { createShowcaseStore } from './showcase.js';

// #40 40f (AC-16): the learner's own data as one JSON object. Every table is
// read as the learner (withUserContext), so the existing own-row RLS policies
// and column grants decide what is visible; the explicit user_id filters are
// a second guard where that column is granted. The review result, community
// relations, friend challenges and the showcase list come from the existing
// learner-view definer reads, which never name the reviewer or another
// learner's id. No migration and no grant: a column the authenticated role
// may not read is not exported. Internal keys (idempotency and dedup keys,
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
// (postgres-js); both become the same ISO string.
const pgTimestamp =
  /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d(?:\.\d+)?)([+-]\d\d)(?::?(\d\d))?$/;
function isoText(value: string) {
  const match = pgTimestamp.exec(value);
  if (!match) return value;
  const [, day, time, hours, minutes = '00'] = match;
  const parsed = new Date(`${day}T${time}${hours}:${minutes}`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
}
// Dates become ISO strings and keys camelCase, at every depth.
function plain(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return isoText(value);
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [camel(key), plain(inner)]),
    );
  return value;
}
const rowsOf = (result: unknown): DataExportRow[] =>
  (Array.isArray(result)
    ? (result as DataExportRow[])
    : ((result as { rows?: DataExportRow[] }).rows ?? [])
  ).map((row) => plain(row) as DataExportRow);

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
      // feedback once finalized), never the reviewer.
      const reviews = own.manualReviews as DataExportRow[];
      const manualReviews: DataExportRow[] = [];
      for (const review of reviews) {
        const [row] = rowsOf(
          await db.execute(
            sql`select manual_review_private.learner_review(${userId}::uuid, ${String(review.id)}::uuid) as result`,
          ),
        );
        manualReviews.push({ ...review, result: row?.result ?? null });
      }
      const consent = own.communityConsent as DataExportRow[];
      const joined = consent.some((row) => row.withdrawnAt == null);
      const communityData: DataExportCommunity = {
        consent,
        alias: own.communityAlias as DataExportRow | null,
        relations: joined
          ? (plain(await community.relations(userId)) as DataExportRow[])
          : [],
        challenges: joined
          ? (plain(await community.challenges(userId)) as DataExportRow[])
          : [],
        showcase: joined
          ? (plain(await showcase.showcaseMine(userId)) as DataExportRow[])
          : [],
      };
      const result: Record<string, unknown> = {};
      for (const section of dataExportSections)
        result[section] =
          section === 'community'
            ? communityData
            : section === 'manualReviews'
              ? manualReviews
              : own[section];
      return result as DataExport;
    },
  };
}
