import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE_DRAFT_MAX_LENGTH } from '@elzero/shared';
import {
  codeDraftHasContent,
  codeDraftRestore,
  codeDraftSendable,
  codeDraftSyncStatus,
  createCodeDraftSync,
  draftSyncDelayMs,
  type CodeDraftBody,
  type CodeDraftSaveResult,
} from './code-draft-sync';
import {
  codeDraftKey,
  newDraftOwner,
  parseCodeDraft,
  readCodeDraft,
  rebaseOwnCodeDraft,
  removeOwnCodeDraft,
  writeCodeDraft,
  writeOwnCodeDraft,
} from './code-editor';

// #125 part 125a (spec §2.4, AC13): the draft's `script` (the JavaScript of
// a js exercise) on the web side: the local copy (code-editor.ts) and the
// account sync (code-draft-sync.ts) carry it beside html and css, with the
// same restore, conflict and size rules. A draft without a script behaves
// exactly as in #126, and its save body has no script key.
function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}
const key = codeDraftKey('user-1', 'javascript.assignment-001');
const server = (
  html: string,
  css: string,
  version: number,
  script?: string | null,
) => ({
  html,
  css,
  version,
  updatedAt: version ? '2026-12-23T10:00:00.000Z' : null,
  ...(script !== undefined && { script }),
});

test('AC13: the local copy keeps the script and reads it back', () => {
  const storage = memoryStorage();
  assert.equal(
    writeCodeDraft(storage, key, {
      html: '',
      css: '',
      script: 'let a = 1;',
      baseVersion: 2,
    }),
    true,
  );
  const read = readCodeDraft(storage, key);
  assert.equal(read?.script, 'let a = 1;');
  assert.equal(read?.baseVersion, 2);
  const old = parseCodeDraft(
    JSON.stringify({ html: 'h', css: 'c', savedAt: '2026-12-01T00:00:00Z' }),
  );
  assert.ok(old, 'a #126 record still reads');
  assert.equal(old.script, undefined);
  assert.equal(
    parseCodeDraft(
      JSON.stringify({
        html: '',
        css: '',
        script: 5,
        savedAt: '2026-12-01T00:00:00Z',
      }),
    ),
    null,
    'a malformed script is no draft',
  );
  writeCodeDraft(storage, key, { html: 'h', css: '' });
  assert.equal(
    'script' in JSON.parse(storage.items.get(key!) ?? '{}'),
    false,
    'no script key for an HTML/CSS draft',
  );
});

test('AC13: a tab removes or rebases its copy only while it holds the same script', () => {
  const storage = memoryStorage();
  const tab = newDraftOwner();
  writeOwnCodeDraft(storage, key, tab, {
    html: '',
    css: '',
    script: 'let a;',
    baseVersion: 0,
  });
  assert.equal(
    rebaseOwnCodeDraft(storage, key, tab, 1, {
      html: '',
      css: '',
      script: 'let b;',
    }),
    false,
    'another script',
  );
  assert.equal(
    rebaseOwnCodeDraft(storage, key, tab, 1, {
      html: '',
      css: '',
      script: 'let a;',
    }),
    true,
  );
  assert.equal(readCodeDraft(storage, key)?.script, 'let a;');
  assert.equal(readCodeDraft(storage, key)?.baseVersion, 1);
  assert.equal(
    removeOwnCodeDraft(storage, key, tab, {
      html: '',
      css: '',
      script: 'let other;',
    }),
    'removed',
    "this tab's own last write goes even for other content (as in #126)",
  );
});

test('AC13: restore compares the script too; a missing script equals an empty one', () => {
  const local = (script: string | undefined, baseVersion: number | null) => ({
    html: '',
    css: '',
    ...(script !== undefined && { script }),
    baseVersion,
  });
  assert.equal(
    codeDraftRestore(local('x', 3), server('', '', 3, 'x')),
    'clear',
  );
  assert.equal(codeDraftRestore(local('y', 3), server('', '', 3, 'x')), 'sync');
  assert.equal(
    codeDraftRestore(local('y', 2), server('', '', 3, 'x')),
    'conflict',
  );
  assert.equal(
    codeDraftRestore(local('', 3), server('', '', 3, null)),
    'clear',
  );
  assert.equal(
    codeDraftRestore(local(undefined, 3), server('', '', 3)),
    'clear',
  );
  assert.equal(codeDraftRestore(null, server('', '', 3, 'x')), 'server');
  assert.equal(codeDraftHasContent({ html: '', css: '', script: 'x' }), true);
  assert.equal(codeDraftHasContent({ html: '', css: '', script: '' }), false);
});

test('AC13: a script over the limit, with NUL or a lone surrogate, stays local', () => {
  const ok = { html: '', css: '', script: 'x'.repeat(CODE_DRAFT_MAX_LENGTH) };
  assert.equal(codeDraftSendable(ok), true);
  for (const script of [
    'x'.repeat(CODE_DRAFT_MAX_LENGTH + 1),
    'a\u0000',
    '\uD800',
  ]) {
    assert.equal(codeDraftSendable({ html: '', css: '', script }), false);
    assert.equal(
      codeDraftSyncStatus({
        conflict: false,
        syncing: false,
        unsynced: true,
        html: '',
        css: '',
        script,
      }),
      'tooLarge',
    );
  }
});

test('AC13: the sync sends the script with html and css, and none for an HTML/CSS draft', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const calls: CodeDraftBody[] = [];
    const answers: ((r: CodeDraftSaveResult) => void)[] = [];
    const sync = createCodeDraftSync({
      baseVersion: 0,
      save: (body) => {
        calls.push(body);
        return new Promise((resolve) => answers.push(resolve));
      },
      removeLocal: () => 'removed',
    });
    sync.edit({ html: '', css: '', script: 'console.log(1);' });
    mock.timers.tick(draftSyncDelayMs);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [
      { html: '', css: '', script: 'console.log(1);', baseVersion: 0 },
    ]);
    answers.shift()?.({
      status: 'ok',
      draft: server('', '', 1, 'console.log(1);'),
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(sync.state().unsynced, false);
    sync.edit({ html: '', css: '', script: 'console.log(1);' });
    assert.equal(sync.state().unsynced, false, 'same script is synced');
    sync.edit({ html: '', css: '', script: 'console.log(2);' });
    assert.equal(sync.state().unsynced, true, 'a script edit is unsynced');
    sync.dispose();

    const plain: CodeDraftBody[] = [];
    const html = createCodeDraftSync({
      baseVersion: 0,
      save: (body) => {
        plain.push(body);
        return new Promise(() => undefined);
      },
      removeLocal: () => 'removed',
    });
    html.edit({ html: '<p>x</p>', css: '' });
    mock.timers.tick(draftSyncDelayMs);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(plain, [{ html: '<p>x</p>', css: '', baseVersion: 0 }]);
    html.dispose();
  } finally {
    mock.timers.reset();
  }
});

test('AC13: a conflict keeps both scripts, and "Keep the other device\'s" returns its script', async () => {
  const sync = createCodeDraftSync({
    baseVersion: 1,
    confirmed: { html: '', css: '', script: 'let base;' },
    save: async () => ({ status: 'unavailable' }),
    load: async () => ({
      status: 'ok',
      draft: server('', '', 2, 'let theirs;'),
    }),
    removeLocal: () => 'removed',
    delayMs: 60_000,
  });
  sync.edit({ html: '', css: '', script: 'let mine;' });
  sync.openConflict(server('', '', 2, 'let theirs;'));
  assert.equal(sync.state().mine?.script, 'let mine;');
  assert.equal(sync.state().conflict?.script, 'let theirs;');
  const taken = await sync.resolve('theirs');
  assert.equal(taken?.script, 'let theirs;');
  assert.equal(sync.state().conflict, null);
  sync.dispose();
});
