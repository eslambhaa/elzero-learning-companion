import { PageContent, pageMetadata } from '../page-content';
import { getPreferences } from '../server-preferences';
import { getSignedIn } from '../supabase-server';
import { ReleaseHistoryDialog } from './release-history';
export async function generateMetadata() {
  return pageMetadata('dashboard');
}
export default async function Dashboard() {
  const [{ locale }, signedIn] = await Promise.all([
    getPreferences(),
    getSignedIn(),
  ]);
  return (
    <PageContent page="dashboard">
      {signedIn && <ReleaseHistoryDialog locale={locale} />}
    </PageContent>
  );
}
