import { PageContent, pageMetadata } from '../page-content';
export async function generateMetadata() {
  return pageMetadata('roadmap');
}
export default function Roadmap() {
  return <PageContent page="roadmap" />;
}
