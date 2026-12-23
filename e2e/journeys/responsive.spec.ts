import { expect, signedInAs, test } from '../support/test';

signedInAs('LEARNER_A');

const pages = [
  '/',
  '/login',
  '/dashboard',
  '/roadmap',
  '/roadmap/html',
  '/learn/html.lesson-05',
  '/assignments/html.assignment-03',
  '/progress',
  '/community',
  '/settings',
];

// AC-27: phone (360 px) and desktop (1440 px): no horizontal scroll, and no
// install prompt or offline promise (no web app manifest, no service worker).
for (const [name, viewport] of [
  ['phone 360', { width: 360, height: 780 }],
  ['desktop 1440', { width: 1440, height: 900 }],
] as const)
  test(`AC-27 ${name}: no horizontal scroll and no install prompt`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const problems: string[] = [];
    for (const path of pages) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const found = await page.evaluate(async () => {
        const wide = (el: Element | null) =>
          el !== null && el.scrollWidth > el.clientWidth + 1;
        return {
          page: wide(document.scrollingElement),
          canvas: wide(document.querySelector('.academy-canvas')),
          manifest: document.querySelector('link[rel="manifest"]') !== null,
          workers:
            'serviceWorker' in navigator
              ? (await navigator.serviceWorker.getRegistrations()).length
              : 0,
        };
      });
      if (found.page) problems.push(`${path}: the page scrolls sideways`);
      if (found.canvas) problems.push(`${path}: the content scrolls sideways`);
      if (found.manifest) problems.push(`${path}: has a web app manifest`);
      if (found.workers) problems.push(`${path}: registers a service worker`);
    }
    expect(problems).toEqual([]);
  });
