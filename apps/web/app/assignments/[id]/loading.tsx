import { getPreferences } from '../../server-preferences';
import { assignmentText } from './assignment-copy';

// The page title and a status line while the assignment loads. Nothing moves.
export default async function Loading() {
  const { locale } = await getPreferences();
  const t = assignmentText[locale];
  return (
    <section className="page-content assignment-page">
      <h1 className="assignment-title">{t.title}</h1>
      <p role="status">{t.loading}</p>
    </section>
  );
}
