import { getPreferences } from '../../server-preferences';
import { assessmentText } from './assessment-copy';

// The page title and a status line while the test details load. Nothing
// moves.
export default async function Loading() {
  const { locale } = await getPreferences();
  const t = assessmentText[locale];
  return (
    <section className="page-content assessment-page">
      <h1 className="assessment-title">{t.title}</h1>
      <p role="status">{t.loading}</p>
    </section>
  );
}
