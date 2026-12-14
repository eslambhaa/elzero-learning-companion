import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { CODE_DRAFT_MAX_LENGTH } from '@elzero/shared';
import {
  codeDraftRestore,
  codeDraftSyncStatus,
  codeDraftSyncText,
  createCodeDraftSync,
  draftSyncDelayMs,
  type CodeDraftSaveResult,
} from './code-draft-sync';
import {
  codeDraftKey,
  parseCodeDraft,
  readCodeDraft,
  writeCodeDraft,
} from './code-editor';

// #126 AC18-AC25: server-side storage for the code editor draft, web side.
// app/code-draft-sync.ts is pure (no React, no fetch). The contract these
// tests use:
//
//   codeDraftRestore(local, server)
//     local:  { html, css, baseVersion: number | null } | null
//     server: { html, css, version }
//     -> 'none' | 'server' | 'clear' | 'sync' | 'conflict'
//
//   codeDraftSyncStatus({ conflict, syncing, unsynced, html, css })
//     -> 'conflict' | 'syncing' | 'tooLarge' | 'local' | 'synced'
//     (`unsynced`: the content differs from what the server confirmed)
//
//   createCodeDraftSync({ baseVersion, save, removeLocal, delayMs? })
//     baseVersion: the last version the server confirmed
//     save(body: { html, css, baseVersion }) -> Promise<CodeDraftSaveResult>
//       CodeDraftSaveResult: { status: 'ok' | 'conflict', draft }
//                          | { status: 'unavailable' | ... }
//     removeLocal(): removes this learner's local copy
//     -> { edit({ html, css }), retry(), resolve('mine' | 'theirs'),
//          state(): { baseVersion, saving, conflict: draft | null },
//          dispose() }
//
// UI facts are read from the source and CSS, as in code-editor.test.ts.

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const pageTsx = () => source('./assignments/[id]/page.tsx');
const actionsTs = () => source('./assignments/[id]/actions.ts');
const runnerTsx = () => source('./assignments/[id]/check-runner.tsx');
const editorTsx = () => source('./assignments/[id]/code-editor.tsx');
const editorTs = () => source('./code-editor.ts');
const syncTs = () => source('./code-draft-sync.ts');
const apiClientTs = () => source('./api-client.ts');

type Draft = {
  html: string;
  css: string;
  version: number;
  updatedAt: string | null;
};
const serverDraft = (html: string, css: string, version: number): Draft => ({
  html,
  css,
  version,
  updatedAt: version ? '2026-12-14T10:00:00.000Z' : null,
});
const local = (html: string, css: string, baseVersion: number | null) => ({
  html,
  css,
  baseVersion,
  savedAt: '2026-12-14T09:00:00.000Z',
});

// --- AC18: restore rule -------------------------------------------------------------

test("AC18: no local draft gives 'server' when the server has one and 'none' otherwise", () => {
  assert.equal(
    codeDraftRestore(null, serverDraft('<p>S</p>', '', 3)),
    'server',
  );
  assert.equal(codeDraftRestore(null, serverDraft('', '', 0)), 'none');
});

test("AC18: a local draft equal to the server's is 'clear'", () => {
  const server = serverDraft('<p>S</p>', 'p{}', 3);
  assert.equal(codeDraftRestore(local('<p>S</p>', 'p{}', 3), server), 'clear');
  assert.equal(codeDraftRestore(local('<p>S</p>', 'p{}', 1), server), 'clear');
  assert.equal(
    codeDraftRestore(local('<p>S</p>', 'p{}', null), server),
    'clear',
  );
  assert.equal(
    codeDraftRestore(local('', '', null), serverDraft('', '', 0)),
    'clear',
  );
});

test("AC18: a local draft on the server's version, or a 35a draft while the server has none, is 'sync'", () => {
  assert.equal(
    codeDraftRestore(
      local('<p>Mine</p>', '', 3),
      serverDraft('<p>S</p>', '', 3),
    ),
    'sync',
  );
  assert.equal(
    codeDraftRestore(local('<p>Mine</p>', '', 0), serverDraft('', '', 0)),
    'sync',
  );
  assert.equal(
    codeDraftRestore(local('<p>Mine</p>', '', null), serverDraft('', '', 0)),
    'sync',
  );
});

test("AC18: a stale base, or a 35a draft while the server has one, is 'conflict'", () => {
  const server = serverDraft('<p>S</p>', '', 4);
  assert.equal(
    codeDraftRestore(local('<p>Mine</p>', '', 3), server),
    'conflict',
  );
  assert.equal(
    codeDraftRestore(local('<p>Mine</p>', '', 0), server),
    'conflict',
  );
  assert.equal(
    codeDraftRestore(local('<p>Mine</p>', '', null), server),
    'conflict',
  );
  // Only the content counts as equal: same html, other css is a conflict.
  assert.equal(
    codeDraftRestore(local('<p>S</p>', 'p{}', 2), server),
    'conflict',
  );
});

// --- AC19: the local copy ---------------------------------------------------------------

const savedAt = '2026-12-14T10:00:00.000Z';

test('AC19: parseCodeDraft reads baseVersion, and a 35a draft without one gets null', () => {
  assert.deepEqual(
    parseCodeDraft(
      JSON.stringify({ html: '<p>', css: 'p{}', savedAt, baseVersion: 4 }),
    ),
    { html: '<p>', css: 'p{}', savedAt, baseVersion: 4 },
  );
  assert.deepEqual(
    parseCodeDraft(
      JSON.stringify({ html: '', css: '', savedAt, baseVersion: 0 }),
    ),
    { html: '', css: '', savedAt, baseVersion: 0 },
  );
  assert.deepEqual(
    parseCodeDraft(JSON.stringify({ html: '<p>', css: 'p{}', savedAt })),
    { html: '<p>', css: 'p{}', savedAt, baseVersion: null },
  );
});

test('AC19: parseCodeDraft rejects a negative or non-integer baseVersion', () => {
  for (const baseVersion of [-1, 1.5, '2', true, {}])
    assert.equal(
      parseCodeDraft(
        JSON.stringify({ html: '<p>', css: '', savedAt, baseVersion }),
      ),
      null,
      String(baseVersion),
    );
});

test('AC19: codeDraftKey is unchanged', () => {
  assert.equal(
    codeDraftKey('user-1', 'css.assignment-01'),
    'elzero-code-draft:user-1:css.assignment-01',
  );
  assert.equal(codeDraftKey(null, 'css.assignment-01'), null);
  assert.equal(codeDraftKey('user-1', 'CSS.assignment-01'), null);
});

test('AC19: the local copy is written with its baseVersion and reads back', () => {
  const items = new Map<string, string>();
  const storage = {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
  const key = 'elzero-code-draft:user-1:css.assignment-01';
  assert.equal(
    writeCodeDraft(storage, key, { html: '<p>', css: 'p{}', baseVersion: 3 }),
    true,
  );
  const read = readCodeDraft(storage, key);
  assert.ok(read);
  assert.equal(read.baseVersion, 3);
  assert.equal(read.html, '<p>');
  assert.equal(read.css, 'p{}');
});

// --- AC20: status ------------------------------------------------------------------------

test('AC20: conflict over syncing over tooLarge over local over synced', () => {
  const big = 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1);
  const base = {
    conflict: false,
    syncing: false,
    unsynced: false,
    html: '<p>',
    css: '',
  };
  assert.equal(codeDraftSyncStatus(base), 'synced');
  assert.equal(codeDraftSyncStatus({ ...base, unsynced: true }), 'local');
  assert.equal(
    codeDraftSyncStatus({ ...base, unsynced: true, html: big }),
    'tooLarge',
  );
  assert.equal(
    codeDraftSyncStatus({ ...base, unsynced: true, html: big, syncing: true }),
    'syncing',
  );
  assert.equal(
    codeDraftSyncStatus({
      ...base,
      unsynced: true,
      html: big,
      syncing: true,
      conflict: true,
    }),
    'conflict',
  );
  assert.equal(codeDraftSyncStatus({ ...base, conflict: true }), 'conflict');
  assert.equal(codeDraftSyncStatus({ ...base, syncing: true }), 'syncing');
});

test('AC20: tooLarge for a field over CODE_DRAFT_MAX_LENGTH or with a NUL, not at the limit', () => {
  const base = { conflict: false, syncing: false, unsynced: true };
  const at = 'x'.repeat(CODE_DRAFT_MAX_LENGTH);
  const over = 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1);
  assert.equal(codeDraftSyncStatus({ ...base, html: at, css: at }), 'local');
  assert.equal(
    codeDraftSyncStatus({ ...base, html: over, css: '' }),
    'tooLarge',
  );
  assert.equal(
    codeDraftSyncStatus({ ...base, html: '', css: over }),
    'tooLarge',
  );
  assert.equal(
    codeDraftSyncStatus({ ...base, html: 'a\u0000b', css: '' }),
    'tooLarge',
  );
});

test('AC20: draftSyncDelayMs is exported, between 1000 and 5000', () => {
  assert.equal(typeof draftSyncDelayMs, 'number');
  assert.ok(
    draftSyncDelayMs >= 1000 && draftSyncDelayMs <= 5000,
    `draftSyncDelayMs = ${draftSyncDelayMs}`,
  );
});

// --- AC21-AC22: autosave -------------------------------------------------------------------

type Body = { html: string; css: string; baseVersion: number };
// A save that waits until the test settles it.
function fakeSave() {
  const calls: Body[] = [];
  const pending: ((result: CodeDraftSaveResult) => void)[] = [];
  const save = (body: Body) => {
    calls.push(body);
    return new Promise<CodeDraftSaveResult>((resolve) => pending.push(resolve));
  };
  const settle = (result: CodeDraftSaveResult) => {
    const next = pending.shift();
    assert.ok(next, 'a save is in flight');
    next(result);
  };
  return { calls, save, settle, inFlight: () => pending.length };
}
const ok = (body: Body, version: number) =>
  ({
    status: 'ok',
    draft: serverDraft(body.html, body.css, version),
  }) as CodeDraftSaveResult;
const flush = () => new Promise((resolve) => setImmediate(resolve));

async function withTimers(fn: () => Promise<void>) {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await fn();
  } finally {
    mock.timers.reset();
  }
}

test('AC21: edits within the delay give one save, with the last content', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: '<p>', css: '' });
    mock.timers.tick(draftSyncDelayMs / 2);
    sync.edit({ html: '<p>H', css: '' });
    mock.timers.tick(draftSyncDelayMs / 2);
    sync.edit({ html: '<p>Hi', css: 'p{}' });
    mock.timers.tick(draftSyncDelayMs - 1);
    await flush();
    assert.equal(fake.calls.length, 0, 'not before the pause');
    mock.timers.tick(1);
    await flush();
    assert.deepEqual(fake.calls, [
      { html: '<p>Hi', css: 'p{}', baseVersion: 0 },
    ]);
    assert.equal(sync.state().saving, true);
    fake.settle(ok(fake.calls[0], 1));
    await flush();
    assert.equal(sync.state().saving, false);
    assert.equal(sync.state().baseVersion, 1);
    assert.equal(removed, 1);
    sync.dispose();
  }));

test('AC21: an edit during a save in flight is sent next, with the version that save returned', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 2,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'one', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0].baseVersion, 2);
    // Typing while the save is in flight: never a second save at once.
    sync.edit({ html: 'one two', css: '' });
    mock.timers.tick(draftSyncDelayMs * 3);
    await flush();
    assert.equal(fake.calls.length, 1, 'one save in flight at a time');
    fake.settle(ok(fake.calls[0], 3));
    await flush();
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 2);
    assert.deepEqual(fake.calls[1], {
      html: 'one two',
      css: '',
      baseVersion: 3,
    });
    fake.settle(ok(fake.calls[1], 4));
    await flush();
    assert.equal(sync.state().baseVersion, 4);
    // Nothing more to send.
    mock.timers.tick(draftSyncDelayMs * 2);
    await flush();
    assert.equal(fake.calls.length, 2);
    sync.dispose();
  }));

test('AC21: a 409 stops autosave until the learner resolves', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 1,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'mine', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    const other = serverDraft('theirs', 'a{}', 5);
    fake.settle({ status: 'conflict', draft: other } as CodeDraftSaveResult);
    await flush();
    assert.deepEqual(sync.state().conflict, other);
    assert.equal(sync.state().baseVersion, 1, 'nothing confirmed');
    for (const html of ['mine 2', 'mine 3']) {
      sync.edit({ html, css: '' });
      mock.timers.tick(draftSyncDelayMs * 2);
      await flush();
    }
    sync.retry();
    mock.timers.tick(draftSyncDelayMs * 2);
    await flush();
    assert.equal(fake.calls.length, 1, 'no save while the conflict is open');
    assert.equal(removed, 0, 'the local copy is kept');

    // Keep mine: my content goes out on the server's version.
    sync.resolve('mine');
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 2);
    assert.deepEqual(fake.calls[1], {
      html: 'mine 3',
      css: '',
      baseVersion: 5,
    });
    assert.equal(sync.state().conflict, null);
    fake.settle(ok(fake.calls[1], 6));
    await flush();
    assert.equal(sync.state().baseVersion, 6);
    assert.equal(removed, 1);
    sync.dispose();
  }));

test("AC21: keeping the other device's draft takes it and removes the local copy, with no save", () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'mine', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle({
      status: 'conflict',
      draft: serverDraft('theirs', '', 7),
    } as CodeDraftSaveResult);
    await flush();
    sync.resolve('theirs');
    await flush();
    assert.equal(removed, 1);
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().baseVersion, 7);
    mock.timers.tick(draftSyncDelayMs * 2);
    await flush();
    assert.equal(fake.calls.length, 1, 'nothing sent');
    // Autosave resumes on the taken version.
    sync.edit({ html: 'theirs!', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.deepEqual(fake.calls[1], {
      html: 'theirs!',
      css: '',
      baseVersion: 7,
    });
    sync.dispose();
  }));

test('AC22: the local copy is removed only after the server accepts that same content', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'a', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    // Typed more during the save: the accepted content is not the latest.
    sync.edit({ html: 'ab', css: '' });
    fake.settle(ok(fake.calls[0], 1));
    await flush();
    assert.equal(removed, 0, 'the newer edit is still only local');
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 2);
    fake.settle(ok(fake.calls[1], 2));
    await flush();
    assert.equal(removed, 1, 'removed once the latest content is accepted');
    sync.dispose();
  }));

test('AC22: after a failed save the local copy stays, with the last confirmed baseVersion, and the next edit retries', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'first', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(ok(fake.calls[0], 1));
    await flush();
    assert.equal(removed, 1);

    sync.edit({ html: 'second', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle({ status: 'unavailable' } as CodeDraftSaveResult);
    await flush();
    assert.equal(removed, 1, 'kept after the failure');
    assert.equal(sync.state().baseVersion, 1, 'last confirmed version');
    assert.equal(sync.state().saving, false);

    // The online event retries at once, on the last confirmed version.
    sync.retry();
    await flush();
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 3);
    assert.deepEqual(fake.calls[2], {
      html: 'second',
      css: '',
      baseVersion: 1,
    });
    fake.settle({ status: 'unavailable' } as CodeDraftSaveResult);
    await flush();
    // And so does the next edit.
    sync.edit({ html: 'second!', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 4);
    assert.deepEqual(fake.calls[3], {
      html: 'second!',
      css: '',
      baseVersion: 1,
    });
    fake.settle(ok(fake.calls[3], 2));
    await flush();
    assert.equal(removed, 2);
    sync.dispose();
  }));

test('AC22: an oversized field or a NUL is not sent, and the local copy is kept', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    for (const content of [
      { html: 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1), css: '' },
      { html: '', css: 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1) },
      { html: 'a\u0000b', css: '' },
    ]) {
      sync.edit(content);
      mock.timers.tick(draftSyncDelayMs * 2);
      await flush();
    }
    sync.retry();
    await flush();
    assert.equal(fake.calls.length, 0);
    assert.equal(removed, 0);
    // Back under the limit, it is sent.
    sync.edit({ html: 'x'.repeat(CODE_DRAFT_MAX_LENGTH), css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 1);
    sync.dispose();
  }));

test('AC21: dispose cancels a pending save', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'x', css: '' });
    sync.dispose();
    mock.timers.tick(draftSyncDelayMs * 2);
    await flush();
    assert.equal(fake.calls.length, 0);
  }));

// --- AC23: strings ------------------------------------------------------------------------------

test('AC23: English and Arabic strings have the same non-empty keys', () => {
  const en = codeDraftSyncText.en as Record<string, unknown>;
  const ar = codeDraftSyncText.ar as Record<string, unknown>;
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort());
  for (const [locale, strings] of [
    ['en', en],
    ['ar', ar],
  ] as const)
    for (const [name, value] of Object.entries(strings)) {
      assert.equal(typeof value, 'string', `${locale}.${name}`);
      assert.ok((value as string).trim().length > 0, `${locale}.${name}`);
    }
  for (const name of Object.keys(en))
    if (/[a-z]+\s+[a-z]+/i.test(en[name] as string))
      assert.match(ar[name] as string, /[؀-ۿ]/, `ar.${name}`);
});

test('AC23: the six statuses, the hint and the conflict view strings', () => {
  const en = codeDraftSyncText.en as Record<string, string>;
  assert.deepEqual(
    {
      synced: en.synced,
      syncing: en.syncing,
      restored: en.restored,
      local: en.local,
      tooLarge: en.tooLarge,
      conflict: en.conflict,
    },
    {
      synced: 'Saved to your account',
      syncing: 'Saving…',
      restored: 'Draft restored from your account',
      local: 'Not saved to your account yet. Kept on this device.',
      tooLarge: 'Too large to save to your account. Kept on this device.',
      conflict: 'This draft was changed on another device.',
    },
  );
  const values = Object.values(en);
  for (const text of [
    'Only you can see your draft.',
    'This device',
    'Other device',
    'Keep mine',
    "Keep the other device's",
  ])
    assert.ok(values.includes(text), text);
  assert.ok(!values.some((value) => /merge/i.test(value)), 'no merge choice');
});

// --- AC24: wiring -------------------------------------------------------------------------------

test('AC24: the page loads the draft with the assignment and passes it on', () => {
  const tsx = pageTsx();
  assert.match(
    tsx,
    /import \{[^}]*\bgetCodeDraft\b[^}]*\} from '\.\.\/\.\.\/api-client'/,
  );
  const calls = tsx
    .split('Promise.all([')
    .slice(1)
    .map((rest) => rest.split(']')[0]);
  const call = calls.find((text) => text.includes('getAssignment('));
  assert.ok(call, 'a Promise.all around getAssignment');
  assert.match(call, /getCodeDraft\(assignmentKey\)/, 'same Promise.all');
});

test('AC24: actions.ts exports loadDraft and saveDraft, and api-client the two calls', () => {
  const actions = actionsTs();
  assert.match(actions, /^'use server';/);
  for (const name of ['loadDraft', 'saveDraft'])
    assert.match(
      actions,
      new RegExp(
        `export\\s+(async\\s+function\\s+${name}\\b|const\\s+${name}\\s*=)`,
      ),
      name,
    );
  assert.match(actions, /codeDraftPutSchema/, 'the body is validated');
  assert.match(actions, /assignmentKeySchema/, 'the key is validated');
  const api = apiClientTs();
  for (const name of ['getCodeDraft', 'saveCodeDraft'])
    assert.match(
      api,
      new RegExp(
        `export\\s+(async\\s+function\\s+${name}\\b|const\\s+${name}\\s*=|function\\s+${name}\\b)`,
      ),
      name,
    );
  assert.ok(api.includes('/draft'), 'the draft route');
});

test('AC24: the editor modules and the sync module still reach no server', () => {
  for (const [name, text] of [
    ['code-editor.ts', editorTs()],
    ['assignments/[id]/code-editor.tsx', editorTsx()],
    ['code-draft-sync.ts', syncTs()],
  ]) {
    assert.ok(!/from ['"][^'"]*\/actions['"]/.test(text), `${name}: actions`);
    assert.ok(!/from ['"][^'"]*api-client['"]/.test(text), `${name}: api`);
    assert.ok(!text.includes('fetch('), `${name}: fetch`);
    assert.ok(!/['"]use server['"]/.test(text), `${name}: use server`);
  }
  const sync = syncTs();
  assert.ok(!/from ['"]react['"]/.test(sync), 'no React in the sync module');
  assert.ok(!/['"]use client['"]/.test(sync), 'not a client component');
  const runner = runnerTsx();
  assert.ok(!runner.includes('fetch('), 'check runner: fetch');
  // Type imports are fine; values reach the server only through props.
  assert.ok(
    !/^import (?!type\b)[^;]*from ['"][^'"]*api-client['"]/m.test(runner),
    'check runner: api-client',
  );
  for (const name of ['codeDraftRestore', 'createCodeDraftSync'])
    assert.ok(runner.includes(name), `check runner uses ${name}`);
});

test('AC24: the stale "this device only" comments are gone', () => {
  for (const [name, text] of [
    ['code-editor.ts', editorTs()],
    ['check-runner.tsx', runnerTsx()],
  ]) {
    assert.doesNotMatch(text, /never sent to the API/i, name);
    assert.doesNotMatch(text, /on this device only/i, name);
  }
});

// The component that renders the "Keep mine" string: the text of the
// function declaration that references its key.
function conflictView() {
  const en = codeDraftSyncText.en as Record<string, string>;
  const keep = Object.keys(en).find((key) => en[key] === 'Keep mine');
  const theirs = Object.keys(en).find(
    (key) => en[key] === "Keep the other device's",
  );
  assert.ok(keep && theirs, 'conflict strings');
  const dir = new URL('./assignments/[id]/', import.meta.url);
  const files = readdirSync(dir)
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => readFileSync(new URL(file, dir), 'utf8'))
    .filter((text) => new RegExp(`\\.${keep}\\b`).test(text));
  assert.equal(files.length, 1, 'one file renders the conflict view');
  const text = files[0];
  const at = text.search(new RegExp(`\\.${keep}\\b`));
  // Top-level declarations start a line with function, const or export.
  const declaration = /\n(export (default )?)?(async )?(function|const) /g;
  const starts = [...text.matchAll(declaration)].map((m) => m.index ?? 0);
  const start = Math.max(0, ...starts.filter((index) => index < at));
  const end = starts.find((index) => index > at);
  return { body: text.slice(start, end), keep, theirs };
}

test('AC24: the conflict view has two buttons, no merge, and labelled read-only LTR regions', () => {
  const { body, keep, theirs } = conflictView();
  assert.equal((body.match(/<button\b/g) ?? []).length, 2, 'two buttons');
  assert.match(body, new RegExp(`\\.${theirs}\\b`));
  assert.doesNotMatch(body, /merge/i, 'no merge');
  assert.ok(keep);
  const regions = body.match(/<[a-z]+\b[^>]*role="region"[^>]*>/g) ?? [];
  assert.ok(regions.length >= 1, 'region elements');
  for (const region of regions) {
    assert.match(region, /dir="ltr"/, region);
    assert.match(region, /tabIndex=\{0\}/, region);
    assert.match(region, /aria-label(ledby)?=/, region);
  }
  // HTML and CSS for both devices: four regions, rendered from a list or
  // written out.
  assert.ok(
    regions.length >= 4 || /\.map\(/.test(body),
    'html and css for each device',
  );
  // Focus moves to the heading.
  assert.match(body, /<h[2-4]\b[^>]*tabIndex=\{-1\}/);
});

test('AC24: the fields are read-only while the conflict view is open', () => {
  const runner = runnerTsx();
  const props = [...runner.matchAll(/readOnly=\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(props.length >= 2, 'both fields take readOnly');
  for (const expression of props) {
    // The expression names the conflict, or a local that is defined from it.
    const names = expression.match(/[A-Za-z_$][\w$]*/g) ?? [];
    const fromConflict = names.some((name) =>
      new RegExp(`(const|let) ${name}\\b[^;]*conflict`, 'i').test(runner),
    );
    assert.ok(
      /conflict/i.test(expression) || fromConflict,
      `readOnly={${expression}}`,
    );
  }
});

// --- AC25: CSS ------------------------------------------------------------------------------------

const cssRules = () => {
  const css = readFileSync(
    new URL('./styles.css', import.meta.url),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: { selector: string; body: string }[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    rules.push({ selector: match[1].trim(), body: match[2] });
  return rules;
};

test('AC25: the draft sync CSS uses tokens and logical properties only, with no motion', () => {
  const rules = cssRules().filter(({ selector }) =>
    /code-draft|code-editor/.test(selector),
  );
  assert.ok(
    rules.some(({ selector }) => /conflict|sync|draft/.test(selector)),
    'has draft sync or conflict rules',
  );
  for (const { selector, body } of rules) {
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(body), `${selector}: hex colour`);
    assert.ok(!/\brgba?\(|\bhsla?\(/i.test(body), `${selector}: raw colour`);
    assert.ok(
      !/(^|[;\s{])(left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right)\s*:/.test(
        body,
      ),
      `${selector}: physical property`,
    );
    assert.ok(
      !/text-align\s*:\s*(left|right)\b/.test(body),
      `${selector}: physical text-align`,
    );
    assert.ok(
      !/\b(transition|animation)[\w-]*\s*:/.test(body),
      `${selector}: motion`,
    );
  }
});
