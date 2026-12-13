import { getPreferences } from '../../server-preferences';
import { adminRolesCopy } from '../roles-copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return <p role="status">{adminRolesCopy[locale].rolesPage.loading}</p>;
}
