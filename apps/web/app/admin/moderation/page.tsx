import {
  getAdminMe,
  getModerationHolds,
  getModerationQueue,
} from '../../api-client';
import { getPreferences } from '../../server-preferences';
import { adminWaking } from '../admin-waking';
import { AdminNav } from '../admin-nav';
import { adminCopy } from '../copy';
import { adminModerationCopy } from '../moderation-copy';
import {
  liftSuspensionAction,
  moderateAction,
  restoreEntryAction,
} from './actions';
import { ModerationView } from './moderation-view';
import { ModerationRefusal } from './refusal';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return { title: adminModerationCopy[locale].title };
}

type SearchParams = Record<string, string | string[] | undefined>;
// The queue page offset from ?offset=: a whole number from 0 to 100000, the
// API's own bounds; anything else reads from the oldest report.
const offsetOf = (value: string | string[] | undefined) => {
  const text = typeof value === 'string' ? value : '';
  const n = /^\d{1,6}$/.test(text) ? Number(text) : 0;
  return n <= 100000 ? n : 0;
};

// Moderators only (#124, owner Q4); an admin alone is not one. The API
// refuses everyone else with one 403. The queue and the holds are fetched
// together with the roles, so a cold API costs one wait, not three; for a
// non-moderator the page ignores those answers and shows its own refusal.
// The props may be left out (a test render), so they are read with ?.
export default async function AdminModeration(props: {
  searchParams?: Promise<SearchParams>;
}) {
  const offset = offsetOf((await props?.searchParams)?.offset);
  const [{ locale }, me, queue, holds] = await Promise.all([
    getPreferences(),
    getAdminMe(),
    getModerationQueue(offset),
    getModerationHolds(),
  ]);
  const t = adminModerationCopy[locale];
  const waking = await adminWaking(locale, t.title, [me, queue, holds]);
  if (waking) return waking;
  const moderator = me.ok && me.data.roles.moderator;
  return (
    <div className="admin-page admin-content">
      <header className="admin-header">
        <div className="eyebrow">
          <span aria-hidden="true" />
          {adminCopy[locale].eyebrow}
        </div>
        <h1>{t.title}</h1>
        {moderator && <p className="admin-header-intro">{t.intro}</p>}
      </header>
      {me.ok && (
        <AdminNav locale={locale} roles={me.data.roles} current="moderation" />
      )}
      {!moderator ? (
        <ModerationRefusal
          locale={locale}
          error={
            me.ok || me.error === 'forbidden'
              ? 'forbidden'
              : me.error === 'unauthenticated'
                ? 'unauthenticated'
                : 'unavailable'
          }
          next="/admin/moderation"
        />
      ) : (
        <ModerationView
          locale={locale}
          queue={queue.ok ? queue.data : null}
          holds={holds.ok ? holds.data : null}
          offset={offset}
          actions={{
            moderate: moderateAction,
            restore: restoreEntryAction,
            lift: liftSuspensionAction,
          }}
        />
      )}
    </div>
  );
}
