import { Banner } from '@elzero/ui';
import { getCommunity, getLeaderboard } from '../api-client';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { aliasAction, joinAction, withdrawAction } from './actions';
import { communityText } from './community-text';
import { CommunityView } from './community-view';

export async function generateMetadata() {
  return pageMetadata('community');
}
export default async function Community() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  const t = communityText[locale];
  const body = async () => {
    if (!signedIn) return <p className="hint">{t.signIn}</p>;
    const status = await getCommunity();
    if (!status.ok || !status.data)
      return <Banner tone="warning">{t.error}</Banner>;
    // Below 50% Full Track the API omits invitation_eligible: no invite UI.
    // A member always keeps the withdraw control.
    if (!status.data.invitation_eligible && !status.data.joined)
      return <p className="hint">{t.locked}</p>;
    const board = await getLeaderboard();
    return (
      <CommunityView
        locale={locale}
        status={status.data}
        rows={board.ok && board.data ? board.data.rows : null}
        actions={{
          join: joinAction,
          alias: aliasAction,
          withdraw: withdrawAction,
        }}
      />
    );
  };
  return (
    <PageContent page="community">
      {await body()}
      <p className="hint community-attribution">{t.attribution}</p>
    </PageContent>
  );
}
