import { getPreferences } from '../server-preferences';
import { certificateText } from './certificate-text';

export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{certificateText[locale].loading}</p>;
}
