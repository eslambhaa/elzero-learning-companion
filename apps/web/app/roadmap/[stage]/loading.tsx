import { getPreferences } from '../../server-preferences';
export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <p role="status">
      {locale === 'ar' ? 'جارٍ تحميل المرحلة…' : 'Loading stage…'}
    </p>
  );
}
