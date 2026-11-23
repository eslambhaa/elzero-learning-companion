import { and, eq, gt, isNull, lt, ne, or, sql } from 'drizzle-orm';
import {
  countedSessionSeconds,
  studyTimerConfig,
  unionIntervalSeconds,
  type StudyInterval,
  type StudySessionAction,
} from '@elzero/shared';
import { withUserContext, type Database } from './index.js';
import { studySessions } from './schema.js';

export type StudySessionRecord = {
  id: string;
  state: 'running' | 'paused' | 'ended';
  startedAt: Date;
  endedAt: Date | null;
  accumulatedSeconds: number;
  runningSince: Date | null;
};
export type StudySessionStartResult = {
  outcome: 'created' | 'replayed' | 'conflict';
  session: StudySessionRecord;
};
export type StudySessionTransitionResult =
  | { outcome: 'ok'; session: StudySessionRecord }
  // A missing or foreign session carries no session data. Typed never so
  // callers that check the outcome first can read session directly.
  | { outcome: 'not_found'; session: never };
export type StudyToday = {
  date: string;
  timeZone: string;
  minutes: number;
  tasks: number;
  dayFraction: number;
  session: StudySessionRecord | null;
};

type Row = typeof studySessions.$inferSelect;
type Segment = [string, string];

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// Bounds the stored stretches per session; further resumes are ignored.
const maxSegments = 1000;
const maxSessionsPerDay = 1000;

function checkUser(userId: unknown) {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

// A row as returned by the private functions (to_jsonb).
type StoredSession = {
  id: string;
  user_id: string;
  idempotency_key: string;
  state: Row['state'];
  started_at: string;
  ended_at: string | null;
  accumulated_seconds: number;
  last_resumed_at: string | null;
  hidden_at: string | null;
  segments: Segment[];
  config_version: number;
  created_at: string;
  updated_at: string;
};
type Started = {
  outcome: StudySessionStartResult['outcome'];
  session: StoredSession;
};

const date = (value: string | null) =>
  value === null ? null : new Date(value);
const fromJson = (stored: StoredSession): Row => ({
  id: stored.id,
  userId: stored.user_id,
  idempotencyKey: stored.idempotency_key,
  state: stored.state,
  startedAt: new Date(stored.started_at),
  endedAt: date(stored.ended_at),
  accumulatedSeconds: stored.accumulated_seconds,
  lastResumedAt: date(stored.last_resumed_at),
  hiddenAt: date(stored.hidden_at),
  segments: stored.segments,
  configVersion: stored.config_version,
  createdAt: new Date(stored.created_at),
  updatedAt: new Date(stored.updated_at),
});

const toRecord = (row: Row): StudySessionRecord => ({
  id: row.id,
  state: row.state,
  startedAt: row.startedAt,
  endedAt: row.endedAt,
  accumulatedSeconds: row.accumulatedSeconds,
  runningSince: row.state === 'running' ? row.lastResumedAt : null,
});

// The counted part of the current running stretch, from server times only:
// hidden time counts up to the grace and the session total stays within the
// maximum length.
function openStretch(row: Row, nowMs: number): StudyInterval | null {
  if (row.state !== 'running' || !row.lastResumedAt) return null;
  const startMs = row.lastResumedAt.getTime();
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hiddenForSeconds = row.hiddenAt
    ? Math.max(0, Math.floor((nowMs - row.hiddenAt.getTime()) / 1000))
    : null;
  const room = Math.max(
    0,
    studyTimerConfig.maxSessionSeconds - row.accumulatedSeconds,
  );
  const counted = Math.min(
    countedSessionSeconds({ elapsedSeconds, hiddenForSeconds }),
    room,
  );
  return { startMs, endMs: startMs + counted * 1000 };
}

// Closes the running stretch into the accumulated total and the segments.
function close(row: Row, nowMs: number) {
  const stretch = openStretch(row, nowMs);
  if (!stretch) return {};
  const seconds = (stretch.endMs - stretch.startMs) / 1000;
  return {
    accumulatedSeconds: row.accumulatedSeconds + seconds,
    lastResumedAt: null,
    hiddenAt: null,
    segments:
      seconds > 0
        ? [
            ...row.segments,
            [
              new Date(stretch.startMs).toISOString(),
              new Date(stretch.endMs).toISOString(),
            ] as Segment,
          ]
        : row.segments,
  };
}

function changesFor(
  row: Row,
  action: StudySessionAction,
  now: Date,
): Partial<Row> | null {
  const nowMs = now.getTime();
  if (row.state === 'ended') return null;
  switch (action) {
    case 'pause':
    case 'auto_pause':
      return row.state === 'running'
        ? { ...close(row, nowMs), state: 'paused' }
        : null;
    case 'end':
      return {
        ...close(row, nowMs),
        state: 'ended',
        endedAt: nowMs < row.startedAt.getTime() ? row.startedAt : now,
        lastResumedAt: null,
        hiddenAt: null,
      };
    case 'hide':
      return row.state === 'running' && !row.hiddenAt
        ? { hiddenAt: now }
        : null;
    case 'resume': {
      if (row.state === 'running') {
        if (!row.hiddenAt) return null;
        const graceMs = studyTimerConfig.hiddenGraceSeconds * 1000;
        // Back within the grace: keep counting. Past it, the stretch already
        // stopped at hidden + grace and a new one starts now.
        if (nowMs - row.hiddenAt.getTime() <= graceMs)
          return { hiddenAt: null };
        if (row.segments.length >= maxSegments)
          return { ...close(row, nowMs), state: 'paused' };
        return { ...close(row, nowMs), lastResumedAt: now, hiddenAt: null };
      }
      if (row.segments.length >= maxSegments) return null;
      return { state: 'running', lastResumedAt: now, hiddenAt: null };
    }
  }
}

// Offset of the time zone from UTC at the instant, in milliseconds.
function offsetMs(format: Intl.DateTimeFormat, ms: number) {
  const parts = Object.fromEntries(
    format.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  );
  return local - Math.floor(ms / 1000) * 1000;
}

function zoneFormat(timeZone: string) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// The learner's local day around the instant: its date and UTC bounds.
export function localDay(timeZone: string, nowMs: number) {
  let zone = timeZone;
  let format: Intl.DateTimeFormat;
  try {
    format = zoneFormat(zone);
  } catch {
    zone = 'UTC';
    format = zoneFormat(zone);
  }
  const local = new Date(nowMs + offsetMs(format, nowMs));
  const midnight = (dayOffset: number) => {
    const guess = Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + dayOffset,
    );
    const first = guess - offsetMs(format, guess);
    return guess - offsetMs(format, first);
  };
  return {
    timeZone: zone,
    date: local.toISOString().slice(0, 10),
    startMs: midnight(0),
    endMs: midnight(1),
  };
}

// The stretches a session counted, for daily totals. Rows without stored
// stretches count their accumulated time from the start.
function intervalsOf(row: Row, nowMs: number): StudyInterval[] {
  const intervals = row.segments.map(([start, end]) => ({
    startMs: Date.parse(start),
    endMs: Date.parse(end),
  }));
  const open = openStretch(row, nowMs);
  if (open) intervals.push(open);
  if (intervals.length === 0 && row.accumulatedSeconds > 0) {
    const startMs = row.startedAt.getTime();
    intervals.push({ startMs, endMs: startMs + row.accumulatedSeconds * 1000 });
  }
  return intervals;
}

const notFound = { outcome: 'not_found' } as StudySessionTransitionResult;

const active = (userId: string) =>
  and(eq(studySessions.userId, userId), ne(studySessions.state, 'ended'));

export function createStudySessionStore(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  return {
    // Starts a running session at server time. The same key returns the same
    // session; another key while one is running or paused is a conflict.
    async start(userId: string, key: string): Promise<StudySessionStartResult> {
      checkUser(userId);
      if (typeof key !== 'string' || key.length < 1 || key.length > 128)
        throw new Error('Invalid idempotency key.');
      const at = now().toISOString();
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select({ result: sql<Started>`result` })
          .from(
            sql`study_sessions_private.start_session(${userId}::uuid, ${key}, ${at}::timestamptz, ${studyTimerConfig.version}::integer) as result`,
          );
        const started = row?.result;
        if (!started) throw new Error('Study session was not started.');
        return {
          outcome: started.outcome,
          session: toRecord(fromJson(started.session)),
        };
      });
    },
    // Applies an action to the learner's own session. Unknown and other
    // learners' ids are not_found and change nothing.
    async transition(
      userId: string,
      id: string,
      action: StudySessionAction,
    ): Promise<StudySessionTransitionResult> {
      checkUser(userId);
      if (typeof id !== 'string' || !uuid.test(id)) return notFound;
      return db.transaction(async (tx) => {
        const [locked] = await tx
          .select({ result: sql<StoredSession | null>`result` })
          .from(
            sql`study_sessions_private.lock_session(${userId}::uuid, ${id}::uuid) as result`,
          );
        if (!locked?.result) return notFound;
        const row = fromJson(locked.result);
        const changes = changesFor(row, action, now());
        if (!changes) return { outcome: 'ok', session: toRecord(row) };
        const next = { ...row, ...changes };
        const iso = (value: Date | null) => value?.toISOString() ?? null;
        const [saved] = await tx
          .select({ result: sql<StoredSession>`result` })
          .from(
            sql`study_sessions_private.save_session(${userId}::uuid, ${id}::uuid, ${next.state}, ${next.accumulatedSeconds}::integer, ${iso(next.lastResumedAt)}::timestamptz, ${iso(next.hiddenAt)}::timestamptz, ${iso(next.endedAt)}::timestamptz, ${JSON.stringify(next.segments)}::jsonb) as result`,
          );
        if (!saved?.result) throw new Error('Study session was not saved.');
        return { outcome: 'ok', session: toRecord(fromJson(saved.result)) };
      });
    },
    // Today's study minutes and completed tasks in the learner's time zone.
    // Overlapping sessions count once and a session over midnight is split.
    async today(
      userId: string,
      { timeZone }: { timeZone: string },
    ): Promise<StudyToday> {
      checkUser(userId);
      const nowMs = now().getTime();
      const day = localDay(timeZone, nowMs);
      const dayStart = new Date(day.startMs);
      const dayEnd = new Date(day.endMs);
      return withUserContext(db, userId, async (tx) => {
        const rows = await tx
          .select()
          .from(studySessions)
          .where(
            and(
              eq(studySessions.userId, userId),
              lt(studySessions.startedAt, dayEnd),
              or(
                isNull(studySessions.endedAt),
                gt(studySessions.endedAt, dayStart),
              ),
            ),
          )
          .limit(maxSessionsPerDay);
        const clipped = rows
          .flatMap((row) => intervalsOf(row, nowMs))
          .map(({ startMs, endMs }) => ({
            startMs: Math.max(startMs, day.startMs),
            endMs: Math.min(endMs, day.endMs),
          }));
        const minutes = Math.floor(unionIntervalSeconds(clipped) / 60);
        const from = dayStart.toISOString();
        const to = dayEnd.toISOString();
        // Qualifying completions: self-reported lessons completed today and
        // assignments first submitted today.
        const [counted] = await tx
          .select({
            tasks: sql<number>`(
              select count(*) from public.lesson_progress p
              where p.user_id = ${userId}
                and p.completed_at >= ${from}::timestamptz
                and p.completed_at < ${to}::timestamptz
            ) + (
              select count(*) from (
                select min(s.created_at) as first_at
                from public.assignment_submissions s
                where s.user_id = ${userId}
                group by s.content_item_id, s.content_version_id
              ) f
              where f.first_at >= ${from}::timestamptz
                and f.first_at < ${to}::timestamptz
            )`,
          })
          .from(sql`(select 1) as one`);
        const [current] = await tx
          .select()
          .from(studySessions)
          .where(active(userId));
        return {
          date: day.date,
          timeZone: day.timeZone,
          minutes,
          tasks: Number(counted?.tasks ?? 0),
          dayFraction: Math.min(
            1,
            Math.max(0, (nowMs - day.startMs) / (day.endMs - day.startMs)),
          ),
          session: current ? toRecord(current) : null,
        };
      });
    },
  };
}
export type StudySessionStore = ReturnType<typeof createStudySessionStore>;
