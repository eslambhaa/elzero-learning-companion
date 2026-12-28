import { expect, test, type Page } from '@playwright/test';
import {
  assignmentTaskCatalog,
  checksFor,
  type AssignmentTask,
} from '../../packages/shared/src/index';
import { cssAssignmentSolutions } from '../../apps/web/test-fixtures/css-assignment-solutions';
import {
  checkDocument,
  checkSandbox,
  newNonce,
  readCheckMessage,
} from '../../apps/web/app/check-runner';

// The CSS exercises through the real check document: the same sandboxed
// srcdoc frame the assignment page uses, at a desktop and at a phone width
// (a learner checks on either).
const tasks = assignmentTaskCatalog.tasks.filter((task) =>
  task.assignmentKey.startsWith('css.'),
);

async function missed(
  page: Page,
  { assignmentKey }: AssignmentTask,
  html: string,
  css: string,
) {
  const criteria = checksFor(assignmentKey);
  const message = await page.evaluate(
    ({ srcdoc, sandbox }) =>
      new Promise((resolve) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', sandbox);
        frame.style.cssText = 'width: 100%; height: 300px';
        window.addEventListener(
          'message',
          (event) => {
            if (event.source === frame.contentWindow) resolve(event.data);
          },
          { once: true },
        );
        frame.srcdoc = srcdoc;
        document.body.append(frame);
      }),
    {
      srcdoc: checkDocument(html, css, newNonce(), criteria),
      sandbox: checkSandbox,
    },
  );
  const results = readCheckMessage(message, criteria);
  expect(results, assignmentKey).not.toBeNull();
  return results!.filter((r) => !r.passed).map((r) => r.id);
}

// What the browser computed for the missed css-computed criteria, for the
// failure message.
async function computedFor(
  page: Page,
  { assignmentKey }: AssignmentTask,
  html: string,
  css: string,
  ids: string[],
) {
  await page.setContent(`<!doctype html><style>${css}</style>${html}`);
  const checks = checksFor(assignmentKey)
    .filter(({ id }) => ids.includes(id))
    .map(({ id, check }) => ({ id, check: check as Record<string, string> }));
  return page.evaluate(
    (missedChecks: { id: string; check: Record<string, string> }[]) =>
      missedChecks.map(({ id, check }) => {
        if (check.kind !== 'css-computed') return id;
        const { tag = '*', class: name, id: own, pseudo, property } = check;
        const found = document.querySelectorAll(
          `${tag}${name ? `.${name}` : ''}${own ? `#${own}` : ''}`,
        );
        return `${id}: ${Array.from(found, (element) =>
          getComputedStyle(
            element,
            pseudo ? `::${pseudo}` : null,
          ).getPropertyValue(property!),
        ).join(' | ')}`;
      }),
    checks,
  );
}

test('every CSS task has one reference solution', () => {
  expect(Object.keys(cssAssignmentSolutions)).toEqual(
    tasks.map((task) => task.assignmentKey),
  );
});

for (const [name, width] of [
  ['desktop', 1280],
  ['phone', 360],
] as const)
  test.describe(name, () => {
    test.use({ viewport: { width, height: 800 } });
    for (const task of tasks)
      test(`${task.assignmentKey}: the solution meets every criterion, the starter does not`, async ({
        page,
      }) => {
        const { css, html = task.starter.html } =
          cssAssignmentSolutions[task.assignmentKey]!;
        const failed = await missed(page, task, html, css);
        expect(
          failed.length
            ? await computedFor(page, task, html, css, failed)
            : failed,
        ).toEqual([]);
        expect(
          await missed(page, task, task.starter.html, task.starter.css),
        ).not.toEqual([]);
      });
  });
