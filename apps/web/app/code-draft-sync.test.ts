import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { CODE_DRAFT_MAX_LENGTH } from '@elzero/shared';
import {
  codeDraftKeepLocal,
  codeDraftRestore,
  codeDraftSendable,
  codeDraftSyncStatus,
  codeDraftSyncText,
  createCodeDraftSync,
  draftRecoverDelaysMs,
  draftSyncDelayMs,
  forEditorAccount,
  sameCodeDraftSyncState,
  type CodeDraftSaveResult,
} from './code-draft-sync';
import {
  codeDraftKey,
  createDraftWriter,
  newDraftOwner,
  newDraftWriteId,
  parseCodeDraft,
  readCodeDraft,
  rebaseOwnCodeDraft,
  removeOwnCodeDraft,
  writeCodeDraft,
  writeOwnCodeDraft,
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
    { html: '<p>', css: 'p{}', savedAt, baseVersion: 4, writeId: null },
  );
  assert.deepEqual(
    parseCodeDraft(
      JSON.stringify({ html: '', css: '', savedAt, baseVersion: 0 }),
    ),
    { html: '', css: '', savedAt, baseVersion: 0, writeId: null },
  );
  assert.deepEqual(
    parseCodeDraft(JSON.stringify({ html: '<p>', css: 'p{}', savedAt })),
    { html: '<p>', css: 'p{}', savedAt, baseVersion: null, writeId: null },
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

// --- Round 2 (fix-r2 for PR #173) -------------------------------------------------------------
// The sync now keeps "This device" for every conflict, reports the content
// the server accepted to removeLocal and a newer confirmed version to
// rebaseLocal, retries once after a 429, treats a 409 that holds the content
// sent as accepted, and refuses unpaired surrogates. An emptied server draft
// (kept at its version with empty text) counts as no content.

const conflictResult = (draft: Draft) =>
  ({ status: 'conflict', draft }) as CodeDraftSaveResult;

test('R2 B1: a 409 from an autosave opens the conflict view with this device beside it', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 1,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
    });
    assert.equal(sync.state().mine, null);
    sync.edit({ html: '<p>mine</p>', css: 'p{}' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    const other = serverDraft('<p>theirs</p>', '', 4);
    fake.settle(conflictResult(other));
    await flush();
    // Everything the view needs comes from the sync state.
    assert.deepEqual(sync.state().conflict, other);
    assert.deepEqual(sync.state().mine, { html: '<p>mine</p>', css: 'p{}' });
    sync.dispose();
  }));

test('R2 B1: a second 409 after "Keep mine" opens the view again with the content sent', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 1,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'mine', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(conflictResult(serverDraft('other', '', 3)));
    await flush();
    sync.resolve('mine');
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().mine, null, 'closed while the save is out');
    await flush();
    assert.deepEqual(fake.calls[1], { html: 'mine', css: '', baseVersion: 3 });
    // Another device saved again in the meantime.
    const again = serverDraft('other again', '', 4);
    fake.settle(conflictResult(again));
    await flush();
    assert.deepEqual(sync.state().conflict, again);
    assert.deepEqual(sync.state().mine, { html: 'mine', css: '' });
    assert.equal(sync.state().baseVersion, 3);
    sync.dispose();
  }));

test('R2 B1: a stale local copy found on load is "This device" in the view', () => {
  const sync = createCodeDraftSync({
    baseVersion: 5,
    confirmed: { html: 'server', css: '' },
    save: () => new Promise<CodeDraftSaveResult>(() => {}),
    removeLocal: () => {},
  });
  sync.edit({ html: 'local', css: 'a{}' });
  sync.openConflict(serverDraft('server', '', 5));
  assert.deepEqual(sync.state().mine, { html: 'local', css: 'a{}' });
  sync.dispose();
});

test('R2 B1: the page opens the view for any conflict, from the sync state', () => {
  const runner = runnerTsx();
  assert.match(runner, /\{conflict && \(\s*<CodeDraftConflict/);
  assert.match(runner, /mine=\{synced\?\.mine \?\? \{ html, css \}\}/);
  assert.doesNotMatch(runner, /setMine\b/, 'no state set only on load');
});

test('R2 B2: an emptied server draft (kept at its version) restores as no content', () => {
  const emptied = serverDraft('', '', 4);
  assert.equal(codeDraftRestore(null, emptied), 'none');
  assert.equal(codeDraftRestore(local('', '', 2), emptied), 'clear');
  // Same base: the local copy is synced, not a conflict.
  assert.equal(codeDraftRestore(local('<p>new</p>', '', 4), emptied), 'sync');
  // A stale base still asks.
  assert.equal(
    codeDraftRestore(local('<p>old</p>', '', 3), emptied),
    'conflict',
  );
  const runner = runnerTsx();
  assert.match(
    runner,
    /if \(codeDraftHasContent\(server\)\) setRestored\(true\)/,
  );
});

test('R2 B4: a later submission keeps the sync (the restore runs once per editor)', () => {
  const runner = runnerTsx();
  const at = runner.indexOf('readCodeDraft(storage, draftKey)');
  assert.ok(at > 0);
  const deps = runner.slice(at).match(/\}, \[([^\]]*)\]\);/);
  assert.ok(deps, 'the restore effect has a dependency list');
  assert.doesNotMatch(deps[1], /submissionId/, deps[1]);
  // 0044: the editor shows without a submission, so the restore runs once
  // per editor (its draft key) and a later submission never restarts it.
  assert.equal(deps[1], 'draftKey');
});

test('R2 B5: the local copy stays while a save is in flight, even when the content equals the confirmed one', () => {
  assert.equal(codeDraftKeepLocal({ unsynced: false, saving: false }), false);
  assert.equal(codeDraftKeepLocal({ unsynced: false, saving: true }), true);
  assert.equal(codeDraftKeepLocal({ unsynced: true, saving: false }), true);
  assert.match(runnerTsx(), /if \(!codeDraftKeepLocal\(state\)\)/);
});

test('R2 B5: reverting during a save: the save in flight is followed by the reverted content', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const removed: unknown[] = [];
    const sync = createCodeDraftSync({
      baseVersion: 1,
      confirmed: { html: 'A', css: '' },
      save: fake.save,
      removeLocal: (accepted) => void removed.push(accepted),
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'B', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    sync.edit({ html: 'A', css: '' });
    assert.equal(codeDraftKeepLocal(sync.state()), true, 'B is in flight');
    fake.settle(ok(fake.calls[0], 2));
    await flush();
    assert.deepEqual(removed, [], 'A is not on the server');
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.deepEqual(fake.calls[1], { html: 'A', css: '', baseVersion: 2 });
    fake.settle(ok(fake.calls[1], 3));
    await flush();
    assert.deepEqual(removed, [{ html: 'A', css: '' }]);
    sync.dispose();
  }));

test('R2 B6: a newer confirmed version moves the kept copy to it, without a new save timer', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const rebased: number[] = [];
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => {},
      rebaseLocal: (version) => void rebased.push(version),
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'A', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    sync.edit({ html: 'AB', css: '' });
    fake.settle(ok(fake.calls[0], 1));
    await flush();
    assert.deepEqual(rebased, [1]);
    assert.equal(sync.state().baseVersion, 1);
    // Keep mine moves it to the server's version as well.
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(conflictResult(serverDraft('other', '', 6)));
    await flush();
    sync.resolve('mine');
    assert.deepEqual(rebased, [1, 6]);
    sync.dispose();
  }));

test('R2 B6: the writer moves a pending write to the new version without restarting its delay', () =>
  withTimers(async () => {
    const B = { html: 'B', css: '' };
    const written: unknown[] = [];
    const writer = createDraftWriter(
      (key, draft) => (written.push({ key, ...draft }), true),
      () => {},
      500,
    );
    assert.equal(writer.rebase(3, B), false, 'nothing pending');
    writer.schedule('k', { html: 'B', css: '', baseVersion: 0 });
    mock.timers.tick(400);
    assert.equal(writer.rebase(1, B), true);
    mock.timers.tick(100);
    assert.deepEqual(written, [
      { key: 'k', html: 'B', css: '', baseVersion: 1 },
    ]);
  }));

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

test("R2 B6: a kept copy this tab wrote is rebased; another tab's copy is left", () => {
  const B = { html: 'B', css: '' };
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tab = newDraftOwner();
  writeOwnCodeDraft(storage, key, tab, { html: 'B', css: '', baseVersion: 0 });
  assert.equal(rebaseOwnCodeDraft(storage, key, tab, 1, B), true);
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 1);
  assert.equal(readCodeDraft(storage, key)?.html, 'B');
  writeOwnCodeDraft(storage, key, newDraftOwner(), {
    html: 'other',
    css: '',
    baseVersion: 1,
  });
  assert.equal(rebaseOwnCodeDraft(storage, key, tab, 2, B), false);
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 1);
});

test('R2 B7: removeLocal gets the accepted content, and a copy another tab wrote since stays', () =>
  withTimers(async () => {
    const storage = memoryStorage();
    const key = codeDraftKey('user-1', 'html.assignment-01');
    const fake = fakeSave();
    const tabA = newDraftOwner();
    const tabB = newDraftOwner();
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: (accepted) =>
        removeOwnCodeDraft(storage, key, tabA, accepted),
      delayMs: draftSyncDelayMs,
    });
    writeOwnCodeDraft(storage, key, tabA, {
      html: 'tab A',
      css: '',
      baseVersion: 0,
    });
    sync.edit({ html: 'tab A', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    // Tab B writes its own copy while A's save is out.
    writeOwnCodeDraft(storage, key, tabB, {
      html: 'tab B',
      css: '',
      baseVersion: 0,
    });
    fake.settle(ok(fake.calls[0], 1));
    await flush();
    assert.equal(readCodeDraft(storage, key)?.html, 'tab B', 'B is kept');
    // Tab B, done with its own copy, removes it.
    assert.equal(
      removeOwnCodeDraft(storage, key, tabB, { html: 'tab B', css: '' }),
      'removed',
    );
    assert.equal(storage.items.size, 0);
    sync.dispose();
  }));

test('R2 B8: a failed device write with unsent content shows the unsaved warning, not "Kept on this device"', () => {
  const base = { conflict: false, syncing: false, html: '<p>', css: '' };
  assert.equal(
    codeDraftSyncStatus({ ...base, unsynced: true, localFailed: true }),
    'unsaved',
  );
  assert.equal(
    codeDraftSyncStatus({ ...base, unsynced: true, localFailed: false }),
    'local',
  );
  // Confirmed by the account: no warning.
  assert.equal(
    codeDraftSyncStatus({ ...base, unsynced: false, localFailed: true }),
    'synced',
  );
  assert.equal(
    codeDraftSyncStatus({
      ...base,
      html: 'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1),
      unsynced: true,
      localFailed: true,
    }),
    'unsaved',
  );
  assert.equal(
    codeDraftSyncStatus({
      ...base,
      unsynced: true,
      localFailed: true,
      syncing: true,
    }),
    'syncing',
  );
  assert.match(codeDraftSyncText.en.unsaved, /Not saved yet/);
  assert.doesNotMatch(codeDraftSyncText.en.unsaved, /Kept on this device/);
  assert.match(codeDraftSyncText.ar.unsaved, /[؀-ۿ]/);
  assert.match(runnerTsx(), /localFailed: draft === 'unsaved'/);
});

test('R2 B9: a 429 schedules one retry at Retry-After, with no new edit', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let clock = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
      now: () => clock,
    });
    // The clock moves first, so a timer reads the time it fires at.
    sync.edit({ html: 'x', css: '' });
    clock += draftSyncDelayMs;
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle({
      status: 'rateLimited',
      retryAfterSeconds: 7,
    } as CodeDraftSaveResult);
    await flush();
    clock += 6999;
    mock.timers.tick(6999);
    await flush();
    assert.equal(fake.calls.length, 1, 'not before Retry-After');
    clock += 1;
    mock.timers.tick(1);
    await flush();
    assert.equal(fake.calls.length, 2, 'one retry');
    fake.settle(ok(fake.calls[1], 1));
    await flush();
    mock.timers.tick(60_000);
    await flush();
    assert.equal(fake.calls.length, 2, 'only one');
    sync.dispose();
  }));

test('R2 B9: dispose and a conflict cancel the 429 retry', () =>
  withTimers(async () => {
    for (const end of ['dispose', 'conflict'] as const) {
      const fake = fakeSave();
      const sync = createCodeDraftSync({
        baseVersion: 0,
        save: fake.save,
        removeLocal: () => {},
        delayMs: draftSyncDelayMs,
        now: () => 0,
      });
      sync.edit({ html: 'x', css: '' });
      mock.timers.tick(draftSyncDelayMs);
      await flush();
      fake.settle({
        status: 'rateLimited',
        retryAfterSeconds: 3,
      } as CodeDraftSaveResult);
      await flush();
      if (end === 'dispose') sync.dispose();
      else sync.openConflict(serverDraft('other', '', 2));
      mock.timers.tick(10_000);
      await flush();
      assert.equal(fake.calls.length, 1, end);
      sync.dispose();
    }
  }));

test('R2 B10: an unpaired surrogate is kept local and never sent', () =>
  withTimers(async () => {
    assert.equal(codeDraftSendable({ html: 'a\uD800', css: '' }), false);
    assert.equal(codeDraftSendable({ html: '', css: '\uDC00b' }), false);
    assert.equal(codeDraftSendable({ html: '😀', css: '' }), true);
    assert.equal(
      codeDraftSyncStatus({
        conflict: false,
        syncing: false,
        unsynced: true,
        html: 'a\uD800',
        css: '',
      }),
      'tooLarge',
    );
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'a\uD800', css: '' });
    for (let i = 0; i < 5; i++) {
      sync.retry();
      mock.timers.tick(draftSyncDelayMs * 2);
      await flush();
    }
    assert.equal(fake.calls.length, 0);
    assert.equal(removed, 0);
    assert.equal(sync.state().unsynced, true);
    sync.dispose();
  }));

test('R2 C: a 409 that holds the content sent is accepted, with no conflict view', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const removed: unknown[] = [];
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: (accepted) => void removed.push(accepted),
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'same', css: 'p{}' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(conflictResult(serverDraft('same', 'p{}', 1)));
    await flush();
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().baseVersion, 1);
    assert.equal(sync.state().unsynced, false);
    assert.deepEqual(removed, [{ html: 'same', css: 'p{}' }]);
    sync.dispose();
  }));

test('R2 C: the sync state compares equal when nothing visible changed', () => {
  const draft = serverDraft('x', '', 1);
  const state = {
    baseVersion: 1,
    confirmed: null,
    saving: false,
    conflict: draft,
    mine: null,
    unsynced: true,
    accountChanged: false,
    resolving: false,
    resolveFailed: false,
  };
  assert.equal(sameCodeDraftSyncState(state, { ...state }), true);
  assert.equal(sameCodeDraftSyncState(null, null), true);
  assert.equal(sameCodeDraftSyncState(state, null), false);
  for (const change of [
    { baseVersion: 2 },
    { confirmed: { html: 'x', css: '' } },
    { saving: true },
    { conflict: null },
    { unsynced: false },
    { mine: { html: '', css: '' } },
    { accountChanged: true },
    { resolving: true },
    { resolveFailed: true },
  ])
    assert.equal(sameCodeDraftSyncState(state, { ...state, ...change }), false);
});

// --- #126 round 3 -----------------------------------------------------------------------

// A load that answers from a list, one result per call.
function fakeLoad(results: CodeDraftSaveResult[]) {
  let calls = 0;
  const load = () => {
    calls += 1;
    const next = results.shift() ?? ({ status: 'unavailable' } as const);
    return Promise.resolve(next as CodeDraftSaveResult);
  };
  return { load, calls: () => calls };
}
const conflictOf = (draft: Draft) =>
  ({ status: 'conflict', draft }) as CodeDraftSaveResult;
const okDraft = (draft: Draft) =>
  ({ status: 'ok', draft }) as CodeDraftSaveResult;
const unavailable = { status: 'unavailable' } as CodeDraftSaveResult;
const accountChanged = { status: 'accountChanged' } as CodeDraftSaveResult;

// Opens the conflict view with `theirs` after one autosave of `mine`.
async function openConflict(
  fake: ReturnType<typeof fakeSave>,
  sync: ReturnType<typeof createCodeDraftSync>,
  mine: string,
  theirs: Draft,
) {
  sync.edit({ html: mine, css: '' });
  mock.timers.tick(draftSyncDelayMs);
  await flush();
  fake.settle(conflictOf(theirs));
  await flush();
  assert.ok(sync.state().conflict, 'the view is open');
}

test('R3 1: a draft action for another account makes no API call', async () => {
  const expected = 'user-a';
  let calls = 0;
  const call = () => {
    calls += 1;
    return Promise.resolve(okDraft(serverDraft('x', '', 1)));
  };
  assert.deepEqual(
    await forEditorAccount(expected, async () => 'user-b', call),
    { status: 'accountChanged' },
  );
  assert.deepEqual(await forEditorAccount(expected, async () => null, call), {
    status: 'unauthenticated',
  });
  for (const missing of [undefined, null, '', 7])
    assert.deepEqual(
      await forEditorAccount(missing, async () => 'user-a', call),
      { status: 'accountChanged' },
    );
  assert.deepEqual(
    await forEditorAccount(
      expected,
      () => Promise.reject(new Error('down')),
      call,
    ),
    { status: 'unavailable' },
  );
  assert.equal(calls, 0, 'no request for a mismatch');
  const same = await forEditorAccount(expected, async () => 'user-a', call);
  assert.equal(same.status, 'ok');
  assert.equal(calls, 1, 'the same account goes through');
});

test('R3 1: the draft actions take the expected account and check the session first', () => {
  const actions = actionsTs();
  assert.match(
    actions,
    /export async function loadDraft\(\s*assignmentKey: unknown,\s*expectedUserId: unknown,\s*\)/,
  );
  assert.match(
    actions,
    /export async function saveDraft\(\s*assignmentKey: unknown,\s*expectedUserId: unknown,\s*body: unknown,\s*\)/,
  );
  const guarded = actions.match(
    /forEditorAccount\(expectedUserId, getSignedInUserId, \(\) =>\s*(getCodeDraft|saveCodeDraft)\(/g,
  );
  assert.equal(guarded?.length, 2, 'both actions are guarded');
  const runner = runnerTsx();
  assert.match(runner, /actions\.loadDraft\(assignmentKey, editorScope\)/);
  assert.match(runner, /save\(assignmentKey, editorScope, body\)/);
});

test('R3 1: an account change stops the sync for good and keeps the local copy', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    let rebased = 0;
    const sync = createCodeDraftSync({
      baseVersion: 2,
      confirmed: { html: 'old', css: '' },
      save: fake.save,
      removeLocal: () => void removed++,
      rebaseLocal: () => void rebased++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'mine', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    sync.edit({ html: 'mine 2', css: '' });
    fake.settle(accountChanged);
    await flush();
    const state = sync.state();
    assert.equal(state.accountChanged, true);
    assert.equal(state.unsynced, true);
    assert.equal(state.baseVersion, 2, 'no rebase');
    assert.equal(codeDraftKeepLocal(state), true, 'the local copy stays');
    // Nothing more goes out: not the edit made during the save, a new edit,
    // the online event or a timer.
    sync.edit({ html: 'mine 3', css: '' });
    sync.retry();
    mock.timers.tick(draftSyncDelayMs * 10);
    await flush();
    assert.equal(fake.calls.length, 1);
    assert.equal(removed, 0);
    assert.equal(rebased, 0);
    // Even content equal to the confirmed one keeps the copy.
    sync.edit({ html: 'old', css: '' });
    assert.equal(codeDraftKeepLocal(sync.state()), true);
    assert.equal(
      codeDraftSyncStatus({
        accountChanged: true,
        conflict: true,
        syncing: true,
        unsynced: true,
        html: '',
        css: '',
      }),
      'accountChanged',
    );
    sync.dispose();
  }));

test('R3 1: an account change while the conflict view is open closes it and keeps the local copy', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const loads = fakeLoad([accountChanged]);
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: loads.load,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 4));
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(loads.calls(), 1);
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().accountChanged, true);
    assert.equal(removed, 0, 'the local copy stays');
    assert.equal(await sync.resolve('mine'), null);
    mock.timers.tick(draftSyncDelayMs * 4);
    await flush();
    assert.equal(fake.calls.length, 1);
    sync.dispose();
  }));

test('R3 1: the status, strings and wiring for another account', () => {
  assert.equal(codeDraftSyncText.en.accountChanged.length > 0, true);
  assert.match(codeDraftSyncText.en.accountChanged, /another account/i);
  assert.match(codeDraftSyncText.en.accountChanged, /Reload/);
  assert.match(codeDraftSyncText.ar.accountChanged, /[؀-ۿ]/);
  const runner = runnerTsx();
  assert.match(runner, /created\.stopForOtherAccount\(\)/);
  assert.match(runner, /result\?\.status === 'accountChanged'/);
  assert.match(
    runner,
    /scopeMoved \|\| synced\?\.accountChanged\s*\?\s*codeDraftSyncStatus\(\{\s*accountChanged: true,/,
  );
});

test('R3 2: each local write gets a random write id, with a fallback', () => {
  const first = newDraftWriteId();
  const second = newDraftWriteId();
  assert.notEqual(first, second);
  assert.equal(
    newDraftWriteId({ randomUUID: () => 'id-from-crypto' }),
    'id-from-crypto',
  );
  const fallback = new Set(
    Array.from({ length: 50 }, () => newDraftWriteId({})),
  );
  assert.equal(fallback.size, 50, 'the fallback is random too');
  for (const id of fallback) assert.ok(id.length > 10 && id.length <= 100);
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tab = newDraftOwner();
  writeOwnCodeDraft(storage, key, tab, { html: 'a', css: '', baseVersion: 1 });
  const stored = readCodeDraft(storage, key);
  assert.ok(stored?.writeId);
  assert.equal(tab.last?.writeId, stored.writeId);
  // A malformed id is ignored, and the record stays readable.
  for (const writeId of [7, '', 'x'.repeat(101), null])
    assert.equal(
      parseCodeDraft(
        JSON.stringify({
          html: 'a',
          css: '',
          savedAt,
          baseVersion: 1,
          writeId,
        }),
      )?.writeId,
      null,
    );
});

test("R3 2: two tabs with identical text: neither removes or rebases the other tab's copy", () => {
  const same = { html: 'same', css: '' };
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tabA = newDraftOwner();
  const tabB = newDraftOwner();
  writeOwnCodeDraft(storage, key, tabA, {
    html: 'same',
    css: '',
    baseVersion: 1,
  });
  // Tab B writes the very same text since, on another base.
  writeOwnCodeDraft(storage, key, tabB, {
    html: 'same',
    css: '',
    baseVersion: 3,
  });
  const bRecord = storage.items.get(key!);
  // Tab A's account accepted 'same' (or A was rebased): B's copy stays.
  assert.equal(
    removeOwnCodeDraft(storage, key, tabA, { html: 'same', css: '' }),
    'notMine',
  );
  assert.equal(rebaseOwnCodeDraft(storage, key, tabA, 9, same), false);
  assert.equal(storage.items.get(key!), bRecord, 'untouched');
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 3);
  // Tab B owns it.
  assert.equal(rebaseOwnCodeDraft(storage, key, tabB, 4, same), true);
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 4);
  assert.equal(
    removeOwnCodeDraft(storage, key, tabB, { html: 'same', css: '' }),
    'removed',
  );
  assert.equal(storage.items.size, 0);
});

test("R3 2: a record is removed only while it holds the accepted content or is this tab's last write", () => {
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tab = newDraftOwner();
  // This tab's last write, then the fields went back to the confirmed text.
  writeOwnCodeDraft(storage, key, tab, { html: 'AB', css: '', baseVersion: 1 });
  assert.equal(
    removeOwnCodeDraft(storage, key, tab, { html: 'A', css: '' }),
    'removed',
  );
  // A record read on load is owned, but goes only with the accepted content.
  writeCodeDraft(storage, key, {
    html: 'loaded',
    css: '',
    baseVersion: 2,
    writeId: 'w-loaded',
  });
  const loaded = readCodeDraft(storage, key)!;
  const reader = newDraftOwner();
  reader.loaded = {
    html: loaded.html,
    css: loaded.css,
    writeId: loaded.writeId,
  };
  assert.equal(
    removeOwnCodeDraft(storage, key, reader, { html: 'other', css: '' }),
    'notMine',
  );
  assert.equal(
    removeOwnCodeDraft(storage, key, reader, { html: 'loaded', css: '' }),
    'removed',
  );
});

test('R3 2: an old record with no write id stays readable, and only a tab that read it on load owns it', () => {
  const old = { html: 'old', css: '' };
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  storage.items.set(
    key!,
    JSON.stringify({ html: 'old', css: '', savedAt, baseVersion: 1 }),
  );
  const read = readCodeDraft(storage, key);
  assert.equal(read?.html, 'old');
  assert.equal(read?.writeId, null);
  const stranger = newDraftOwner();
  assert.equal(
    removeOwnCodeDraft(storage, key, stranger, { html: 'old', css: '' }),
    'notMine',
  );
  assert.equal(rebaseOwnCodeDraft(storage, key, stranger, 2, old), false);
  const reader = newDraftOwner();
  reader.loaded = { html: 'old', css: '', writeId: null };
  assert.equal(rebaseOwnCodeDraft(storage, key, reader, 2, old), true);
  const rebased = readCodeDraft(storage, key);
  assert.equal(rebased?.baseVersion, 2);
  assert.ok(rebased?.writeId, "rewritten as this tab's own write");
  assert.equal(reader.last?.writeId, rebased.writeId);
  assert.equal(
    removeOwnCodeDraft(storage, key, reader, { html: 'old', css: '' }),
    'removed',
  );
});

test('R3 2: the check runner owns records by write id, not by text', () => {
  const runner = runnerTsx();
  assert.doesNotMatch(runner, /lastWritten/);
  assert.match(
    runner,
    /writeOwnCodeDraft\(storage, key, owner\.current, value\)/,
  );
  // The loaded record's reference keeps its write id (and its script).
  assert.match(runner, /owner\.current\.loaded = codeDraftLoadedRef\(local\)/);
});

test('R3 3: "Keep the other device\'s" reads the account again and reopens the view with a newer draft', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const removed: unknown[] = [];
    const loads = fakeLoad([
      okDraft(serverDraft('newer', '', 8)),
      okDraft(serverDraft('newer', '', 8)),
    ]);
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: loads.load,
      removeLocal: (done) => {
        removed.push(done);
        return 'removed';
      },
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 7));
    // The other device saved again while the view was open.
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(loads.calls(), 1);
    assert.equal(sync.state().conflict?.version, 8, 'reopened with v8');
    assert.equal(sync.state().conflict?.html, 'newer');
    assert.deepEqual(sync.state().mine, { html: 'mine', css: '' });
    assert.equal(removed.length, 0, 'the local copy stays');
    // Choosing it again, now current: the copy goes and v8 is confirmed.
    const taken = await sync.resolve('theirs');
    assert.equal(taken?.version, 8);
    assert.equal(taken?.html, 'newer');
    assert.deepEqual(removed, [{ html: 'mine', css: '' }]);
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().baseVersion, 8);
    assert.equal(sync.state().unsynced, false);
    assert.equal(fake.calls.length, 1, 'nothing sent');
    sync.dispose();
  }));

test("R3 3: a newer account draft equal to this device's content closes the view with no choice", () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: fakeLoad([okDraft(serverDraft('mine', '', 9))]).load,
      removeLocal: () => {
        removed += 1;
        return 'removed';
      },
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 7));
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().baseVersion, 9);
    assert.equal(removed, 1);
    sync.dispose();
  }));

test('R3 4: a failed removal or account read keeps the view open with an error, and a retry finishes', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const outcomes: ('removed' | 'failed')[] = ['failed', 'removed'];
    const loads = fakeLoad([
      unavailable,
      okDraft(serverDraft('theirs', '', 7)),
      okDraft(serverDraft('theirs', '', 7)),
    ]);
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: loads.load,
      removeLocal: () => outcomes.shift() ?? 'removed',
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 7));
    // The account could not be read.
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(sync.state().resolveFailed, true);
    assert.equal(sync.state().conflict?.version, 7, 'still open');
    assert.equal(outcomes.length, 2, 'nothing removed');
    // The removal failed.
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(sync.state().resolveFailed, true);
    assert.equal(sync.state().conflict?.version, 7, 'still open');
    assert.equal(sync.state().baseVersion, 0, 'nothing confirmed');
    // Try again.
    const taken = await sync.resolve('theirs');
    assert.equal(taken?.html, 'theirs');
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().resolveFailed, false);
    assert.equal(sync.state().baseVersion, 7);
    sync.dispose();
  }));

test('R3 4: a second choice while the account is read is ignored', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let release: (result: CodeDraftSaveResult) => void = () => {};
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: () =>
        new Promise<CodeDraftSaveResult>((resolve) => (release = resolve)),
      removeLocal: () => 'removed',
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 7));
    const first = sync.resolve('theirs');
    assert.equal(sync.state().resolving, true);
    assert.equal(await sync.resolve('mine'), null);
    assert.equal(sync.state().conflict?.version, 7);
    release(okDraft(serverDraft('theirs', '', 7)));
    assert.equal((await first)?.version, 7);
    assert.equal(sync.state().resolving, false);
    assert.equal(fake.calls.length, 1, "'mine' sent nothing");
    sync.dispose();
  }));

test('R3 4: removal is tri-state, and the conflict view shows the error line', () => {
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tab = newDraftOwner();
  const content = { html: 'a', css: '' };
  const storage = memoryStorage();
  writeOwnCodeDraft(storage, key, tab, { ...content, baseVersion: 1 });
  assert.equal(removeOwnCodeDraft(null, key, tab, content), 'failed');
  assert.equal(
    removeOwnCodeDraft(
      {
        getItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {},
      },
      key,
      tab,
      content,
    ),
    'failed',
  );
  assert.equal(
    removeOwnCodeDraft(
      {
        getItem: storage.getItem,
        removeItem: () => {
          throw new Error('blocked');
        },
      },
      key,
      tab,
      content,
    ),
    'failed',
  );
  assert.equal(removeOwnCodeDraft(storage, key, tab, content), 'removed');
  assert.equal(
    removeOwnCodeDraft(storage, key, tab, content),
    'notMine',
    'none left: this tab owns no record now',
  );
  for (const locale of ['en', 'ar'] as const)
    assert.ok(codeDraftSyncText[locale].resolveFailed.length > 0);
  assert.match(codeDraftSyncText.en.resolveFailed, /Try again/);
  const runner = runnerTsx();
  assert.match(runner, /failed \? t\.resolveFailed : null/);
  assert.match(runner, /failed=\{synced\?\.resolveFailed \?\? false\}/);
  assert.match(runner, /busy=\{synced\?\.resolving \?\? false\}/);
});

test('R3 5: after a save with no answer, going back to the confirmed content stays unsynced and is sent', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 1,
      confirmed: { html: 'A', css: '' },
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'B', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(unavailable);
    await flush();
    // The learner types the confirmed text again.
    sync.edit({ html: 'A', css: '' });
    assert.equal(sync.state().unsynced, true, 'B may be on the server');
    assert.equal(codeDraftKeepLocal(sync.state()), true);
    assert.equal(
      codeDraftSyncStatus({
        conflict: false,
        syncing: false,
        unsynced: sync.state().unsynced,
        html: 'A',
        css: '',
      }),
      'local',
    );
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.deepEqual(fake.calls[1], { html: 'A', css: '', baseVersion: 1 });
    // The lost save was stored: the version check gives a conflict.
    fake.settle(conflictOf(serverDraft('B', '', 2)));
    await flush();
    assert.equal(sync.state().conflict?.html, 'B');
    assert.equal(removed, 0);
    sync.dispose();
  }));

test('R3 5: when the lost save was not stored, the next save settles it and the copy goes', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 1,
      confirmed: { html: 'A', css: '' },
      save: fake.save,
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'B', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle({ status: 'failed' } as CodeDraftSaveResult);
    await flush();
    sync.edit({ html: 'A', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(ok(fake.calls[1], 1));
    await flush();
    assert.equal(sync.state().unsynced, false);
    assert.equal(removed, 1);
    sync.dispose();
  }));

test('R3 6: an edit during a save that fails is sent once, with no loop on repeated failures', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'one', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    sync.edit({ html: 'one two', css: '' });
    fake.settle(unavailable);
    await flush();
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.equal(fake.calls.length, 2, 'the newer content is sent');
    assert.deepEqual(fake.calls[1], {
      html: 'one two',
      css: '',
      baseVersion: 0,
    });
    fake.settle(unavailable);
    await flush();
    mock.timers.tick(draftSyncDelayMs * 20);
    await flush();
    assert.equal(fake.calls.length, 2, 'no retry without a new edit');
    assert.equal(sync.state().unsynced, true);
    sync.dispose();
  }));

test('R3 6: a failed save with no edit during it is not retried by itself', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => {},
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'one', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(unavailable);
    await flush();
    mock.timers.tick(draftSyncDelayMs * 20);
    await flush();
    assert.equal(fake.calls.length, 1);
    sync.dispose();
  }));

// The sync as the page creates it when the first load failed and a local
// copy (base 3) filled the fields.
function recovering(
  results: CodeDraftSaveResult[],
  removeLocal: () => void = () => {},
) {
  const fake = fakeSave();
  const loads = fakeLoad(results);
  const sync = createCodeDraftSync({
    baseVersion: 3,
    content: { html: 'local', css: '' },
    save: fake.save,
    load: loads.load,
    removeLocal,
    delayMs: draftSyncDelayMs,
  });
  sync.recover();
  return { fake, loads, sync };
}
async function waitRecover(index: number) {
  mock.timers.tick(draftRecoverDelaysMs[index]);
  await flush();
  await flush();
}

test('R3 7: a failed first load is retried with growing waits, then synced as on a load', () =>
  withTimers(async () => {
    assert.equal(draftRecoverDelaysMs.length, 3);
    const { fake, loads, sync } = recovering([
      unavailable,
      unavailable,
      okDraft(serverDraft('server', '', 3)),
    ]);
    mock.timers.tick(draftRecoverDelaysMs[0] - 1);
    await flush();
    assert.equal(loads.calls(), 0);
    mock.timers.tick(1);
    await flush();
    await flush();
    assert.equal(loads.calls(), 1);
    await waitRecover(1);
    assert.equal(loads.calls(), 2);
    await waitRecover(2);
    assert.equal(loads.calls(), 3);
    // Base 3 matches the account's version: the local copy is saved on it.
    assert.equal(sync.state().conflict, null);
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    assert.deepEqual(fake.calls[0], { html: 'local', css: '', baseVersion: 3 });
    sync.dispose();
  }));

test('R3 7: the retries are bounded', () =>
  withTimers(async () => {
    const { fake, loads, sync } = recovering([]);
    for (let i = 0; i < draftRecoverDelaysMs.length; i += 1)
      await waitRecover(i);
    mock.timers.tick(600000);
    await flush();
    assert.equal(loads.calls(), draftRecoverDelaysMs.length);
    assert.equal(fake.calls.length, 0, 'nothing sent without an edit');
    assert.equal(sync.state().unsynced, true);
    sync.dispose();
  }));

test('R3 7: a recovered load with a newer version opens the conflict view; equal content clears the copy', () =>
  withTimers(async () => {
    const stale = recovering([okDraft(serverDraft('other', '', 5))]);
    await waitRecover(0);
    assert.equal(stale.sync.state().conflict?.version, 5);
    assert.deepEqual(stale.sync.state().mine, { html: 'local', css: '' });
    stale.sync.dispose();

    let removed = 0;
    const same = recovering(
      [okDraft(serverDraft('local', '', 6))],
      () => void removed++,
    );
    await waitRecover(0);
    assert.equal(same.sync.state().conflict, null);
    assert.equal(same.sync.state().baseVersion, 6);
    assert.equal(same.sync.state().unsynced, false);
    assert.equal(removed, 1);
    same.sync.dispose();
  }));

test('R3 7: a save that settles the version, or dispose, stops the retries', () =>
  withTimers(async () => {
    const { fake, loads, sync } = recovering([unavailable]);
    await waitRecover(0);
    assert.equal(loads.calls(), 1);
    sync.edit({ html: 'local!', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(ok(fake.calls[0], 4));
    await flush();
    await waitRecover(1);
    await waitRecover(2);
    assert.equal(loads.calls(), 1, 'no more reads once a save confirmed');
    sync.dispose();

    const gone = recovering([]);
    gone.sync.dispose();
    await waitRecover(0);
    assert.equal(gone.loads.calls(), 0);
  }));

test('R3 7: the page retries the load only when a local copy filled the fields', () => {
  const runner = runnerTsx();
  assert.match(
    runner,
    /if \(otherAccount\) created\.stopForOtherAccount\(\);\s*else if \(copy\) created\.recover\(\);/,
  );
  assert.match(runner, /\s+load,\n\s+removeLocal,/);
});

test('R3 8: focus goes to the HTML field after a choice closes the view, and to the heading when it opens', () => {
  const runner = runnerTsx();
  assert.match(
    runner,
    /if \(conflict\) conflictHeading\.current\?\.focus\(\);/,
  );
  assert.match(
    runner,
    /else if \(focusEditor\.current\) \{\s*focusEditor\.current = false;\s*htmlField\.current\?\.focus\(\);/,
  );
  assert.match(
    runner,
    /focusEditor\.current = true;\s*const taken = await current\.resolve\(choice\);/,
  );
  assert.match(
    runner,
    /if \(state\.conflict !== null \|\| state\.accountChanged\)\s*focusEditor\.current = false;/,
  );
  // The HTML field, not the CSS one, gets the ref.
  assert.match(
    runner,
    /label=\{t\.html\}\s*value=\{html\}\s*fieldRef=\{htmlField\}/,
  );
  assert.equal(runner.match(/fieldRef=/g)?.length, 1);
  const field = editorTsx();
  assert.match(field, /if \(fieldRef\) fieldRef\.current = node;/);
  assert.match(field, /ref=\{setArea\}/);
});

// --- #126 round 4 -----------------------------------------------------------------------
// The editor keeps the account it opened with across renders, warns before a
// reload when nothing is kept, and a few conflict edge cases are tidied.

const assignmentViewTsx = () =>
  source('./assignments/[id]/assignment-view.tsx');

test('R4 1: the page keys the editor by account and assignment, not by submission', () => {
  const view = assignmentViewTsx();
  const runner = view.match(/<CheckRunner[\s\S]*?\/>/)?.[0] ?? '';
  assert.match(runner, /key=\{`\$\{scope \?\? ''\}:\$\{assignmentKey\}`\}/);
  assert.doesNotMatch(runner, /key=\{[^}]*submission/i);
  // A new submission for the same account keeps the editor and its unsent
  // edits: the restore still runs once per editor (0044: once per draft
  // key, as the editor no longer waits for a submission).
  assert.match(runnerTsx(), /\}, \[draftKey\]\);/);
});

test('R4 1: the editor pins its account at mount for the key, the status, loads and saves', () => {
  const runner = runnerTsx();
  assert.match(runner, /const \[editorScope\] = React\.useState\(scope\);/);
  assert.match(runner, /const scopeMoved = scope !== editorScope;/);
  assert.match(runner, /codeDraftKey\(editorScope, assignmentKey\)/);
  assert.match(runner, /initialDraftStatus\(editorScope\)/);
  assert.match(runner, /actions\.loadDraft\(assignmentKey, editorScope\)/);
  assert.match(runner, /save\(assignmentKey, editorScope, body\)/);
  // The prop is used only to notice another account.
  const uses = [...runner.matchAll(/\bscope\b(?!Moved|Changed)/g)].length;
  const declared = (runner.match(/\bscope,|\bscope: string \| null;/g) ?? [])
    .length;
  assert.equal(uses, declared + 2, 'scope: the props, useState and the check');
});

test('R4 1: another account in a later render stops the sync instead of starting one', () => {
  const runner = runnerTsx();
  const stop = runner.search(
    /React\.useEffect\(\(\) => \{\s*if \(!scopeMoved\) return;\s*scopeChanged\.current = true;\s*sync\.current\?\.stopForOtherAccount\(\);\s*\}, \[scopeMoved\]\);/,
  );
  const restore = runner.search(
    /React\.useEffect\(\(\) => \{\s*if \(!draftKey\) return;/,
  );
  assert.ok(stop > 0, 'the stop effect');
  assert.ok(stop < restore, 'it runs before the restore');
  // A restore after the change (the load settled later) starts stopped and ignores that account's draft.
  assert.match(
    runner,
    /scopeChanged\.current\s*\?\s*start\(null, true\)\s*:\s*start\(/,
  );
});

test('R4 1: with the pinned account, a session for another account gets none of the old text', () =>
  withTimers(async () => {
    // The editor opened as user-a; the session is now user-b.
    let session = 'user-a';
    const sent: Body[] = [];
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 2,
      confirmed: { html: 'a draft', css: '' },
      save: (body) =>
        forEditorAccount(
          'user-a',
          async () => session,
          async () => {
            sent.push(body);
            return ok(body, 3);
          },
        ),
      removeLocal: () => void removed++,
      delayMs: draftSyncDelayMs,
    });
    sync.edit({ html: 'a draft 2', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    await flush();
    assert.equal(sent.length, 1, 'user-a saves while signed in');
    session = 'user-b';
    sync.edit({ html: "a's private text", css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    await flush();
    assert.equal(sent.length, 1, 'nothing reaches the API for user-b');
    assert.equal(sync.state().accountChanged, true);
    assert.equal(codeDraftKeepLocal(sync.state()), true, 'the copy stays');
    sync.edit({ html: 'more', css: '' });
    sync.retry();
    mock.timers.tick(draftSyncDelayMs * 5);
    await flush();
    assert.equal(sent.length, 1);
    assert.equal(removed, 1, 'only the first, confirmed save removed a copy');
    sync.dispose();
  }));

test('R4 2: another account with nothing kept says to copy the changes before reloading', () => {
  const base = { conflict: false, syncing: false, html: 'x', css: '' };
  assert.equal(
    codeDraftSyncStatus({
      ...base,
      accountChanged: true,
      unsynced: true,
      localFailed: true,
    }),
    'accountChangedUnsaved',
  );
  // A local copy, or the account, has the latest text: reload only.
  assert.equal(
    codeDraftSyncStatus({
      ...base,
      accountChanged: true,
      unsynced: true,
      localFailed: false,
    }),
    'accountChanged',
  );
  assert.equal(
    codeDraftSyncStatus({
      ...base,
      accountChanged: true,
      unsynced: false,
      localFailed: true,
    }),
    'accountChanged',
  );
  assert.equal(
    codeDraftSyncText.en.accountChangedUnsaved,
    'You signed in to another account. Your latest changes are not saved; copy them before you reload.',
  );
  assert.match(codeDraftSyncText.ar.accountChangedUnsaved, /[؀-ۿ]/);
  assert.notEqual(
    codeDraftSyncText.ar.accountChangedUnsaved,
    codeDraftSyncText.ar.accountChanged,
  );
  const runner = runnerTsx();
  assert.match(
    runner,
    /accountChanged: true,\s*conflict: false,\s*syncing: false,\s*unsynced,\s*localFailed: draft === 'unsaved',/,
  );
  assert.match(
    runner,
    /const unsynced = synced \? codeDraftUnsynced\(synced, typed\) : touched;/,
  );
  const red = cssRules().find(({ selector }) =>
    selector.includes("[data-state='accountChangedUnsaved']"),
  );
  assert.match(red?.body ?? '', /color:\s*var\(--danger\)/);
});

test('R4 3: a 409 that arrives after another account signed in opens no conflict view', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const loads = fakeLoad([accountChanged]);
    const sync = createCodeDraftSync({
      baseVersion: 3,
      content: { html: 'local', css: '' },
      save: fake.save,
      load: loads.load,
      removeLocal: () => {},
      delayMs: 2000,
      recoverDelaysMs: [5000],
    });
    sync.recover();
    sync.edit({ html: 'local 2', css: '' });
    mock.timers.tick(2000);
    await flush();
    assert.equal(fake.inFlight(), 1, 'a save is in flight');
    mock.timers.tick(3000);
    await flush();
    await flush();
    assert.equal(loads.calls(), 1);
    assert.equal(sync.state().accountChanged, true);
    fake.settle(conflictOf(serverDraft('theirs', '', 9)));
    await flush();
    const state = sync.state();
    assert.equal(state.conflict, null, 'no view under "Reload"');
    assert.equal(state.mine, null);
    assert.equal(state.saving, false);
    assert.equal(state.baseVersion, 3);
    assert.equal(fake.calls.length, 1);
    sync.dispose();
  }));

test('R4 4: with no record of its own, "Keep the other device\'s" finishes without touching storage', () =>
  withTimers(async () => {
    const key = codeDraftKey('user-1', 'html.assignment-01');
    let touched = 0;
    const blocked = {
      getItem: () => {
        touched += 1;
        throw new Error('blocked');
      },
      removeItem: () => {
        touched += 1;
        throw new Error('blocked');
      },
    };
    const content = { html: 'a', css: '' };
    assert.equal(
      removeOwnCodeDraft(blocked, key, newDraftOwner(), content),
      'notMine',
    );
    assert.equal(
      removeOwnCodeDraft(null, key, newDraftOwner(), content),
      'notMine',
    );
    assert.equal(touched, 0);
    // A tab with a record keeps the failure and its retry.
    const tab = newDraftOwner();
    writeOwnCodeDraft(memoryStorage(), key, tab, {
      ...content,
      baseVersion: 1,
    });
    assert.equal(removeOwnCodeDraft(blocked, key, tab, content), 'failed');
    assert.equal(removeOwnCodeDraft(null, key, tab, content), 'failed');

    // The sync completes the choice on 'notMine'.
    const fake = fakeSave();
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: fakeLoad([okDraft(serverDraft('theirs', '', 7))]).load,
      removeLocal: (done) =>
        removeOwnCodeDraft(null, key, newDraftOwner(), done),
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 7));
    const taken = await sync.resolve('theirs');
    assert.equal(taken?.html, 'theirs');
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().resolveFailed, false);
    sync.dispose();
  }));

test('R4 4/9: the editor cancels its pending local write only when the removal did not fail', () => {
  const runner = runnerTsx();
  assert.match(
    runner,
    /const removal = removeOwnCodeDraft\(\s*browserStorage\(\),\s*draftKey,\s*owner\.current,\s*done,\s*\);\s*if \(removal !== 'failed'\) writer\.cancel\(\);\s*return removal;/,
  );
  assert.match(
    editorTs(),
    /if \(owner\.loaded === null && owner\.last === null\) return 'notMine';\s*if \(!storage\) return 'failed';/,
  );
});

test('R4 5: a newer account draft equal to this device keeps the view open when the removal fails', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const outcomes: ('failed' | 'removed')[] = ['failed', 'removed'];
    const loads = fakeLoad([
      okDraft(serverDraft('mine', '', 9)),
      okDraft(serverDraft('mine', '', 9)),
    ]);
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      load: loads.load,
      removeLocal: () => outcomes.shift() ?? 'removed',
      delayMs: draftSyncDelayMs,
    });
    await openConflict(fake, sync, 'mine', serverDraft('theirs', '', 7));
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(sync.state().conflict?.version, 7, 'still open');
    assert.equal(sync.state().resolveFailed, true);
    assert.equal(sync.state().baseVersion, 0, 'nothing confirmed');
    // Try again: the copy goes and the view closes on v9.
    assert.equal(await sync.resolve('theirs'), null);
    assert.equal(sync.state().conflict, null);
    assert.equal(sync.state().resolveFailed, false);
    assert.equal(sync.state().baseVersion, 9);
    assert.equal(sync.state().unsynced, false);
    assert.equal(outcomes.length, 0);
    assert.equal(fake.calls.length, 1, 'nothing sent');
    sync.dispose();
  }));

test('R4 6: a recovery read that matches the fields leaves a save with no answer unconfirmed', () =>
  withTimers(async () => {
    const fake = fakeSave();
    let removed = 0;
    const sync = createCodeDraftSync({
      baseVersion: 3,
      content: { html: 'local', css: '' },
      save: fake.save,
      load: fakeLoad([okDraft(serverDraft('local', '', 3))]).load,
      removeLocal: () => void removed++,
      delayMs: 2000,
      recoverDelaysMs: [3000],
    });
    sync.recover();
    sync.edit({ html: 'B', css: '' });
    mock.timers.tick(2000);
    await flush();
    // Back to the old text during the save, which then gets no answer.
    sync.edit({ html: 'local', css: '' });
    fake.settle(unavailable);
    await flush();
    // The recovery read finds the same text and version as the fields.
    mock.timers.tick(1000);
    await flush();
    await flush();
    const state = sync.state();
    assert.equal(state.unsynced, true, 'still unconfirmed');
    assert.equal(codeDraftKeepLocal(state), true);
    assert.equal(removed, 0, 'the local copy stays');
    // The next save goes on the version read; the lost save was stored, so
    // it gets a conflict instead of a silent "saved".
    mock.timers.tick(2000);
    await flush();
    assert.deepEqual(fake.calls[1], { html: 'local', css: '', baseVersion: 3 });
    fake.settle(conflictOf(serverDraft('B', '', 4)));
    await flush();
    assert.equal(sync.state().conflict?.html, 'B');
    sync.dispose();
  }));

test('R4 7: the empty error alert stays in the accessibility tree and takes no space', () => {
  const empty = cssRules().filter(({ selector }) =>
    /\.code-draft-error:empty/.test(selector),
  );
  assert.equal(empty.length, 1);
  const body = empty[0].body;
  assert.doesNotMatch(body, /display\s*:\s*none/);
  assert.doesNotMatch(body, /visibility\s*:\s*hidden/);
  assert.match(body, /block-size:\s*0/);
  assert.match(body, /padding:\s*0/);
  for (const { selector, body: other } of cssRules())
    if (/code-draft-error/.test(selector))
      assert.doesNotMatch(other, /display\s*:\s*none/, selector);
  assert.match(runnerTsx(), /<p className="code-draft-error" role="alert">/);
});

// #126 round 5: a local copy moves to a newer confirmed version only while it
// holds the content that version is the base for. When the latest local
// write failed, the stored copy is older text; moving it would let that text
// autosave over the account on the next load without a conflict.
test('R5: an older stored copy of this tab is not rebased; one holding the unsent content is', () => {
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tab = newDraftOwner();
  writeOwnCodeDraft(storage, key, tab, { html: 'A', css: '', baseVersion: 2 });
  const before = storage.items.get(key!);
  // The unsent content is B (its local write failed): A stays on base 2.
  assert.equal(
    rebaseOwnCodeDraft(storage, key, tab, 6, { html: 'B', css: '' }),
    false,
  );
  assert.equal(storage.items.get(key!), before, 'untouched');
  // CSS counts too.
  assert.equal(
    rebaseOwnCodeDraft(storage, key, tab, 6, { html: 'A', css: 'x' }),
    false,
  );
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 2);
  // The copy holds the unsent content: it moves.
  assert.equal(
    rebaseOwnCodeDraft(storage, key, tab, 6, { html: 'A', css: '' }),
    true,
  );
  const moved = readCodeDraft(storage, key);
  assert.equal(moved?.baseVersion, 6);
  assert.equal(moved?.html, 'A');
  // The write-id rule still holds: matching text written by another tab is
  // left.
  writeOwnCodeDraft(storage, key, newDraftOwner(), {
    html: 'A',
    css: '',
    baseVersion: 6,
  });
  assert.equal(
    rebaseOwnCodeDraft(storage, key, tab, 7, { html: 'A', css: '' }),
    false,
  );
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 6);
});

test('R5: the writer moves a pending write only while it holds the expected content', () =>
  withTimers(async () => {
    const written: unknown[] = [];
    const writer = createDraftWriter(
      (key, draft) => (written.push({ key, ...draft }), true),
      () => {},
      500,
    );
    writer.schedule('k', { html: 'A', css: '', baseVersion: 0 });
    assert.equal(writer.rebase(1, { html: 'B', css: '' }), false);
    mock.timers.tick(500);
    assert.deepEqual(written, [
      { key: 'k', html: 'A', css: '', baseVersion: 0 },
    ]);
  }));

test('R5: every rebase call names the unsent content (accept, recovery read, Keep mine)', () =>
  withTimers(async () => {
    const fake = fakeSave();
    const rebased: [number, { html: string; css: string }][] = [];
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: fake.save,
      removeLocal: () => {},
      rebaseLocal: (version, expected) =>
        void rebased.push([version, { ...expected }]),
      delayMs: draftSyncDelayMs,
    });
    // accept(): the save of A settles while AB is unsent.
    sync.edit({ html: 'A', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    sync.edit({ html: 'AB', css: '' });
    fake.settle(ok(fake.calls[0], 1));
    await flush();
    assert.deepEqual(rebased, [[1, { html: 'AB', css: '' }]]);
    // resolve('mine'): AB goes on the server's version 6.
    mock.timers.tick(draftSyncDelayMs);
    await flush();
    fake.settle(conflictOf(serverDraft('other', '', 6)));
    await flush();
    sync.edit({ html: 'ABC', css: '' });
    sync.resolve('mine');
    assert.deepEqual(rebased[1], [6, { html: 'ABC', css: '' }]);
    sync.dispose();

    // Recovery read: a save with no answer, then a read of that content on
    // a newer version, keeps it unconfirmed and rebases with that content.
    const fake2 = fakeSave();
    const rebased2: [number, { html: string; css: string }][] = [];
    const recovered = createCodeDraftSync({
      baseVersion: 3,
      content: { html: 'local', css: '' },
      save: fake2.save,
      load: fakeLoad([okDraft(serverDraft('B', '', 4))]).load,
      removeLocal: () => {},
      rebaseLocal: (version, expected) =>
        void rebased2.push([version, { ...expected }]),
      delayMs: 2000,
      recoverDelaysMs: [3000],
    });
    recovered.recover();
    recovered.edit({ html: 'B', css: '' });
    mock.timers.tick(2000);
    await flush();
    fake2.settle(unavailable);
    await flush();
    mock.timers.tick(1000);
    await flush();
    await flush();
    assert.deepEqual(rebased2, [[4, { html: 'B', css: '' }]]);
    assert.equal(recovered.state().unsynced, true, 'still unconfirmed');
    recovered.dispose();
  }));

// The page's rebase, against real storage: this tab wrote A earlier, then
// its local write of B failed, and "Keep mine" moves the account to the
// other device's version 6.
async function keepMineWithStoredCopy(stored: string) {
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'html.assignment-01');
  const tab = newDraftOwner();
  writeOwnCodeDraft(storage, key, tab, {
    html: stored,
    css: '',
    baseVersion: 2,
  });
  const writer = createDraftWriter(
    () => false,
    () => {},
    500,
  );
  const fake = fakeSave();
  const sync = createCodeDraftSync({
    baseVersion: 2,
    confirmed: { html: 'old', css: '' },
    save: fake.save,
    removeLocal: () => {},
    rebaseLocal: (version, expected) => {
      if (writer.rebase(version, expected)) return;
      rebaseOwnCodeDraft(storage, key, tab, version, expected);
    },
    delayMs: draftSyncDelayMs,
  });
  await openConflict(fake, sync, 'B', serverDraft('other', '', 6));
  sync.resolve('mine');
  sync.dispose();
  return readCodeDraft(storage, key);
}

test('R5: after a failed local write, Keep mine leaves the older copy on its base, so the next load shows a conflict', () =>
  withTimers(async () => {
    const older = await keepMineWithStoredCopy('A');
    assert.equal(older?.html, 'A');
    assert.equal(older?.baseVersion, 2, 'not moved to version 6');
    assert.equal(
      codeDraftRestore(older, serverDraft('other', '', 6)),
      'conflict',
      'no silent autosave of the older text',
    );
    // The copy holds the content kept: it moves, and is sent on version 6.
    const current = await keepMineWithStoredCopy('B');
    assert.equal(current?.baseVersion, 6);
    assert.equal(
      codeDraftRestore(current, serverDraft('other', '', 6)),
      'sync',
    );
  }));

test('R5: the editor passes the unsent content to the pending write and the kept copy', () => {
  const runner = runnerTsx();
  assert.match(
    runner,
    /const rebaseLocal = \(baseVersion: number, expected: CodeDraftContent\)/,
  );
  assert.match(runner, /writer\.rebase\(baseVersion, expected\)/);
  assert.match(
    runner,
    /rebaseOwnCodeDraft\(\s*storage,\s*draftKey,\s*owner\.current,\s*baseVersion,\s*expected,\s*\)/,
  );
});
