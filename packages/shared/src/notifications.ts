import { z } from 'zod';

// In-app notifications (#38, 38a): opt-in reminders, milestones and the weekly
// summary. Notices are built when the learner reads them (no scheduler). Every
// switch is off until the learner turns it on (PRD F27). Items carry only a
// kind and a few counts; never note text, answers, URLs, emails or ids other
// than the notice's own id.

// Change a value only together with a new version: the version is stored as
// the consent policy version of every preference change.
export const notificationsConfig = {
  version: 1,
  // The same thresholds as the B032 browser banner (apps/web/app/milestones.ts).
  milestoneThresholds: [10, 25, 50, 100],
  // Local hour (0-23) from which the daily goal reminder may appear.
  reminderHour: 18,
  // Local day on which the weekly summary may first appear.
  summaryDay: 'saturday',
  // New visible notices per learner per local day, across all kinds.
  dailyCap: 3,
  // Visible notices kept per learner; older ones are deleted on insert.
  retention: 50,
  // Items returned by GET /v1/notifications.
  listLimit: 20,
  // GET /v1/notifications evaluates at most once per learner in this window.
  evaluateEverySeconds: 60,
} as const;
export type NotificationsConfig = typeof notificationsConfig;

export const notificationKinds = [
  'reminder.daily_goal',
  'milestone.full_track',
  'milestone.badge',
  'weekly_summary',
] as const;
export const notificationKindSchema = z.enum(notificationKinds);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

export const weekDays = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
export const weekDaySchema = z.enum(weekDays);
export type WeekDay = z.infer<typeof weekDaySchema>;

// The preference switches, as the API names them.
export const notificationSwitches = [
  'reminders',
  'milestones',
  'weeklySummary',
] as const;
export type NotificationSwitch = (typeof notificationSwitches)[number];

export const notificationPreferencesResponseSchema = z
  .object({
    reminders: z.boolean(),
    milestones: z.boolean(),
    weeklySummary: z.boolean(),
    reminderHour: z.number().int().min(0).max(23),
    summaryDay: weekDaySchema,
  })
  .strict();
export type NotificationPreferencesResponse = z.infer<
  typeof notificationPreferencesResponseSchema
>;

export const notificationPreferencesPatchSchema = z
  .object({
    reminders: z.boolean().optional(),
    milestones: z.boolean().optional(),
    weeklySummary: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'Empty patch');
export type NotificationPreferencesPatch = z.infer<
  typeof notificationPreferencesPatchSchema
>;

const count = z.number().int().min(0).max(1_000_000);
const threshold = z.union([
  z.literal(10),
  z.literal(25),
  z.literal(50),
  z.literal(100),
]);

// A badge id: a lower-case word (first_assignment), optionally ':' and a
// stage key in the shape migration 0002 checks (stage_complete:html). The
// 0028 payload check uses the same pattern, so no URL, email or free text
// can ride in a badge.
export const notificationBadgePattern =
  /^[a-z0-9_]{1,64}(:[a-z0-9]+([._-][a-z0-9]+)*)?$/;

export const reminderParamsSchema = z.object({}).strict();
export const fullTrackParamsSchema = z.object({ threshold }).strict();
export const badgeParamsSchema = z
  .object({
    badge: z.string().min(1).max(200).regex(notificationBadgePattern),
  })
  .strict();
export const weeklySummaryParamsSchema = z
  .object({
    completedItems: count,
    timerMinutes: count,
    selfReport: count,
    githubUrl: count,
    streakCurrent: count,
    streakLongest: count,
  })
  .strict();
export type WeeklySummaryParams = z.infer<typeof weeklySummaryParamsSchema>;

const itemBase = {
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
  read: z.boolean(),
};

export const notificationItemSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...itemBase,
      kind: z.literal('reminder.daily_goal'),
      params: reminderParamsSchema,
    })
    .strict(),
  z
    .object({
      ...itemBase,
      kind: z.literal('milestone.full_track'),
      params: fullTrackParamsSchema,
    })
    .strict(),
  z
    .object({
      ...itemBase,
      kind: z.literal('milestone.badge'),
      params: badgeParamsSchema,
    })
    .strict(),
  z
    .object({
      ...itemBase,
      kind: z.literal('weekly_summary'),
      params: weeklySummaryParamsSchema,
    })
    .strict(),
]);
export type NotificationItem = z.infer<typeof notificationItemSchema>;

export const notificationsResponseSchema = z
  .object({
    items: z.array(notificationItemSchema).max(notificationsConfig.listLimit),
  })
  .strict();
export type NotificationsResponse = z.infer<typeof notificationsResponseSchema>;

type Text = { ar: string; en: string };

// Gentle copy (F27): no guilt, no loss threats, no promises of rewards.
// {name} placeholders are params of the same kind.
export const notificationMessages: Record<
  NotificationKind,
  { title: Text; body: Text }
> = {
  'reminder.daily_goal': {
    title: {
      ar: 'تذكير لطيف بهدف اليوم',
      en: 'A gentle reminder about today’s goal',
    },
    body: {
      ar: 'لو عندك وقت النهارده، خطوة صغيرة تكفي. خد راحتك.',
      en: 'If you have a moment today, one small step is plenty. Go at your own pace.',
    },
  },
  'milestone.full_track': {
    title: {
      ar: 'وصلت {threshold}% من المسار الكامل',
      en: 'You reached {threshold}% of the Full Track',
    },
    body: {
      ar: 'تقدّم جميل. كمّل بالسرعة اللي تناسبك.',
      en: 'Nice progress. Keep going at the pace that suits you.',
    },
  },
  'milestone.badge': {
    title: { ar: 'شارة جديدة', en: 'A new badge' },
    body: {
      ar: 'حصلت على شارة {badge}. مبروك.',
      en: 'You earned the {badge} badge. Well done.',
    },
  },
  weekly_summary: {
    title: { ar: 'ملخص أسبوعك', en: 'Your week in summary' },
    body: {
      ar: 'خلصت {completedItems} عنصر ({selfReport} بتقرير ذاتي و{githubUrl} بتسليم تكليف)، وحوالي {timerMinutes} دقيقة مذاكرة (تقدير من المؤقت). السلسلة الحالية {streakCurrent} يوم، والأطول {streakLongest}.',
      en: 'You completed {completedItems} items ({selfReport} self-reported, {githubUrl} by submitting an assignment) and studied about {timerMinutes} minutes (timer estimate). Current streak {streakCurrent} days, longest {streakLongest}.',
    },
  },
};
