import { getAdminMe } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { getSignedInUserId } from '../../supabase-server';
import { adminActionsCopy } from '../actions-copy';
import { ActionsRefusal, refusalOf } from '../actions-refusal';
import { adminWaking } from '../admin-waking';
import { AdminNav } from '../admin-nav';
import { adminCopy } from '../copy';
import { findCertificateAction, revokeCertificateAction } from './actions';
import { CertificatesView } from './certificates-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminActionsCopy[locale].certificates.title };
}

// Admins only (#37, 37c). The signed-in user's id only hides Revoke on the
// admin's own certificate; the API and the database refuse it anyway.
export default async function AdminCertificates() {
  const [{ locale }, me, adminId] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getSignedInUserId(),
  ]);
  const t = adminActionsCopy[locale].certificates;
  const waking = await adminWaking(locale, t.title, [me]);
  if (waking) return waking;
  const refusal = refusalOf(me);
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
        <h1>{t.title}</h1>
        {!refusal && <p className="admin-header-intro">{t.intro}</p>}
      </header>
      {me.ok && (
        <AdminNav
          locale={locale}
          roles={me.data.roles}
          current="certificates"
        />
      )}
      {refusal ? (
        <ActionsRefusal
          locale={locale}
          error={refusal}
          next="/admin/certificates"
        />
      ) : (
        <CertificatesView
          locale={locale}
          adminId={adminId ?? ''}
          actions={{
            find: findCertificateAction,
            revoke: revokeCertificateAction,
          }}
        />
      )}
    </div>
  );
}
