import { getPreferences } from '../../server-preferences';
import { placementText } from './placement-copy';

// The page title and a status line while the test loads. Nothing moves.
export default async function Loading() {
  const { locale } = await getPreferences();
  const t = placementText[locale];
  return (
    <section className="page-content placement-page">
      <h1 className="placement-title">{t.title}</h1>
      <p role="status">{t.loading}</p>
    </section>
  );
}
