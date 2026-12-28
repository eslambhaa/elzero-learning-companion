import { expect, test, type Page } from '@playwright/test';
import {
  assignmentTaskCatalog,
  checksFor,
} from '../../packages/shared/src/index';
import { reactAssignmentSolutions } from '../../apps/web/test-fixtures/react-assignment-solutions';
import { checkSandbox, newNonce } from '../../apps/web/app/check-runner';
import { jsRunMessage, readJsCheckMessage } from '../../apps/web/app/js-check';
import {
  prepareReactRun,
  reactCheckDocument,
} from '../../apps/web/app/react-check';
import { runInFrame } from './run-frame';

// The React exercises through the real run frame: the page turns the JSX
// into JS, the frame's blob Worker renders it, and the frame checks the
// markup.
const tasks = assignmentTaskCatalog.tasks.filter((task) =>
  task.assignmentKey.startsWith('reactjs.'),
);

async function run(page: Page, assignmentKey: string, source: string) {
  const criteria = checksFor(assignmentKey);
  const prepared = await prepareReactRun(source);
  if (prepared.status !== 'ready') throw new Error(JSON.stringify(prepared));
  const answer = await runInFrame(
    page,
    reactCheckDocument(newNonce()),
    checkSandbox,
    jsRunMessage(prepared.code, criteria, prepared.runtime),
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
      await run(page, assignmentKey, reactAssignmentSolutions[assignmentKey]!),
    ).toEqual([]);
    expect(
      (await run(page, assignmentKey, starter.script)).length,
    ).toBeGreaterThan(0);
  });
