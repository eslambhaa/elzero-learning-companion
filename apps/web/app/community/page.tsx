import { AppIcon, Banner, Card } from '@elzero/ui';
import {
  getCommunity,
  getFriendChallenges,
  getFriends,
  getLeaderboard,
  getMyShowcase,
  getShowcase,
} from '../api-client';
import { allUnavailable } from '../api-reachability';
import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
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
  publishShowcaseAction,
  removeFriendAction,
  reportAction,
  reportShowcaseAction,
  requestFriendAction,
  unblockAction,
  unpublishShowcaseAction,
  withdrawAction,
} from './actions';
import { communityText } from './community-text';
import { CommunityView } from './community-view';
import { communityWakingText } from './waking-copy';

export async function generateMetadata() {
  return pageMetadata('community');
}
type SearchParams = Record<string, string | string[] | undefined>;
// The showcase page offset from ?showcase= (#124): a whole number from 0 to
// 100000, the API's own bounds; anything else reads from the newest.
const offsetOf = (value: string | string[] | undefined) => {
  const text = typeof value === 'string' ? value : '';
  const n = /^\d{1,6}$/.test(text) ? Number(text) : 0;
  return n <= 100000 ? n : 0;
};
// The props may be left out (a test render), so they are read with ?.
export default async function Community(props: {
  searchParams?: Promise<SearchParams>;
}) {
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
    // The API is unreachable (usually starting): the shared waking panel
    // (183d) under the page's own heading, with the attribution kept last.
    if (allUnavailable([status]))
      return (
        <ServerWaking
          pageClassName="dashboard-waking-alone"
          header={null}
          text={{
            wakingTitle: wakingText[locale].wakingTitle,
            wakingBody: wakingText[locale].wakingBody,
            wakingAction: wakingText[locale].wakingAction,
            gaveUpTitle: wakingText[locale].gaveUpTitle,
            gaveUpBody: wakingText[locale].gaveUpBody,
            gaveUpAction: wakingText[locale].gaveUpAction,
            loadFailedTitle: communityWakingText[locale].loadFailedTitle,
            loadFailedBody: communityWakingText[locale].loadFailedBody,
          }}
          layout={{}}
        />
      );
    if (!status.ok || !status.data)
      return <Banner tone="warning">{t.error}</Banner>;
    const communityActions = {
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
      publishShowcase: publishShowcaseAction,
      unpublishShowcase: unpublishShowcaseAction,
      reportShowcase: reportShowcaseAction,
    };
    // Paused by a moderator (#124): only the learner's own projects are
    // read, so they can still remove them; nothing else of the community.
    if (status.data.suspended) {
      const mine = await getMyShowcase();
      return (
        <CommunityView
          locale={locale}
          status={status.data}
          rows={null}
          actions={communityActions}
          myShowcase={mine.ok && mine.data ? mine.data : null}
        />
      );
    }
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
    // leaderboard is filtered for the caller by the API. The project
    // showcase (#124) is read with them, members only.
    const offset = offsetOf((await props?.searchParams)?.showcase);
    const [board, friends, challenges, showcase, mine] = await Promise.all([
      getLeaderboard(),
      status.data.joined ? getFriends() : Promise.resolve(null),
      status.data.joined ? getFriendChallenges() : Promise.resolve(null),
      status.data.joined ? getShowcase(offset) : Promise.resolve(null),
      status.data.joined ? getMyShowcase() : Promise.resolve(null),
    ]);
    return (
      <CommunityView
        locale={locale}
        status={status.data}
        rows={board.ok && board.data ? board.data.rows : null}
        actions={communityActions}
        friends={friends?.ok && friends.data ? friends.data : null}
        challenges={challenges?.ok && challenges.data ? challenges.data : null}
        showcase={showcase?.ok && showcase.data ? showcase.data : null}
        showcaseOffset={offset}
        myShowcase={mine?.ok && mine.data ? mine.data : null}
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
