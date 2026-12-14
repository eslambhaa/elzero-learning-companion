import { getPreferences } from '../server-preferences';
import { SettingsHeader } from './settings-board';
import { settingsText } from './settings-copy';

// The settings header with a status line. Nothing moves.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="page-content settings-page">
      <SettingsHeader locale={locale} />
      <p role="status">{settingsText[locale].loading}</p>
    </section>
  );
}
