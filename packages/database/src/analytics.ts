import { sql } from 'drizzle-orm';
import {
  analyticsConfig,
  type AnalyticsCell,
  type AnalyticsFunnel,
  type AnalyticsResponse,
} from '@elzero/shared';
import type { Database } from './index.js';

// Product analytics (#39, 39a). The three analytics_private functions of
// migration 0029 decide the admin again, enforce the minimum cell size and
// the staff exclusion, and return aggregates only. The store calls them in
// one read-only, repeatable-read transaction with the server's time and the
// analyticsConfig values, so a read writes nothing and sees one snapshot,
// under a statement timeout of 15 seconds.
// Known refusals become an AnalyticsError with a fixed code; anything else
// is one generic error, so no id, SQL or value reaches a log.

export type AnalyticsFailure = 'forbidden' | 'invalid' | 'unavailable';
export class AnalyticsError extends Error {
  constructor(readonly code: AnalyticsFailure) {
    super(code);
  }
}

export type AnalyticsReport = Pick<
  AnalyticsResponse,
  'activation' | 'retention' | 'version' | 'stages' | 'excludedOtherVersion'
>;
export type AnalyticsStore = {
  read(
    actor: string,
    options: { asOf: Date; weeks: number },
  ): Promise<AnalyticsReport>;
};

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// The fixed messages raised in SQL, by store code.
const messages: Record<string, AnalyticsFailure> = {
  admin_forbidden: 'forbidden',
  analytics_invalid: 'invalid',
  'conflicting publications': 'unavailable',
};
function failureOf(error: unknown): AnalyticsFailure | null {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if (Object.hasOwn(messages, e.message)) return messages[e.message];
  }
  return null;
}

// jsonb comes back parsed from postgres-js and as text from some drivers.
const json = (value: unknown): unknown =>
  typeof value === 'string' ? JSON.parse(value) : value;
const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid analytics record.');
  return value as Record<string, unknown>;
};
const list = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new Error('Invalid analytics record.');
  return value;
};
const cell = (value: unknown): AnalyticsCell => {
  const c = record(value);
  if (c.suppressed === true) return { value: null, suppressed: true };
  return { value: Number(c.value), suppressed: false };
};
const maybeCell = (value: unknown) => (value == null ? null : cell(value));
const rate = (value: unknown) => (value == null ? null : Number(value));
const text = (value: unknown) => (value == null ? null : String(value));
const funnel = (value: unknown): AnalyticsFunnel => {
  const f = record(value);
  return {
    signedUp: cell(f.signedUp),
    onboardingCompleted: cell(f.onboardingCompleted),
    anyLearningAction: cell(f.anyLearningAction),
    activated: maybeCell(f.activated),
    activationRate: rate(f.activationRate),
  };
};

export function createAnalyticsStore(db: Database): AnalyticsStore {
  return {
    async read(actor, { asOf, weeks }) {
      if (typeof actor !== 'string' || !uuid.test(actor))
        throw new AnalyticsError('forbidden');
      if (
        !(asOf instanceof Date) ||
        Number.isNaN(asOf.getTime()) ||
        !Number.isInteger(weeks)
      )
        throw new AnalyticsError('invalid');
      const a = actor.toLowerCase();
      const at = asOf.toISOString();
      const { minCell, inactiveDays } = analyticsConfig;
      let rows: { activation: unknown; retention: unknown; stages: unknown };
      try {
        rows = await db.transaction(
          async (tx) => {
            // A bound on one read, so a slow aggregate cannot hold a pooled
            // connection; a timeout is the same generic failure as any other.
            await tx.execute(sql`set local statement_timeout = '15s'`);
            const [row] = await tx
              .select({
                activation: sql<unknown>`analytics_private.activation(${a}::uuid, ${at}::timestamptz, ${weeks}::integer, ${minCell}::integer)`,
                retention: sql<unknown>`analytics_private.retention(${a}::uuid, ${at}::timestamptz, ${weeks}::integer, ${minCell}::integer)`,
                stages: sql<unknown>`analytics_private.stage_funnel(${a}::uuid, ${at}::timestamptz, ${inactiveDays}::integer, ${minCell}::integer)`,
              })
              .from(sql`(select 1) as one`);
            if (!row) throw new Error('Analytics read failed.');
            return row;
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
      } catch (error) {
        const code = failureOf(error);
        if (code) throw new AnalyticsError(code);
        throw new Error('Analytics read failed.');
      }
      const activation = record(json(rows.activation));
      const retention = record(json(rows.retention));
      const stages = record(json(rows.stages));
      const version = stages.version == null ? null : record(stages.version);
      return {
        activation: {
          total: funnel(activation.total),
          cohorts: list(activation.cohorts).map((value) => ({
            weekStart: String(record(value).weekStart),
            ...funnel(value),
          })),
        },
        retention: {
          cohorts: list(retention.cohorts).map((value) => {
            const c = record(value);
            return {
              weekStart: String(c.weekStart),
              size: cell(c.size),
              weeks: list(c.weeks).map((week) => {
                const w = record(week);
                return {
                  offset: Number(w.offset) as 1 | 2 | 4 | 8,
                  retained: maybeCell(w.retained),
                  rate: rate(w.rate),
                };
              }),
            };
          }),
        },
        version: version && { label: String(version.label) },
        stages: list(stages.stages).map((value) => {
          const s = record(value);
          return {
            key: String(s.key),
            titleAr: text(s.titleAr),
            titleEn: text(s.titleEn),
            reached: cell(s.reached),
            finished: cell(s.finished),
            inProgress: cell(s.inProgress),
            dropped: cell(s.dropped),
            dropoutRate: rate(s.dropoutRate),
          };
        }),
        excludedOtherVersion: cell(stages.excludedOtherVersion),
      };
    },
  };
}
