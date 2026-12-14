import { Card } from '@elzero/ui';
import { getPreferences } from '../../server-preferences';
import { adminAnalyticsCopy } from '../analytics-copy';

export default async function Loading() {
  const { locale } = await getPreferences();
  return (
    <div className="admin-page admin-content">
      <Card className="admin-card admin-loading">
        <p role="status">{adminAnalyticsCopy[locale].loading}</p>
      </Card>
    </div>
  );
}
