import { createElement, Fragment, type ReactNode } from 'react';
import { badgeLabels, resolveTimeZone } from '@elzero/shared';
import type { Locale } from '../preferences';

// Copy and pure formatters for the achievements page (#84a). Nothing here
// reads the clock or the process time zone: dates are formatted in the
// learner's saved zone (UTC when missing or invalid), calendar dates from
// their UTC parts. Long month names and manual +/- signs keep the Arabic
// output free of hidden direction marks.

export const achievementsText = {
  en: {
    title: 'Achievements',
    eyebrow: 'XP and badges',
    heading: 'Achievements, XP history and badges',
    lead: 'XP comes only from verified results. Lessons, videos and focus time earn none.',
    loading: 'Loading your achievements…',
    levelWord: 'Level',
    nextLevelBefore: 'Next level at ',
    nextLevelAfter: ' XP',
    highestLevel: 'You have reached the highest level.',
    badgesTitle: 'Badges',
    earned: 'Earned',
    notEarned: 'Not earned yet',
    stageFallback: 'Stage complete',
    ledgerTitle: 'XP history',
    newestFirst:
      'Newest first. Corrections appear as their own entries; nothing is deleted.',
    provisional:
      'XP values may change in a later version; XP you already earned keeps its value.',
    ledgerEmpty:
      'No XP yet. XP comes only from verified results: a passed assignment, an accepted project or a passed placement test.',
    columns: { event: 'Event', date: 'Date', xp: 'XP' },
    correctionNote: 'This entry takes back an earlier award.',
    streakTitle: 'Daily streak',
    streakUnavailable: 'Not available right now',
    noStreak: 'No streak right now',
    longest: 'Longest streak',
    lastDay: 'Last counted day',
    noneYet: 'None yet',
    ruleVerified:
      'Only activity the platform verifies counts. Focus-timer minutes, videos and self-reported completions never count.',
    ruleGraceBefore: 'Activity before ',
    ruleGraceAfter:
      ' in your time zone can count for the day before, if that day had none.',
    ruleNoLoss: 'A broken streak never takes away XP.',
    ruleZoneBefore: 'Days follow your saved time zone: ',
    ruleZoneAfter: '.',
    ruleUtc: 'Days follow UTC because no valid time zone is saved.',
    ruleZoneUnread: 'Your time zone setting could not be read right now.',
    noteTitle: 'Why are there no coins or store?',
    noteBody:
      'Only XP and badges: rewards stay quiet so your focus stays on real learning.',
    signedOut: 'Sign in to see your XP and badges.',
    signIn: 'Sign in',
    descriptions: {
      first_assignment: 'Earned with your first verified assignment pass.',
      first_project: 'Earned when your first project is accepted after review.',
      placement_passed: 'Earned when you pass a placement test.',
      stage_complete: 'Recorded when you complete this stage.',
    },
    // #84c: milestone and streak badges. Progress counts lessons the learner
    // marks complete, so nothing here says "verified"; they give no XP.
    milestoneBefore: '',
    milestoneAfter: ' of Full Track',
    milestoneDescriptionBefore:
      'Recorded the first time your Full Track progress reaches ',
    milestoneDescriptionAfter: '. Progress includes lessons you mark complete.',
    streakBadgeDescription: 'Seven days in a row with server-checked activity.',
    recordedBefore: 'Recorded ',
    milestonesFailed: 'Milestone badges could not be loaded.',
    loadFailedTitle: "Your achievements couldn't load",
    loadFailedBody:
      'The server answered, but your achievements could not be loaded. Try again in a moment.',
  },
  ar: {
    title: 'الإنجازات',
    eyebrow: 'النقاط والشارات',
    heading: 'الإنجازات وسجل XP والشارات',
    lead: 'تأتي XP من النتائج الموثّقة فقط. الدروس والفيديوهات ووقت التركيز لا تمنح أي XP.',
    loading: 'جارٍ تحميل إنجازاتك…',
    levelWord: 'المستوى',
    nextLevelBefore: 'المستوى التالي عند ',
    nextLevelAfter: ' XP',
    highestLevel: 'وصلت إلى أعلى مستوى.',
    badgesTitle: 'الشارات',
    earned: 'مكتسبة',
    notEarned: 'لم تُكتسب بعد',
    stageFallback: 'إتمام مرحلة',
    ledgerTitle: 'سجل XP',
    newestFirst: 'الأحدث أولًا. التصحيحات تظهر كقيود مستقلة ولا يُحذف أي قيد.',
    provisional:
      'قد تتغير قيم XP في إصدار لاحق، وتحتفظ XP التي حصلت عليها بقيمتها.',
    ledgerEmpty:
      'لا توجد XP بعد. تأتي XP من النتائج الموثّقة فقط: اجتياز تكليف، أو قبول مشروع، أو اجتياز اختبار تحديد المستوى.',
    columns: { event: 'الحدث', date: 'التاريخ', xp: 'XP' },
    correctionNote: 'يلغي هذا القيد مكافأة سابقة.',
    streakTitle: 'سلسلة الأيام',
    streakUnavailable: 'غير متاحة الآن',
    noStreak: 'لا توجد سلسلة الآن',
    longest: 'أطول سلسلة',
    lastDay: 'آخر يوم محتسب',
    noneYet: 'لا يوجد بعد',
    ruleVerified:
      'يُحتسب النشاط الذي تتحقق منه المنصة فقط. دقائق مؤقت التركيز والفيديوهات والإكمال المُعلن ذاتيًا لا تُحتسب أبدًا.',
    ruleGraceBefore: 'النشاط قبل الساعة ',
    ruleGraceAfter: ' بتوقيتك يمكن أن يُحتسب لليوم السابق إذا خلا من النشاط.',
    ruleNoLoss: 'انقطاع السلسلة لا يخصم أي XP أبدًا.',
    ruleZoneBefore: 'تُحسب الأيام حسب منطقتك الزمنية المحفوظة: ',
    ruleZoneAfter: '.',
    ruleUtc: 'تُحسب الأيام بتوقيت UTC لأنه لا توجد منطقة زمنية صالحة محفوظة.',
    ruleZoneUnread: 'تعذّرت قراءة إعداد منطقتك الزمنية الآن.',
    noteTitle: 'لماذا لا توجد عملات أو متجر؟',
    noteBody:
      'XP والشارات فقط: المكافآت هادئة حتى يبقى تركيزك على التعلم الحقيقي.',
    signedOut: 'سجّل الدخول لعرض نقاطك وشاراتك.',
    signIn: 'تسجيل الدخول',
    descriptions: {
      first_assignment: 'تُمنح عند أول اجتياز موثّق لتكليف.',
      first_project: 'تُمنح عند قبول أول مشروع لك بعد المراجعة.',
      placement_passed: 'تُمنح عند اجتياز اختبار تحديد المستوى.',
      stage_complete: 'تُسجَّل عند إتمامك هذه المرحلة.',
    },
    milestoneBefore: '',
    milestoneAfter: ' من المسار الكامل',
    milestoneDescriptionBefore:
      'تُسجَّل أول مرة يبلغ فيها تقدمك في المسار الكامل ',
    milestoneDescriptionAfter: '. يشمل التقدم الدروس التي تعلّمها بنفسك.',
    streakBadgeDescription: 'سبعة أيام متتالية بنشاط تحقّق منه الخادم.',
    recordedBefore: 'سُجّلت في ',
    milestonesFailed: 'تعذّر تحميل شارات الإنجاز.',
    loadFailedTitle: 'تعذّر تحميل إنجازاتك',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل إنجازاتك. حاول مرة أخرى بعد قليل.',
  },
} as const;

/** The Intl tag: Arabic-Indic digits in Arabic (Q12), Latin in English. */
export const localeTag = (locale: Locale) => (locale === 'ar' ? 'ar-EG' : 'en');

/** A whole number in the locale's digits, e.g. 1240 → "1,240" / "١٬٢٤٠". */
export const formatNumber = (locale: Locale, n: number) =>
  new Intl.NumberFormat(localeTag(locale)).format(n);

const bdi = (text: string) => createElement('bdi', null, text);
const arabicPlural = new Intl.PluralRules('ar');

// Arabic forms by Intl.PluralRules category. "zero", "one" and "two" are
// whole phrases with no digit; the others follow the number.
const arabicEarned: Record<Intl.LDMLPluralRule, string> = {
  zero: 'لا شارات مكتسبة بعد',
  one: 'شارة واحدة مكتسبة',
  two: 'شارتان مكتسبتان',
  few: 'شارات مكتسبة',
  many: 'شارة مكتسبة',
  other: 'شارة مكتسبة',
};
const arabicDays: Record<Intl.LDMLPluralRule, string> = {
  zero: 'يوم',
  one: 'يوم واحد',
  two: 'يومان',
  few: 'أيام',
  many: 'يومًا',
  other: 'يوم',
};
const wholePhrase = (category: Intl.LDMLPluralRule) =>
  category === 'zero' || category === 'one' || category === 'two';

/** "3 earned" / "٣ شارات مكتسبة", the number in <bdi>. */
export function earnedCountText(locale: Locale, n: number): ReactNode {
  if (locale === 'en')
    return n === 0
      ? 'No badges earned yet'
      : createElement(Fragment, null, bdi(formatNumber(locale, n)), ' earned');
  const category = arabicPlural.select(n);
  const form = arabicEarned[category];
  return wholePhrase(category)
    ? form
    : createElement(Fragment, null, bdi(formatNumber(locale, n)), ` ${form}`);
}

/** "2 days" / "يومان", "11 days" / "١١ يومًا", the number in <bdi>. */
export function daysText(locale: Locale, n: number): ReactNode {
  if (locale === 'en')
    return createElement(
      Fragment,
      null,
      bdi(formatNumber(locale, n)),
      n === 1 ? ' day' : ' days',
    );
  const category = arabicPlural.select(n);
  const form = arabicDays[category];
  return category === 'one' || category === 'two'
    ? form
    : createElement(Fragment, null, bdi(formatNumber(locale, n)), ` ${form}`);
}

/**
 * A signed XP amount: "+20 XP", "-20 XP", "0 XP". The sign is written by
 * hand: Intl's own sign option adds a hidden mark in Arabic.
 */
export function xpText(locale: Locale, xp: number): string {
  const sign = xp > 0 ? '+' : xp < 0 ? '-' : '';
  return `${sign}${formatNumber(locale, Math.abs(xp))} XP`;
}

const eventLabels = {
  en: {
    assignment_pass: 'Assignment passed',
    project_accepted: 'Project accepted',
    placement_pass: 'Placement test passed',
    challenge_verified: 'Challenge completed',
  },
  ar: {
    assignment_pass: 'اجتياز تكليف',
    project_accepted: 'قبول مشروع',
    placement_pass: 'اجتياز اختبار تحديد المستوى',
    challenge_verified: 'إتمام تحدٍّ',
  },
} as const;
const otherEvent = { en: 'Reward', ar: 'مكافأة' } as const;
const correctionPrefix = { en: 'Correction: ', ar: 'تصحيح: ' } as const;

/** The learner-facing label of a ledger row; never the raw kind. */
export function ledgerEventText(
  locale: Locale,
  eventKind: string,
  entryKind: 'award' | 'reversal',
): string {
  const labels: Record<string, string> = eventLabels[locale];
  const label = Object.prototype.hasOwnProperty.call(labels, eventKind)
    ? labels[eventKind]!
    : otherEvent[locale];
  return entryKind === 'reversal'
    ? `${correctionPrefix[locale]}${label}`
    : label;
}

/** A ledger moment in the saved zone; UTC (and a note) when there is none. */
export function ledgerMomentText(
  locale: Locale,
  iso: string,
  timeZone: string | null,
): string {
  const zone = resolveTimeZone(timeZone);
  const text = new Intl.DateTimeFormat(localeTag(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zone,
  }).format(new Date(iso));
  if (zone !== 'UTC') return text;
  return locale === 'en' ? `${text} (UTC)` : `${text} (بتوقيت UTC)`;
}

/** A calendar date ('YYYY-MM-DD') read from its own parts, never shifted. */
export function calendarDateText(locale: Locale, date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year!, month! - 1, day!)));
}

export const fixedBadges = [
  'first_assignment',
  'first_project',
  'placement_passed',
] as const;
export type FixedBadge = (typeof fixedBadges)[number];
const stagePrefix = 'stage_complete:';

/**
 * The badges the page can name: the fixed kinds earned and the earned stage
 * keys in the API's order. Unknown ids and empty stage keys are skipped;
 * duplicates count once.
 */
export function parseBadges(ids: readonly string[]): {
  fixed: Set<FixedBadge>;
  stages: string[];
} {
  const fixed = new Set<FixedBadge>();
  const stages: string[] = [];
  for (const id of ids) {
    if ((fixedBadges as readonly string[]).includes(id))
      fixed.add(id as FixedBadge);
    else if (id.startsWith(stagePrefix)) {
      const key = id.slice(stagePrefix.length);
      if (key && !stages.includes(key)) stages.push(key);
    }
  }
  return { fixed, stages };
}

/** A fixed badge's name from the shared labels. */
export const badgeName = (locale: Locale, kind: FixedBadge) =>
  badgeLabels[kind][locale];

/**
 * A stage badge's name: the shared label with the stage title in <bdi>, or
 * "Stage complete" when the title is not known (never the key).
 */
export function stageBadgeName(
  locale: Locale,
  title: string | undefined,
): ReactNode {
  if (!title) return achievementsText[locale].stageFallback;
  const [before = '', after = ''] =
    badgeLabels.stage_complete[locale].split('{stage}');
  return createElement(Fragment, null, before, bdi(title), after);
}

// --- #84c: milestone and streak badges -------------------------------------

/**
 * A percentage with the locale's digits and sign, written by hand: the
 * Arabic percent sign (U+066A) in Arabic, as the notifications and the
 * Intl percent formats elsewhere in the app write it.
 */
const percentText = (locale: Locale, n: number) =>
  bdi(`${formatNumber(locale, n)}${locale === 'ar' ? '\u066a' : '%'}`);

/** "10% of Full Track" / "١٠٪ من المسار الكامل". */
export function milestoneName(locale: Locale, threshold: number): ReactNode {
  const t = achievementsText[locale];
  return createElement(
    Fragment,
    null,
    t.milestoneBefore,
    percentText(locale, threshold),
    t.milestoneAfter,
  );
}

/** The honest description of a milestone, with its threshold. */
export function milestoneDescription(
  locale: Locale,
  threshold: number,
): ReactNode {
  const t = achievementsText[locale];
  return createElement(
    Fragment,
    null,
    t.milestoneDescriptionBefore,
    percentText(locale, threshold),
    t.milestoneDescriptionAfter,
  );
}

/** "7-day streak" / "سلسلة ٧ أيام". */
export function streakBadgeName(locale: Locale, days: number): ReactNode {
  if (locale === 'en') return `${formatNumber(locale, days)}-day streak`;
  return createElement(Fragment, null, 'سلسلة ', daysText(locale, days));
}

/** The day a milestone was first recorded, as a long date in the saved zone. */
export function recordedDateText(
  locale: Locale,
  iso: string,
  timeZone: string | null,
): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: resolveTimeZone(timeZone),
  }).format(new Date(iso));
}
