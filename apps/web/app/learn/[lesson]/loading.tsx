import { getPreferences } from '../../server-preferences';

// The lesson layout while the lesson loads. The placeholder blocks are static
// shapes only: they never animate and screen readers skip them.
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <section className="lesson-page">
      <div className="lesson-header">
        <div className="lesson-heading">
          <p className="lesson-loading" role="status">
            {locale === 'ar' ? 'جارٍ تحميل الدرس…' : 'Loading lesson…'}
          </p>
        </div>
      </div>
      <div className="lesson-grid lesson-placeholder-grid" aria-hidden="true">
        <div className="lesson-placeholder lesson-placeholder-outline" />
        <div className="lesson-placeholder lesson-placeholder-player" />
        <div className="lesson-placeholder lesson-placeholder-notes" />
      </div>
    </section>
  );
}
