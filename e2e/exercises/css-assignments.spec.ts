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
        expect(await missed(page, task, html, css)).toEqual([]);
        expect(
          await missed(page, task, task.starter.html, task.starter.css),
        ).not.toEqual([]);
      });
  });
