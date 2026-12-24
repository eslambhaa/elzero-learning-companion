import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  codeDraftRestore,
  codeDraftStartCopy,
  codeDraftSyncStatus,
  codeDraftUnsynced,
  createCodeDraftSync,
  draftSyncDelayMs,
  type CodeDraftBody,
  type CodeDraftContent,
  type CodeDraftSaveResult,
} from './code-draft-sync';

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
