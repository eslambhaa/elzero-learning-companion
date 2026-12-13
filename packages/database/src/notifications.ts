import { sql, type SQL } from 'drizzle-orm';
import {
  addDays,
  localDateTime,
  localDay,
  localMidnight,
  notificationBadgePattern,
  notificationsConfig,
  resolveTimeZone,
  weekDays,
  type NotificationKind,
  type NotificationSwitch,
} from '@elzero/shared';
import {
  createPreferenceStore,
  type Database,
  type UserTransaction,
} from './index.js';
import { createHabitsStore } from './habits.js';
import { createProgressStore } from './progress.js';
import { createStreakStore } from './streak.js';
import { createStudySessionStore } from './study-sessions.js';
import { createXpStore } from './xp.js';

// In-app notifications (#38, 38a), built when the learner reads them: there
// is no scheduler. The server must supply the verified learner id. Switches,
// consent events and notices are read as that learner under RLS (migration
// 0028); every write, switch changes and consent events included, goes
// through the notifications_private functions, which only the API role may
// execute.
// Generation reads progress, rewards, study time and the streak and never
// writes any of them.

export type NotificationState = Record<NotificationSwitch, boolean>;

// What generation reads about the learner at one instant.
export type NotificationSignals = {
  timeZone: string | null;
  goal: {
    minutesGoal: number | null;
    tasksGoal: number | null;
    minutes: number;
    tasks: number;
  };
  fullTrack: { version: string; percent: number | null } | null;
  badges: string[];
  week: {
    completedItems: number;
    timerMinutes: number;
    evidence: { selfReport: number; githubUrl: number };
  };
  streak: { current: number; longest: number };
};

export type NotificationStoreItem = {
  id: string;
  kind: NotificationKind;
  createdAt: Date;
  read: boolean;
  params: Record<string, string | number>;
};

// The third argument says which switches are on, so the default reader
// skips what no switch needs. The fourth holds the reminder and weekly
// notices already stored, as 'kind key', so the default reader skips today's
// study time once today's reminder exists and the weekly counts once this
// week's summary exists. An injected reader may ignore both.
type SignalReader = (
  userId: string,
  now: Date,
  needs: NotificationState,
  known?: ReadonlySet<string>,
) => Promise<NotificationSignals>;

const config = notificationsConfig;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const switches: readonly NotificationSwitch[] = [
  'reminders',
  'milestones',
  'weeklySummary',
];
const kindsOf: Record<NotificationSwitch, NotificationKind[]> = {
  reminders: ['reminder.daily_goal'],
  milestones: ['milestone.full_track', 'milestone.badge'],
  weeklySummary: ['weekly_summary'],
};
const off: NotificationState = {
  reminders: false,
  milestones: false,
  weeklySummary: false,
};
const maxKey = 200;

function checkUser(userId: unknown): asserts userId is string {
  if (typeof userId !== 'string' || !uuid.test(userId))
    throw new Error('Invalid learner id.');
}

async function asLearner(tx: UserTransaction, userId: string) {
  const claims = JSON.stringify({ sub: userId, role: 'authenticated' });
  await tx.execute(sql`set local role authenticated`);
  await tx.execute(
    sql`select set_config('request.jwt.claims', ${claims}, true)`,
  );
}

// Back to the API role, which alone may call notifications_private.
const asApi = (tx: UserTransaction) => tx.execute(sql`reset role`);

// Serializes generation and switch changes of one learner, so parallel reads
// cannot pass the daily cap or race an opt-out. The key is the one
// notifications_private.set_preferences takes (the uuid as text, lower case).
const lock = (tx: UserTransaction, userId: string) =>
  tx.execute(
    sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`notifications:${userId.toLowerCase()}`}, 0))`,
  );

const textList = (values: readonly string[]): SQL =>
  sql`array(select pg_catalog.jsonb_array_elements_text(${JSON.stringify(values)}::jsonb))`;

async function readState(tx: UserTransaction, userId: string) {
  const [row] = await tx
    .select({
      reminders: sql<boolean>`reminders`,
      milestones: sql<boolean>`milestones`,
      weeklySummary: sql<boolean>`weekly_summary`,
    })
    .from(sql`public.notification_preferences`)
    .where(sql`user_id = ${userId}`);
  return row
    ? {
        exists: true,
        state: {
          reminders: row.reminders === true,
          milestones: row.milestones === true,
          weeklySummary: row.weeklySummary === true,
        },
      }
    : { exists: false, state: { ...off } };
}

const enabledKinds = (state: NotificationState) =>
  switches.filter((name) => state[name]).flatMap((name) => kindsOf[name]);

function goalUnmet({
  minutesGoal,
  tasksGoal,
  minutes,
  tasks,
}: NotificationSignals['goal']) {
  if (minutesGoal == null && tasksGoal == null) return false;
  const met =
    (minutesGoal == null || minutes >= minutesGoal) &&
    (tasksGoal == null || tasks >= tasksGoal);
  return !met;
}

// The local date of the latest summary day on or before the local date.
function summaryKey(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const target = weekDays.indexOf(config.summaryDay);
  return addDays(date, -((weekday - target + 7) % 7));
}

const count = (value: unknown) =>
  Number.isInteger(value) && (value as number) >= 0
    ? Math.min(value as number, 1_000_000)
    : 0;

const thresholdKey = (version: string, threshold: number) =>
  `${version}:${threshold}`;

// Full Track thresholds reached now, with valid dedup keys.
function reachedThresholds(signals: NotificationSignals) {
  const track = signals.fullTrack;
  if (!track || track.percent == null || !track.version) return [];
  return config.milestoneThresholds.filter(
    (threshold) =>
      track.percent! >= threshold &&
      thresholdKey(track.version, threshold).length <= maxKey,
  );
}

// Badge ids in the badge-id shape the 0028 payload check allows; any other
// value is skipped, never stored.
const validBadges = (signals: NotificationSignals) => [
  ...new Set(
    (signals.badges ?? []).filter(
      (badge) =>
        typeof badge === 'string' &&
        badge.length <= maxKey &&
        notificationBadgePattern.test(badge),
    ),
  ),
];

// Milestones the learner holds now, as 'kind key': retention keeps these
// keys (as suppressed rows) instead of deleting them.
function heldMilestones(signals: NotificationSignals) {
  const version = signals.fullTrack?.version ?? '';
  return [
    ...reachedThresholds(signals).map(
      (threshold) => `milestone.full_track ${thresholdKey(version, threshold)}`,
    ),
    ...validBadges(signals).map((badge) => `milestone.badge ${badge}`),
  ];
}

function paramsOf(
  kind: NotificationKind,
  payload: Record<string, unknown>,
): Record<string, string | number> {
  switch (kind) {
    case 'reminder.daily_goal':
      return {};
    case 'milestone.full_track':
      return { threshold: Number(payload.threshold) };
    case 'milestone.badge':
      return { badge: String(payload.badge) };
    case 'weekly_summary':
      return {
        completedItems: count(payload.completedItems),
        timerMinutes: count(payload.timerMinutes),
        selfReport: count(payload.selfReport),
        githubUrl: count(payload.githubUrl),
        streakCurrent: count(payload.streakCurrent),
        streakLongest: count(payload.streakLongest),
      };
  }
}

const quietSignals = (timeZone: string | null): NotificationSignals => ({
  timeZone,
  goal: { minutesGoal: null, tasksGoal: null, minutes: 0, tasks: 0 },
  fullTrack: null,
  badges: [],
  week: {
    completedItems: 0,
    timerMinutes: 0,
    evidence: { selfReport: 0, githubUrl: 0 },
  },
  streak: { current: 0, longest: 0 },
});

// Reads the signals from the existing stores: the saved time zone and goals,
// today's study minutes and tasks (as GET /v1/study-sessions/today), Full
// Track completion, badges, the #31 weekly summary and the streak. Parts no
// switch needs, or whose notice is already stored, are not read; today's
// study time is read only from the reminder hour on. The weekly counts cover
// the summary week (the 7 local days ending on the summary day), also when
// the summary is first read later in the week.
function defaultSignals(db: Database): SignalReader {
  return async (userId, at, needs, known = new Set()) => {
    const saved = await createPreferenceStore(db).get(userId);
    const timeZone = saved?.timeZone ?? null;
    const zone = resolveTimeZone(timeZone);
    const signals = quietSignals(timeZone);
    const minutesGoal = saved?.dailyMinutesGoal ?? null;
    const tasksGoal = saved?.dailyTasksGoal ?? null;
    signals.goal = { minutesGoal, tasksGoal, minutes: 0, tasks: 0 };
    const today = localDay(zone, at.getTime()).date;
    const week = summaryKey(today);
    if (
      needs.reminders &&
      (minutesGoal != null || tasksGoal != null) &&
      !known.has(`reminder.daily_goal ${today}`) &&
      localDateTime(at, zone).hour >= config.reminderHour
    ) {
      const studied = await createStudySessionStore(db, {
        now: () => at,
      }).today(userId, { timeZone: zone });
      signals.goal = {
        minutesGoal,
        tasksGoal,
        minutes: studied.minutes,
        tasks: studied.tasks,
      };
    }
    if (needs.milestones) {
      signals.fullTrack = await createProgressStore(db).fullTrack(userId);
      signals.badges = await createXpStore(db).badgesFor(userId);
    }
    if (needs.weeklySummary && !known.has(`weekly_summary ${week}`)) {
      const weekEnd = Math.min(
        at.getTime(),
        localMidnight(zone, addDays(week, 1)) - 1,
      );
      const counts = await createHabitsStore(db, {
        now: () => new Date(weekEnd),
      }).weeklySummary(userId, { timeZone: zone });
      signals.week = {
        completedItems: counts.completedItems,
        timerMinutes: counts.timerMinutes,
        evidence: { ...counts.evidence },
      };
      const streak = await createStreakStore(db).streakFor(userId, zone, at);
      signals.streak = {
        current: streak.current ?? 0,
        longest: streak.longest ?? 0,
      };
    }
    return signals;
  };
}

export function createNotificationStore(
  db: Database,
  {
    now = () => new Date(),
    signals,
  }: { now?: () => Date; signals?: SignalReader } = {},
) {
  const readSignals: SignalReader = signals ?? defaultSignals(db);

  const insertNotice = async (
    tx: UserTransaction,
    userId: string,
    notice: {
      kind: NotificationKind;
      key: string;
      payload: Record<string, string | number>;
      status: 'visible' | 'suppressed';
      at: Date;
      place: number;
      held: string[];
    },
  ) => {
    const [row] = await tx
      .select({ id: sql<string | null>`result` })
      .from(
        sql`notifications_private.insert_notice(${userId}::uuid, ${notice.kind}, ${notice.key}, ${JSON.stringify(notice.payload)}::jsonb, ${notice.status}, ${notice.at.toISOString()}::timestamptz, ${notice.place}::integer, ${config.retention}::integer, ${textList(notice.held)}) as result`,
      );
    return row?.id ?? null;
  };

  const learnerState = (userId: string) =>
    db.transaction(async (tx) => {
      await asLearner(tx, userId);
      return (await readState(tx, userId)).state;
    });

  // The switches and the stored reminder and weekly keys ('kind key').
  const learnerSnapshot = (userId: string) =>
    db.transaction(async (tx) => {
      await asLearner(tx, userId);
      const { state } = await readState(tx, userId);
      if (!switches.some((name) => state[name]))
        return { state, known: new Set<string>() };
      const rows = await tx
        .select({ kind: sql<string>`kind`, key: sql<string>`dedup_key` })
        .from(sql`public.notifications`)
        .where(
          sql`user_id = ${userId} and kind in ('reminder.daily_goal', 'weekly_summary')`,
        );
      return {
        state,
        known: new Set(rows.map((row) => `${row.kind} ${row.key}`)),
      };
    });

  const store = {
    // The learner's switches; no row means every switch is off.
    async preferences(userId: string): Promise<NotificationState> {
      checkUser(userId);
      return learnerState(userId);
    },

    // Changes the switches through notifications_private.set_preferences,
    // which writes the row and one consent event per changed switch (with
    // the server's policy version) in one transaction; an unchanged switch
    // writes nothing. Switching a kind off withdraws its unread notices.
    // Switching a kind on stores a suppressed baseline so nothing is
    // backfilled: for milestones the thresholds and badges already reached,
    // for the weekly summary the latest summary day once it has passed (a
    // summary missed while off never comes back).
    async updatePreferences(
      userId: string,
      patch: Partial<NotificationState>,
    ): Promise<NotificationState> {
      checkUser(userId);
      const given = Object.entries(patch ?? {});
      if (
        given.length === 0 ||
        given.some(
          ([name, value]) =>
            !switches.includes(name as NotificationSwitch) ||
            typeof value !== 'boolean',
        )
      )
        throw new Error('Invalid notification preferences.');
      const at = now();
      const before = await learnerState(userId);
      const turningOn = (name: NotificationSwitch) =>
        patch[name] === true && !before[name];
      const baselined: NotificationSwitch[] = ['milestones', 'weeklySummary'];
      const signals = baselined.some(turningOn)
        ? await readSignals(userId, at, {
            ...off,
            milestones: turningOn('milestones'),
          })
        : null;
      return db.transaction(async (tx) => {
        await lock(tx, userId);
        await asLearner(tx, userId);
        const { state: current } = await readState(tx, userId);
        const next: NotificationState = { ...current };
        for (const name of switches)
          if (typeof patch[name] === 'boolean') next[name] = patch[name];
        const changed = switches.filter((name) => next[name] !== current[name]);
        if (changed.length === 0) return current;
        // A switch turned on meanwhile by another request has no baseline
        // read here; refuse rather than risk a backfill.
        if (
          baselined.some(
            (name) => next[name] && !current[name] && !turningOn(name),
          )
        )
          throw new Error('Notification preferences changed meanwhile.');
        const baseline: {
          kind: NotificationKind;
          key: string;
          payload: Record<string, string | number>;
        }[] = [];
        if (signals && next.milestones && !current.milestones) {
          const version = signals.fullTrack?.version ?? '';
          for (const threshold of reachedThresholds(signals))
            baseline.push({
              kind: 'milestone.full_track',
              key: thresholdKey(version, threshold),
              payload: { threshold },
            });
          for (const badge of validBadges(signals))
            baseline.push({
              kind: 'milestone.badge',
              key: badge,
              payload: { badge },
            });
        }
        if (signals && next.weeklySummary && !current.weeklySummary) {
          const today = localDay(
            resolveTimeZone(signals.timeZone),
            at.getTime(),
          ).date;
          const week = summaryKey(today);
          if (week !== today)
            baseline.push({ kind: 'weekly_summary', key: week, payload: {} });
        }
        await asApi(tx);
        const flag = (name: NotificationSwitch) =>
          typeof patch[name] === 'boolean' ? patch[name] : null;
        await tx
          .select({ n: sql<number>`result` })
          .from(
            sql`notifications_private.set_preferences(${userId}::uuid, ${flag('reminders')}::boolean, ${flag('milestones')}::boolean, ${flag('weeklySummary')}::boolean, ${config.version}::integer, ${at.toISOString()}::timestamptz, ${JSON.stringify(baseline)}::jsonb) as result`,
          );
        return next;
      });
    },

    // Creates the notices due now, at most dailyCap visible ones per local
    // day: milestones first, then the weekly summary, then the reminder.
    // Rows made in one call share created_at and carry ord in that order, so
    // they list in a stable order. Never throttled here (the API throttles).
    async evaluate(userId: string): Promise<{ created: number }> {
      checkUser(userId);
      const at = now();
      const { state: before, known } = await learnerSnapshot(userId);
      if (!switches.some((name) => before[name])) return { created: 0 };
      const signals = await readSignals(userId, at, before, known);
      return db.transaction(async (tx) => {
        await lock(tx, userId);
        await asLearner(tx, userId);
        // A switch turned off meanwhile is honoured; one turned on meanwhile
        // waits for the next evaluation (its signals were not read).
        const { state: latest } = await readState(tx, userId);
        const state: NotificationState = {
          reminders: latest.reminders && before.reminders,
          milestones: latest.milestones && before.milestones,
          weeklySummary: latest.weeklySummary && before.weeklySummary,
        };
        const zone = resolveTimeZone(signals.timeZone);
        const day = localDay(zone, at.getTime());
        const hour = localDateTime(at, zone).hour;
        const rows = await tx
          .select({ kind: sql<string>`kind`, key: sql<string>`dedup_key` })
          .from(sql`public.notifications`)
          .where(sql`user_id = ${userId}`);
        const existing = new Set(rows.map((row) => `${row.kind} ${row.key}`));
        const [today] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(sql`public.notifications`)
          .where(
            sql`user_id = ${userId} and status <> 'suppressed'
              and created_at >= ${new Date(day.startMs).toISOString()}::timestamptz
              and created_at < ${new Date(day.endMs).toISOString()}::timestamptz`,
          );
        await asApi(tx);
        const held = heldMilestones(signals);
        let room = config.dailyCap - Number(today?.n ?? 0);
        let created = 0;
        let place = 0;
        const put = async (
          kind: NotificationKind,
          key: string,
          payload: Record<string, string | number>,
          status: 'visible' | 'suppressed' = 'visible',
        ) => {
          if (existing.has(`${kind} ${key}`)) return;
          if (status === 'visible' && room <= 0) return;
          const id = await insertNotice(tx, userId, {
            kind,
            key,
            payload,
            status,
            at,
            place,
            held,
          });
          if (!id) return;
          place++;
          existing.add(`${kind} ${key}`);
          if (status === 'visible') {
            room--;
            created++;
          }
        };
        if (state.milestones) {
          // Several thresholds crossed at once show only the highest one;
          // the lower ones are stored suppressed.
          const version = signals.fullTrack?.version ?? '';
          const fresh = reachedThresholds(signals).filter(
            (threshold) =>
              !existing.has(
                `milestone.full_track ${thresholdKey(version, threshold)}`,
              ),
          );
          const top = Math.max(...fresh);
          for (const threshold of fresh)
            if (threshold !== top)
              await put(
                'milestone.full_track',
                thresholdKey(version, threshold),
                { threshold },
                'suppressed',
              );
          if (fresh.length > 0)
            await put('milestone.full_track', thresholdKey(version, top), {
              threshold: top,
            });
          for (const badge of validBadges(signals))
            await put('milestone.badge', badge, { badge });
        }
        const week = signals.week;
        if (
          state.weeklySummary &&
          (count(week?.completedItems) > 0 || count(week?.timerMinutes) > 0)
        )
          await put('weekly_summary', summaryKey(day.date), {
            completedItems: count(week.completedItems),
            timerMinutes: count(week.timerMinutes),
            selfReport: count(week.evidence?.selfReport),
            githubUrl: count(week.evidence?.githubUrl),
            streakCurrent: count(signals.streak?.current),
            streakLongest: count(signals.streak?.longest),
          });
        if (
          state.reminders &&
          hour >= config.reminderHour &&
          goalUnmet(signals.goal)
        )
          await put('reminder.daily_goal', day.date, {});
        return { created };
      });
    },

    // The shown notices of the kinds that are on, newest first.
    async list(userId: string): Promise<NotificationStoreItem[]> {
      checkUser(userId);
      return db.transaction(async (tx) => {
        await asLearner(tx, userId);
        const kinds = enabledKinds((await readState(tx, userId)).state);
        if (kinds.length === 0) return [];
        const rows = await tx
          .select({
            id: sql<string>`id`,
            kind: sql<NotificationKind>`kind`,
            status: sql<string>`status`,
            createdAt: sql<string | Date>`created_at`,
            payload: sql<unknown>`payload`,
          })
          .from(sql`public.notifications`)
          .where(
            sql`user_id = ${userId} and status in ('visible', 'read')
              and kind in (${sql.join(
                kinds.map((kind) => sql`${kind}`),
                sql`, `,
              )})`,
          )
          .orderBy(sql`created_at desc, ord, id desc`)
          .limit(config.listLimit);
        return rows.map((row) => {
          const payload = (
            typeof row.payload === 'string'
              ? JSON.parse(row.payload)
              : (row.payload ?? {})
          ) as Record<string, unknown>;
          return {
            id: row.id,
            kind: row.kind,
            createdAt: new Date(row.createdAt),
            read: row.status === 'read',
            params: paramsOf(row.kind, payload),
          };
        });
      });
    },

    // True for the caller's own shown notice, also when already read; false
    // for any other id, including a malformed one.
    async markRead(userId: string, id: string): Promise<boolean> {
      checkUser(userId);
      if (typeof id !== 'string' || !uuid.test(id)) return false;
      const [row] = await db
        .select({ ok: sql<boolean>`result` })
        .from(
          sql`notifications_private.mark_read(${userId}::uuid, ${id}::uuid, ${now().toISOString()}::timestamptz) as result`,
        );
      return row?.ok === true;
    },

    // Marks every visible notice of the caller read; returns how many.
    async markAllRead(userId: string): Promise<number> {
      checkUser(userId);
      const [row] = await db
        .select({ n: sql<number>`result` })
        .from(
          sql`notifications_private.mark_all_read(${userId}::uuid, ${now().toISOString()}::timestamptz) as result`,
        );
      return Number(row?.n ?? 0);
    },
  };
  return store;
}
export type NotificationStore = ReturnType<typeof createNotificationStore>;
