import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { notFound, redirect } from 'next/navigation';
import { settle } from './placement/[stage]/settle-action';

// #83b review (round 1, finding 1): the start and submit forms wait for
// their server action through settle(). A redirect or notFound from the
// action must keep going up so Next can navigate; any other throw becomes
// the form's 'unavailable' outcome.

const DIR = './app/placement/[stage]/';
const ATTEMPT = '0b5c3f1e-8d2a-4c6b-9e7f-1a2b3c4d5e6f';

/** The error Next's redirect() throws, as the actions tests catch it. */
function redirectError(): Error {
  try {
    redirect(`/placement/html?attempt=${ATTEMPT}`);
  } catch (error) {
    return error as Error;
  }
  assert.fail('redirect() did not throw');
}

/** The error Next's notFound() throws. */
function notFoundError(): Error {
  try {
    notFound();
  } catch (error) {
    return error as Error;
  }
  assert.fail('notFound() did not throw');
}

const digestOf = (error: unknown) =>
  String((error as { digest?: unknown }).digest ?? '');

const fallback = {
  status: 'error',
  error: 'unavailable',
  retryEligibleAt: null,
} as const;
type State = { status: string; error?: string; retryEligibleAt?: null };

test('settle rethrows a real Next redirect error unchanged', async () => {
  const error = redirectError();
  assert.match(digestOf(error), /^NEXT_REDIRECT;/);
  await assert.rejects(
    settle<State>(Promise.reject(error), fallback),
    (thrown) => {
      assert.equal(thrown, error, 'the same error object');
      assert.match(digestOf(thrown), /^NEXT_REDIRECT;/);
      assert.ok(digestOf(thrown).includes(`attempt=${ATTEMPT}`));
      return true;
    },
  );
});

test('settle rethrows a redirect error thrown by an async action', async () => {
  const action = async (): Promise<State> => {
    redirect(`/placement/html?attempt=${ATTEMPT}`);
  };
  await assert.rejects(settle(action(), fallback), (thrown) => {
    assert.match(digestOf(thrown), /^NEXT_REDIRECT;/);
    return true;
  });
});

test('settle rethrows a real notFound() error', async () => {
  const error = notFoundError();
  await assert.rejects(
    settle<State>(Promise.reject(error), fallback),
    (thrown) => {
      assert.equal(thrown, error, 'the same error object');
      return true;
    },
  );
});

test('settle turns a network error into the fallback', async () => {
  const out = await settle<State>(
    Promise.reject(new TypeError('network')),
    fallback,
  );
  assert.equal(out, fallback);
});

test('settle turns a non-Error rejection into the fallback', async () => {
  const out = await settle<State>(Promise.reject('offline'), fallback);
  assert.equal(out, fallback);
});

test('settle returns a resolved value unchanged', async () => {
  const value: State = { status: 'idle' };
  assert.equal(await settle(Promise.resolve(value), fallback), value);
});

test('both placement forms send their throw through settle()', () => {
  for (const file of ['start-form.tsx', 'answers-form.tsx']) {
    const source = readFileSync(`${DIR}${file}`, 'utf8');
    assert.match(
      source,
      /import\s*\{\s*settle\s*\}\s*from\s*'\.\/settle-action'/,
      file,
    );
    // Every catch that produces 'unavailable' does it through settle().
    const catches = source.split(/catch\s*\{/).slice(1);
    assert.ok(catches.length > 0, `${file} has a catch`);
    for (const body of catches) {
      const at = body.indexOf("'unavailable'");
      if (at === -1) continue;
      assert.match(
        body.slice(0, at),
        /await settle\(call,/,
        `${file}: 'unavailable' only through settle()`,
      );
    }
    assert.doesNotMatch(source, /unstable_rethrow/, `${file} uses settle()`);
  }
});
