import { createElement, Fragment, type ReactNode } from 'react';
import type { AdminMeResponse, RewardsResponse } from '@elzero/shared';
import type { AdminRoleResult } from '../api-client';

// Copy and pure helpers for the private profile page (85d of #85). Nothing
// here reads the clock, the network or the device. The sign-in name and email
// are shown to their own learner only. Numbers arrive already
// formatted in the locale's digits; aliases sit in an LTR <bdi>.

const bdi = (text: string) => createElement('bdi', null, text);
const ltr = (text: string) => createElement('bdi', { dir: 'ltr' }, text);
const join = (...parts: ReactNode[]) => createElement(Fragment, null, ...parts);

export const profileText = {
  en: {
    title: 'Profile',
    eyebrow: 'Private to you',
    heading: 'Profile and skill evidence',
    lead: 'Only you can see this page. There is no public version of your profile.',
    privateChip: 'Profile is private',
    loading: 'Loading your profile…',
    identityTitle: 'Your private profile',
    privacy:
      'Your sign-in name and email are shown to you only and are never published.',
    name: 'Name',
    email: 'Email',
    summary: 'Account summary',
    level: (n: string): ReactNode => join('Level ', bdi(n)),
    xp: (n: string): ReactNode => join(bdi(n), ' XP'),
    alias: (alias: string): ReactNode => join('Pseudonym: ', ltr(alias)),
    rewardsFailed: 'Level and XP could not be loaded.',
    settings: 'Edit settings',
    portfolioTitle: 'Your projects',
    reviewedTitle: 'Projects accepted after review',
    reviewedBadge: 'Reviewed',
    accepted:
      'A project accepted after a human review counts in your XP record.',
    notAccepted: 'No accepted project counts in your XP record right now.',
    reviewFailed: 'Review status could not be loaded.',
    githubTitle: 'Assignment submissions',
    notVerified: 'Not verified',
    quality: "A GitHub link alone never proves a project's quality.",
    countFailed: 'Submissions could not be counted.',
    notAvailable:
      'A list of your projects with their names and review results is not available yet.',
    evidenceTitle: 'Verified evidence',
    evidenceLead:
      'Results the platform checked or a person reviewed, from your certificate and your recent XP history. Nothing you reported yourself counts here.',
    certificate: 'Full Track certificate',
    verified: 'Verified',
    evidenceFailed: 'Your verified results could not be loaded.',
    evidenceEmpty:
      'No verified results in your recent XP history. Assignments passed on review, accepted projects and passed placement tests appear here.',
    selfReport: (n: string): ReactNode =>
      join(
        'Lessons you marked complete: ',
        bdi(n),
        '. This is self-reported, not verified evidence.',
      ),
    history: 'Full XP history',
    progressLink: 'Progress details',
    visibilityTitle: 'What others can see',
    thisPage: 'This page',
    onlyYou: 'Only you. There is no public profile page.',
    community: 'Community',
    listed: (alias: string): ReactNode =>
      join('You appear on the leaderboard as ', ltr(alias), '.'),
    notListed: 'You are not listed in the community.',
    communityFailed: 'Community status could not be loaded.',
    manage: 'Manage visibility',
    certificateLink: 'Certificate link',
    linkOn: 'On: anyone with the link sees the printed name and issue date.',
    linkOff: 'Off.',
    revoked: 'The certificate is revoked.',
    revokedLinkOn:
      'Link on: anyone with the link sees only that it is revoked and when.',
    revokedLinkOff: 'Link off.',
    noCertificate: 'No certificate yet.',
    certificateFailed: 'Certificate status could not be loaded.',
    certificatePage: 'Certificate',
    signedOut: 'Sign in to see your private profile.',
    signIn: 'Sign in',
    sessionEnded: 'Your session has ended.',
    signInAgain: 'Sign in again',
    adminTitle: 'Admin workspace',
    adminLead:
      'Your account holds the admin role. Each admin page checks it again.',
    adminOpen: 'Open the admin workspace',
    reviewerTitle: 'Assignment reviews',
    reviewerLead:
      'Your account holds the reviewer role. Submissions of other learners wait for you in the grading queue.',
    reviewerOpen: 'Open the grading queue',
    loadFailedTitle: "Your profile couldn't load",
    loadFailedBody:
      'The server answered, but your profile could not be loaded. Try again in a moment.',
  },
  ar: {
    title: 'الملف الشخصي',
    eyebrow: 'خاص بك وحدك',
    heading: 'الملف الشخصي وأدلة المهارات',
    lead: 'لا يرى هذه الصفحة أحد غيرك. لا توجد نسخة عامة من ملفك.',
    privateChip: 'الملف خاص',
    loading: 'جارٍ تحميل ملفك الشخصي…',
    identityTitle: 'ملفك الخاص',
    privacy:
      'اسمك وبريدك من حساب تسجيل الدخول يظهران لك وحدك، ولا يُنشران أبدًا.',
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    summary: 'ملخص حسابك',
    level: (n: string): ReactNode => join('المستوى ', bdi(n)),
    xp: (n: string): ReactNode => join(bdi(n), ' XP'),
    alias: (alias: string): ReactNode => join('الاسم المستعار: ', ltr(alias)),
    rewardsFailed: 'تعذّر تحميل المستوى وXP.',
    settings: 'تعديل الإعدادات',
    portfolioTitle: 'مشاريعك',
    reviewedTitle: 'مشاريع مقبولة بعد المراجعة',
    reviewedBadge: 'مراجَع',
    accepted: 'يُحتسب في سجل XP مشروع قُبل بعد مراجعة بشرية.',
    notAccepted: 'لا يُحتسب في سجل XP أي مشروع مقبول حاليًا.',
    reviewFailed: 'تعذّر تحميل حالة المراجعة.',
    githubTitle: 'تسليمات التكليفات',
    notVerified: 'غير موثّقة',
    quality: 'رابط GitHub وحده لا يثبت جودة المشروع.',
    countFailed: 'تعذّر تحميل عدد التسليمات.',
    notAvailable: 'قائمة مشاريعك بأسمائها ونتائج مراجعتها غير متاحة بعد.',
    evidenceTitle: 'الأدلة الموثّقة',
    evidenceLead:
      'نتائج تحققت منها المنصة أو راجعها شخص، من شهادتك ومن سجل XP الحديث. لا يُحتسب هنا ما أقررت به بنفسك.',
    certificate: 'شهادة المسار الكامل',
    verified: 'موثّق',
    evidenceFailed: 'تعذّر تحميل نتائجك الموثّقة.',
    evidenceEmpty:
      'لا توجد نتائج موثّقة في سجل XP الحديث. تظهر هنا التكليفات المجتازة بعد المراجعة والمشاريع المقبولة واختبارات تحديد المستوى المجتازة.',
    selfReport: (n: string): ReactNode =>
      join(
        'دروس أشرت إلى إكمالها: ',
        bdi(n),
        '. هذا إقرار ذاتي وليس دليلًا موثّقًا.',
      ),
    history: 'سجل XP كاملًا',
    progressLink: 'تفاصيل التقدم',
    visibilityTitle: 'ما الذي يراه الآخرون',
    thisPage: 'هذه الصفحة',
    onlyYou: 'أنت فقط. لا توجد صفحة ملف عامة.',
    community: 'المجتمع',
    listed: (alias: string): ReactNode =>
      join('تظهر في لوحة الترتيب باسمك المستعار ', ltr(alias), '.'),
    notListed: 'لا تظهر في المجتمع.',
    communityFailed: 'تعذّر تحميل حالة المجتمع.',
    manage: 'إدارة الظهور',
    certificateLink: 'رابط الشهادة',
    linkOn: 'مفعّل: يرى من لديه الرابط الاسم المطبوع وتاريخ الإصدار.',
    linkOff: 'متوقف.',
    revoked: 'الشهادة ملغاة.',
    revokedLinkOn:
      'الرابط مفعّل: يرى من لديه الرابط أنها ملغاة وتاريخ إلغائها فقط.',
    revokedLinkOff: 'الرابط متوقف.',
    noCertificate: 'لا توجد شهادة بعد.',
    certificateFailed: 'تعذّر تحميل حالة الشهادة.',
    certificatePage: 'الشهادة',
    signedOut: 'سجّل الدخول لعرض ملفك الخاص.',
    signIn: 'تسجيل الدخول',
    sessionEnded: 'انتهت جلستك.',
    signInAgain: 'سجّل الدخول مرة أخرى',
    adminTitle: 'مساحة الإدارة',
    adminLead: 'يحمل حسابك دور المسؤول، وتتحقق كل صفحة إدارة منه مرة أخرى.',
    adminOpen: 'افتح مساحة الإدارة',
    reviewerTitle: 'مراجعة التكليفات',
    reviewerLead:
      'يحمل حسابك دور المراجع. تنتظرك تسليمات المتعلمين الآخرين في قائمة المراجعة.',
    reviewerOpen: 'افتح قائمة المراجعة',
    loadFailedTitle: 'تعذّر تحميل ملفك الشخصي',
    loadFailedBody:
      'استجاب الخادم، لكن تعذّر تحميل ملفك الشخصي. حاول مرة أخرى بعد قليل.',
  },
} as const;

/** Where the signed-out block and an ended session sign in, coming back. */
export const signInHref = `/login?next=${encodeURIComponent('/profile')}`;

/**
 * Where the profile's admin link goes, from the server's answer to
 * GET /v1/admin/me (#181). Only an admin gets a link: the first admin tab the
 * account opens, as the admin nav orders them. Content (/admin) needs an
 * editor or publisher grant too, so an admin without one goes to Roles. Any
 * failure, or no admin role, gives no link; every admin page and the API
 * check the role again.
 */
export function adminWorkspaceHref(
  me: AdminRoleResult<AdminMeResponse> | undefined,
): '/admin' | '/admin/roles' | null {
  if (!me?.ok || !me.data.roles.admin) return null;
  const { editor, publisher } = me.data.roles;
  return editor || publisher ? '/admin' : '/admin/roles';
}

type LedgerRow = RewardsResponse['ledger'][number];

/** The ledger kinds a server check or a human review decides. */
const verifiedKinds: readonly string[] = [
  'assignment_pass',
  'project_accepted',
  'placement_pass',
];

/**
 * The newest (at most five) verified awards that were not taken back, in API
 * order (newest first). A reversal copies its award's kind and source, so
 * awards and reversals are netted per kind and source; challenges, unknown
 * kinds and reversal rows are never returned.
 */
export function verifiedResults(ledger: readonly LedgerRow[]): LedgerRow[] {
  const rows = ledger.filter((row) => verifiedKinds.includes(row.eventKind));
  const net = new Map<string, number>();
  const keyOf = (row: LedgerRow) => `${row.eventKind}\n${row.sourceId}`;
  for (const row of rows) {
    const key = keyOf(row);
    net.set(key, (net.get(key) ?? 0) + (row.entryKind === 'award' ? 1 : -1));
  }
  const kept: LedgerRow[] = [];
  for (const row of rows) {
    if (row.entryKind !== 'award') continue;
    const key = keyOf(row);
    const left = net.get(key) ?? 0;
    if (left <= 0) continue;
    net.set(key, left - 1);
    kept.push(row);
    if (kept.length === 5) break;
  }
  return kept;
}
