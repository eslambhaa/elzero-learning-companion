import { getAdminMe, getRoleHolders } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { adminWaking } from '../admin-waking';
import { AdminNav, AdminRefusal } from '../admin-nav';
import { adminCopy } from '../copy';
import { adminRolesCopy } from '../roles-copy';
import { changeRoleAction } from './actions';
import { RolesView } from './roles-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminRolesCopy[locale].rolesPage.title };
}

// Admins only. The API refuses everyone else with one 403. The holders are
// fetched together with the roles, so a cold API costs one wait, not two;
// for a non-admin the page ignores that 403 and shows its own refusal.
export default async function AdminRoles() {
  const [{ locale }, me, result] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getRoleHolders(),
  ]);
  const t = adminRolesCopy[locale];
  const waking = await adminWaking(locale, t.rolesPage.title, [me, result]);
  if (waking) return waking;
  const admin = me.ok && me.data.roles.admin;
  const holders = admin ? result : null;
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
        <h1>{t.rolesPage.title}</h1>
        {admin && <p className="admin-header-intro">{t.rolesPage.intro}</p>}
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="roles" />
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
          next="/admin/roles"
        />
      ) : (
        <RolesView
          locale={locale}
          holders={holders?.ok ? holders.data.holders : null}
          actions={{ changeRole: changeRoleAction }}
        />
      )}
    </div>
  );
}
