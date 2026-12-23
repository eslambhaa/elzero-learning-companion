import Link from 'next/link';
import type { Locale } from '../../preferences';
import { adminModerationCopy } from '../moderation-copy';

// The refusal on /admin/moderation, in the admin refusal pattern of
// actions-refusal.tsx: sign in, not a moderator (an admin alone is not
// one), or the API is unavailable (with a reload link).
export function ModerationRefusal({
  locale,
  error,
  next,
}: {
  locale: Locale;
  error: 'unauthenticated' | 'forbidden' | 'unavailable';
  next: '/admin/moderation';
}) {
  const t = adminModerationCopy[locale];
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
