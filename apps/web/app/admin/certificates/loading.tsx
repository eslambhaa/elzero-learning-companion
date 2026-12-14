import { Card } from '@elzero/ui';
import { getPreferences } from '../../server-preferences';
import { adminActionsCopy } from '../actions-copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <div className="admin-page admin-content">
      <Card className="admin-card admin-loading">
        <p role="status">{adminActionsCopy[locale].certificates.loading}</p>
      </Card>
    </div>
  );
}
