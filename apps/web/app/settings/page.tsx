import {
  getCommunity,
  getNotificationPreferences,
  getReleaseHistory,
  getSavedPreferences,
} from '../api-client';
import { setNotificationSwitchAction } from '../dashboard/actions';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { saveDisplayAction, saveStudyAction } from './actions';
import { SettingsSignedOut, SettingsView } from './settings-board';
import { settingsText } from './settings-copy';

export async function generateMetadata() {
  const { locale } = await getPreferences();
  return {
    title: `${settingsText[locale].title} | Elzero Learning Companion`,
  };
}

// The settings page (#85a). Signed out, nothing is read. Signed in, the four
// reads run together and each card handles its own result; the only writes
// are the server actions passed to the islands and the two device-only
// choices (reduced motion, study buddy) made in the browser.
export default async function Settings() {
  const [{ locale, theme, motion }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  if (!signedIn) return <SettingsSignedOut locale={locale} />;
  const [saved, notifications, community, releases] = await Promise.all([
    getSavedPreferences(),
    getNotificationPreferences(),
    getCommunity(),
    getReleaseHistory(null),
  ]);
  return (
    <SettingsView
      locale={locale}
      theme={theme}
      motion={motion}
      saved={saved}
      notifications={notifications}
      community={community}
      releases={releases}
      timeZones={Intl.supportedValuesOf('timeZone')}
      actions={{
        display: saveDisplayAction,
        study: saveStudyAction,
        notify: setNotificationSwitchAction,
      }}
    />
  );
}
