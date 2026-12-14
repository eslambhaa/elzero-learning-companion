import { getAdminMe, getGradingQueue } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { AdminNav } from '../admin-nav';
import { adminCopy } from '../copy';
import { adminReviewsCopy } from '../reviews-copy';
import { claimReviewAction, startCheckReviewAction } from './actions';
import { ReviewsRefusal } from './refusal';
import { ReviewQueueView } from './queue-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminReviewsCopy[locale].title };
}

// Reviewers only. The API refuses everyone else with one 403. The queue is
// fetched together with the roles, so a cold API costs one wait, not two;
// for a non-reviewer the page ignores that 403 and shows its own refusal.
export default async function AdminReviews() {
  const [{ locale }, me, result] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getGradingQueue(),
  ]);
  const t = adminReviewsCopy[locale];
  const reviewer = me.ok && me.data.roles.reviewer;
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
        <h1>{t.title}</h1>
        {reviewer && <p className="admin-header-intro">{t.intro}</p>}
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
        <ReviewQueueView
          locale={locale}
          queue={result.ok ? result.data : null}
          actions={{
            claim: claimReviewAction,
            startCheck: startCheckReviewAction,
          }}
          now={Date.now()}
        />
      )}
    </div>
  );
}
