import { PageContent, pageMetadata } from '../page-content';
export async function generateMetadata() {
  return pageMetadata('dashboard');
}
export default function Dashboard() {
  return <PageContent page="dashboard" />;
}
