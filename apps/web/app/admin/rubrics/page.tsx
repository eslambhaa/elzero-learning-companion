import { getAdminMe, getRubricVersions } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { adminActionsCopy } from '../actions-copy';
import { ActionsRefusal, refusalOf } from '../actions-refusal';
import { adminWaking } from '../admin-waking';
import { AdminNav } from '../admin-nav';
import { adminCopy } from '../copy';
import { RubricsView } from './rubrics-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminActionsCopy[locale].rubrics.title };
}

// Admins only (#37, 37c), read-only: the owner approves rubric versions in
// the database. The versions are fetched together with the roles.
export default async function AdminRubrics() {
  const [{ locale }, me, rubrics] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getRubricVersions(),
  ]);
  const t = adminActionsCopy[locale].rubrics;
  const waking = await adminWaking(locale, t.title, [me, rubrics]);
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
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="rubrics" />
      )}
      {refusal ? (
        <ActionsRefusal locale={locale} error={refusal} next="/admin/rubrics" />
      ) : (
        <RubricsView
          locale={locale}
          rubrics={rubrics.ok ? rubrics.data : null}
        />
      )}
    </div>
  );
}
