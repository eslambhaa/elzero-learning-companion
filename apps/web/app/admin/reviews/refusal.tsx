import Link from 'next/link';
import type { Locale } from '../../preferences';
import { adminReviewsCopy } from '../reviews-copy';

// The refusal on /admin/reviews and /admin/reviews/[id]: sign in, not a
// reviewer, or the API is unavailable (with a reload link).
export function ReviewsRefusal({
  locale,
  error,
  next,
}: {
  locale: Locale;
  error: 'unauthenticated' | 'forbidden' | 'unavailable';
  next: string;
}) {
  const t = adminReviewsCopy[locale];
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
