import { AppIcon, Banner, Card } from '@elzero/ui';
import {
  getCommunity,
  getFriendChallenges,
  getFriends,
  getLeaderboard,
} from '../api-client';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import {
  acceptChallengeAction,
  acceptRequestAction,
  aliasAction,
  blockAction,
  cancelChallengeAction,
  cancelRequestAction,
  challengeAction,
  declineChallengeAction,
  declineRequestAction,
  findMemberAction,
  joinAction,
  loadChallengesAction,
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
    if (!signedIn)
      return (
        <div className="community-signed-out">
          <p>{t.signIn}</p>
          <a
            href="/login?next=%2Fcommunity"
            className="community-action community-action-primary"
          >
            {t.signInLink}
          </a>
        </div>
      );
    const status = await getCommunity();
    if (!status.ok || !status.data)
      return <Banner tone="warning">{t.error}</Banner>;
    // Below 50% Full Track the API omits invitation_eligible: no invite UI.
    // A member always keeps the withdraw control.
    if (!status.data.invitation_eligible && !status.data.joined)
      return (
        <Card
          className="community-card community-locked"
          aria-labelledby="community-locked-title"
        >
          <div className="community-card-head">
            <span className="community-icon-tile">
              <AppIcon name="lock" />
            </span>
            <h2 id="community-locked-title">{t.lockedTitle}</h2>
          </div>
          <p>{t.locked}</p>
          <a href="/progress" className="community-action">
            {t.progressLink}
          </a>
        </Card>
      );
    // Members also get their friends and friend challenges; a failed fetch
    // shows only inside the Friends card (or its Challenges section). The
    // leaderboard is filtered for the caller by the API.
    const [board, friends, challenges] = await Promise.all([
      getLeaderboard(),
      status.data.joined ? getFriends() : Promise.resolve(null),
      status.data.joined ? getFriendChallenges() : Promise.resolve(null),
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
          loadChallenges: loadChallengesAction,
          challenge: challengeAction,
          acceptChallenge: acceptChallengeAction,
          declineChallenge: declineChallengeAction,
          cancelChallenge: cancelChallengeAction,
        }}
        friends={friends?.ok && friends.data ? friends.data : null}
        challenges={challenges?.ok && challenges.data ? challenges.data : null}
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
