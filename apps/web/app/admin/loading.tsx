import { getPreferences } from '../server-preferences';
import { adminCopy } from './copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{adminCopy[locale].loading}</p>;
}
