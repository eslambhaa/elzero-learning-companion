import Link from 'next/link';
import { getAdminMe, getAuditFeed } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { AdminNav, AdminRefusal } from '../admin-nav';
import { adminRolesCopy } from '../roles-copy';
import { AuditView } from './audit-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminRolesCopy[locale].auditPage.title };
}

// Admins only. The cursor is the opaque value of "Show older"; the API
// validates it.
export default async function AdminAudit({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string | string[] }>;
}) {
  const [{ locale }, me, params] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    searchParams,
  ]);
  const t = adminRolesCopy[locale];
  const cursor = typeof params.cursor === 'string' ? params.cursor : null;
  const admin = me.ok && me.data.roles.admin;
  const feed = admin ? await getAuditFeed(cursor) : null;
  return (
    <div className="admin-page">
      <header>
        <h1>{t.auditPage.title}</h1>
        {admin && <p>{t.auditPage.intro}</p>}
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
          />
          {!feed?.ok && cursor !== null && (
            <Link href="/admin/audit">{t.auditPage.newest}</Link>
          )}
        </>
      )}
    </div>
  );
}
