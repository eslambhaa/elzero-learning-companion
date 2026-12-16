import { getPreferences } from '../server-preferences';
import { profileText } from './profile-copy';
import { ProfileHeader } from './profile-view';

// The profile header with a status line. Nothing moves.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="page-content profile-page">
      <ProfileHeader locale={locale} />
      <p role="status">{profileText[locale].loading}</p>
    </section>
  );
}
