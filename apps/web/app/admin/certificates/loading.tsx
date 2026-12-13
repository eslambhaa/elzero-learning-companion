import { getPreferences } from '../../server-preferences';
import { adminActionsCopy } from '../actions-copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{adminActionsCopy[locale].certificates.loading}</p>;
}
