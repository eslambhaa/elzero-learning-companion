import {
  getAdminMe,
  getCertificate,
  getCommunity,
  getProgress,
  getRewards,
  getSavedPreferences,
} from '../api-client';
import { allUnavailable, someFailed } from '../api-reachability';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn, getSignedInIdentity } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { profileText } from './profile-copy';
import { ProfileHeader, ProfileSignedOut, ProfileView } from './profile-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${profileText[locale].title} | Elzero Learning Companion`,
  };
}

// The private profile page (85d of #85). Signed out, nothing is read. Signed
// in, the five existing authenticated reads and the admin roles read (#181)
// run together and each card handles its own result. The token decides the
// learner; no id is sent and nothing is written. When every read failed as
// unavailable (the free API is usually starting), the shared waking panel
// (#183) stands in for the cards and loads the page by itself; when only some
// visible card failed, a banner offers "Try again". The saved preferences and
// the admin roles show no error of their own, so they count only for the
// panel.
export default async function Profile() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <ProfileSignedOut locale={locale} />;
  // Runs beside the reads below; it never rejects.
  const identity = getSignedInIdentity();
  const [rewards, progress, community, certificate, saved, admin] =
    await Promise.all([
      getRewards(),
      getProgress(),
      getCommunity(),
      getCertificate(),
      getSavedPreferences(),
      getAdminMe(),
    ]);
  if (allUnavailable([rewards, progress, community, certificate, saved, admin]))
    return (
      <ServerWaking
        pageClassName="page-content profile-page"
        header={<ProfileHeader locale={locale} />}
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: profileText[locale].loadFailedTitle,
          loadFailedBody: profileText[locale].loadFailedBody,
        }}
        layout={{}}
      />
    );
  return (
    <ProfileView
      locale={locale}
      identity={await identity}
      rewards={rewards}
      progress={progress}
      community={community}
      certificate={certificate}
      timeZone={saved.ok ? saved.data.timeZone : null}
      admin={admin}
      retry={someFailed([rewards, progress, community, certificate])}
    />
  );
}
