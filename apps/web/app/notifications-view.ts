import {
  badgeLabels,
  notificationMessages,
  notificationSwitches,
  type NotificationItem,
  type NotificationPreferencesResponse,
  type NotificationSwitch,
  type WeekDay,
} from '@elzero/shared';
import { fill } from './habits-view';
import type { Locale } from './preferences';

// Notifications card on the Dashboard (#38, 38b): copy and pure helpers. The
// notices' own titles and bodies come from notificationMessages and the badge
// names from badgeLabels (@elzero/shared); everything else the card shows or
// announces is here.
type SwitchText = { label: string; description: string };
const en = {
  title: 'Notifications',
  unread: '{n} unread',
  markAll: 'Mark all as read',
  latest: 'Latest',
  newBadge: 'New',
  markRead: 'Mark as read',
  showAll: 'Show all ({n})',
  latestLimit: 'Showing your latest {n} notices.',
  settingsTitle: 'Notification settings',
  consent:
    'All notifications are off until you turn them on. They appear only here on your Dashboard, not by email or push. Turning one off stops it right away and hides its notices. We keep a record of each time you turn one on or off.',
  switches: {
    reminders: {
      label: 'Daily goal reminder',
      description:
        'One gentle reminder after {hour} your time, only on days you set a goal and have not met it yet.',
    },
    milestones: {
      label: 'Milestones and badges',
      description:
        'When you reach 10, 25, 50 or 100% of the Full Track or earn a new badge. Milestones you already reached are not sent.',
    },
    weeklySummary: {
      label: 'Weekly summary',
      description:
        'Every {day}, a short count of your week. Skipped in weeks with no activity.',
    },
  } satisfies Record<NotificationSwitch, SwitchText>,
  days: {
    sunday: 'Sunday',
    monday: 'Monday',
    tuesday: 'Tuesday',
    wednesday: 'Wednesday',
    thursday: 'Thursday',
    friday: 'Friday',
    saturday: 'Saturday',
  } satisfies Record<WeekDay, string>,
  emptyOff:
    'Notifications are off. Turn one on below to get gentle notices here.',
  emptyOn:
    'No notices yet. They appear here when there is something to tell you.',
  settingsFailed: 'Notification settings could not be loaded. Try again later.',
  listFailed: 'Notices could not be loaded. Try again later.',
  unavailable: 'Notifications are not available right now.',
  switchOn: '{label} on. New notices can take up to a minute to appear.',
  switchOff: '{label} off. Its notices no longer show here.',
  markedRead: 'Marked as read.',
  allMarkedRead: 'All notices marked as read.',
  gone: 'This notice is no longer available.',
  rateLimited: 'Too many changes in one minute. Wait a minute, then try again.',
  notSaved: 'Your change was not saved. Try again.',
  markFailed: 'Could not mark as read. Try again.',
  markAllFailed: 'Could not mark all as read. Try again.',
  signInAgain: 'Sign in again to save this change.',
  stillSaving: 'Still saving your last change. Try again in a moment.',
  badgeTitle: 'A new badge',
  badgeBody: 'You earned a new badge. Well done.',
  utc: 'UTC',
};
const ar: typeof en = {
  title: 'الإشعارات',
  unread: '{n} غير مقروءة',
  markAll: 'تعليم الكل كمقروء',
  latest: 'الأحدث',
  newBadge: 'جديد',
  markRead: 'تعليم كمقروء',
  showAll: 'عرض الكل ({n})',
  latestLimit: 'نعرض هنا آخر {n} إشعارًا.',
  settingsTitle: 'إعدادات الإشعارات',
  consent:
    'كل الإشعارات متوقفة حتى تشغّلها بنفسك. تظهر هنا في لوحة التحكم فقط، لا تصلك على البريد ولا كإشعارات فورية على جهازك. إيقاف أي نوع يوقفه فورًا ويخفي إشعاراته. نحتفظ بسجل لكل مرة تشغّل فيها نوعًا أو توقفه.',
  switches: {
    reminders: {
      label: 'تذكير بهدف اليوم',
      description:
        'تذكير لطيف واحد بعد {hour} بتوقيتك، فقط في الأيام التي حددت فيها هدفًا ولم تكمله بعد.',
    },
    milestones: {
      label: 'الإنجازات والشارات',
      description:
        'عند وصولك إلى ١٠ أو ٢٥ أو ٥٠ أو ١٠٠٪ من المسار الكامل أو حصولك على شارة جديدة. لا تُرسل الإنجازات التي وصلت إليها سابقًا.',
    },
    weeklySummary: {
      label: 'الملخص الأسبوعي',
      description:
        'كل يوم {day}، ملخص قصير بأرقام أسبوعك. لا يُرسل في الأسابيع التي بلا نشاط.',
    },
  },
  days: {
    sunday: 'الأحد',
    monday: 'الاثنين',
    tuesday: 'الثلاثاء',
    wednesday: 'الأربعاء',
    thursday: 'الخميس',
    friday: 'الجمعة',
    saturday: 'السبت',
  },
  emptyOff: 'الإشعارات متوقفة. شغّل نوعًا بالأسفل لتظهر لك إشعارات لطيفة هنا.',
  emptyOn: 'لا توجد إشعارات بعد. ستظهر هنا عندما يكون هناك ما نخبرك به.',
  settingsFailed: 'تعذّر تحميل إعدادات الإشعارات. حاول مرة أخرى لاحقًا.',
  listFailed: 'تعذّر تحميل الإشعارات. حاول مرة أخرى لاحقًا.',
  unavailable: 'الإشعارات غير متاحة الآن.',
  switchOn:
    '{label}: تم التشغيل. قد يستغرق ظهور الإشعارات الجديدة ما يصل إلى دقيقة.',
  switchOff: '{label}: تم الإيقاف. لن تظهر إشعارات هذا النوع هنا بعد الآن.',
  markedRead: 'تم تعليم الإشعار كمقروء.',
  allMarkedRead: 'تم تعليم كل الإشعارات كمقروءة.',
  gone: 'هذا الإشعار لم يعد متاحًا.',
  rateLimited: 'تغييرات كثيرة في دقيقة واحدة. انتظر دقيقة ثم حاول مرة أخرى.',
  notSaved: 'لم يُحفظ تغييرك. حاول مرة أخرى.',
  markFailed: 'تعذّر تعليم الإشعار كمقروء. حاول مرة أخرى.',
  markAllFailed: 'تعذّر تعليم كل الإشعارات كمقروءة. حاول مرة أخرى.',
  signInAgain: 'سجّل الدخول مرة أخرى لحفظ هذا التغيير.',
  stillSaving: 'ما زال تغييرك السابق قيد الحفظ. حاول بعد لحظة.',
  badgeTitle: 'شارة جديدة',
  badgeBody: 'حصلت على شارة جديدة. مبروك.',
  utc: 'UTC',
};
export const notificationsText = { en, ar } satisfies Record<Locale, typeof en>;

export const localeTag = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

// A server action that throws (offline, a dropped connection, a stale action
// after a deploy) settles as `unavailable`, as release-history.tsx does, so
// the card shows a message and the Dashboard never falls to an error page.
export const settleAction = <T>(call: Promise<T>) =>
  call.catch(() => ({ ok: false as const, error: 'unavailable' as const }));

const plainBadges = [
  'first_assignment',
  'first_project',
  'placement_passed',
] as const;
// The localized badge name, or null for an id this build does not know (its
// raw id is never shown). stage_complete:<key> fills {stage} with the key.
function badgeName(id: string, locale: Locale) {
  const [base, stage, ...rest] = id.split(':');
  if (rest.length > 0) return null;
  if (base === 'stage_complete')
    return stage ? fill(badgeLabels.stage_complete[locale], { stage }) : null;
  if (stage !== undefined) return null;
  const known = plainBadges.find((badge) => badge === base);
  return known ? badgeLabels[known][locale] : null;
}

// A notice's title and body in the locale, placeholders filled from params.
export function noticeText(item: NotificationItem, locale: Locale) {
  const message = notificationMessages[item.kind];
  if (item.kind === 'milestone.badge') {
    const badge = badgeName(item.params.badge, locale);
    if (badge === null) {
      const t = notificationsText[locale];
      return { title: t.badgeTitle, body: t.badgeBody };
    }
    return {
      title: message.title[locale],
      body: fill(message.body[locale], { badge }),
    };
  }
  const params: Record<string, number> = item.params;
  return {
    title: fill(message.title[locale], params),
    body: fill(message.body[locale], params),
  };
}

// Unread notices among the returned list (Q1: there is no count endpoint).
export const unreadCount = (items: readonly Pick<NotificationItem, 'read'>[]) =>
  items.filter((item) => !item.read).length;

// The consent note and the three switches in their fixed order, with the
// reminder hour and the summary day taken from the API's answer.
export function switchCopy(
  prefs: Pick<NotificationPreferencesResponse, 'reminderHour' | 'summaryDay'>,
  locale: Locale,
) {
  const t = notificationsText[locale];
  const hour = new Intl.DateTimeFormat(localeTag(locale), {
    hour: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(2000, 0, 1, prefs.reminderHour));
  const day = t.days[prefs.summaryDay];
  return {
    consent: t.consent,
    switches: notificationSwitches.map((name) => ({
      name,
      label: t.switches[name].label,
      description: fill(t.switches[name].description, { hour, day }),
    })),
  };
}

// The notice time in the learner's saved time zone; without one, or with one
// the browser does not know, in UTC with a visible "UTC" suffix.
export function formatNoticeTime(
  iso: string,
  locale: Locale,
  timeZone: string | null,
) {
  const format = (zone: string) =>
    new Intl.DateTimeFormat(localeTag(locale), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: zone,
    }).format(new Date(iso));
  if (timeZone) {
    try {
      return format(timeZone);
    } catch {
      // An unknown zone falls back to UTC below.
    }
  }
  return `${format('UTC')} ${notificationsText[locale].utc}`;
}
