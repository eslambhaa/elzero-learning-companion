import { Heading } from '@elzero/ui';
import { content, type PageKey } from './content';
import { getPreferences } from './server-preferences';

export async function pageMetadata(page: PageKey) {
  const { locale } = await getPreferences();
  return { title: `${content[locale][page]} | Elzero Learning Companion` };
}
export async function PageContent({ page }: { page: PageKey }) {
  const { locale } = await getPreferences();
  const t = content[locale];
  return (
    <div className="page-content">
      <div className="eyebrow">
        <span aria-hidden="true" />
        {t[`${page}Label`]}
      </div>
      <Heading>{t[page]}</Heading>
      <p>{t[`${page}Description`]}</p>
    </div>
  );
}
