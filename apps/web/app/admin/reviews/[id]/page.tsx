import { getAdminMe, getReviewerWork } from '../../../api-client';
import { getPreferences } from '../../../server-preferences';
import { AdminNav } from '../../admin-nav';
import { adminReviewsCopy } from '../../reviews-copy';
import { finalizeReviewAction, saveReviewScoresAction } from '../actions';
import { ReviewsRefusal } from '../refusal';
import { ReviewWorkView } from './review-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminReviewsCopy[locale].review.title };
}

// The reviewer's working view of a review they hold. The API refuses
// everyone else (not a reviewer, not the holder) with one 403, shown as an
// error of the view; the id is checked by the API client before it is sent.
export default async function AdminReview({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [{ locale }, me, result] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getReviewerWork(id),
  ]);
  const t = adminReviewsCopy[locale];
  const reviewer = me.ok && me.data.roles.reviewer;
  return (
    <div className="admin-page">
      <header>
        <h1>{t.review.title}</h1>
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="reviews" />
      )}
      {!reviewer ? (
        <ReviewsRefusal
          locale={locale}
          error={
            me.ok || me.error === 'forbidden'
              ? 'forbidden'
              : me.error === 'unauthenticated'
                ? 'unauthenticated'
                : 'unavailable'
          }
          next="/admin/reviews"
        />
      ) : (
        <ReviewWorkView
          locale={locale}
          work={result.ok ? result.data : null}
          error={result.ok ? undefined : result.error}
          actions={{
            saveScores: saveReviewScoresAction,
            finalize: finalizeReviewAction,
          }}
        />
      )}
    </div>
  );
}
