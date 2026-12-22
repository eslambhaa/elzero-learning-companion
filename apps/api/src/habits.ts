import type {
  HabitsStore,
  PreferenceStore,
  StreakStore,
} from '@elzero/database';
import {
  buildPlan,
  etaResponseSchema,
  isReturningLearner,
  planResponseSchema,
  problemDetailsSchema,
  reviewQueueResponseSchema,
  weeklySummaryResponseSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

const errors = {
  unauthenticated: [401, 'Sign in to continue.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'Habits are not configured.'],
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

// Read-only return-flow views for the verified token's user. Any id in the
// query is ignored; nothing is written and nothing grants XP. The weekly
// summary's streak comes from the same store and rules as GET /v1/streak.
export function registerHabits(
  v1: FastifyInstance,
  store: HabitsStore | null,
  preferences: PreferenceStore | null,
  streak: StreakStore | null = null,
) {
  const read = <T>(
    path: string,
    handler: (
      userId: string,
      nowMs: number,
      request: FastifyRequest,
    ) => Promise<T>,
  ) =>
    v1.get(`/habits/${path}`, async (request, reply) => {
      const userId = request.userId;
      if (!userId) return reject(request, reply, 'unauthenticated');
      if (!store) return reject(request, reply, 'service_unavailable');
      try {
        return await handler(userId, Date.now(), request);
      } catch {
        // Learner data stays out of the log.
        request.log.error(
          { category: 'habits_read_failed' },
          'habits request failed',
        );
        return reject(request, reply, 'internal_error');
      }
    });
  const saved = async (userId: string) =>
    preferences ? await preferences.get(userId) : null;

  read('review-queue', async (userId) => {
    if (!store) throw new Error('Habits are not configured.');
    const [entries, prefs] = await Promise.all([
      store.reviewQueue(userId),
      saved(userId),
    ]);
    const arabic = prefs?.locale === 'ar';
    return reviewQueueResponseSchema.parse({
      items: entries.map((entry) => ({
        lessonKey: entry.lessonKey,
        title: arabic
          ? (entry.titleAr ?? entry.titleEn)
          : (entry.titleEn ?? entry.titleAr),
        updatedAt: entry.updatedAt.toISOString(),
      })),
    });
  });

  read('eta', async (userId) => {
    if (!store) throw new Error('Habits are not configured.');
    return etaResponseSchema.parse(await store.eta(userId));
  });

  read('weekly-summary', async (userId, nowMs, request) => {
    if (!store) throw new Error('Habits are not configured.');
    const prefs = await saved(userId);
    // A failing streak read never fails the summary: it degrades to null.
    const streakOf = async () => {
      if (!streak) return null;
      try {
        const summary = await streak.streakFor(
          userId,
          prefs?.timeZone,
          new Date(nowMs),
        );
        return summary.current === null || summary.current === undefined
          ? null
          : { current: summary.current, longest: summary.longest };
      } catch {
        // Learner data stays out of the log.
        request.log.error({ category: 'streak_failed' }, 'streak read failed');
        return null;
      }
    };
    const [week, current] = await Promise.all([
      store.weeklySummary(userId, {
        timeZone: prefs?.timeZone ?? 'UTC',
      }),
      streakOf(),
    ]);
    return weeklySummaryResponseSchema.parse({
      completedItems: week.completedItems,
      timerMinutes: week.timerMinutes,
      streak: current,
      evidence: week.evidence,
      from: week.from.toISOString(),
      to: week.to.toISOString(),
      returning: isReturningLearner({
        lastActiveAtMs: week.lastActiveAt?.getTime() ?? null,
        nowMs,
      }),
    });
  });

  read('plan', async (userId) => {
    if (!store) throw new Error('Habits are not configured.');
    const [courses, prefs] = await Promise.all([
      store.openCourses(userId),
      saved(userId),
    ]);
    return planResponseSchema.parse({
      items: buildPlan({
        courses,
        tasksGoal: prefs?.dailyTasksGoal ?? null,
        minutesGoal: prefs?.dailyMinutesGoal ?? null,
      }),
    });
  });
}
