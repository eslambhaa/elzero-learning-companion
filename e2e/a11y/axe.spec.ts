import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { statePath } from '../support/env';
import { expect, setPreferences, test } from '../support/test';
import { locales, open, publicPages, signedInPages, themes } from './pages';

// #40 40c: WCAG 2.2 AA rules axe can test, on every main page in Arabic and
// English, light and dark. A serious or critical violation fails the test;
// moderate and minor ones are listed in the report as annotations.
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function scan(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(tags)
    // Learner code previews and the YouTube player are third-party or
    // learner-made documents in sandboxed frames, not our interface.
    .exclude('iframe')
    .analyze();
  // The first node's own summary says why (for color contrast: the two
  // colours and the ratio), so a report can be acted on without a trace.
  const describe = (v: (typeof results.violations)[number]) =>
    `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}×) ${v.nodes
      .slice(0, 5)
      .map((n) => n.target.join(' '))
      .join(' | ')}${
      v.nodes[0]?.failureSummary
        ? ` — ${v.nodes[0].failureSummary.replace(/\s+/g, ' ').trim()}`
        : ''
    }`;
  const blocking = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  for (const v of results.violations)
    if (!blocking.includes(v))
      test.info().annotations.push({ type: 'axe', description: describe(v) });
  return blocking.map(describe);
}

for (const [group, pages, state] of [
  ['signed in', signedInPages, statePath('LEARNER_A')],
  ['signed out', publicPages, undefined],
] as const)
  test.describe(`axe, ${group}`, () => {
    test.use({ storageState: state ?? { cookies: [], origins: [] } });
    for (const path of pages)
      for (const locale of locales)
        for (const theme of themes)
          test(`${path} ${locale} ${theme}`, async ({
            page,
            context,
            baseURL,
          }) => {
            await setPreferences(context, baseURL!, { locale, theme });
            await open(page, path);
            await expect(page.locator('html')).toHaveAttribute('lang', locale);
            await expect(page.locator('html')).toHaveAttribute(
              'data-theme',
              theme,
            );
            expect(await scan(page)).toEqual([]);
          });
  });
