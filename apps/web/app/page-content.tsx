import { Heading } from '@elzero/ui';
import type { ReactNode } from 'react';
import { content, type PageKey } from './content';
import { getPreferences } from './server-preferences';

export async function pageMetadata(page: PageKey) {
  const { locale } = await getPreferences();
  return { title: `${content[locale][page]} | Elzero Learning Companion` };
}
export async function PageContent({
  page,
  children,
}: {
  page: PageKey;
  children?: ReactNode;
}) {
  const { locale } = await getPreferences();
  const t = content[locale];
  return (
    <div
      className={
        page === 'onboarding' ? 'page-content onboarding-page' : 'page-content'
      }
    >
      <div className="eyebrow">
        <span aria-hidden="true" />
        {t[`${page}Label`]}
      </div>
      <Heading>{t[page]}</Heading>
      <p>{t[`${page}Description`]}</p>
      {children}
    </div>
  );
}
