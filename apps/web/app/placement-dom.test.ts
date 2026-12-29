import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { act, createElement as h, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { parseHTML } from 'linkedom';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';

// #41: what the placement forms do in a page over time, in a linkedom
// document: the practical text outlives the page until it is sent, and an open
// test does not outlive it. The markup is tested in the two view tests.

type Any = Record<string, unknown>;
const page = parseHTML(
  '<!doctype html><html><body></body></html>',
) as unknown as Any & {
  document: Document;
  HTMLElement: { prototype: Any };
  Event: new (type: string) => Event;
  dispatchEvent: (event: Event) => boolean;
};
const store = new Map<string, string>();
Object.defineProperty(page, 'localStorage', {
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});
page.HTMLElement.prototype.showModal = () => undefined;
page.HTMLElement.prototype.close = () => undefined;
Object.assign(globalThis, {
  React,
  IS_REACT_ACT_ENVIRONMENT: true,
  window: page,
  document: page.document,
  HTMLElement: page.HTMLElement,
  Event: page.Event,
});
const ui = fileURLToPath(
  new URL('../node_modules/@elzero/ui/dist/index.js', import.meta.url),
);
const loader = Module as unknown as {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
};
const resolve = loader._resolveFilename;
loader._resolveFilename = function (request, ...rest) {
  return request === '@elzero/ui' ? ui : resolve.call(this, request, ...rest);
};

let refreshed = 0;
async function mount(element: ReactElement) {
  const at = page.document.createElement('div');
  page.document.body.append(at);
  const root = createRoot(at);
  const router = { refresh: () => (refreshed += 1) } as never;
  await act(async () =>
    root.render(h(AppRouterContext.Provider, { value: router }, element)),
  );
  return {
    at,
    leave: () => act(async () => root.unmount()),
    /** What a refresh of the page does: new props, the same components. */
    again: (next: ReactElement) =>
      act(async () =>
        root.render(h(AppRouterContext.Provider, { value: router }, next)),
      ),
  };
}
/** The React props of the first match: linkedom has no user input. */
function propsOf(at: Element, selector: string, index = 0) {
  const node = at.querySelectorAll(selector)[index];
  assert.ok(node, selector);
  const key = Object.keys(node).find((k) => k.startsWith('__reactProps'));
  return (node as unknown as Record<string, Any>)[key!] as Record<
    string,
    (value: unknown) => void
  >;
}
const load = async (path: string, name: string) =>
  ((await import(path)) as Record<string, React.FC<Any>>)[name]!;

test('the practical text comes back after the page was closed, and goes once it is sent', async () => {
  const Form = await load(
    './_placement-practical/practical-form',
    'PracticalForm',
  );
  const form = (attemptId: string) =>
    h(Form, {
      locale: 'ar',
      attemptId,
      questions: [
        { questionKey: 'page', prompt: 'A' },
        { questionKey: 'form', prompt: 'B' },
      ],
      submit: async () => ({ status: 'sent' }),
    });
  const values = (at: Element) =>
    [0, 1].map((i) => propsOf(at, 'textarea', i).value as unknown);
  const first = await mount(form('one'));
  for (const [i, value] of ['<main>', '<form>'].entries())
    await act(async () =>
      propsOf(first.at, 'textarea', i).onChange!({ target: { value } }),
    );
  await first.leave();
  assert.deepEqual(values((await mount(form('two'))).at), ['', '']);
  const again = await mount(form('one'));
  assert.deepEqual(values(again.at), ['<main>', '<form>']);
  await act(async () =>
    propsOf(again.at, 'form').onSubmit!({ preventDefault: () => undefined }),
  );
  assert.equal(store.size, 0);
  assert.equal(refreshed, 1);
});

test('a start shows the test in the page, and a page shown again after leaving is back at the conditions', async () => {
  const Test = await load(
    './placement/[stage]/placement-test',
    'PlacementTest',
  );
  const attempt = {
    id: '0f8fad5b-d9cb-469f-a165-708677289501',
    stageKey: 'html',
    thresholds: { overall: 80, theory: 60, practical: 70 },
    startedAt: '2026-12-29T00:00:00.000Z',
    submittedAt: null,
    verdict: null,
  };
  const { at } = await mount(
    h(Test, {
      locale: 'ar',
      stageKey: 'html',
      stageTitle: 'HTML',
      timeZone: null,
      actions: {
        start: async () => ({
          status: 'started',
          attempt,
          questions: [{ questionKey: 'q', prompt: 'Pick.\nA) x\nB) y' }],
          practical: { ok: false, error: 'notFound' },
        }),
        submit: async () => ({ status: 'idle' }),
      },
    }),
  );
  const shows = () => [
    at.querySelectorAll('.placement-policy').length,
    at.querySelectorAll('input').length,
  ];
  assert.deepEqual(shows(), [1, 0]);
  await act(async () => propsOf(at, '.placement-start-button').onClick!({}));
  await act(async () =>
    React.startTransition(() => propsOf(at, 'form').action!(new FormData())),
  );
  assert.deepEqual(shows(), [0, 2]);
  const back = Object.assign(new page.Event('pageshow'), { persisted: true });
  await act(async () => void page.dispatchEvent(back));
  assert.deepEqual(shows(), [1, 0]);
  assert.equal(store.size, 0, 'nothing of an open test is kept');
});

test('changing the language in an open test changes the texts and keeps the questions, the answers and the draw', async () => {
  const Test = await load(
    './placement/[stage]/placement-test',
    'PlacementTest',
  );
  let starts = 0;
  const element = (locale: 'ar' | 'en') =>
    h(Test, {
      locale,
      stageKey: 'html',
      stageTitle: 'HTML',
      timeZone: null,
      actions: {
        start: async () => {
          starts += 1;
          return {
            status: 'started',
            attempt: {
              id: '0f8fad5b-d9cb-469f-a165-708677289501',
              stageKey: 'html',
              thresholds: { overall: 80, theory: 60, practical: 70 },
              startedAt: '2026-12-29T00:00:00.000Z',
              submittedAt: null,
              verdict: null,
            },
            questions: [
              {
                questionKey: 'both',
                prompt: 'اختر.\nA) أول\nB) ثان',
                promptEn: 'Pick.\nA) first\nB) second',
              },
              { questionKey: 'one', prompt: 'سؤال.\nA) س\nB) ص' },
            ],
            practical: { ok: false, error: 'notFound' },
          };
        },
        submit: async () => ({ status: 'idle' }),
      },
    });
  const { at, again } = await mount(element('ar'));
  await act(async () => propsOf(at, '.placement-start-button').onClick!({}));
  await act(async () =>
    React.startTransition(() => propsOf(at, 'form').action!(new FormData())),
  );
  const shown = () =>
    [...at.querySelectorAll('.placement-prompt')].map((p) => [
      p.textContent,
      p.getAttribute('lang'),
      p.getAttribute('dir'),
    ]);
  const choices = () =>
    [...at.querySelectorAll('.placement-choice span')].map(
      (span) => span.textContent,
    );
  assert.deepEqual(shown(), [
    ['اختر.', 'ar', 'rtl'],
    ['سؤال.', null, 'auto'],
  ]);
  assert.deepEqual(choices(), ['أول', 'ثان', 'س', 'ص']);
  const inputs = [...at.querySelectorAll('input')];
  await again(element('en'));
  // A question without an English text is shown as it is.
  assert.deepEqual(shown(), [
    ['Pick.', 'en', 'ltr'],
    ['سؤال.', null, 'auto'],
  ]);
  assert.deepEqual(choices(), ['first', 'second', 'س', 'ص']);
  // The same boxes: what was chosen stays chosen.
  assert.ok([...at.querySelectorAll('input')].every((n, i) => n === inputs[i]));
  assert.equal(starts, 1);
});

test('the practical tasks follow the language too, and the typed text stays', async () => {
  const Form = await load(
    './_placement-practical/practical-form',
    'PracticalForm',
  );
  const element = (locale: 'ar' | 'en') =>
    h(Form, {
      locale,
      attemptId: 'language',
      questions: [
        { questionKey: 'page', prompt: 'اكتب صفحة', promptEn: 'Write a page' },
      ],
      submit: async () => ({ status: 'sent' }),
    });
  const { at, again, leave } = await mount(element('ar'));
  const prompt = () => at.querySelector('.placement-practical-prompt')!;
  assert.equal(prompt().textContent, 'اكتب صفحة');
  await act(async () =>
    propsOf(at, 'textarea').onChange!({ target: { value: '<main>' } }),
  );
  await again(element('en'));
  assert.equal(prompt().textContent, 'Write a page');
  assert.equal(prompt().getAttribute('dir'), 'ltr');
  assert.equal(propsOf(at, 'textarea').value as unknown, '<main>');
  await leave();
  store.clear();
});

test('code between backticks is shown as code, left to right, and never as markup', async () => {
  const PromptText = await load(
    './_placement-practical/practical-blocks',
    'PromptText',
  );
  const { at, leave } = await mount(
    h(PromptText, {
      text: 'في `<h2 id="a">` نص.\n`<ul>\n  <li>x</li>\n</ul>`\nو ` وحدها',
    }),
  );
  const codes = [...at.querySelectorAll('code')];
  assert.deepEqual(
    codes.map((code) => code.textContent),
    ['<h2 id="a">', '<ul>\n  <li>x</li>\n</ul>'],
  );
  assert.ok(codes.every((code) => code.getAttribute('dir') === 'ltr'));
  assert.deepEqual(
    codes.map((code) => code.className.includes('placement-code-block')),
    [false, true],
  );
  assert.equal(at.querySelectorAll('h2, ul, li').length, 0);
  // The line breaks around a block belong to the block; a lone backtick stays.
  assert.equal(
    at.textContent,
    'في <h2 id="a"> نص.<ul>\n  <li>x</li>\n</ul>و ` وحدها',
  );
  await leave();
});

// Example shapes for these tests only: no question of the private bank.
const example =
  '100x60;r 10 10 30 20 4 #ff0000;l 50 10 40 20 0 90 #ffffff #000000;t 10 50 12 700 #000000 24 Hi';

test('#41: a picture in a question or a choice is drawn, named by its words, and never as markup', async () => {
  const PromptText = await load(
    './_placement-practical/practical-blocks',
    'PromptText',
  );
  const { at, leave } = await mount(
    h(PromptText, {
      text: `Before, and \`after\`:\n![A red box](pic:${example})\n![<b>Two</b> boxes](pic:${example})\nWhat changed?`,
    }),
  );
  const pictures = [...at.querySelectorAll('svg')];
  assert.deepEqual(
    pictures.map((svg) => [
      svg.getAttribute('role'),
      svg.getAttribute('aria-label'),
      svg.getAttribute('direction'),
    ]),
    [
      ['img', 'A red box', 'ltr'],
      ['img', '<b>Two</b> boxes', 'ltr'],
    ],
  );
  assert.equal(at.querySelectorAll('b').length, 0);
  assert.equal(at.querySelectorAll('code').length, 1);
  assert.doesNotMatch(at.textContent!, /pic:|\]\(/);
  // Two pictures on one page never share a gradient.
  const ids = [...at.querySelectorAll('[id]')].map((node) => node.id);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
  await leave();
});

test('#41: a picture that cannot be read shows its words', async () => {
  const PromptText = await load(
    './_placement-practical/practical-blocks',
    'PromptText',
  );
  const { at, leave } = await mount(
    h(PromptText, { text: '![A red box](pic:100x60;r 10 10 30)' }),
  );
  assert.equal(at.querySelectorAll('svg').length, 0);
  assert.equal(at.textContent, 'A red box');
  await leave();
});
