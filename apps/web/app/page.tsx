import { PageContent, pageMetadata } from './page-content';
export async function generateMetadata() {
  return pageMetadata('welcome');
}
export default function Home() {
  return <PageContent page="welcome" />;
}
