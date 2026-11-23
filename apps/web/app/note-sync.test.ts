import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  draftKey,
  mergeText,
  noteStatus,
  parseDraft,
  restoreDecision,
  type NoteResult,
} from './note-sync';

const server = { text: 'Server text', version: 4 };
const draft = (text: string, baseVersion: number) => ({
  text,
  baseVersion,
  savedAt: '2026-11-23T10:00:00.000Z',
});

test('drafts are keyed per learner and lesson', () => {
  assert.equal(
    draftKey('user-a', 'html.lesson-07'),
    'elzero-note-draft:user-a:html.lesson-07',
  );
  assert.notEqual(
    draftKey('user-a', 'html.lesson-07'),
    draftKey('user-b', 'html.lesson-07'),
  );
  assert.notEqual(
    draftKey('user-a', 'html.lesson-07'),
    draftKey('user-a', 'html.lesson-08'),
  );
});

test('only well-formed drafts are read', () => {
  const valid = draft('Mine', 2);
  assert.deepEqual(parseDraft(JSON.stringify(valid)), valid);
  for (const raw of [
    null,
    '',
    'not json',
    '[]',
    'null',
    JSON.stringify({ ...valid, text: 3 }),
    JSON.stringify({ ...valid, baseVersion: -1 }),
    JSON.stringify({ ...valid, baseVersion: 1.5 }),
    JSON.stringify({ text: 'x', baseVersion: 1 }),
  ]) {
    assert.equal(parseDraft(raw), null, String(raw));
  }
});

test('the restore decision', () => {
  assert.equal(restoreDecision(null, server), 'none');
  // The server already has the text: the draft is removed.
  assert.equal(restoreDecision(draft('Server text', 1), server), 'clear');
  // The draft was based on the server's version: it is synced.
  assert.equal(restoreDecision(draft('Mine', 4), server), 'sync');
  // The server moved on since the draft: both versions are shown.
  assert.equal(restoreDecision(draft('Mine', 3), server), 'conflict');
  assert.equal(
    restoreDecision(draft('Mine', 0), { text: '', version: 0 }),
    'sync',
  );
});

test('a merge keeps the other device, a blank line, then this device', () => {
  assert.equal(mergeText('Theirs', 'Mine'), 'Theirs\n\nMine');
  assert.equal(mergeText('', 'Mine'), '\n\nMine');
});

test('the status for each save result', () => {
  const base = { conflict: false, saving: false, offline: false, dirty: false };
  const statuses: [NoteResult['status'] | null, boolean, string][] = [
    [null, false, 'saved'],
    [null, true, 'unsaved'],
    ['ok', false, 'saved'],
    ['ok', true, 'unsaved'],
    ['unavailable', true, 'offline'],
    ['unavailable', false, 'failed'],
    ['failed', true, 'failed'],
    ['invalid', true, 'failed'],
    ['unauthenticated', true, 'failed'],
    ['notFound', true, 'failed'],
    ['locked', true, 'failed'],
  ];
  for (const [error, dirty, expected] of statuses) {
    assert.equal(
      noteStatus({ ...base, error, dirty }),
      expected,
      `${error} ${dirty}`,
    );
  }
  assert.equal(
    noteStatus({ ...base, error: null, conflict: true, dirty: true }),
    'conflict',
  );
  assert.equal(
    noteStatus({ ...base, error: 'failed', saving: true, dirty: true }),
    'saving',
  );
  assert.equal(
    noteStatus({ ...base, error: null, offline: true, dirty: true }),
    'offline',
  );
  assert.equal(
    noteStatus({ ...base, error: null, offline: true, dirty: false }),
    'saved',
  );
});
