import { Banner } from '@elzero/ui';
import { getCommunity, getFriends, getLeaderboard } from '../api-client';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import {
  acceptRequestAction,
  aliasAction,
  blockAction,
  cancelRequestAction,
  declineRequestAction,
  findMemberAction,
  joinAction,
  loadFriendsAction,
  removeFriendAction,
  reportAction,
  requestFriendAction,
  unblockAction,
  withdrawAction,
} from './actions';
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
    // Members also get their friends; a failed fetch shows only inside the
    // Friends card. The leaderboard is filtered for the caller by the API.
    const [board, friends] = await Promise.all([
      getLeaderboard(),
      status.data.joined ? getFriends() : Promise.resolve(null),
    ]);
    return (
      <CommunityView
        locale={locale}
        status={status.data}
        rows={board.ok && board.data ? board.data.rows : null}
        actions={{
          join: joinAction,
          alias: aliasAction,
          withdraw: withdrawAction,
          findMember: findMemberAction,
          loadFriends: loadFriendsAction,
          requestFriend: requestFriendAction,
          acceptRequest: acceptRequestAction,
          declineRequest: declineRequestAction,
          cancelRequest: cancelRequestAction,
          removeFriend: removeFriendAction,
          block: blockAction,
          unblock: unblockAction,
          report: reportAction,
        }}
        friends={friends?.ok && friends.data ? friends.data : null}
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
