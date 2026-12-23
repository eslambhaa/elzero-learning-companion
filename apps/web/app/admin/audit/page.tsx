import Link from 'next/link';
import { getAdminMe, getAuditFeed } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { adminWaking } from '../admin-waking';
import { AdminNav, AdminRefusal } from '../admin-nav';
import { adminCopy } from '../copy';
import { adminRolesCopy } from '../roles-copy';
import { AuditView } from './audit-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminRolesCopy[locale].auditPage.title };
}

// Admins only. The cursor is the opaque value of "Show older"; the API
// validates it. The feed is fetched together with the roles: the API refuses
// a non-admin with the same 403, and the page then ignores it.
export default async function AdminAudit({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string | string[] }>;
}) {
  const params = await searchParams;
  const cursor = typeof params.cursor === 'string' ? params.cursor : null;
  const [{ locale }, me, result] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getAuditFeed(cursor),
  ]);
  const t = adminRolesCopy[locale];
  const waking = await adminWaking(locale, t.auditPage.title, [me, result]);
  if (waking) return waking;
  const admin = me.ok && me.data.roles.admin;
  const feed = admin ? result : null;
  const expired =
    cursor !== null && feed?.ok === false && feed.error === 'invalid_request';
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
        <h1>{t.auditPage.title}</h1>
        {admin && <p className="admin-header-intro">{t.auditPage.intro}</p>}
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="audit" />
      )}
      {!admin ? (
        <AdminRefusal
          locale={locale}
          error={
            me.ok
              ? 'forbidden'
              : me.error === 'unauthenticated'
                ? 'unauthenticated'
                : me.error === 'forbidden'
                  ? 'forbidden'
                  : 'unavailable'
          }
          next="/admin/audit"
        />
      ) : (
        <>
          <AuditView
            locale={locale}
            feed={feed?.ok ? feed.data : null}
            older={cursor !== null}
            expired={expired}
          />
          {!feed?.ok && cursor !== null && !expired && (
            <Link href="/admin/audit" className="admin-back">
              {t.auditPage.newest}
            </Link>
          )}
        </>
      )}
    </div>
  );
}
