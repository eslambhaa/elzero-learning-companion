import {
  challengesResponseSchema,
  rewardsResponseSchema,
  streakResponseSchema,
  contentAdminCatalogSchema,
  releaseHistoryResponseSchema,
  releaseComparisonResponseSchema,
  contentAdminDetailSchema,
  contentAdminEventSchema,
  contentAdminTargetSchema,
  contentImportErrorDetailsSchema,
  problemDetailsSchema,
  type ContentImportFieldErrors,
  roadmapResponseSchema,
  lessonResponseSchema,
  lessonNoteConflictDetailsSchema,
  lessonNotePutSchema,
  lessonNoteResponseSchema,
  lessonProgressResponseSchema,
  type LessonProgressResponse,
  codeDraftConflictDetailsSchema,
  codeDraftPutSchema,
  codeDraftResponseSchema,
  type LessonResponse,
  type RoadmapResponse,
  assignmentResponseSchema,
  submissionResponseSchema,
  type AssignmentResponse,
  type SubmissionCreate,
  type SubmissionResponse,
  placementAttemptIdSchema,
  placementAttemptResponseSchema,
  placementQuestionsResponseSchema,
  type PlacementAttemptResponse,
  type PlacementQuestionsResponse,
  type PlacementSubmit,
  placementPracticalResponseSchema,
  placementPracticalSubmitResponseSchema,
  placementReviewDetailSchema,
  placementReviewQueueSchema,
  placementReviewStateResponseSchema,
  placementReviewVerdictResponseSchema,
  type PlacementPracticalResponse,
  type PlacementPracticalSubmit,
  type PlacementReviewDetail,
  type PlacementReviewFinalize,
  type PlacementReviewQueue,
  checkJobResponseSchema,
  studySessionResponseSchema,
  studyTodayResponseSchema,
  type StudySessionAction,
  type StudyTodayResponse,
  type CheckJobResponse,
  type GradingReport,
  etaResponseSchema,
  planResponseSchema,
  progressResponseSchema,
  reviewQueueResponseSchema,
  weeklySummaryResponseSchema,
  milestonesResponseSchema,
  reviewItemResponseSchema,
  reviewScheduleResponseSchema,
  weekResponseSchema,
  type ReviewAction,
  communityStatusSchema,
  leaderboardResponseSchema,
  type CommunityStatus,
  type LeaderboardResponse,
  friendRequestCreatedSchema,
  friendsResponseSchema,
  friendChallengeCreatedSchema,
  friendChallengesResponseSchema,
  memberSearchResponseSchema,
  type FriendChallengesResponse,
  type FriendsResponse,
  type MemberSearchResponse,
  type ReportReason,
  showcaseListResponseSchema,
  showcaseMineResponseSchema,
  showcasePublishResponseSchema,
  type ShowcaseListResponse,
  type ShowcaseMineResponse,
  moderationActionResponseSchema,
  moderationHoldsResponseSchema,
  moderationQueueResponseSchema,
  type ModerationAction,
  type ModerationHoldsResponse,
  type ModerationQueueResponse,
  certificateIssueResponseSchema,
  certificateMeResponseSchema,
  certificateShareResponseSchema,
  certificateVerifyResponseSchema,
  type CertificateIssueResponse,
  type CertificateMeResponse,
  type CertificateShareResponse,
  type CertificateShareUpdate,
  type CertificateVerifyResponse,
  adminMeResponseSchema,
  auditFeedResponseSchema,
  roleChangeResponseSchema,
  roleHoldersResponseSchema,
  type AdminMeResponse,
  type AuditFeedResponse,
  type RoleChangeBody,
  type RoleChangeResponse,
  type RoleHoldersResponse,
  adminCertificateResponseSchema,
  adminXpResponseSchema,
  certificateRevocationResponseSchema,
  rewardsConfigViewSchema,
  rubricVersionsResponseSchema,
  xpReversalResponseSchema,
  type AdminCertificateResponse,
  type AdminXpResponse,
  type CertificateRevocationBody,
  type CertificateRevocationResponse,
  type RewardsConfigView,
  type RubricVersionsResponse,
  type XpReversalBody,
  type XpReversalResponse,
  gradingQueueResponseSchema,
  manualReviewReviewerSchema,
  reviewerWorkSchema,
  type GradingQueueResponse,
  type ManualReviewReviewerView,
  type ManualReviewScoresBody,
  type ReviewerWork,
  notificationPreferencesResponseSchema,
  notificationsResponseSchema,
  type NotificationPreferencesPatch,
  type NotificationPreferencesResponse,
  type NotificationsResponse,
  analyticsResponseSchema,
  type AnalyticsResponse,
  healthResponseSchema,
} from '@elzero/shared';
import {
  errorKindForStatus,
  isSavedPreferences,
  type ApiErrorKind,
  type ApiResult,
  type SavedPreferences,
} from './api-preferences';
import type { NoteResult } from './note-sync';
import type { CodeDraftResult } from './code-draft-sync';
import { createSupabaseServerClient } from './supabase-server';

// Server-only: calls the API with the learner's Supabase access token. Every
// failure maps to a fixed error kind; the token is never logged or returned.
const timeoutMs = 3000;
// Admin writes (content and roles) wait longer: see docs/deploy.md.
const adminWriteTimeoutMs = 10000;
// The /health wake probe (#179) waits longer than a read, since a server that
// is starting answers late, and still ends well before a 10 s function limit.
const wakeProbeTimeoutMs = 8000;

async function sessionToken() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

async function preferencesRequest(
  init: { method: 'GET' } | { method: 'PATCH'; body: object },
  accessToken?: string,
): Promise<ApiResult<SavedPreferences>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = accessToken ?? (await sessionToken());
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL('/v1/me/preferences', base), {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.method === 'PATCH' && { 'content-type': 'application/json' }),
      },
      ...(init.method === 'PATCH' && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return { ok: false, error: errorKindForStatus(response.status) };
    }
    const data: unknown = await response.json().catch(() => null);
    return isSavedPreferences(data)
      ? { ok: true, data }
      : { ok: false, error: 'failed' };
  } catch {
    // An invalid URL, network error or timeout.
    return { ok: false, error: 'unavailable' };
  }
}

// Uses the current session unless the caller passes a fresh access token.
export function getSavedPreferences(accessToken?: string) {
  return preferencesRequest({ method: 'GET' }, accessToken);
}
export function savePreferences(patch: object) {
  return preferencesRequest({ method: 'PATCH', body: patch });
}

export async function getRoadmap(): Promise<ApiResult<RoadmapResponse>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL('/v1/tracks/front-end', base), {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok)
      return { ok: false, error: errorKindForStatus(response.status) };
    const result = roadmapResponseSchema.safeParse(await response.json());
    return result.success
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export type LessonError =
  'unauthenticated' | 'notFound' | 'locked' | 'unavailable' | 'failed';
export type LessonResult =
  { ok: true; data: LessonResponse } | { ok: false; error: LessonError };

export async function getLesson(key: string): Promise<LessonResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/lessons/${encodeURIComponent(key)}`, base),
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 403) return { ok: false, error: 'locked' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const result = lessonResponseSchema.safeParse(await response.json());
    return result.success
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export type LessonCompletionError =
  | 'unauthenticated'
  | 'invalid'
  | 'locked'
  | 'notFound'
  | 'conflict'
  | 'lessonChanged'
  | 'rateLimited'
  | 'unavailable'
  | 'failed';
export type LessonCompletionResult =
  | { ok: true; data: LessonProgressResponse }
  | { ok: false; error: LessonCompletionError };

// Records the learner's self-reported completion of a lesson, by its key.
// The same idempotency key replays the stored record; it is never verified
// and earns no XP. Only a locked stage is refused (403). `instance` is the one
// the lesson read gave; it is sent only when there is one, so an API from
// before #187 item 3 gets the body it knows. A 409 lesson_changed means the
// key now names another publication of the lesson.
export async function recordLessonCompletion(
  key: string,
  idempotencyKey: string,
  instance?: string,
): Promise<LessonCompletionResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/lessons/${encodeURIComponent(key)}/progress`, base),
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify(
          instance === undefined
            ? { status: 'completed' }
            : { status: 'completed', instance },
        ),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 400) return { ok: false, error: 'invalid' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 403) return { ok: false, error: 'locked' };
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 409) {
      const code = await response
        .json()
        .then((body: unknown) => (body as { code?: unknown } | null)?.code)
        .catch(() => undefined);
      return {
        ok: false,
        error: code === 'lesson_changed' ? 'lessonChanged' : 'conflict',
      };
    }
    if (response.status === 429) return { ok: false, error: 'rateLimited' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const data = lessonProgressResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export type AssignmentError =
  'unauthenticated' | 'notFound' | 'locked' | 'unavailable' | 'failed';
export type AssignmentResult =
  | { ok: true; data: AssignmentResponse }
  | { ok: false; error: AssignmentError };

// An assignment's titles, its source link and the caller's latest submission.
// Only a locked stage is refused (403); the API never returns the text.
export async function getAssignment(key: string): Promise<AssignmentResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/assignments/${encodeURIComponent(key)}`, base),
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 403) return { ok: false, error: 'locked' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const result = assignmentResponseSchema.safeParse(await response.json());
    return result.success
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export type SubmissionError =
  | 'unauthenticated'
  | 'invalid'
  | 'locked'
  | 'accessUnknown'
  | 'notFound'
  | 'conflict'
  | 'rateLimited'
  | 'unavailable'
  | 'failed';
export type SubmissionResult =
  | { ok: true; data: SubmissionResponse }
  | { ok: false; error: SubmissionError };

// Records a GitHub link as an unverified submission. The same idempotency key
// with the same body returns the stored submission; with another body, 409.
export async function createSubmission(
  body: SubmissionCreate,
  key: string,
): Promise<SubmissionResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL('/v1/submissions', base), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 400) return { ok: false, error: 'invalid' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 403) {
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      return {
        ok: false,
        error: code === 'stage_access_unknown' ? 'accessUnknown' : 'locked',
      };
    }
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 409) return { ok: false, error: 'conflict' };
    if (response.status === 429) return { ok: false, error: 'rateLimited' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (response.status !== 201) return { ok: false, error: 'failed' };
    const data = submissionResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export type PlacementStartError =
  | 'unauthenticated'
  | 'notFound'
  | 'cooldown'
  | 'locked'
  | 'pending'
  | 'rateLimited'
  | 'unavailable'
  | 'failed';
export type PlacementStartResult =
  | { ok: true; data: PlacementAttemptResponse }
  | {
      ok: false;
      error: PlacementStartError;
      retryEligibleAt: string | null;
      /** With 'pending': the submitted attempt that waits for its result. */
      attemptId?: string;
    };
export type PlacementReadError =
  'unauthenticated' | 'notFound' | 'unavailable' | 'failed';
export type PlacementReadResult<T> =
  { ok: true; data: T } | { ok: false; error: PlacementReadError };
export type PlacementSubmitError =
  | 'unauthenticated'
  | 'invalid'
  | 'notFound'
  | 'alreadySubmitted'
  | 'rateLimited'
  | 'unavailable'
  | 'failed';
export type PlacementSubmitResult =
  | { ok: true; data: PlacementAttemptResponse }
  | { ok: false; error: PlacementSubmitError };

// Starts a placement attempt for a stage (#83b). An open attempt whose
// questions were given is closed and new ones are drawn (0045); the API never
// keeps two open attempts. No body and no
// content-type (Fastify rejects an empty JSON body). A cooldown or a lock
// carries the time a new attempt may start in its problem details.
export async function startPlacementAttempt(
  stageKey: string,
): Promise<PlacementStartResult> {
  const fail = (
    error: PlacementStartError,
    retryEligibleAt: string | null = null,
  ): PlacementStartResult => ({ ok: false, error, retryEligibleAt });
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return fail('unavailable');
  const token = await sessionToken();
  if (!token) return fail('unauthenticated');
  try {
    const response = await fetch(
      new URL(`/v1/placement/${encodeURIComponent(stageKey)}/attempts`, base),
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 403) {
      const problem = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data;
      const details = problem?.details;
      const retryEligibleAt =
        placementAttemptResponseSchema.shape.retryEligibleAt.safeParse(
          typeof details === 'object' &&
            details !== null &&
            'retryEligibleAt' in details
            ? details.retryEligibleAt
            : undefined,
        ).data ?? null;
      if (problem?.code === 'retry_cooldown')
        return fail('cooldown', retryEligibleAt);
      if (problem?.code === 'attempt_locked')
        return fail('locked', retryEligibleAt);
      return fail('failed');
    }
    if (response.status === 404) return fail('notFound');
    if (response.status === 409) {
      const details = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.details;
      const attemptId = placementAttemptIdSchema.safeParse(
        typeof details === 'object' &&
          details !== null &&
          'attemptId' in details
          ? details.attemptId
          : undefined,
      ).data;
      return { ...fail('pending'), ...(attemptId && { attemptId }) };
    }
    if (response.status === 429) return fail('rateLimited');
    if (response.status === 401) return fail('unauthenticated');
    if (response.status === 503) return fail('unavailable');
    if (response.status !== 201) return fail('failed');
    const data = placementAttemptResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : fail('failed');
  } catch {
    return fail('unavailable');
  }
}

// An attempt's scores, pinned thresholds and times. Someone else's attempt
// reads as not found.
export async function getPlacementAttempt(
  id: string,
): Promise<PlacementReadResult<PlacementAttemptResponse>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/placement/attempts/${encodeURIComponent(id)}/result`, base),
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const data = placementAttemptResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

// An attempt's theory prompts in their pinned order. Never answers, rubrics
// or practical prompts.
export async function getPlacementQuestions(
  id: string,
): Promise<PlacementReadResult<PlacementQuestionsResponse>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(
        `/v1/placement/attempts/${encodeURIComponent(id)}/questions`,
        base,
      ),
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const data = placementQuestionsResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

// Freezes the theory answers; the server scores them. A second submit
// answers 409 and the stored answers stay.
export async function submitPlacementAnswers(
  id: string,
  body: PlacementSubmit,
): Promise<PlacementSubmitResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/placement/attempts/${encodeURIComponent(id)}/submit`, base),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 400) return { ok: false, error: 'invalid' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 409)
      return { ok: false, error: 'alreadySubmitted' };
    if (response.status === 429) return { ok: false, error: 'rateLimited' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (response.status !== 200) return { ok: false, error: 'failed' };
    const data = placementAttemptResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

// The practical part of an attempt (#117): its prompts (never the rubric),
// whether the answers were sent and the review as the learner may see it.
// Someone else's attempt reads as not found.
export async function getPlacementPractical(
  id: string,
): Promise<PlacementReadResult<PlacementPracticalResponse>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(
        `/v1/placement/attempts/${encodeURIComponent(id)}/practical`,
        base,
      ),
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 503) return { ok: false, error: 'unavailable' };
    if (!response.ok) return { ok: false, error: 'failed' };
    const data = placementPracticalResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export type PlacementPracticalSubmitError =
  | 'unauthenticated'
  | 'invalid'
  | 'notFound'
  | 'notOpen'
  | 'practicalUnavailable'
  | 'rateLimited'
  | 'unavailable'
  | 'failed';
export type PlacementPracticalSubmitResult =
  { ok: true } | { ok: false; error: PlacementPracticalSubmitError };

// Sends every practical answer once (#117). The database takes them only
// once, so a repeat answers 409 practical_not_open and the stored answers
// stay; a revision without practical questions answers 409
// practical_unavailable.
export async function submitPlacementPractical(
  id: string,
  body: PlacementPracticalSubmit,
): Promise<PlacementPracticalSubmitResult> {
  const fail = (
    error: PlacementPracticalSubmitError,
  ): PlacementPracticalSubmitResult => ({ ok: false, error });
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return fail('unavailable');
  const token = await sessionToken();
  if (!token) return fail('unauthenticated');
  try {
    const response = await fetch(
      new URL(
        `/v1/placement/attempts/${encodeURIComponent(id)}/practical`,
        base,
      ),
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 400) return fail('invalid');
    if (response.status === 401) return fail('unauthenticated');
    if (response.status === 404) return fail('notFound');
    if (response.status === 409) {
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      return fail(
        code === 'practical_unavailable' ? 'practicalUnavailable' : 'notOpen',
      );
    }
    if (response.status === 429) return fail('rateLimited');
    if (response.status === 503) return fail('unavailable');
    if (response.status !== 201) return fail('failed');
    const sent = placementPracticalSubmitResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).success;
    return sent ? { ok: true } : fail('failed');
  } catch {
    return fail('unavailable');
  }
}

// The caller's private note for a lesson. A 409 carries the server's note.
async function noteRequest(key: string, body?: unknown): Promise<NoteResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { status: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { status: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/lessons/${encodeURIComponent(key)}/notes`, base),
      {
        method: body === undefined ? 'GET' : 'PUT',
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 409) {
      const problem = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      );
      const details = lessonNoteConflictDetailsSchema.safeParse(
        problem.data?.details,
      );
      return details.success
        ? { status: 'conflict', note: details.data.note }
        : { status: 'failed' };
    }
    if (response.status === 400) return { status: 'invalid' };
    if (response.status === 401) return { status: 'unauthenticated' };
    if (response.status === 403) return { status: 'locked' };
    if (response.status === 404) return { status: 'notFound' };
    if (response.status === 503) return { status: 'unavailable' };
    if (!response.ok) return { status: 'failed' };
    const result = lessonNoteResponseSchema.safeParse(await response.json());
    return result.success
      ? { status: 'ok', note: result.data.note }
      : { status: 'failed' };
  } catch {
    // An invalid URL, network error or timeout.
    return { status: 'unavailable' };
  }
}

// The caller's private code editor draft for an assignment (#126). A 409
// carries the server's draft; a 429 carries Retry-After. The draft is never
// logged.
async function draftRequest(
  key: string,
  body?: unknown,
): Promise<CodeDraftResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { status: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { status: 'unauthenticated' };
  try {
    const response = await fetch(
      new URL(`/v1/assignments/${encodeURIComponent(key)}/draft`, base),
      {
        method: body === undefined ? 'GET' : 'PUT',
        headers: {
          authorization: `Bearer ${token}`,
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 409) {
      const problem = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      );
      const details = codeDraftConflictDetailsSchema.safeParse(
        problem.data?.details,
      );
      return details.success
        ? { status: 'conflict', draft: details.data.draft }
        : { status: 'failed' };
    }
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'));
      return {
        status: 'rateLimited',
        retryAfterSeconds:
          Number.isInteger(seconds) && seconds > 0
            ? Math.min(seconds, 3600)
            : 60,
      };
    }
    if (response.status === 400) return { status: 'invalid' };
    if (response.status === 401) return { status: 'unauthenticated' };
    if (response.status === 403) return { status: 'locked' };
    if (response.status === 404) return { status: 'notFound' };
    if (response.status === 503) return { status: 'unavailable' };
    if (!response.ok) return { status: 'failed' };
    const result = codeDraftResponseSchema.safeParse(await response.json());
    return result.success
      ? { status: 'ok', draft: result.data.draft }
      : { status: 'failed' };
  } catch {
    // An invalid URL, network error or timeout.
    return { status: 'unavailable' };
  }
}

export function getCodeDraft(key: string) {
  return draftRequest(key);
}
export function saveCodeDraft(key: string, body: unknown) {
  const parsed = codeDraftPutSchema.safeParse(body);
  if (!parsed.success)
    return Promise.resolve<CodeDraftResult>({ status: 'invalid' });
  return draftRequest(key, parsed.data);
}

export function getLessonNote(key: string) {
  return noteRequest(key);
}
export function saveLessonNote(key: string, body: unknown) {
  const parsed = lessonNotePutSchema.safeParse(body);
  if (!parsed.success)
    return Promise.resolve<NoteResult>({ status: 'invalid' });
  return noteRequest(key, parsed.data);
}

export type AdminError =
  | 'unauthenticated'
  | 'denied'
  | 'invalid'
  | 'tooLarge'
  | 'missing'
  | 'conflict'
  | 'failed';
// A read also tells a cold start apart: "unavailable" when it never reached
// the API (no API URL, a network error, a timeout or a 503), which the admin
// pages' waking panel (183d) waits out. A write keeps "failed" for those: it
// may have committed before its timeout, and its form says so.
export type AdminReadError = AdminError | 'unavailable';
type AdminResult<T, E = AdminError> =
  | { ok: true; data: T }
  | { ok: false; error: E; fields?: ContentImportFieldErrors };
const adminErrors: Partial<Record<number, AdminError>> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'denied',
  404: 'missing',
  409: 'conflict',
  413: 'tooLarge',
};

function contentAdminRequest<T>(
  resource: string,
  parse: (data: unknown) => T,
): Promise<AdminResult<T, AdminReadError>>;
function contentAdminRequest<T>(
  resource: string,
  parse: (data: unknown) => T,
  payload: object,
): Promise<AdminResult<T>>;
async function contentAdminRequest<T>(
  resource: string,
  parse: (data: unknown) => T,
  payload?: object,
): Promise<AdminResult<T, AdminReadError>> {
  const unreachable = payload ? 'failed' : 'unavailable';
  try {
    const token = await sessionToken();
    if (!token) return { ok: false, error: 'unauthenticated' };
    const base = process.env.NEXT_PUBLIC_API_URL;
    if (!base) return { ok: false, error: unreachable };
    let response: Response;
    try {
      response = await fetch(
        new URL(`/v1/admin/content-versions${resource}`, base),
        {
          method: payload ? 'POST' : 'GET',
          headers: {
            authorization: `Bearer ${token}`,
            ...(payload && { 'content-type': 'application/json' }),
          },
          ...(payload && { body: JSON.stringify(payload) }),
          cache: 'no-store',
          signal: AbortSignal.timeout(adminWriteTimeoutMs),
        },
      );
    } catch {
      // An invalid URL, a network error or a timeout.
      return { ok: false, error: unreachable };
    }
    // The API answers that it is starting.
    if (response.status === 503) return { ok: false, error: unreachable };
    if (!response.ok) {
      const error = adminErrors[response.status] ?? 'failed';
      if (error === 'invalid' && payload && resource === '') {
        const problem = problemDetailsSchema.safeParse(
          await response.json().catch(() => null),
        );
        const details = contentImportErrorDetailsSchema.safeParse(
          problem.data?.details,
        );
        if (details.success)
          return { ok: false, error, fields: details.data.fields };
      }
      return { ok: false, error };
    }
    return { ok: true, data: parse(await response.json()) };
  } catch {
    return { ok: false, error: 'failed' };
  }
}

export const getContentAdmin = () =>
  contentAdminRequest('', contentAdminCatalogSchema.parse);
export const getContentDraft = (id: string) =>
  contentAdminRequest(`/${id}`, contentAdminDetailSchema.parse);
export const importContentDraft = (payload: object) =>
  contentAdminRequest('', contentAdminTargetSchema.parse, payload);
export const transitionContentDraft = (
  id: string,
  action: 'review' | 'publish',
  payload: object,
) =>
  contentAdminRequest(
    `/${id}/${action}`,
    contentAdminEventSchema.parse,
    payload,
  );
// admin-unpublish: withdraw a publication or discard a draft. The body is
// always the empty object the API requires.
export const removeContentVersion = (
  id: string,
  action: 'withdraw' | 'discard',
) => contentAdminRequest(`/${id}/${action}`, contentAdminEventSchema.parse, {});

// Admin roles and audit trail (#37, 37a). The API decides the caller from
// the session token and checks every rule again; a failure maps to a fixed
// key of the roles copy. The 401 and 403 statuses follow adminErrors.
export type AdminRoleError =
  | 'unauthenticated'
  | 'forbidden'
  | 'self_change'
  | 'user_not_found'
  | 'invalid_request'
  | 'role_not_grantable'
  | 'rate_limited'
  | 'unavailable';
export type AdminRoleResult<T> =
  { ok: true; data: T } | { ok: false; error: AdminRoleError };
const adminRoleCodes: AdminRoleError[] = [
  'self_change',
  'user_not_found',
  'invalid_request',
  'role_not_grantable',
  'rate_limited',
];

async function adminRolesRequest<T>(
  path: string,
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  body?: object,
): Promise<AdminRoleResult<T>> {
  // A change gets the 10 s of the content admin writes, so a slow or just
  // woken API is not reported as unavailable after it committed.
  const timeout = body ? adminWriteTimeoutMs : timeoutMs;
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
      const status = adminErrors[response.status];
      if (status === 'unauthenticated' || status === 'denied')
        return {
          ok: false,
          error: status === 'denied' ? 'forbidden' : 'unauthenticated',
        };
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = adminRoleCodes.find((c) => c === code);
      return { ok: false, error: known ?? 'unavailable' };
    }
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
export const getAdminMe = () =>
  adminRolesRequest<AdminMeResponse>('/v1/admin/me', adminMeResponseSchema);
export const getRoleHolders = () =>
  adminRolesRequest<RoleHoldersResponse>(
    '/v1/admin/roles',
    roleHoldersResponseSchema,
  );
export const changeRole = (change: RoleChangeBody) =>
  adminRolesRequest<RoleChangeResponse>(
    '/v1/admin/role-changes',
    roleChangeResponseSchema,
    change,
  );
export const getAuditFeed = (cursor: string | null) =>
  adminRolesRequest<AuditFeedResponse>(
    cursor
      ? `/v1/admin/audit?cursor=${encodeURIComponent(cursor)}`
      : '/v1/admin/audit',
    auditFeedResponseSchema,
  );

// Admin actions (#37, 37c): rewards, XP reversals, certificates and
// rubrics. The API decides the admin from the session token and the
// database checks every rule again; a failure maps to a fixed key of the
// actions copy. The 401 and 403 statuses follow adminErrors. Writes wait as
// long as the other admin writes.
export type AdminActionError =
  | 'unauthenticated'
  | 'forbidden'
  | 'self_change'
  | 'user_not_found'
  | 'ledger_entry_not_found'
  | 'certificate_not_found'
  | 'not_reversible'
  | 'invalid_request'
  | 'rate_limited'
  | 'unavailable';
export type AdminActionResult<T> =
  { ok: true; data: T } | { ok: false; error: AdminActionError };
const adminActionCodes: AdminActionError[] = [
  'self_change',
  'user_not_found',
  'ledger_entry_not_found',
  'certificate_not_found',
  'not_reversible',
  'invalid_request',
  'rate_limited',
];

async function adminActionsRequest<T>(
  path: string,
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  body?: object,
): Promise<AdminActionResult<T>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(body ? adminWriteTimeoutMs : timeoutMs),
    });
    if (!response.ok) {
      const status = adminErrors[response.status];
      if (status === 'unauthenticated' || status === 'denied')
        return {
          ok: false,
          error: status === 'denied' ? 'forbidden' : 'unauthenticated',
        };
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = adminActionCodes.find((c) => c === code);
      return { ok: false, error: known ?? 'unavailable' };
    }
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
export const getRewardsConfig = () =>
  adminActionsRequest<RewardsConfigView>(
    '/v1/admin/rewards-config',
    rewardsConfigViewSchema,
  );
// The learner id goes in the query of the server-side call only, never in
// a page URL.
export const getLearnerXp = (userId: string) =>
  adminActionsRequest<AdminXpResponse>(
    `/v1/admin/xp?userId=${encodeURIComponent(userId)}`,
    adminXpResponseSchema,
  );
export const reverseXp = (body: XpReversalBody) =>
  adminActionsRequest<XpReversalResponse>(
    '/v1/admin/xp-reversals',
    xpReversalResponseSchema,
    body,
  );
export const getCertificateForAdmin = (
  lookup: { userId: string } | { code: string },
) =>
  adminActionsRequest<AdminCertificateResponse>(
    'userId' in lookup
      ? `/v1/admin/certificates?userId=${encodeURIComponent(lookup.userId)}`
      : `/v1/admin/certificates?code=${encodeURIComponent(lookup.code)}`,
    adminCertificateResponseSchema,
  );
export const revokeCertificate = (body: CertificateRevocationBody) =>
  adminActionsRequest<CertificateRevocationResponse>(
    '/v1/admin/certificate-revocations',
    certificateRevocationResponseSchema,
    body,
  );
export const getRubricVersions = () =>
  adminActionsRequest<RubricVersionsResponse>(
    '/v1/admin/rubrics',
    rubricVersionsResponseSchema,
  );

// Product analytics for admins (#39, part 39b). One read computes three
// aggregates, so it waits as long as the admin writes. A 401 or 403 is a
// refusal; the problem codes below keep their meaning; anything else,
// including a body that fails the schema, is unavailable. The token and the
// body never reach a log or an error.
export type AnalyticsError =
  | 'unauthenticated'
  | 'forbidden'
  | 'invalid_request'
  | 'rate_limited'
  | 'analytics_unavailable'
  | 'unavailable';
export type AnalyticsResult =
  { ok: true; data: AnalyticsResponse } | { ok: false; error: AnalyticsError };
const analyticsCodes: AnalyticsError[] = [
  'invalid_request',
  'rate_limited',
  'analytics_unavailable',
];

export async function getAdminAnalytics(
  weeks: number | null,
): Promise<AnalyticsResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  const path =
    weeks === null
      ? '/v1/admin/analytics'
      : `/v1/admin/analytics?weeks=${encodeURIComponent(String(weeks))}`;
  try {
    const response = await fetch(new URL(path, base), {
      method: 'GET',
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(adminWriteTimeoutMs),
    });
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 403) return { ok: false, error: 'forbidden' };
    if (!response.ok) {
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = analyticsCodes.find((c) => c === code);
      return { ok: false, error: known ?? 'unavailable' };
    }
    const result = analyticsResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    return result.success
      ? { ok: true, data: result.data }
      : { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

// The grading queue for reviewers (#37, 37b). The API decides the reviewer
// from the session token and the database checks the permission, the claim
// and the state again; a failure maps to a fixed key of the reviews copy.
// Writes wait as long as the other admin writes.
export type ReviewError =
  | 'unauthenticated'
  | 'review_forbidden'
  | 'review_not_found'
  | 'review_conflict'
  | 'invalid_request'
  | 'rate_limited'
  | 'unavailable';
export type ReviewResult<T> =
  { ok: true; data: T } | { ok: false; error: ReviewError };
const reviewCodes: ReviewError[] = [
  'review_forbidden',
  'review_not_found',
  'review_conflict',
  'invalid_request',
  'rate_limited',
];
// An id goes into a path only when it looks like a UUID.
const reviewIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function reviewRequest<T>(
  path: string,
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
  write?: { method: 'POST' | 'PUT'; body?: object },
): Promise<ReviewResult<T>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: write?.method ?? 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(write?.body && { 'content-type': 'application/json' }),
      },
      ...(write?.body && { body: JSON.stringify(write.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(write ? adminWriteTimeoutMs : timeoutMs),
    });
    if (!response.ok) {
      if (adminErrors[response.status] === 'unauthenticated')
        return { ok: false, error: 'unauthenticated' };
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = reviewCodes.find((c) => c === code);
      return { ok: false, error: known ?? 'unavailable' };
    }
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
const withReviewId = <T>(
  id: string,
  run: (id: string) => Promise<ReviewResult<T>>,
): Promise<ReviewResult<T>> =>
  reviewIdPattern.test(id)
    ? run(id.toLowerCase())
    : Promise.resolve({ ok: false, error: 'review_not_found' });

export const getGradingQueue = () =>
  reviewRequest<GradingQueueResponse>(
    '/v1/review-queue',
    gradingQueueResponseSchema,
  );
export const startCheckReview = (jobId: string) =>
  withReviewId(jobId, (id) =>
    reviewRequest<ManualReviewReviewerView>(
      `/v1/review-queue/checks/${id}/start`,
      manualReviewReviewerSchema,
      { method: 'POST' },
    ),
  );
export const getReviewerWork = (reviewId: string) =>
  withReviewId(reviewId, (id) =>
    reviewRequest<ReviewerWork>(
      `/v1/review-queue/reviews/${id}`,
      reviewerWorkSchema,
    ),
  );
export const claimReview = (reviewId: string) =>
  withReviewId(reviewId, (id) =>
    reviewRequest<ManualReviewReviewerView>(
      `/v1/manual-reviews/${id}/claim`,
      manualReviewReviewerSchema,
      { method: 'POST' },
    ),
  );
export const saveReviewScores = (
  reviewId: string,
  body: ManualReviewScoresBody,
) =>
  withReviewId(reviewId, (id) =>
    reviewRequest<ManualReviewReviewerView>(
      `/v1/manual-reviews/${id}/scores`,
      manualReviewReviewerSchema,
      { method: 'PUT', body },
    ),
  );
export const finalizeReview = (reviewId: string) =>
  withReviewId(reviewId, (id) =>
    reviewRequest<ManualReviewReviewerView>(
      `/v1/manual-reviews/${id}/finalize`,
      manualReviewReviewerSchema,
      { method: 'POST' },
    ),
  );

// Placement practical reviews (#117), on the grading queue's request and
// error codes: the API decides the reviewer from the session token and the
// database checks the permission, the claim and the state again. No answer
// names the learner; an attempt id goes into a path only as a UUID.
export const getPlacementReviews = () =>
  reviewRequest<PlacementReviewQueue>(
    '/v1/placement-reviews',
    placementReviewQueueSchema,
  );
export const getPlacementReview = (attemptId: string) =>
  withReviewId(attemptId, (id) =>
    reviewRequest<PlacementReviewDetail>(
      `/v1/placement-reviews/${id}`,
      placementReviewDetailSchema,
    ),
  );
export const claimPlacementReview = (attemptId: string) =>
  withReviewId(attemptId, (id) =>
    reviewRequest<{ state: 'review_needed' | 'claimed' }>(
      `/v1/placement-reviews/${id}/claim`,
      placementReviewStateResponseSchema,
      { method: 'POST' },
    ),
  );
export const releasePlacementReview = (attemptId: string) =>
  withReviewId(attemptId, (id) =>
    reviewRequest<{ state: 'review_needed' | 'claimed' }>(
      `/v1/placement-reviews/${id}/release`,
      placementReviewStateResponseSchema,
      { method: 'POST' },
    ),
  );
export const finalizePlacementReview = (
  attemptId: string,
  body: PlacementReviewFinalize,
) =>
  withReviewId(attemptId, (id) =>
    reviewRequest<{ verdict: 'pass' | 'fail' }>(
      `/v1/placement-reviews/${id}/finalize`,
      placementReviewVerdictResponseSchema,
      { method: 'POST', body },
    ),
  );

// The moderation queue (#124, owner Q4). The API decides the moderator from
// the session token and the database checks the role (admin alone is not
// enough), the report state and every rule again; a failure maps to a fixed
// key of the moderation copy. No answer carries a reporter or a user id.
// Writes wait as long as the other admin writes.
export type ModerationError =
  | 'unauthenticated'
  | 'moderation_forbidden'
  | 'moderation_self'
  | 'moderation_not_found'
  | 'moderation_resolved'
  | 'moderation_not_applicable'
  | 'invalid_request'
  | 'rate_limited'
  | 'unavailable';
export type ModerationResult<T> =
  { ok: true; data: T } | { ok: false; error: ModerationError };
const moderationCodes: ModerationError[] = [
  'moderation_forbidden',
  'moderation_self',
  'moderation_not_found',
  'moderation_resolved',
  'moderation_not_applicable',
  'invalid_request',
  'rate_limited',
];

async function moderationRequest<T>(
  path: string,
  schema: { safeParse(value: unknown): { success: boolean; data?: T } } | null,
  body?: object,
): Promise<ModerationResult<T | null>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(body ? adminWriteTimeoutMs : timeoutMs),
    });
    if (!response.ok) {
      if (adminErrors[response.status] === 'unauthenticated')
        return { ok: false, error: 'unauthenticated' };
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = moderationCodes.find((c) => c === code);
      return { ok: false, error: known ?? 'unavailable' };
    }
    if (!schema) return { ok: true, data: null };
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'unavailable' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
// An id goes into a path only when it looks like a UUID.
const withModerationId = <T>(
  id: string,
  run: (id: string) => Promise<ModerationResult<T>>,
): Promise<ModerationResult<T>> =>
  reviewIdPattern.test(id)
    ? run(id.toLowerCase())
    : Promise.resolve({ ok: false, error: 'moderation_not_found' });
const moderationPageSize = 20;
export const getModerationQueue = (offset = 0) =>
  moderationRequest<ModerationQueueResponse>(
    `/v1/admin/moderation/queue?limit=${moderationPageSize}&offset=${offset}`,
    moderationQueueResponseSchema,
  );
export const moderateReport = (
  reportId: string,
  action: ModerationAction,
  reason: string,
) =>
  withModerationId(reportId, (id) =>
    moderationRequest(
      `/v1/admin/moderation/reports/${id}`,
      moderationActionResponseSchema,
      { action, reason },
    ),
  );
export const getModerationHolds = () =>
  moderationRequest<ModerationHoldsResponse>(
    '/v1/admin/moderation/holds',
    moderationHoldsResponseSchema,
  );
export const restoreEntry = (entryId: string, reason: string) =>
  withModerationId(entryId, (id) =>
    moderationRequest(`/v1/admin/moderation/entries/${id}/restore`, null, {
      reason,
    }),
  );
export const liftSuspension = (alias: string, reason: string) =>
  moderationRequest('/v1/admin/moderation/suspensions/lift', null, {
    alias,
    reason,
  });

type HistoryResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: 'unauthenticated' | 'stale' | 'unavailable' };
async function historyRequest<T>(
  query: string,
  parse: (value: unknown) => T,
): Promise<HistoryResult<T>> {
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  try {
    const response = await fetch(
      new URL(`/v1/tracks/front-end/releases${query}`, base),
      {
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (response.status === 401) return { ok: false, error: 'unauthenticated' };
    if (response.status === 409 || response.status === 404)
      return { ok: false, error: 'stale' };
    if (!response.ok) return { ok: false, error: 'unavailable' };
    return { ok: true, data: parse(await response.json()) };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
export async function getReleaseHistory(before: string | null) {
  return historyRequest(
    before ? `?before=${encodeURIComponent(before)}` : '',
    releaseHistoryResponseSchema.parse,
  );
}
export async function getReleaseComparison(prior: string, current: string) {
  const params = new URLSearchParams({ prior, current });
  return historyRequest(
    `/compare?${params}`,
    releaseComparisonResponseSchema.parse,
  );
}

export type StudyError = ApiErrorKind | 'conflict' | 'notFound' | 'rateLimited';
export type StudyResult<T> =
  { ok: true; data: T } | { ok: false; error: StudyError };

// The focus timer for the current session's learner. The server sets every
// time; the client sends only an action.
async function studyRequest<T>(
  path: string,
  init: {
    method: 'GET' | 'POST' | 'PATCH' | 'PUT';
    key?: string;
    body?: object;
  },
  parse: (value: unknown) => T | null,
): Promise<StudyResult<T>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.key && { 'idempotency-key': init.key }),
        ...(init.body && { 'content-type': 'application/json' }),
      },
      ...(init.body && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 409) return { ok: false, error: 'conflict' };
    if (response.status === 429) return { ok: false, error: 'rateLimited' };
    if (!response.ok)
      return { ok: false, error: errorKindForStatus(response.status) };
    const data = parse(await response.json().catch(() => null));
    return data === null ? { ok: false, error: 'failed' } : { ok: true, data };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

const parseToday = (value: unknown) =>
  studyTodayResponseSchema.safeParse(value).data ?? null;
const parseSession = (value: unknown) =>
  studySessionResponseSchema.safeParse(value).data ?? null;

export function getStudyToday(): Promise<StudyResult<StudyTodayResponse>> {
  return studyRequest(
    '/v1/study-sessions/today',
    { method: 'GET' },
    parseToday,
  );
}
export function startStudySession(key: string) {
  return studyRequest(
    '/v1/study-sessions',
    { method: 'POST', key },
    parseSession,
  );
}
export function updateStudySession(id: string, action: StudySessionAction) {
  return studyRequest(
    `/v1/study-sessions/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: { action } },
    parseSession,
  );
}

// The planner's week plan and spaced review (#84c). The API decides the
// learner and every date; the client sends only the minutes or the action.
const parseWeek = (value: unknown) =>
  weekResponseSchema.safeParse(value).data ?? null;
const parseReviewItem = (value: unknown) =>
  reviewItemResponseSchema.safeParse(value).data ?? null;
export function saveWeekPlan(minutes: number[] | null) {
  return studyRequest(
    '/v1/habits/week-plan',
    { method: 'PUT', body: { minutes } },
    parseWeek,
  );
}
export function saveReview(lessonKey: string, action: ReviewAction) {
  return studyRequest(
    `/v1/habits/review-schedule/${encodeURIComponent(lessonKey)}`,
    { method: 'POST', body: action },
    parseReviewItem,
  );
}

export type CheckError = StudyError | 'tooLarge';
export type CheckResult =
  { ok: true; data: CheckJobResponse } | { ok: false; error: CheckError };

// Browser check jobs. The API decides the owner, the limits and every state;
// a result is unverified feedback only.
async function checkRequest(path: string, body: object): Promise<CheckResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return { ok: false, error: 'notFound' };
    if (response.status === 409) return { ok: false, error: 'conflict' };
    if (response.status === 413) return { ok: false, error: 'tooLarge' };
    if (response.status === 429) return { ok: false, error: 'rateLimited' };
    if (!response.ok)
      return { ok: false, error: errorKindForStatus(response.status) };
    const data = checkJobResponseSchema.safeParse(
      await response.json().catch(() => null),
    ).data;
    return data ? { ok: true, data } : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}

export function createCheckJob(submissionId: string, contentBytes: number) {
  return checkRequest('/v1/check-jobs', { submissionId, contentBytes });
}
export function reportCheckJob(id: string, report: GradingReport) {
  return checkRequest(
    `/v1/check-jobs/${encodeURIComponent(id)}/result`,
    report,
  );
}

// Read-only views (habits, progress) for the current session's learner. The API decides
// the learner from the token; nothing is sent besides it.
async function getRequest<T>(
  path: string,
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
): Promise<ApiResult<T>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(`/v1/${path}`, base), {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok)
      return { ok: false, error: errorKindForStatus(response.status) };
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
export const getReviewQueue = () =>
  getRequest('habits/review-queue', reviewQueueResponseSchema);
export const getEta = () => getRequest('habits/eta', etaResponseSchema);
export const getWeeklySummary = () =>
  getRequest('habits/weekly-summary', weeklySummaryResponseSchema);
export const getPlan = () => getRequest('habits/plan', planResponseSchema);
export const getProgress = () => getRequest('progress', progressResponseSchema);
export const getChallenges = () =>
  getRequest('challenges', challengesResponseSchema);
export const getRewards = () => getRequest('rewards', rewardsResponseSchema);
export const getStreak = () => getRequest('streak', streakResponseSchema);
export const getWeek = () => getRequest('habits/week', weekResponseSchema);
export const getReviewSchedule = () =>
  getRequest('habits/review-schedule', reviewScheduleResponseSchema);
export const getMilestones = () =>
  getRequest('rewards/milestones', milestonesResponseSchema);

// Community (B033). The API decides the learner, the 50% gate and every
// write; the client sends only the alias and the explicit opt-in.
export type CommunityError =
  | 'unauthenticated'
  | 'unavailable'
  | 'failed'
  | 'invalid_alias'
  | 'alias_taken'
  | 'below_threshold'
  | 'already_joined'
  | 'not_joined'
  | 'member_not_found'
  | 'invalid_target'
  | 'already_friends'
  | 'incoming_request_exists'
  | 'request_limit'
  | 'request_not_found'
  | 'not_friends'
  | 'challenge_exists'
  | 'incoming_challenge_exists'
  | 'challenge_limit'
  | 'challenge_not_found'
  | 'rate_limited'
  | 'community_not_joined'
  | 'community_suspended'
  | 'showcase_not_eligible'
  | 'showcase_entry_not_found'
  | 'showcase_removed'
  | 'showcase_hidden'
  | 'showcase_on_hold';
export type CommunityResult<T> =
  { ok: true; data: T } | { ok: false; error: CommunityError };
const communityCodes: CommunityError[] = [
  'invalid_alias',
  'alias_taken',
  'below_threshold',
  'already_joined',
  'not_joined',
  'member_not_found',
  'invalid_target',
  'already_friends',
  'incoming_request_exists',
  'request_limit',
  'request_not_found',
  'not_friends',
  'challenge_exists',
  'incoming_challenge_exists',
  'challenge_limit',
  'challenge_not_found',
  'rate_limited',
  'community_not_joined',
  'community_suspended',
  'showcase_not_eligible',
  'showcase_entry_not_found',
  'showcase_removed',
  'showcase_hidden',
  'showcase_on_hold',
];

async function communityRequest<T>(
  path: string,
  init: { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: object },
  schema?: { safeParse(value: unknown): { success: boolean; data?: T } },
): Promise<CommunityResult<T | null>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body && { 'content-type': 'application/json' }),
      },
      ...(init.body && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = communityCodes.find((c) => c === code);
      if (known) return { ok: false, error: known };
      const kind = errorKindForStatus(response.status);
      return { ok: false, error: kind === 'invalid' ? 'failed' : kind };
    }
    if (!schema) return { ok: true, data: null };
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
export const getCommunity = () =>
  communityRequest<CommunityStatus>(
    '/v1/community',
    { method: 'GET' },
    communityStatusSchema,
  );
export const getLeaderboard = () =>
  communityRequest<LeaderboardResponse>(
    '/v1/community/leaderboard?limit=50&offset=0',
    { method: 'GET' },
    leaderboardResponseSchema,
  );
export const joinCommunity = (alias: string) =>
  communityRequest('/v1/community/join', {
    method: 'POST',
    body: { consent: true, alias },
  });
export const changeCommunityAlias = (alias: string) =>
  communityRequest('/v1/community/alias', { method: 'PUT', body: { alias } });
export const withdrawCommunity = () =>
  communityRequest('/v1/community', { method: 'DELETE' });

// Friends, blocks and reports (#34, 34a): one function per route. Aliases and
// request ids are path-encoded; the API decides who the learner is.
const aliasPath = (alias: string) => encodeURIComponent(alias);
export const getFriends = () =>
  communityRequest<FriendsResponse>(
    '/v1/community/friends',
    { method: 'GET' },
    friendsResponseSchema,
  );
export const findCommunityMember = (alias: string) =>
  communityRequest<MemberSearchResponse>(
    `/v1/community/members?alias=${encodeURIComponent(alias)}`,
    { method: 'GET' },
    memberSearchResponseSchema,
  );
export const sendFriendRequest = (alias: string) =>
  communityRequest(
    '/v1/community/friend-requests',
    { method: 'POST', body: { alias } },
    friendRequestCreatedSchema,
  );
export const answerFriendRequest = (id: string, accept: boolean) =>
  communityRequest(
    `/v1/community/friend-requests/${encodeURIComponent(id)}/${accept ? 'accept' : 'decline'}`,
    { method: 'POST' },
  );
export const cancelFriendRequest = (id: string) =>
  communityRequest(`/v1/community/friend-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
export const removeFriend = (alias: string) =>
  communityRequest(`/v1/community/friends/${aliasPath(alias)}`, {
    method: 'DELETE',
  });
export const blockMember = (alias: string) =>
  communityRequest('/v1/community/blocks', {
    method: 'POST',
    body: { alias },
  });
export const unblockMember = (alias: string) =>
  communityRequest(`/v1/community/blocks/${aliasPath(alias)}`, {
    method: 'DELETE',
  });
export const reportMember = (
  alias: string,
  reason: ReportReason,
  details?: string,
) =>
  communityRequest('/v1/community/reports', {
    method: 'POST',
    body: { alias, reason, ...(details && { details }) },
  });

// Friend challenges (#123): one function per route. The client sends only the
// friend's alias and the challenge key; the API decides the period, version
// and target. Challenge ids are path-encoded.
const challengePath = (id: string) =>
  `/v1/community/challenges/${encodeURIComponent(id)}`;
export const getFriendChallenges = () =>
  communityRequest<FriendChallengesResponse>(
    '/v1/community/challenges',
    { method: 'GET' },
    friendChallengesResponseSchema,
  );
export const sendFriendChallenge = (alias: string, key: string) =>
  communityRequest(
    '/v1/community/challenges',
    { method: 'POST', body: { alias, key } },
    friendChallengeCreatedSchema,
  );
export const acceptFriendChallenge = (id: string) =>
  communityRequest(`${challengePath(id)}/accept`, { method: 'POST' });
export const declineFriendChallenge = (id: string) =>
  communityRequest(`${challengePath(id)}/decline`, { method: 'POST' });
export const cancelFriendChallenge = (id: string) =>
  communityRequest(challengePath(id), { method: 'DELETE' });

// Project showcase (#124): one function per route. The API decides who the
// learner is and whether the project passed review; the client sends only
// the submission or entry the learner picked, path-encoded.
const showcasePageSize = 20;
export const getShowcase = (offset = 0) =>
  communityRequest<ShowcaseListResponse>(
    `/v1/community/showcase?limit=${showcasePageSize}&offset=${offset}`,
    { method: 'GET' },
    showcaseListResponseSchema,
  );
export const getMyShowcase = () =>
  communityRequest<ShowcaseMineResponse>(
    '/v1/community/showcase/mine',
    { method: 'GET' },
    showcaseMineResponseSchema,
  );
export const publishShowcase = (submissionId: string) =>
  communityRequest(
    '/v1/community/showcase',
    { method: 'POST', body: { submissionId } },
    showcasePublishResponseSchema,
  );
export const unpublishShowcase = (entryId: string) =>
  communityRequest(`/v1/community/showcase/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
  });
export const reportShowcaseEntry = (
  entryId: string,
  reason: ReportReason,
  details?: string,
) =>
  communityRequest(
    `/v1/community/showcase/${encodeURIComponent(entryId)}/report`,
    { method: 'POST', body: { reason, ...(details && { details }) } },
  );

// In-app notifications (#38, 38b): the five 38a routes. The API decides the
// learner from the token; the client sends only the switch that changed or
// the notice id (path-encoded).
export type NotificationError =
  | 'unauthenticated'
  | 'unavailable'
  | 'failed'
  | 'not_found'
  | 'rate_limited'
  | 'invalid_request';
export type NotificationResult<T> =
  { ok: true; data: T } | { ok: false; error: NotificationError };
const notificationCodes: NotificationError[] = [
  'not_found',
  'rate_limited',
  'invalid_request',
];
const notificationStatus: Partial<Record<number, NotificationError>> = {
  400: 'invalid_request',
  401: 'unauthenticated',
  404: 'not_found',
  429: 'rate_limited',
  503: 'unavailable',
};

async function notificationRequest<T>(
  path: string,
  init: { method: 'GET' | 'POST' | 'PATCH'; body?: object },
  schema?: { safeParse(value: unknown): { success: boolean; data?: T } },
): Promise<NotificationResult<T | null>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  try {
    const response = await fetch(new URL(path, base), {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body && { 'content-type': 'application/json' }),
      },
      ...(init.body && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = notificationCodes.find((c) => c === code);
      return {
        ok: false,
        error: known ?? notificationStatus[response.status] ?? 'failed',
      };
    }
    if (!schema) return { ok: true, data: null };
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'unavailable' };
  }
}
// With a schema, notificationRequest is ok only with parsed (object) data,
// so these results are never ok(null); this only narrows the type.
const parsed = <T>(result: NotificationResult<T | null>) =>
  result as NotificationResult<T>;
export const getNotificationPreferences = async () =>
  parsed(
    await notificationRequest<NotificationPreferencesResponse>(
      '/v1/notification-preferences',
      { method: 'GET' },
      notificationPreferencesResponseSchema,
    ),
  );
export const setNotificationPreference = async (
  patch: NotificationPreferencesPatch,
) =>
  parsed(
    await notificationRequest<NotificationPreferencesResponse>(
      '/v1/notification-preferences',
      { method: 'PATCH', body: patch },
      notificationPreferencesResponseSchema,
    ),
  );
export const getNotifications = async () =>
  parsed(
    await notificationRequest<NotificationsResponse>(
      '/v1/notifications',
      { method: 'GET' },
      notificationsResponseSchema,
    ),
  );
export const markNotificationRead = (id: string) =>
  notificationRequest<null>(
    `/v1/notifications/${encodeURIComponent(id)}/read`,
    {
      method: 'POST',
    },
  );
export const markAllNotificationsRead = () =>
  notificationRequest<null>('/v1/notifications/read-all', { method: 'POST' });

// Unofficial Full Track certificate (#36, 36a). The API decides the learner,
// the 100% check and the code; the client sends only the typed name.
export type CertificateError =
  | 'unauthenticated'
  | 'unavailable'
  | 'failed'
  | 'not_eligible'
  | 'invalid_request'
  | 'rate_limited'
  | 'certificate_revoked'
  | 'certificate_not_issued'
  | 'certificate_share_stale'
  | 'certificate_share_changed'
  // Round 6: a share change whose answer was lost; it may or may not have
  // gone through.
  | 'unknown';
export type CertificateResult<T> =
  { ok: true; data: T } | { ok: false; error: CertificateError };
const certificateCodes: CertificateError[] = [
  'not_eligible',
  'invalid_request',
  'rate_limited',
  'certificate_revoked',
  'certificate_not_issued',
  'certificate_share_stale',
  'certificate_share_changed',
];
const certificatePaths = {
  GET: '/v1/certificates/me',
  POST: '/v1/certificates',
  // The learner's public link switch (#128, 36c).
  PUT: '/v1/certificates/me/share',
} as const;

async function certificateRequest<T>(
  init:
    | { method: 'GET' }
    | { method: 'POST'; body: object }
    | { method: 'PUT'; body: object },
  schema: { safeParse(value: unknown): { success: boolean; data?: T } },
): Promise<CertificateResult<T>> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return { ok: false, error: 'unavailable' };
  const token = await sessionToken();
  if (!token) return { ok: false, error: 'unauthenticated' };
  // Round 6: a share change (PUT) whose answer was lost may still have
  // committed: a network error or timeout, a server or gateway error other
  // than the API's own 503 service_unavailable, or a 2xx body that does not
  // parse. Those are 'unknown', so the view reloads /me instead of keeping
  // its old state. GET and POST keep their kinds.
  const lost = (kind: CertificateError): CertificateError =>
    init.method === 'PUT' ? 'unknown' : kind;
  try {
    const response = await fetch(new URL(certificatePaths[init.method], base), {
      method: init.method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.method !== 'GET' && {
          'content-type': 'application/json',
        }),
      },
      ...(init.method !== 'GET' && { body: JSON.stringify(init.body) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const code = problemDetailsSchema.safeParse(
        await response.json().catch(() => null),
      ).data?.code;
      const known = certificateCodes.find((c) => c === code);
      if (known) return { ok: false, error: known };
      const kind = errorKindForStatus(response.status);
      const error = kind === 'invalid' ? 'failed' : kind;
      return {
        ok: false,
        error:
          response.status >= 500 && code !== 'service_unavailable'
            ? lost(error)
            : error,
      };
    }
    const result = schema.safeParse(await response.json().catch(() => null));
    return result.success && result.data !== undefined
      ? { ok: true, data: result.data }
      : { ok: false, error: lost('failed') };
  } catch {
    return { ok: false, error: lost('unavailable') };
  }
}
export const getCertificate = () =>
  certificateRequest<CertificateMeResponse>(
    { method: 'GET' },
    certificateMeResponseSchema,
  );
export const issueCertificate = (printedName: string) =>
  certificateRequest<CertificateIssueResponse>(
    { method: 'POST', body: { printedName } },
    certificateIssueResponseSchema,
  );
// Turns the learner's public link on or off (#128, 36c). The update names
// the certificate the page showed and, when turning off, the link it showed
// (round 5), so the API refuses a stale page (certificate_share_stale) or a
// link that changed meanwhile (certificate_share_changed). The share code in
// the answer is the learner's own; no code is ever logged.
export const setCertificateShare = (update: CertificateShareUpdate) =>
  certificateRequest<CertificateShareResponse>(
    { method: 'PUT', body: update },
    certificateShareResponseSchema,
  );

// Public verification (#36, 36a). Never sends the visitor's session token:
// the answer is the same for everyone. The code is never logged.
export type CertificateVerifyResult =
  CertificateVerifyResponse | 'not_found' | 'rate_limited' | 'unavailable';
export async function verifyCertificate(
  code: string,
): Promise<CertificateVerifyResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return 'unavailable';
  try {
    const response = await fetch(
      new URL(`/v1/certificates/verify/${encodeURIComponent(code)}`, base),
      { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) },
    );
    if (response.status === 404) return 'not_found';
    if (response.status === 429) return 'rate_limited';
    if (!response.ok) return 'unavailable';
    const result = certificateVerifyResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    return result.success ? result.data : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

// A shared certificate link (#128, 36c). Like verifyCertificate: never sends
// the visitor's session token, and the share code is never logged.
export async function viewSharedCertificate(
  code: string,
): Promise<CertificateVerifyResult> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return 'unavailable';
  try {
    const response = await fetch(
      new URL(`/v1/certificates/share/${encodeURIComponent(code)}`, base),
      { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) },
    );
    if (response.status === 404) return 'not_found';
    if (response.status === 429) return 'rate_limited';
    if (!response.ok) return 'unavailable';
    const result = certificateVerifyResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    return result.success ? result.data : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

// Does the API answer yet (#179)? The dashboard's waking panel asks while a
// stopped server starts. /health is public and reads no data, so this sends
// no session. Every failure is 'down'; it never throws.
export async function probeApi(): Promise<'up' | 'down' | 'notConfigured'> {
  const base = process.env.NEXT_PUBLIC_API_URL;
  if (!base) return 'notConfigured';
  try {
    const response = await fetch(new URL('/health', base), {
      cache: 'no-store',
      signal: AbortSignal.timeout(wakeProbeTimeoutMs),
    });
    if (response.status !== 200) return 'down';
    const body: unknown = await response.json();
    return healthResponseSchema.safeParse(body).success ? 'up' : 'down';
  } catch {
    return 'down';
  }
}
