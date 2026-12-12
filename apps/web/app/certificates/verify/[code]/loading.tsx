import { getPreferences } from '../../../server-preferences';
import { certificateText } from '../../../certificate/certificate-text';

// Shown while the lookup runs, for example while a sleeping API starts.
export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{certificateText[locale].verify.loading}</p>;
}
