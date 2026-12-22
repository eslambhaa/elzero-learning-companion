import {
  getAdminMe,
  getCertificate,
  getCommunity,
  getProgress,
  getRewards,
  getSavedPreferences,
} from '../api-client';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { profileText } from './profile-copy';
import { ProfileSignedOut, ProfileView } from './profile-view';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${profileText[locale].title} | Elzero Learning Companion`,
  };
}

// The private profile page (85d of #85). Signed out, nothing is read. Signed
// in, the five existing authenticated reads and the admin roles read (#181)
// run together and each card handles its own result. The token decides the
// learner; no id is sent and nothing is written.
export default async function Profile() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <ProfileSignedOut locale={locale} />;
  const [rewards, progress, community, certificate, saved, admin] =
    await Promise.all([
      getRewards(),
      getProgress(),
      getCommunity(),
      getCertificate(),
      getSavedPreferences(),
      getAdminMe(),
    ]);
  return (
    <ProfileView
      locale={locale}
      rewards={rewards}
      progress={progress}
      community={community}
      certificate={certificate}
      timeZone={saved.ok ? saved.data.timeZone : null}
      admin={admin}
    />
  );
}
