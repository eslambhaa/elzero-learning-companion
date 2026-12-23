import { getAdminMe, getRewardsConfig } from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { adminActionsCopy } from '../actions-copy';
import { ActionsRefusal, refusalOf } from '../actions-refusal';
import { adminWaking } from '../admin-waking';
import { AdminNav } from '../admin-nav';
import { adminCopy } from '../copy';
import { lookupXpAction, reverseXpAction } from './actions';
import { RewardsView } from './rewards-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminActionsCopy[locale].rewards.title };
}

// Admins only (#37, 37c). The configuration is fetched together with the
// roles, so a cold API costs one wait; for a non-admin the page ignores
// that 403 and shows its own refusal.
export default async function AdminRewards() {
  const [{ locale }, me, config] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getRewardsConfig(),
  ]);
  const t = adminActionsCopy[locale].rewards;
  const waking = await adminWaking(locale, t.title, [me, config]);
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
        <AdminNav locale={locale} roles={me.data.roles} current="rewards" />
      )}
      {refusal ? (
        <ActionsRefusal locale={locale} error={refusal} next="/admin/rewards" />
      ) : (
        <RewardsView
          locale={locale}
          config={config.ok ? config.data : null}
          actions={{ lookup: lookupXpAction, reverse: reverseXpAction }}
        />
      )}
    </div>
  );
}
