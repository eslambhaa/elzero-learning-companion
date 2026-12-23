import {
  getCommunity,
  getNotificationPreferences,
  getReleaseHistory,
  getSavedPreferences,
} from '../api-client';
import { allUnavailable, someFailed } from '../api-reachability';
import { setNotificationSwitchAction } from '../dashboard/actions';
import { getPreferences } from '../server-preferences';
import { ServerWaking } from '../server-waking';
import { getSignedIn } from '../supabase-server';
import { wakingText } from '../waking-copy';
import { saveDisplayAction, saveStudyAction } from './actions';
import {
  SettingsHeader,
  SettingsSignedOut,
  SettingsView,
} from './settings-board';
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
// choices (reduced motion, study buddy) made in the browser. When every read
// failed as unavailable, the shared waking panel (183c) stands in for the
// cards; when only some card failed, a banner offers "Try again".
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
  if (allUnavailable([saved, notifications, community, releases]))
    return (
      <ServerWaking
        pageClassName="page-content settings-page"
        header={<SettingsHeader locale={locale} />}
        text={{
          wakingTitle: wakingText[locale].wakingTitle,
          wakingBody: wakingText[locale].wakingBody,
          wakingAction: wakingText[locale].wakingAction,
          gaveUpTitle: wakingText[locale].gaveUpTitle,
          gaveUpBody: wakingText[locale].gaveUpBody,
          gaveUpAction: wakingText[locale].gaveUpAction,
          loadFailedTitle: settingsText[locale].loadFailedTitle,
          loadFailedBody: settingsText[locale].loadFailedBody,
        }}
        layout={{}}
      />
    );
  return (
    <SettingsView
      locale={locale}
      theme={theme}
      motion={motion}
      saved={saved}
      notifications={notifications}
      community={community}
      releases={releases}
      retry={someFailed([saved, notifications, community, releases])}
      timeZones={Intl.supportedValuesOf('timeZone')}
      actions={{
        display: saveDisplayAction,
        study: saveStudyAction,
        notify: setNotificationSwitchAction,
      }}
    />
  );
}
