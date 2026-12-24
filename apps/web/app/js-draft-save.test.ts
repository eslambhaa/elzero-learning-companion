import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { CodeDraft } from '@elzero/shared';
import {
  codeDraftClearLocal,
  codeDraftRestore,
  codeDraftStartBase,
  codeDraftStartCopy,
  codeDraftSyncStatus,
  codeDraftUnsynced,
  createCodeDraftSync,
  draftSyncDelayMs,
  type CodeDraftBody,
  type CodeDraftContent,
  type CodeDraftResult,
  type CodeDraftSaveResult,
} from './code-draft-sync';
import {
  codeDraftKey,
  codeDraftLoadedRef,
  newDraftOwner,
  readCodeDraft,
  removeOwnCodeDraft,
  writeCodeDraft,
} from './code-editor';

// #125 / #126: the editor said "Saved to your account" for content that no
// save had sent. An edit made before the account sync started (the draft
// still loading, or no submission yet) never reached the sync: it started
// with no content of its own, so it had nothing to send and counted as
// saved. Both HTML/CSS and JS/React drafts were affected; these tests cover
// each.

const runnerTsx = () =>
  readFileSync(
    new URL('./assignments/[id]/check-runner.tsx', import.meta.url),
    'utf8',
  );
const emptyServer = {
  html: '',
  css: '',
  version: 0,
  updatedAt: null as string | null,
};
const script = 'function sum(a, b) {\n  return a + b;\n}';

for (const [kind, fields] of [
  ['JS', { html: '', css: '', script }],
  ['HTML/CSS', { html: '<h1>Hi</h1>', css: 'h1{color:red}' }],
] as const)
  test(`${kind}: an edit made before the sync started is saved before the status says saved`, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const saves: CodeDraftBody[] = [];
      const save = async (
        body: CodeDraftBody,
      ): Promise<CodeDraftSaveResult> => {
        saves.push(body);
        return {
          status: 'ok',
          draft: {
            ...body,
            version: body.baseVersion + 1,
            updatedAt: '2026-12-24T10:00:00.000Z',
          },
        };
      };
      // The page: the learner typed, then the draft arrived. No local copy
      // was written yet (it waits for a pause in typing).
      const copy = codeDraftStartCopy(null, fields);
      assert.ok(copy, 'the typed fields are the copy to reconcile');
      assert.equal(copy.baseVersion, null, 'based on no version');
      const sync = createCodeDraftSync({
        baseVersion: emptyServer.version,
        confirmed: emptyServer,
        save,
        removeLocal: () => 'removed',
      });
      assert.equal(codeDraftRestore(copy, emptyServer), 'sync');
      sync.edit(copy);
      const before = sync.state();
      assert.equal(codeDraftUnsynced(before, fields), true);
      assert.equal(
        codeDraftSyncStatus({
          conflict: false,
          syncing: before.saving,
          unsynced: codeDraftUnsynced(before, fields),
          ...fields,
        }),
        'local',
      );
      mock.timers.tick(draftSyncDelayMs);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(saves.length, 1, 'one save went out');
      assert.equal(saves[0].html, fields.html);
      assert.equal(saves[0].css, fields.css);
      assert.equal(
        saves[0].script,
        'script' in fields ? fields.script : undefined,
      );
      const after = sync.state();
      assert.equal(codeDraftUnsynced(after, fields), false);
      assert.equal(
        codeDraftSyncStatus({
          conflict: false,
          syncing: after.saving,
          unsynced: codeDraftUnsynced(after, fields),
          ...fields,
        }),
        'synced',
      );
      sync.dispose();
    } finally {
      mock.timers.reset();
    }
  });

test('no edit before the sync started: the stored local copy is reconciled as before', () => {
  const local = { html: 'a', css: '', baseVersion: 3 };
  assert.equal(codeDraftStartCopy(local, null), local);
  assert.equal(codeDraftStartCopy(null, null), null);
});

test('the status is never "synced" while the fields differ from the confirmed content', () => {
  const sync = createCodeDraftSync({
    baseVersion: 0,
    confirmed: emptyServer,
    save: async () => ({ status: 'unavailable' }),
    removeLocal: () => 'removed',
  });
  // The sync was never told about these fields.
  const state = sync.state();
  assert.equal(state.unsynced, false);
  for (const fields of [
    { html: '', css: '', script },
    { html: '<p>x</p>', css: '' },
    { html: '', css: 'p{}' },
  ] satisfies CodeDraftContent[])
    assert.equal(
      codeDraftUnsynced(state, fields),
      true,
      JSON.stringify(fields),
    );
  // The confirmed content itself, with or without an empty script.
  assert.equal(codeDraftUnsynced(state, { html: '', css: '' }), false);
  assert.equal(
    codeDraftUnsynced(state, { html: '', css: '', script: '' }),
    false,
  );
  sync.dispose();
  // No account draft known yet (the load failed): empty fields have nothing
  // to save, any content does.
  const unknown = createCodeDraftSync({
    baseVersion: 0,
    save: async () => ({ status: 'unavailable' }),
    removeLocal: () => 'removed',
  });
  assert.equal(
    codeDraftUnsynced(unknown.state(), { html: '', css: '' }),
    false,
  );
  assert.equal(
    codeDraftUnsynced(unknown.state(), { html: '', css: '', script }),
    true,
  );
  unknown.dispose();
});

test('the editor reconciles the typed fields on start and checks them for the status', () => {
  const runner = runnerTsx();
  assert.match(
    runner,
    /codeDraftStartCopy\(\s*local,\s*edited\.current \? fields\.current : null,?\s*\)/,
  );
  assert.match(runner, /codeDraftUnsynced\(synced, typed\)/);
  // The status reads the computed value, never the sync's own flag alone.
  const status = runner.slice(runner.indexOf('const syncStatus'));
  assert.doesNotMatch(
    status.slice(0, status.indexOf('// After a React run')),
    /synced\.unsynced/,
  );
});

// The account side, as the API keeps it: a save on another version than the
// one it holds gets a 409 with its draft; otherwise it stores the content on
// the next version.
function fakeAccount(start: CodeDraft) {
  let held = start;
  const saves: CodeDraftBody[] = [];
  return {
    saves,
    held: () => held,
    load: async (): Promise<CodeDraftResult> => ({ status: 'ok', draft: held }),
    save: async (body: CodeDraftBody): Promise<CodeDraftSaveResult> => {
      saves.push(body);
      if (body.baseVersion !== held.version)
        return { status: 'conflict', draft: held };
      held = {
        html: body.html,
        css: body.css,
        ...(typeof body.script === 'string' && { script: body.script }),
        version: held.version + 1,
        updatedAt: '2026-12-24T10:00:00.000Z',
      };
      return { status: 'ok', draft: held };
    },
  };
}
const settle = async () => {
  for (let i = 0; i < 5; i += 1)
    await new Promise((resolve) => setImmediate(resolve));
};
// The status line the editor shows for these fields.
const statusOf = (
  sync: ReturnType<typeof createCodeDraftSync>,
  fields: CodeDraftContent,
) => {
  const state = sync.state();
  return codeDraftSyncStatus({
    conflict: state.conflict !== null,
    syncing: state.saving,
    unsynced: codeDraftUnsynced(state, fields),
    html: fields.html,
    css: fields.css,
    script: fields.script ?? undefined,
  });
};

// Omar's round-2 case: a stored copy from an earlier visit is based on
// version 3, the account draft is at 3 with other text, and the learner
// typed into the empty fields before the account was read; the read failed
// (the free server waking). The typed text was never based on version 3: on
// that base the next save, or the recovery read, would replace the account
// draft without the conflict view.
for (const [kind, typed] of [
  ['JS', { html: '', css: '', script }],
  ['HTML/CSS', { html: '<h1>Typed</h1>', css: '' }],
] as const)
  for (const order of ['the recovery read', 'the next save'] as const)
    test(`${kind}: typed fields never save over a newer account draft when the first read failed (${order} comes first)`, async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      try {
        const account = fakeAccount({
          html: '<p>Account</p>',
          css: '',
          script: 'account();',
          version: 3,
          updatedAt: '2026-12-20T10:00:00.000Z',
        });
        const local = { html: '<p>Old visit</p>', css: '', baseVersion: 3 };
        const copy = codeDraftStartCopy(local, typed);
        assert.ok(copy);
        const baseVersion = codeDraftStartBase(null, copy);
        assert.equal(baseVersion, 0, 'typed fields start on no version');
        const sync = createCodeDraftSync({
          baseVersion,
          content: copy,
          save: account.save,
          load: account.load,
          removeLocal: () => 'removed',
        });
        // As the editor does with no account draft: read it again soon.
        sync.recover();
        if (order === 'the next save') sync.edit(typed);
        mock.timers.tick(draftSyncDelayMs);
        await settle();
        mock.timers.tick(draftSyncDelayMs);
        await settle();
        assert.equal(account.held().version, 3, 'the account draft is kept');
        assert.equal(account.held().html, '<p>Account</p>');
        assert.ok(
          account.saves.every((save) => save.baseVersion === 0),
          'no save on the old copy base',
        );
        assert.equal(sync.state().conflict?.version, 3, 'the view is open');
        assert.equal(statusOf(sync, typed), 'conflict');
        sync.dispose();
      } finally {
        mock.timers.reset();
      }
    });

test('an untouched stored copy still starts on its own base when the first read failed', () => {
  const local = { html: 'a', css: '', baseVersion: 3 };
  assert.equal(codeDraftStartBase(null, codeDraftStartCopy(local, null)), 3);
  assert.equal(codeDraftStartBase(null, null), 0);
  assert.equal(
    codeDraftStartBase({ version: 5 }, codeDraftStartCopy(local, null)),
    5,
  );
});

// Edit before the start, the first read failed, the account has no draft
// yet: the recovery read finds version 0, the typed fields are saved, and
// only then is the status "Saved to your account".
for (const [kind, typed] of [
  ['JS', { html: '', css: '', script }],
  ['HTML/CSS', { html: '<h1>Hi</h1>', css: 'h1{color:red}' }],
] as const)
  test(`${kind}: fields typed before a failed first read are saved once the account answers`, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const account = fakeAccount({
        html: '',
        css: '',
        version: 0,
        updatedAt: null,
      });
      const copy = codeDraftStartCopy(null, typed);
      assert.ok(copy);
      const sync = createCodeDraftSync({
        baseVersion: codeDraftStartBase(null, copy),
        content: copy,
        save: account.save,
        load: account.load,
        removeLocal: () => 'removed',
      });
      sync.recover();
      assert.equal(statusOf(sync, typed), 'local');
      mock.timers.tick(draftSyncDelayMs);
      await settle();
      assert.equal(account.saves.length, 0, 'the read came first');
      assert.equal(statusOf(sync, typed), 'local');
      mock.timers.tick(draftSyncDelayMs);
      await settle();
      assert.equal(account.saves.length, 1);
      assert.equal(account.saves[0].baseVersion, 0);
      assert.equal(account.held().version, 1);
      assert.equal(account.held().html, typed.html);
      assert.equal(account.held().script, typed.script);
      assert.equal(statusOf(sync, typed), 'synced');
      sync.dispose();
    } finally {
      mock.timers.reset();
    }
  });

// Typed fields against an account draft above version 0 that loaded: the
// conflict view opens and nothing is sent until the learner chooses; "Keep
// mine" then saves on the account's version.
for (const [kind, typed] of [
  ['JS', { html: '', css: '', script }],
  ['HTML/CSS', { html: '<h1>Typed</h1>', css: '' }],
] as const)
  test(`${kind}: fields typed before the start meet an account draft above version 0 in the conflict view`, async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const server: CodeDraft = {
        html: '<p>Other device</p>',
        css: '',
        script: 'other();',
        version: 2,
        updatedAt: '2026-12-20T10:00:00.000Z',
      };
      const account = fakeAccount(server);
      const copy = codeDraftStartCopy(null, typed);
      assert.ok(copy);
      assert.equal(codeDraftRestore(copy, server), 'conflict');
      const sync = createCodeDraftSync({
        baseVersion: codeDraftStartBase(server, copy),
        confirmed: server,
        save: account.save,
        load: account.load,
        removeLocal: () => 'removed',
      });
      // As the editor does for 'conflict'.
      sync.edit(copy);
      sync.openConflict(server);
      mock.timers.tick(draftSyncDelayMs * 3);
      await settle();
      assert.equal(account.saves.length, 0, 'nothing sent before a choice');
      assert.equal(statusOf(sync, typed), 'conflict');
      assert.deepEqual(sync.state().mine, typed);
      await sync.resolve('mine');
      await settle();
      assert.equal(account.saves.length, 1);
      assert.equal(account.saves[0].baseVersion, 2);
      assert.equal(account.held().version, 3);
      assert.equal(account.held().html, typed.html);
      assert.equal(statusOf(sync, typed), 'synced');
      sync.dispose();
    } finally {
      mock.timers.reset();
    }
  });

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

// 'clear' with typed fields: the account already holds exactly what the
// learner typed, but the stored record is an older copy from an earlier
// visit. Removing only the typed copy leaves that record ('notMine': its
// text differs), and a later visit shows it as a conflict.
test('typed fields equal to the account draft remove the older stored copy they replaced', () => {
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'javascript.assignment-002');
  writeCodeDraft(storage, key, {
    html: '',
    css: '',
    script: 'old();',
    baseVersion: 1,
    writeId: 'w-old',
  });
  const owner = newDraftOwner();
  const local = readCodeDraft(storage, key);
  assert.ok(local);
  // As the editor's start does (the script included: a JS record without
  // it in the reference is never this tab's).
  owner.loaded = codeDraftLoadedRef(local);
  const server = {
    html: '',
    css: '',
    script,
    version: 2,
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const typed = { html: '', css: '', script };
  const copy = codeDraftStartCopy(local, typed);
  assert.ok(copy);
  assert.equal(codeDraftRestore(copy, server), 'clear');
  const removeLocal = (done: CodeDraftContent) =>
    removeOwnCodeDraft(storage, key, owner, done);
  assert.equal(removeLocal(copy), 'notMine', 'the typed copy alone is not it');
  codeDraftClearLocal(local, copy, removeLocal);
  assert.equal(storage.items.size, 0, 'the older copy is gone');
  assert.equal(readCodeDraft(storage, key), null);
});

test("'clear' leaves a copy another tab wrote since, and a copy that is the start copy is removed once", () => {
  const storage = memoryStorage();
  const key = codeDraftKey('user-1', 'javascript.assignment-002');
  writeCodeDraft(storage, key, {
    html: '',
    css: '',
    script: 'old();',
    baseVersion: 1,
    writeId: 'w-old',
  });
  const owner = newDraftOwner();
  const local = readCodeDraft(storage, key);
  assert.ok(local);
  owner.loaded = codeDraftLoadedRef(local);
  // Another tab of the same assignment writes after this one loaded.
  writeCodeDraft(storage, key, {
    html: '',
    css: '',
    script: 'other tab();',
    baseVersion: 1,
    writeId: 'w-other',
  });
  const typed = { html: '', css: '', script };
  const removed: CodeDraftContent[] = [];
  codeDraftClearLocal(local, codeDraftStartCopy(local, typed)!, (done) => {
    removed.push(done);
    return removeOwnCodeDraft(storage, key, owner, done);
  });
  assert.equal(removed.length, 2);
  assert.equal(readCodeDraft(storage, key)?.script, 'other tab();');
  // No edit: the start copy is the stored copy, removed once.
  const once: CodeDraftContent[] = [];
  codeDraftClearLocal(local, codeDraftStartCopy(local, null)!, (done) => {
    once.push(done);
  });
  assert.equal(once.length, 1);
});

test('the editor starts on codeDraftStartBase and clears with codeDraftClearLocal', () => {
  const runner = runnerTsx();
  assert.match(runner, /baseVersion: codeDraftStartBase\(server, copy\),/);
  assert.doesNotMatch(runner, /local\?\.baseVersion/);
  assert.match(runner, /codeDraftClearLocal\(local, copy!, removeLocal\)/);
  assert.match(runner, /owner\.current\.loaded = codeDraftLoadedRef\(local\)/);
});
