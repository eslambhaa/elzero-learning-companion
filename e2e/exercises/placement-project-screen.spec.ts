import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The project screen itself in a browser, without the app around it: the
// learner's editor and preview, and the reviewer's files, preview and checks.
// The site and its criteria are made up for this test.
const root = join(__dirname, '../..');
const web = join(root, 'apps/web');
const fromWeb = createRequire(join(web, 'package.json'));
// tsx, which runs the web app's tests, brings the bundler.
const { build } = createRequire(fromWeb.resolve('tsx'))('esbuild') as {
  build: (options: object) => Promise<{ outputFiles: { text: string }[] }>;
};

const names = ['index.html', 'about.html', 'style.css'];
const script = (projectNames: string[]) => `
import { createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ProjectWorkbench } from './app/_placement-project/project-workbench';
import { ProjectBrief } from './app/_placement-project/project-brief';
import { ProjectReview } from './app/_placement-project/project-review';
const names = ${JSON.stringify(projectNames)};
const locale = document.documentElement.lang;
function Learner() {
  const [answer, setAnswer] = useState('');
  window.answer = answer;
  return createElement('div', { className: 'placement-practical-task placement-project' },
    createElement(ProjectBrief, { text: window.brief, dir: 'auto' }),
    createElement(ProjectWorkbench, { locale, names, answer, onAnswer: setAnswer }));
}
window.learner = () => createRoot(document.querySelector('#root')).render(createElement(Learner));
window.reviewer = (answer, rubric) => createRoot(document.querySelector('#root')).render(
  createElement(ProjectReview, { locale, names, answer, rubric, onChecked: (found) => { window.found = found; } }));
`;
const bundles = new Map<string, Promise<string>>();
const bundle = (files: string[]) => {
  const key = files.join();
  const made =
    bundles.get(key) ??
    build({
      stdin: { contents: script(files), resolveDir: web, loader: 'tsx' },
      bundle: true,
      write: false,
      format: 'iife',
      jsx: 'automatic',
      platform: 'browser',
      define: { 'process.env.NODE_ENV': '"production"' },
    }).then((result) => result.outputFiles[0]!.text);
  bundles.set(key, made);
  return made;
};
const css = [
  'styles.css',
  'assignments/[id]/assignment-platform.css',
  '_placement-project/project.css',
]
  .map((file) => readFileSync(join(web, 'app', file), 'utf8'))
  .join('\n');

async function open(page: Page, locale: 'en' | 'ar', files = names) {
  await page.setContent(
    `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}" data-theme="light"><body><div id="root" style="padding:16px"></div></body></html>`,
  );
  await page.addStyleTag({ content: css });
  await page.addScriptTag({ content: await bundle(files) });
}
const home = `<!DOCTYPE html>
<html lang="en">
<head><title>Home</title><link rel="stylesheet" href="style.css"></head>
<body><h1>Harbour</h1><a href="about.html">About us</a> <a href="shop.html">Shop</a></body>
</html>`;
const about = home.replace('Harbour', 'About');
const answer = [
  `===== index.html =====\n${home}`,
  `===== about.html =====\n${about}`,
  '===== style.css =====\nh1 { color: rgb(0, 128, 0) }',
].join('\n');
const brief = `(files:${names.join()})\nA site for a harbour\nThe client: a small harbour.\n## The pages\n1. Write \`<h1>\` on each page.\n2. Link the pages.\n## The style\n3. Color the heading.\nThat is all.`;
const pageIn = (page: Page) =>
  page.frameLocator('.project-preview iframe').frameLocator('iframe');

for (const locale of ['en', 'ar'] as const)
  test(`${locale}: the learner writes the files and walks through the pages`, async ({
    page,
  }, info) => {
    await open(page, locale);
    await page.evaluate((text) => {
      Object.assign(window, { brief: text });
      (window as unknown as { learner: () => void }).learner();
    }, brief);
    await expect(page.locator('.project-brief ol')).toHaveCount(2);
    await expect(page.locator('.project-brief ol').nth(1)).toHaveAttribute(
      'start',
      '3',
    );
    const tab = (name: string) => page.getByRole('tab', { name });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    await field('index.html').fill(home);
    await tab('style.css').click();
    await field('style.css').fill('h1 { color: rgb(0, 128, 0) }');
    await tab('about.html').click();
    await field('about.html').fill(about);
    expect(
      await page.evaluate(
        () => (window as unknown as { answer: string }).answer,
      ),
    ).toBe(answer);
    // The preview follows the open page, and a link opens the other one.
    await expect(pageIn(page).locator('h1')).toHaveText('About');
    await tab('index.html').click();
    await expect(pageIn(page).locator('h1')).toHaveText('Harbour');
    await expect(pageIn(page).locator('h1')).toHaveCSS(
      'color',
      'rgb(0, 128, 0)',
    );
    await pageIn(page).getByRole('link', { name: 'About us' }).click();
    await expect(pageIn(page).locator('h1')).toHaveText('About');
    await expect(tab('about.html')).toHaveAttribute('aria-selected', 'true');
    await pageIn(page).getByRole('link', { name: 'Shop' }).click();
    await expect(page.locator('.project-preview-note')).toContainText(
      'shop.html',
    );
    // At a phone's width the page is as wide as a phone.
    await page.locator('.project-widths button').nth(2).click();
    expect(
      await pageIn(page)
        .locator('html')
        .evaluate(() => innerWidth),
    ).toBe(375);
    // The tabs move with the arrow keys.
    await tab('about.html').focus();
    await page.keyboard.press('ArrowRight');
    await expect(tab('style.css')).toBeFocused();
    await page.locator('.project-widths button').nth(0).click();
    await expect(pageIn(page).locator('h1')).toBeVisible();
    await info.attach(`learner-${locale}`, {
      body: await page.screenshot({
        fullPage: true,
        path: info.outputPath(`learner-${locale}.png`),
      }),
    });
    await page.setViewportSize({ width: 375, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375);
    await page.screenshot({
      fullPage: true,
      path: info.outputPath(`learner-${locale}-phone.png`),
    });
  });

const rubric = [
  {
    key: 'pages',
    observation: 'Pages',
    checks: [{ kind: 'text', at: 'h1', page: '*' }],
  },
  {
    key: 'color',
    observation: 'Color',
    checks: [
      { kind: 'style', at: 'h1', property: 'color', is: ['rgb(0, 128, 0)'] },
      { kind: 'fits', width: 375, page: '*' },
    ],
  },
  {
    key: 'image',
    observation: 'Image',
    checks: [{ kind: 'count', at: 'img', min: 1 }],
  },
];
const review = (page: Page, text: string, criteria: object[]) =>
  page.evaluate(
    ([given, list]) =>
      (
        window as unknown as { reviewer: (a: unknown, r: unknown) => void }
      ).reviewer(given, list),
    [text, criteria] as const,
  );
const found = (page: Page) =>
  page.evaluate(() => (window as unknown as { found?: object }).found);

test('the reviewer sees the files, the pages and what the site found', async ({
  page,
}, info) => {
  await open(page, 'en');
  await review(page, answer, rubric);
  await expect
    .poll(() => found(page))
    .toEqual({ pages: 'met', color: 'met', image: 'missed' });
  await expect(page.locator('.project-review-checks')).toContainText('2 of 3');
  await expect(pageIn(page).locator('h1')).toHaveText('Harbour');
  await page.getByText('style.css', { exact: true }).click();
  await expect(page.locator('.placement-review-answer').nth(2)).toHaveText(
    'h1 { color: rgb(0, 128, 0) }',
  );
  await expect(page.locator('body > div')).toHaveCount(1);
  await page.screenshot({
    fullPage: true,
    path: info.outputPath('reviewer.png'),
  });
});

test('a project with a script runs for the reviewer only after the button', async ({
  page,
}) => {
  const files = ['index.html', 'script.js'];
  await open(page, 'en', files);
  await review(
    page,
    `===== index.html =====\n<!DOCTYPE html><html><body><p id="n">0</p><button>Add</button><script src="script.js"></script></body></html>\n===== script.js =====\ndocument.querySelector('button').onclick = () => { document.querySelector('#n').textContent = '1'; };`,
    [
      {
        key: 'adds',
        observation: 'Adds',
        checks: [
          {
            kind: 'play',
            do: [{ click: 'button' }],
            then: [{ kind: 'text', at: '#n', is: '1' }],
          },
        ],
      },
    ],
  );
  await expect(page.getByRole('button', { name: /check it/ })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await page.locator('iframe').count()).toBe(0);
  expect(await found(page)).toBeUndefined();
  await page.getByRole('button', { name: /check it/ }).click();
  await expect.poll(() => found(page)).toEqual({ adds: 'met' });
  await page.getByRole('button', { name: 'Run the page' }).click();
  await pageIn(page).getByRole('button', { name: 'Add' }).click();
  await expect(pageIn(page).locator('#n')).toHaveText('1');
});
