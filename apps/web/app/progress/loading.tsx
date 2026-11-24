import { habitsText } from '../habits-view';
import { getPreferences } from '../server-preferences';
export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{habitsText[locale].loading}</p>;
}
