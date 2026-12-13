import { getPreferences } from '../../server-preferences';
import { adminAnalyticsCopy } from '../analytics-copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{adminAnalyticsCopy[locale].loading}</p>;
}
