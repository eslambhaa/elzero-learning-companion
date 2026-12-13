import Link from 'next/link';
import type { AdminMeResponse } from '@elzero/shared';
import type { AdminRoleResult } from '../api-client';
import type { Locale } from '../preferences';
import { adminActionsCopy } from './actions-copy';

export type ActionsPath =
  | '/admin/rewards'
  | '/admin/certificates'
  | '/admin/rubrics'
  | '/admin/analytics';
type Refusal = 'unauthenticated' | 'forbidden' | 'unavailable';

// The refusal of an admin action page, from GET /v1/admin/me: not signed
// in, not an admin, or the API is unavailable. Null for an admin.
export function refusalOf(
  me: AdminRoleResult<AdminMeResponse>,
): Refusal | null {
  if (me.ok) return me.data.roles.admin ? null : 'forbidden';
  return me.error === 'unauthenticated' || me.error === 'forbidden'
    ? me.error
    : 'unavailable';
}

// The refusal on /admin/rewards, /admin/certificates, /admin/rubrics and
// /admin/analytics, with a sign-in link back to the page or a reload link.
export function ActionsRefusal({
  locale,
  error,
  next,
}: {
  locale: Locale;
  error: Refusal;
  next: ActionsPath;
}) {
  const t = adminActionsCopy[locale];
  return (
    <p className="alert" role="alert">
      {t.refusal[error]}{' '}
      {error === 'unauthenticated' && (
        <Link href={`/login?next=${encodeURIComponent(next)}`}>{t.signIn}</Link>
      )}
      {error === 'unavailable' && <a href="">{t.reload}</a>}
    </p>
  );
}
