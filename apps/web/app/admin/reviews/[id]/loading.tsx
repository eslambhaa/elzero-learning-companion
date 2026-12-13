import { getPreferences } from '../../../server-preferences';
import { adminReviewsCopy } from '../../reviews-copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{adminReviewsCopy[locale].loading}</p>;
}
