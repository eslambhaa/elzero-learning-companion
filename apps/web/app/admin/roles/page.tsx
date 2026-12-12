import { getAdminMe, getRoleHolders } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { AdminNav, AdminRefusal } from '../admin-nav';
import { adminRolesCopy } from '../roles-copy';
import { changeRoleAction } from './actions';
import { RolesView } from './roles-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminRolesCopy[locale].rolesPage.title };
}

// Admins only. The API refuses everyone else with one 403; the page shows the
// same refusal without asking for the holders.
export default async function AdminRoles() {
  const [{ locale }, me] = await Promise.all([getPreferences(), getAdminMe()]);
  const t = adminRolesCopy[locale];
  const admin = me.ok && me.data.roles.admin;
  const holders = admin ? await getRoleHolders() : null;
  return (
    <div className="admin-page">
      <header>
        <h1>{t.rolesPage.title}</h1>
        {admin && <p>{t.rolesPage.intro}</p>}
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
