import { getAdminMe, getReviewerWork } from '../../../api-client';
import { assignmentEntry } from '../../../roadmap/stage-catalog';
import { getPreferences } from '../../../server-preferences';
import { adminWaking } from '../../admin-waking';
import { AdminNav } from '../../admin-nav';
import { adminCopy } from '../../copy';
import { adminReviewsCopy } from '../../reviews-copy';
import { finalizeReviewAction, saveReviewScoresAction } from '../actions';
import { ReviewsRefusal } from '../refusal';
import { ReviewWorkView } from './review-view';

// Sign-in returns to this review; an id that is not a UUID returns to the
// queue.
const reviewPath =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const waking = await adminWaking(locale, t.review.title, [me, result]);
  if (waking) return waking;
  const reviewer = me.ok && me.data.roles.reviewer;
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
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
          next={reviewPath.test(id) ? `/admin/reviews/${id}` : '/admin/reviews'}
        />
      ) : (
        <ReviewWorkView
          locale={locale}
          work={result.ok ? result.data : null}
          error={result.ok ? undefined : result.error}
          taskUrl={
            result.ok
              ? (assignmentEntry(result.data.assignment.key)?.sourceUrl ?? null)
              : null
          }
          actions={{
            saveScores: saveReviewScoresAction,
            finalize: finalizeReviewAction,
          }}
        />
      )}
    </div>
  );
}
