import Link from 'next/link';
import type { AdminMeResponse } from '@elzero/shared';
import type { Locale } from '../preferences';
import { adminActionsCopy } from './actions-copy';
import { adminAnalyticsCopy } from './analytics-copy';
import { adminModerationCopy } from './moderation-copy';
import { adminReviewsCopy } from './reviews-copy';
import { adminRolesCopy } from './roles-copy';

export type AdminSection =
  | 'content'
  | 'roles'
  | 'audit'
  | 'rewards'
  | 'certificates'
  | 'rubrics'
  | 'analytics'
  | 'reviews'
  | 'moderation';
type Roles = AdminMeResponse['roles'];

const order: (keyof Roles)[] = [
  'admin',
  'editor',
  'publisher',
  'reviewer',
  'moderator',
];

// Admin sub-navigation (#37, 37a): Content for editors and publishers, Roles
// and Audit log for admins, then Rewards, Certificates and Rubrics (37c)
// and Analytics (#39),
// Grading queue for reviewers (37b), Moderation for moderators (#124), from
// GET /v1/admin/me, plus a badge per held role. It only hides what the API
// would refuse anyway.
export function AdminNav({
  locale,
  roles,
  current,
}: {
  locale: Locale;
  roles: Roles;
  current: AdminSection;
}) {
  const t = adminRolesCopy[locale];
  const tabs: { section: AdminSection; href: string; label: string }[] = [];
  if (roles.editor || roles.publisher)
    tabs.push({ section: 'content', href: '/admin', label: t.nav.content });
  if (roles.admin) {
    tabs.push({ section: 'roles', href: '/admin/roles', label: t.nav.roles });
    tabs.push({ section: 'audit', href: '/admin/audit', label: t.nav.audit });
    const n = adminActionsCopy[locale].nav;
    tabs.push({ section: 'rewards', href: '/admin/rewards', label: n.rewards });
    tabs.push({
      section: 'certificates',
      href: '/admin/certificates',
      label: n.certificates,
    });
    tabs.push({ section: 'rubrics', href: '/admin/rubrics', label: n.rubrics });
    tabs.push({
      section: 'analytics',
      href: '/admin/analytics',
      label: adminAnalyticsCopy[locale].title,
    });
  }
  if (roles.reviewer)
    tabs.push({
      section: 'reviews',
      href: '/admin/reviews',
      label: adminReviewsCopy[locale].title,
    });
  if (roles.moderator)
    tabs.push({
      section: 'moderation',
      href: '/admin/moderation',
      label: adminModerationCopy[locale].title,
    });
  const held = order.filter((role) => roles[role]);
  return (
    <div className="admin-subnav">
      {tabs.length > 0 && (
        <nav aria-label={t.nav.label}>
          <ul role="list">
            {tabs.map((tab) => (
              <li key={tab.section}>
                <Link
                  href={tab.href}
                  aria-current={tab.section === current ? 'page' : undefined}
                >
                  {tab.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {held.length > 0 && (
        <ul role="list" className="admin-badges" aria-label={t.nav.held}>
          {held.map((role) => (
            <li key={role} className="admin-badge">
              {t.roles[role]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The refusal on /admin/roles and /admin/audit: sign in, not an admin, or
// the API is unavailable (with a reload link, as on /admin). The audit page
// names itself in the sign-in and unavailable lines.
export function AdminRefusal({
  locale,
  error,
  next,
}: {
  locale: Locale;
  error: 'unauthenticated' | 'forbidden' | 'unavailable';
  next: '/admin/roles' | '/admin/audit';
}) {
  const t = adminRolesCopy[locale];
  const audit = next === '/admin/audit';
  const text =
    audit && error === 'unauthenticated'
      ? t.auditPage.signInNeeded
      : audit && error === 'unavailable'
        ? t.auditPage.unavailable
        : t.errors[error];
  return (
    <p className="alert" role="alert">
      {text}{' '}
      {error === 'unauthenticated' && (
        <Link href={`/login?next=${encodeURIComponent(next)}`}>{t.signIn}</Link>
      )}
      {error === 'unavailable' && <a href="">{t.reload}</a>}
    </p>
  );
}
