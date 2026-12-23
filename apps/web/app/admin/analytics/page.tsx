import { analyticsConfig } from '@elzero/shared';
import { getAdminAnalytics, getAdminMe } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { ActionsRefusal, refusalOf } from '../actions-refusal';
import { adminWaking } from '../admin-waking';
import { AdminNav } from '../admin-nav';
import { adminAnalyticsCopy } from '../analytics-copy';
import { adminCopy } from '../copy';
import { AnalyticsView, weekOptions } from './analytics-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminAnalyticsCopy[locale].title };
}

// Only the exact strings of the selector are forwarded; anything else
// (missing, repeated, 0, 27, 1.5, padded) leaves the API default of 12.
function weeksOf(value: string | string[] | undefined): number | null {
  if (typeof value !== 'string') return null;
  return weekOptions.find((option) => String(option) === value) ?? null;
}

// Admins only (#39, part 39b), read-only: the figures of
// GET /v1/admin/analytics, fetched together with the roles. The API and the
// database refuse a non-admin anyway; a refusal of the analytics read itself
// (a role revoked in between, or a lapsed session) shows the same refusal.
export default async function AdminAnalytics({
  searchParams,
}: {
  searchParams: Promise<{ weeks?: string | string[] }>;
}) {
  const params = await searchParams;
  const weeks = weeksOf(params.weeks);
  const [{ locale }, me, result] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getAdminAnalytics(weeks),
  ]);
  const t = adminAnalyticsCopy[locale];
  const waking = await adminWaking(locale, t.title, [me, result]);
  if (waking) return waking;
  const refusal =
    refusalOf(me) ??
    (!result.ok &&
    (result.error === 'forbidden' || result.error === 'unauthenticated')
      ? result.error
      : null);
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
        <h1>{t.title}</h1>
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="analytics" />
      )}
      {refusal ? (
        <ActionsRefusal
          locale={locale}
          error={refusal}
          next="/admin/analytics"
        />
      ) : (
        <AnalyticsView
          locale={locale}
          report={result.ok ? result.data : null}
          error={result.ok ? null : result.error}
          weeks={weeks ?? analyticsConfig.defaultWeeks}
        />
      )}
    </div>
  );
}
