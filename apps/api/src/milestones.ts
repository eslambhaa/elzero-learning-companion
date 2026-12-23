import type {
  MilestoneStore,
  PreferenceStore,
  ProgressStore,
  StreakStore,
} from '@elzero/database';
import {
  milestoneBadgeConfig,
  milestonesReached,
  milestonesResponseSchema,
  problemDetailsSchema,
} from '@elzero/shared';
import type {
  FastifyBaseLogger,
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from 'fastify';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Milestone badges are not available.'],
} as const;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: keyof typeof errors,
) {
  const [status, message] = errors[code];
  return reply
    .code(status)
    .send(problemDetailsSchema.parse({ code, message, requestId: request.id }));
}

// SQLSTATEs of a database without migration 0038 (missing table, schema or
// function).
const missing = new Set(['42P01', '3F000', '42883']);
function isMissing(error: unknown) {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && missing.has(code)) return true;
  }
  return false;
}

type Recorder = Pick<MilestoneStore, 'record'>;

// Records the Full Track thresholds reached by the server's own percentage,
// best-effort (D7): a failure is logged by category only and never fails the
// caller. Without a version or a percent nothing is recorded.
export async function recordMilestones(
  milestones: Recorder | null,
  log: FastifyBaseLogger,
  userId: string,
  version: string | null | undefined,
  percent: number | null | undefined,
) {
  if (!milestones || !version || percent === null || percent === undefined)
    return;
  const reached = milestonesReached(percent);
  if (reached.length === 0) return;
  try {
    await milestones.record(userId, reached, version);
  } catch {
    // Learner data stays out of the log.
    log.error(
      { category: 'milestones_record_failed' },
      'milestone record failed',
    );
  }
}

// Milestone badges (#84c) for the verified token's user. Recorded milestones
// are kept once reached; the 7-day streak badge is derived from the longest
// run of server-verified days, so it is never stored and never lost. Badges
// give no XP.
export function registerMilestones(
  v1: FastifyInstance,
  milestones: MilestoneStore | null,
  progress: ProgressStore | null,
  streak: StreakStore | null,
  preferences: PreferenceStore | null,
) {
  v1.get('/rewards/milestones', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!milestones) return reject(request, reply, 'service_unavailable');
    if (progress) {
      try {
        const full = await progress.fullTrack(userId);
        await recordMilestones(
          milestones,
          request.log,
          userId,
          full?.version,
          full?.percent,
        );
      } catch {
        request.log.error(
          { category: 'milestones_record_failed' },
          'milestone record failed',
        );
      }
    }
    let recorded;
    try {
      recorded = await milestones.list(userId);
    } catch (error) {
      request.log.error(
        { category: 'milestones_failed' },
        'milestones read failed',
      );
      return reject(
        request,
        reply,
        isMissing(error) ? 'service_unavailable' : 'internal_error',
      );
    }
    let badge: { days: 7; earned: boolean } | null = null;
    if (streak) {
      try {
        const saved = preferences ? await preferences.get(userId) : null;
        const summary = await streak.streakFor(
          userId,
          saved?.timeZone,
          new Date(),
        );
        badge = {
          days: milestoneBadgeConfig.streakDays,
          earned: summary.longest >= milestoneBadgeConfig.streakDays,
        };
      } catch {
        request.log.error({ category: 'streak_failed' }, 'streak read failed');
        badge = null;
      }
    }
    const at = new Map(
      recorded.map((row) => [
        Number(row.threshold),
        new Date(row.recordedAt).toISOString(),
      ]),
    );
    try {
      return milestonesResponseSchema.parse({
        configVersion: milestoneBadgeConfig.version,
        milestones: milestoneBadgeConfig.thresholds.map((threshold) => ({
          threshold,
          recordedAt: at.get(threshold) ?? null,
        })),
        streak: badge,
      });
    } catch {
      request.log.error(
        { category: 'milestones_failed' },
        'milestones read failed',
      );
      return reject(request, reply, 'internal_error');
    }
  });
}
