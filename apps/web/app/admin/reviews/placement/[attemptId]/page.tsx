import { placementAttemptIdSchema } from '@elzero/shared';
import { getAdminMe, getPlacementReview } from '../../../../api-client';
import { getPreferences } from '../../../../server-preferences';
import { adminWaking } from '../../../admin-waking';
import { AdminNav } from '../../../admin-nav';
import { adminCopy } from '../../../copy';
import { adminPlacementReviewsCopy } from '../../../placement-reviews-copy';
import {
  finalizePlacementReviewAction,
  releasePlacementReviewAction,
} from '../../placement-actions';
import { ReviewsRefusal } from '../../refusal';
import { PlacementReviewView } from './placement-review-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminPlacementReviewsCopy[locale].review.title };
}

// The reviewer's working view of a placement practical they hold (issue
// 117, part 117b). Reviewers only: everyone else gets the grading queue's refusal.
// The API answers the detail only to the reviewer who holds the claim (403
// otherwise), shown as an error of the view; the id is checked by the API
// client before it is sent. The roles and the detail load together.
export default async function AdminPlacementReview({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const { attemptId } = await params;
  const [{ locale }, me, result] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getPlacementReview(attemptId),
  ]);
  const t = adminPlacementReviewsCopy[locale];
  const waking = await adminWaking(locale, t.review.title, [me, result]);
  if (waking) return waking;
  const reviewer = me.ok && me.data.roles.reviewer;
  const valid = placementAttemptIdSchema.safeParse(attemptId).success;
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
          next={
            valid
              ? `/admin/reviews/placement/${attemptId.toLowerCase()}`
              : '/admin/reviews'
          }
        />
      ) : (
        <PlacementReviewView
          locale={locale}
          review={result.ok ? result.data : null}
          error={result.ok ? undefined : result.error}
          actions={{
            release: releasePlacementReviewAction,
            finalize: finalizePlacementReviewAction,
          }}
        />
      )}
    </div>
  );
}
