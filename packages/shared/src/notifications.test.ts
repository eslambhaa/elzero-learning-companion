import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as shared from './index.js';

// #38 (38a) contracts, config and copy in packages/shared/src/notifications.ts,
// exported from the package index (spec "API", "Kinds", AC5, AC9, AC12, AC15).
// Read through the namespace so a missing export fails each test on its own.
// Contract (beyond the spec):
// - notificationsConfig = { version, milestoneThresholds, reminderHour,
//   summaryDay, dailyCap, retention, listLimit, evaluateEverySeconds }.
//   summaryDay is a lower-case English day name ('saturday').
// - notificationKinds lists the four kinds in this order.
// - notificationPreferencesResponseSchema, notificationPreferencesPatchSchema,
//   notificationItemSchema and notificationsResponseSchema are strict Zod
//   schemas. An item is { id, kind, createdAt, read, params } and params is
//   strict per kind:
//     reminder.daily_goal  {}
//     milestone.full_track { threshold }  (one of the thresholds)
//     milestone.badge      { badge }      (a badge id, 1-200 characters)
//     weekly_summary       { completedItems, timerMinutes, selfReport,
//                            githubUrl, streakCurrent, streakLongest }
// - notificationMessages[kind] = { title: { ar, en }, body: { ar, en } };
//   {name} placeholders name params keys of that kind.
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
};
const api = shared as unknown as Record<string, unknown>;
const schema = (name: string) => {
  const value = api[name] as Schema | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const ok = (name: string, value: unknown) => {
  const result = schema(name).safeParse(value);
  assert.equal(
    result.success,
    true,
    `${name} accepts ${JSON.stringify(value)}`,
  );
  return result.data;
};
const bad = (name: string, value: unknown, why = JSON.stringify(value)) =>
  assert.equal(schema(name).safeParse(value).success, false, `${name}: ${why}`);
const value = <T>(name: string) => {
  assert.ok(name in api, `${name} is exported`);
  return api[name] as T;
};

const kinds = [
  'reminder.daily_goal',
  'milestone.full_track',
  'milestone.badge',
  'weekly_summary',
];
const id = '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
const when = '2026-06-13T16:00:00.000Z';
const weeklyParams = {
  completedItems: 4,
  timerMinutes: 95,
  selfReport: 3,
  githubUrl: 1,
  streakCurrent: 2,
  streakLongest: 6,
};
const sampleParams: Record<string, Record<string, unknown>> = {
  'reminder.daily_goal': {},
  'milestone.full_track': { threshold: 25 },
  'milestone.badge': { badge: 'stage_complete:html' },
  weekly_summary: weeklyParams,
};
const item = (kind: string, params: unknown = sampleParams[kind]) => ({
  id,
  kind,
  createdAt: when,
  read: false,
  params,
});

test('notificationsConfig holds the 38a defaults (recommended answers to Q2-Q6)', () => {
  const config = value<Record<string, unknown>>('notificationsConfig');
  assert.ok(
    Number.isInteger(config.version) && (config.version as number) > 0,
    'positive integer version',
  );
  assert.deepEqual(config.milestoneThresholds, [10, 25, 50, 100]);
  assert.equal(config.reminderHour, 18);
  assert.equal(config.summaryDay, 'saturday');
  assert.equal(config.dailyCap, 3);
  assert.equal(config.retention, 50);
  assert.equal(config.listLimit, 20);
  assert.equal(config.evaluateEverySeconds, 60);
});

test('the milestone thresholds match the B032 browser banner thresholds', () => {
  const config = value<{ milestoneThresholds: number[] }>(
    'notificationsConfig',
  );
  const banner = readFileSync(
    new URL('../../../apps/web/app/milestones.ts', import.meta.url),
    'utf8',
  );
  const match = /thresholds:\s*\[([^\]]*)\]/.exec(banner);
  assert.ok(match, 'banner thresholds found');
  assert.deepEqual(
    config.milestoneThresholds,
    match[1].split(',').map((n) => Number(n.trim())),
  );
});

test('notificationKinds are the four 38a kinds', () => {
  assert.deepEqual([...value<string[]>('notificationKinds')], kinds);
});

test('AC4: preferences response is strict and carries the read-only config values', () => {
  const name = 'notificationPreferencesResponseSchema';
  const off = {
    reminders: false,
    milestones: false,
    weeklySummary: false,
    reminderHour: 18,
    summaryDay: 'saturday',
  };
  assert.deepEqual(ok(name, off), off);
  ok(name, { ...off, reminders: true, weeklySummary: true });
  bad(name, { ...off, userId: id }, 'extra userId');
  bad(name, { ...off, reminders: 'true' }, 'string boolean');
  bad(name, { ...off, reminderHour: 24 }, 'hour 24');
  bad(name, { ...off, summaryDay: 'someday' }, 'unknown day');
  const { weeklySummary, ...missing } = off;
  void weeklySummary;
  bad(name, missing, 'missing weeklySummary');
});

test('AC5: the PATCH body is strict, needs at least one switch and takes only booleans', () => {
  const name = 'notificationPreferencesPatchSchema';
  for (const body of [
    { reminders: true },
    { milestones: false },
    { weeklySummary: true },
    { reminders: true, milestones: true, weeklySummary: false },
  ])
    assert.deepEqual(ok(name, body), body);
  for (const [body, why] of [
    [{}, 'empty body'],
    [{ email: true }, 'unknown key'],
    [{ reminders: true, extra: 1 }, 'unknown key beside a switch'],
    [{ reminders: 'yes' }, 'string'],
    [{ reminders: 1 }, 'number'],
    [{ reminders: null }, 'null'],
    [{ reminders: true, userId: id }, 'userId'],
    [{ reminderHour: 9 }, 'read-only reminderHour'],
    [{ summaryDay: 'friday' }, 'read-only summaryDay'],
    [{ weekly_summary: true }, 'snake case key'],
    [[], 'array'],
    [null, 'null body'],
    ['reminders', 'string body'],
  ] as const)
    bad(name, body, why);
});

test('notificationItemSchema accepts each kind with its own params', () => {
  for (const kind of kinds) ok('notificationItemSchema', item(kind));
  ok('notificationItemSchema', { ...item('weekly_summary'), read: true });
  for (const threshold of [10, 25, 50, 100])
    ok('notificationItemSchema', item('milestone.full_track', { threshold }));
  ok(
    'notificationItemSchema',
    item('milestone.badge', { badge: 'first_assignment' }),
  );
});

test('AC15: items and params are strict, so no id, text, URL or email can ride along', () => {
  const name = 'notificationItemSchema';
  bad(name, { ...item('milestone.badge'), userId: id }, 'userId on item');
  bad(name, { ...item('milestone.badge'), dedupKey: 'x' }, 'dedupKey on item');
  bad(name, { ...item('milestone.badge'), status: 'visible' }, 'status');
  bad(name, item('other.kind', {}), 'unknown kind');
  bad(name, { ...item('reminder.daily_goal'), id: 'abc' }, 'non-uuid id');
  bad(name, { ...item('reminder.daily_goal'), createdAt: 'today' }, 'date');
  bad(name, item('reminder.daily_goal', { note: 'my note' }), 'reminder note');
  bad(name, item('milestone.full_track', { threshold: 60 }), 'threshold 60');
  bad(name, item('milestone.full_track', { threshold: '25' }), 'string');
  bad(
    name,
    item('milestone.full_track', { threshold: 25, version: 'v1' }),
    'version leaks the dedup key',
  );
  bad(name, item('milestone.badge', { badge: '' }), 'empty badge');
  bad(name, item('milestone.badge', { badge: 'x'.repeat(201) }), 'long badge');
  for (const badge of [
    'https://x.test/a',
    'a@b.test',
    'Some free text',
    'stage_complete:',
    'stage_complete:HTML',
    'first_assignment:a:b',
  ])
    bad(name, item('milestone.badge', { badge }), `badge shape ${badge}`);
  ok(name, item('milestone.badge', { badge: 'stage_complete:css-grid.2' }));
  bad(
    name,
    item('milestone.badge', { badge: 'first_project', url: 'https://x.test' }),
    'url',
  );
  bad(name, item('weekly_summary', { ...weeklyParams, note: 'n' }), 'note');
  bad(
    name,
    item('weekly_summary', { ...weeklyParams, email: 'a@b.test' }),
    'email',
  );
  bad(
    name,
    item('weekly_summary', { ...weeklyParams, timerMinutes: -1 }),
    'negative',
  );
  bad(
    name,
    item('weekly_summary', { ...weeklyParams, selfReport: 1.5 }),
    'fraction',
  );
  // A param of one kind is not accepted under another.
  bad(name, item('reminder.daily_goal', { threshold: 10 }), 'cross kind');
  bad(name, item('milestone.badge', { threshold: 10 }), 'cross kind');
});

test('AC9: weekly summary params are exactly the counts, with the evidence kinds apart', () => {
  const { completedItems, ...rest } = weeklyParams;
  void completedItems;
  bad('notificationItemSchema', item('weekly_summary', rest), 'missing count');
  const parsed = ok('notificationItemSchema', item('weekly_summary')) as {
    params: Record<string, unknown>;
  };
  assert.deepEqual(Object.keys(parsed.params).sort(), [
    'completedItems',
    'githubUrl',
    'selfReport',
    'streakCurrent',
    'streakLongest',
    'timerMinutes',
  ]);
});

test('AC12: the list response holds at most 20 items', () => {
  const name = 'notificationsResponseSchema';
  assert.deepEqual(ok(name, { items: [] }), { items: [] });
  ok(name, { items: kinds.map((kind) => item(kind)) });
  ok(name, { items: Array.from({ length: 20 }, () => item('weekly_summary')) });
  bad(
    name,
    { items: Array.from({ length: 21 }, () => item('weekly_summary')) },
    '21 items',
  );
  bad(name, { items: [], nextCursor: null }, 'extra key');
  bad(name, { items: [item('reminder.daily_goal')], userId: id }, 'userId');
});

type Messages = Record<
  string,
  { title: { ar: string; en: string }; body: { ar: string; en: string } }
>;
const arabic = /[\u0600-\u06ff]/;
const hidden = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/;
const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('AC15: every kind has a title and body in Arabic and English', () => {
  const messages = value<Messages>('notificationMessages');
  assert.deepEqual(Object.keys(messages).sort(), [...kinds].sort());
  for (const kind of kinds) {
    for (const part of ['title', 'body'] as const) {
      const { ar, en } = messages[kind][part];
      assert.ok(typeof en === 'string' && en.trim().length > 0, `${kind} en`);
      assert.ok(typeof ar === 'string' && ar.trim().length > 0, `${kind} ar`);
      assert.match(ar, arabic, `${kind}.${part} ar is Arabic`);
      assert.doesNotMatch(en, arabic, `${kind}.${part} en has no Arabic`);
      assert.notEqual(ar, en, `${kind}.${part} is translated`);
      assert.doesNotMatch(ar + en, hidden, `${kind}.${part} hidden marks`);
      assert.ok(ar.length <= 300 && en.length <= 300, `${kind}.${part} short`);
    }
  }
});

test('AC15: placeholders match across languages and name only params of their kind', () => {
  const messages = value<Messages>('notificationMessages');
  for (const kind of kinds) {
    const allowed = Object.keys(sampleParams[kind]);
    for (const part of ['title', 'body'] as const) {
      const { ar, en } = messages[kind][part];
      assert.deepEqual(placeholders(ar), placeholders(en), `${kind}.${part}`);
      for (const name of placeholders(en))
        assert.ok(allowed.includes(name), `${kind}.${part} {${name}}`);
    }
  }
});

test('F27: the copy is gentle: no guilt, loss threats or XP promises', () => {
  const messages = value<Messages>('notificationMessages');
  const harshEn =
    /\b(lose|losing|lost|miss|missed|missing|fail|failed|failing|behind|hurry|last chance|don'?t break|shame|lazy|xp|points?)\b/i;
  const harshAr = /(تخسر|ستخسر|خسارة|فاتك|متأخر|تكاسل|كسول|نقاط|XP)/i;
  for (const kind of kinds) {
    for (const part of ['title', 'body'] as const) {
      const { ar, en } = messages[kind][part];
      assert.doesNotMatch(en, harshEn, `${kind}.${part} en`);
      assert.doesNotMatch(ar, harshAr, `${kind}.${part} ar`);
      assert.doesNotMatch(en, /!{2,}/, `${kind}.${part} en shouting`);
    }
  }
});

test('the weekly summary keeps the "estimate" label on timer minutes', () => {
  const { body } = value<Messages>('notificationMessages').weekly_summary;
  assert.match(body.en, /estimate/i);
  assert.match(body.ar, /تقدير/);
});
