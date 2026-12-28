import { expect, test, type Page } from '@playwright/test';
import {
  assignmentTaskCatalog,
  checksFor,
  hasPage,
} from '../../packages/shared/src/index';
import { jsAssignmentSolutions } from '../../apps/web/test-fixtures/js-assignment-solutions';
import { checkSandbox, newNonce } from '../../apps/web/app/check-runner';
import {
  jsCheckDocument,
  jsRunMessage,
  readJsCheckMessage,
} from '../../apps/web/app/js-check';
import { loadPageRuntime } from '../../apps/web/app/js-page';

// The JavaScript exercises through the real run frame: the same sandboxed
// srcdoc, its CSP and its blob Worker, with the code sent by postMessage as
// the assignment page sends it.
const tasks = assignmentTaskCatalog.tasks.filter((task) =>
  task.assignmentKey.startsWith('javascript.'),
);
const pageRuntime = loadPageRuntime();

async function run(page: Page, assignmentKey: string, code: string) {
  const criteria = checksFor(assignmentKey);
  const task = tasks.find((t) => t.assignmentKey === assignmentKey)!;
  const withPage = hasPage(assignmentKey);
  const answer = await page.evaluate(
    ({ srcdoc, sandbox, message }) =>
      new Promise((resolve) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', sandbox);
        window.addEventListener('message', function onMessage(event) {
          if (event.source !== frame.contentWindow) return;
          if (event.data?.type === 'elzero-js-ready') {
            frame.contentWindow!.postMessage(message, '*');
            return;
          }
          window.removeEventListener('message', onMessage);
          frame.remove();
          resolve(event.data);
        });
        frame.srcdoc = srcdoc;
        document.body.append(frame);
      }),
    {
      srcdoc: jsCheckDocument(newNonce()),
      sandbox: checkSandbox,
      message: jsRunMessage(
        code,
        criteria,
        withPage ? (await pageRuntime)! : undefined,
        withPage ? task.starter.html : undefined,
        // Its own type is too deep for page.evaluate's.
      ) as unknown as Record<string, string>,
    },
  );
  const result = readJsCheckMessage(answer, criteria);
  expect(result?.status, JSON.stringify(answer)).toBe('done');
  return result!.status === 'done'
    ? result!.results.filter((r) => !r.passed)
    : [];
}

for (const { assignmentKey, starter } of tasks)
  test(`${assignmentKey}: the solution passes, the starter does not`, async ({
    page,
  }) => {
    expect(
      await run(page, assignmentKey, jsAssignmentSolutions[assignmentKey]!),
    ).toEqual([]);
    expect(
      (await run(page, assignmentKey, starter.script)).length,
    ).toBeGreaterThan(0);
  });

test('a program with a page still reaches no network', async ({ page }) => {
  const asked: string[] = [];
  await page.route('**/*', (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  await run(
    page,
    'javascript.assignment-117',
    'fetch("https://example.com/articles.html").catch(() => {}); new Image().src = "https://example.com/x.png"; const r = new XMLHttpRequest(); r.open("GET", "https://example.com/y.json"); r.send();',
  );
  expect(asked).toEqual([]);
});
