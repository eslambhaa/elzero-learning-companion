import type { PlannerStore, PreferenceStore } from '@elzero/database';
import {
  addDays,
  contentKeySchema,
  localDay,
  nextReview,
  problemDetailsSchema,
  resolveTimeZone,
  reviewActionSchema,
  reviewItemResponseSchema,
  reviewScheduleConfig,
  reviewScheduleResponseSchema,
  weekPlanPutSchema,
  weekResponseSchema,
} from '@elzero/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  createWriteLimit,
  PLANNER_WRITES_PER_WINDOW,
  type WriteLimitResult,
} from './write-limit.js';

const errors = {
  invalid_request: [400, 'The request is invalid.'],
  unauthenticated: [401, 'Sign in to continue.'],
  review_not_flagged: [404, 'This lesson is not in your review list.'],
  review_changed: [409, 'This review item changed; showing the latest.'],
  rate_limited: [429, 'Please try again later.'],
  internal_error: [500, 'Something went wrong.'],
  service_unavailable: [503, 'The planner is not available.'],
} as const;

function reject(
  request: FastifyRequest,
  reply: FastifyReply,
  code: keyof typeof errors,
  details?: unknown,
) {
  const [status, message] = errors[code];
  return reply.code(status).send(
    problemDetailsSchema.parse({
      code,
      message,
      requestId: request.id,
      ...(details !== undefined && { details }),
    }),
  );
}

// Lists only field paths and issue codes, so input values are never echoed.
const issuesAt = (
  prefix: string,
  result: { error?: { issues: { path: PropertyKey[]; code: string }[] } },
) =>
  (result.error?.issues ?? []).map((issue) => ({
    path: [prefix, ...issue.path.map(String)].join('.'),
    code: issue.code,
  }));

// SQLSTATEs of a database without migration 0038 (missing table, schema or
// function) and of the documented pause (a revoked privilege).
const missing = new Set(['42P01', '3F000', '42883']);
const refused = '42501';
function sqlStateOf(error: unknown) {
  const codes = new Set<string>();
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') codes.add(code);
  }
  return codes;
}
const unavailable = (error: unknown, write: boolean) => {
  const codes = sqlStateOf(error);
  return (
    [...codes].some((code) => missing.has(code)) ||
    (write && codes.has(refused))
  );
};

export type PlannerLimit = { check(user: string): WriteLimitResult };

// The week plan, spaced-review schedule and their writes (#84c), for the
// verified token's user only. Ids in the query or body are ignored. "Today"
// is the learner's local date in their saved time zone. Both writes share
// one per-learner limit, admitted before any store call.
export function registerPlanner(
  v1: FastifyInstance,
  planner: PlannerStore | null,
  preferences: PreferenceStore | null,
  limit: PlannerLimit = createWriteLimit({
    maxPerWindow: PLANNER_WRITES_PER_WINDOW,
  }),
) {
  const saved = async (userId: string) =>
    preferences ? await preferences.get(userId) : null;
  const failed = (
    request: FastifyRequest,
    reply: FastifyReply,
    error: unknown,
    write: boolean,
  ) => {
    // Learner data (keys, minutes, dates, ids) stays out of the log.
    request.log.error(
      { category: write ? 'planner_write_failed' : 'planner_read_failed' },
      write ? 'planner write failed' : 'planner read failed',
    );
    return reject(
      request,
      reply,
      unavailable(error, write) ? 'service_unavailable' : 'internal_error',
    );
  };
  const admit = (request: FastifyRequest, reply: FastifyReply) => {
    const result = limit.check(request.userId!);
    if ('ok' in result) return null;
    reply.header('Retry-After', String(result.retryAfterSeconds));
    return reject(request, reply, 'rate_limited');
  };
  const weekFor = async (userId: string, store: PlannerStore) => {
    const prefs = await saved(userId);
    return weekResponseSchema.parse(
      await store.week(userId, { timeZone: resolveTimeZone(prefs?.timeZone) }),
    );
  };

  v1.get('/habits/week', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!planner) return reject(request, reply, 'service_unavailable');
    try {
      return await weekFor(userId, planner);
    } catch (error) {
      return failed(request, reply, error, false);
    }
  });

  v1.put('/habits/week-plan', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!planner) return reject(request, reply, 'service_unavailable');
    const body = weekPlanPutSchema.safeParse(request.body);
    if (!body.success)
      return reject(request, reply, 'invalid_request', issuesAt('body', body));
    const limited = admit(request, reply);
    if (limited) return limited;
    try {
      await planner.saveWeekPlan(userId, body.data.minutes);
    } catch (error) {
      return failed(request, reply, error, true);
    }
    try {
      return await weekFor(userId, planner);
    } catch (error) {
      return failed(request, reply, error, false);
    }
  });

  v1.get('/habits/review-schedule', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!planner) return reject(request, reply, 'service_unavailable');
    try {
      const prefs = await saved(userId);
      const today = localDay(resolveTimeZone(prefs?.timeZone), Date.now()).date;
      const items = await planner.reviewSchedule(
        userId,
        today,
        prefs?.locale === 'ar' ? 'ar' : 'en',
      );
      return reviewScheduleResponseSchema.parse({
        configVersion: reviewScheduleConfig.version,
        today,
        items: items.map((item) => ({
          lessonKey: item.lessonKey,
          title: item.title,
          step: item.step,
          dueOn: item.dueOn,
          lastReviewedOn: item.lastReviewedOn,
        })),
      });
    } catch (error) {
      return failed(request, reply, error, false);
    }
  });

  v1.post('/habits/review-schedule/:lessonKey', async (request, reply) => {
    const userId = request.userId;
    if (!userId) return reject(request, reply, 'unauthenticated');
    if (!planner) return reject(request, reply, 'service_unavailable');
    const key = contentKeySchema.safeParse(
      (request.params as { lessonKey?: unknown }).lessonKey,
    );
    const body = reviewActionSchema.safeParse(request.body);
    if (!key.success || !body.success)
      return reject(request, reply, 'invalid_request', [
        ...issuesAt('params.lessonKey', key),
        ...issuesAt('body', body),
      ]);
    const limited = admit(request, reply);
    if (limited) return limited;
    try {
      const prefs = await saved(userId);
      const today = localDay(resolveTimeZone(prefs?.timeZone), Date.now()).date;
      const action = body.data;
      let input;
      if (action.action === 'reviewed') {
        const next = nextReview(action.step, today);
        input = {
          expectedStep: action.step,
          newStep: next.step,
          dueOn: next.dueOn,
          reviewedOn: today,
        };
      } else {
        const latest = addDays(today, reviewScheduleConfig.rescheduleMaxDays);
        if (action.dueOn < today || action.dueOn > latest)
          return reject(request, reply, 'invalid_request', [
            { path: 'body.dueOn', code: 'out_of_range' },
          ]);
        input = {
          expectedStep: action.step,
          newStep: action.step,
          dueOn: action.dueOn,
          reviewedOn: null,
        };
      }
      const result = await planner.saveReview(userId, key.data, input);
      if (result.outcome === 'not_flagged')
        return reject(request, reply, 'review_not_flagged');
      if (result.outcome === 'changed')
        return reject(request, reply, 'review_changed', {
          step: result.item.step,
          dueOn: result.item.dueOn,
          lastReviewedOn: result.item.lastReviewedOn,
        });
      if (result.outcome !== 'ok') throw new Error('Invalid review request.');
      return reviewItemResponseSchema.parse({
        today,
        item: {
          lessonKey: key.data,
          step: result.item.step,
          dueOn: result.item.dueOn,
          lastReviewedOn: result.item.lastReviewedOn,
        },
      });
    } catch (error) {
      return failed(request, reply, error, true);
    }
  });
}
