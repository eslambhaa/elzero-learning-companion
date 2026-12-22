import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// #124 Part A (spec .abdy/jobs/124/spec.md A12): the showcase and moderation
// contracts in packages/shared/src/showcase.ts, exported from index.ts, plus
// the one optional field on communityStatusSchema. Loaded at run time so this
// file typechecks before the module exists.
type Parsed = { success: boolean; data?: unknown };
type Safe = { safeParse(value: unknown): Parsed };
const names = [
  'showcaseQuerySchema',
  'showcaseListResponseSchema',
  'showcaseMineResponseSchema',
  'showcasePublishSchema',
  'moderationQueueResponseSchema',
  'moderationActionSchema',
  'moderationHoldsResponseSchema',
  'liftSuspensionSchema',
  'restoreEntrySchema',
] as const;
type Mod = Record<(typeof names)[number], Safe> & {
  communityStatusSchema: Safe;
};
const modulePath = './showcase.js';
const indexPath = './index.js';
async function load(): Promise<Mod> {
  const mod = (await import(modulePath)) as Record<string, unknown>;
  for (const name of names)
    assert.ok(name in mod, `showcase.ts exports ${name}`);
  const index = (await import(indexPath)) as Record<string, unknown>;
  for (const name of names)
    assert.ok(name in index, `index.ts exports ${name}`);
  return index as unknown as Mod;
}
const ok = (schema: Safe, value: unknown, label: string) => {
  const result = schema.safeParse(value);
  assert.equal(result.success, true, `accepts ${label}`);
  return result.data;
};
const no = (schema: Safe, value: unknown, label: string) =>
  assert.equal(schema.safeParse(value).success, false, `refuses ${label}`);

const at = '2026-12-22T10:00:00.000Z';
const url = 'https://github.com/learner/portfolio';
const title = { ar: 'المشروع', en: 'Project' };
const entry = (extra: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  alias: 'learner_a',
  title,
  url,
  publishedAt: at,
  mine: false,
  ...extra,
});

test('#124 A12: showcaseQuerySchema defaults to 20 and 0 and bounds limit and offset', async () => {
  const s = (await load()).showcaseQuerySchema;
  assert.deepEqual(ok(s, {}, 'empty'), { limit: 20, offset: 0 });
  assert.deepEqual(ok(s, { limit: '50', offset: '100000' }, 'strings'), {
    limit: 50,
    offset: 100000,
  });
  no(s, { limit: 0 }, 'limit 0');
  no(s, { limit: 51 }, 'limit 51');
  no(s, { offset: -1 }, 'offset -1');
  no(s, { offset: 100001 }, 'offset 100001');
});

test('#124 A12 D1 D7: showcaseListResponseSchema is strict, re-checks the GitHub URL and carries no user or submission id', async () => {
  const s = (await load()).showcaseListResponseSchema;
  ok(s, { items: [], hasMore: false }, 'empty');
  ok(s, { items: [entry(), entry({ mine: true })], hasMore: true }, 'two');
  ok(
    s,
    {
      items: [entry({ title: { ar: null, en: 'Only English' } })],
      hasMore: false,
    },
    'one language',
  );
  for (const bad of [
    'http://github.com/learner/portfolio',
    'https://gitlab.com/learner/portfolio',
    'https://github.com/learner',
    'https://github.com.evil.io/learner/portfolio',
    'javascript:alert(1)',
  ])
    no(s, { items: [entry({ url: bad })], hasMore: false }, bad);
  for (const key of [
    'userId',
    'submissionId',
    'score',
    'feedback',
    'reporterId',
  ])
    no(s, { items: [entry({ [key]: randomUUID() })], hasMore: false }, key);
  no(s, { items: [], hasMore: false, total: 3 }, 'an extra top-level key');
  no(s, { items: [entry({ id: 'x' })], hasMore: false }, 'a non-uuid id');
});

test('#124 A12: showcaseMineResponseSchema holds each passed project with its entry or null', async () => {
  const s = (await load()).showcaseMineResponseSchema;
  const row = (extra: Record<string, unknown> = {}) => ({
    submissionId: randomUUID(),
    title,
    reviewedAt: at,
    entry: null,
    removed: false,
    ...extra,
  });
  ok(s, { items: [] }, 'empty');
  ok(
    s,
    {
      items: [
        row(),
        row({ entry: { id: randomUUID(), state: 'visible', publishedAt: at } }),
        row({ entry: { id: randomUUID(), state: 'hidden', publishedAt: at } }),
        row({ removed: true }),
      ],
    },
    'every state',
  );
  no(
    s,
    {
      items: [
        row({ entry: { id: randomUUID(), state: 'gone', publishedAt: at } }),
      ],
    },
    'state gone',
  );
  no(s, { items: [row({ userId: randomUUID() })] }, 'a user id');
});

test('#124 A12: showcasePublishSchema is strict { submissionId: uuid }', async () => {
  const s = (await load()).showcasePublishSchema;
  ok(s, { submissionId: randomUUID() }, 'a uuid');
  no(s, { submissionId: 'x' }, 'not a uuid');
  no(s, {}, 'missing');
  no(s, { submissionId: randomUUID(), userId: randomUUID() }, 'an extra key');
});

test('#124 A12 D7: moderationQueueResponseSchema is strict and never holds a reporter or user id', async () => {
  const s = (await load()).moderationQueueResponseSchema;
  const item = (extra: Record<string, unknown> = {}) => ({
    reportId: randomUUID(),
    createdAt: at,
    target: 'showcase_entry',
    reason: 'spam',
    details: 'Links to a scam',
    reportedAlias: 'learner_a',
    currentAlias: 'learner_b',
    entry: { id: randomUUID(), title, url, state: 'visible' },
    openReports: 2,
    memberSuspended: false,
    ...extra,
  });
  ok(s, { items: [item()], hasMore: false }, 'an entry report');
  ok(
    s,
    {
      items: [
        item({
          target: 'member',
          entry: null,
          details: null,
          currentAlias: null,
        }),
        item({ entry: { id: randomUUID(), title, url, state: 'gone' } }),
      ],
      hasMore: true,
    },
    'a member report and a gone entry',
  );
  no(
    s,
    { items: [item({ reason: 'rude' })], hasMore: false },
    'an unknown reason',
  );
  no(
    s,
    { items: [item({ openReports: 0 })], hasMore: false },
    '0 open reports',
  );
  no(
    s,
    { items: [item({ target: 'comment' })], hasMore: false },
    'an unknown target',
  );
  for (const key of ['reporterId', 'reporter_id', 'reportedUserId', 'userId'])
    no(s, { items: [item({ [key]: randomUUID() })], hasMore: false }, key);
});

test('#124 A12 D6: moderationActionSchema takes the four actions and an admin reason of 3 to 500 characters', async () => {
  const s = (await load()).moderationActionSchema;
  for (const action of ['dismiss', 'hide', 'remove', 'suspend'])
    ok(s, { action, reason: 'Spam link' }, action);
  const trimmed = ok(
    s,
    { action: 'hide', reason: '  Spam link  ' },
    'trimmed',
  ) as {
    reason: string;
  };
  assert.equal(trimmed.reason, 'Spam link');
  no(s, { action: 'ban', reason: 'Spam link' }, 'an unknown action');
  no(s, { action: 'hide', reason: 'ab' }, 'a 2-character reason');
  no(s, { action: 'hide', reason: 'x'.repeat(501) }, '501 characters');
  no(s, { action: 'hide', reason: 'Spam\u200blink' }, 'a format character');
  no(s, { action: 'hide' }, 'no reason');
});

test('#124 A12: moderationHoldsResponseSchema, liftSuspensionSchema and restoreEntrySchema', async () => {
  const m = await load();
  ok(
    m.moderationHoldsResponseSchema,
    {
      entries: [{ id: randomUUID(), alias: 'learner_a', title, since: at }],
      members: [{ alias: 'learner_b', since: at }],
    },
    'holds',
  );
  no(
    m.moderationHoldsResponseSchema,
    {
      entries: [],
      members: [{ alias: 'learner_b', since: at, userId: randomUUID() }],
    },
    'a user id on a member',
  );
  ok(
    m.liftSuspensionSchema,
    { alias: 'learner_b', reason: 'Appeal accepted' },
    'lift',
  );
  no(
    m.liftSuspensionSchema,
    { alias: 'learner_b', reason: 'no' },
    'short reason',
  );
  no(m.liftSuspensionSchema, { reason: 'Appeal accepted' }, 'no alias');
  ok(m.restoreEntrySchema, { reason: 'Hidden by mistake' }, 'restore');
  no(m.restoreEntrySchema, {}, 'no reason');
});

test('#124 A12 D9: communityStatusSchema takes an optional suspended: true and nothing else changes', async () => {
  const { communityStatusSchema: s } = await load();
  ok(s, { joined: true, alias: 'learner_a' }, 'without suspended');
  ok(s, { joined: false, suspended: true }, 'suspended');
  no(s, { joined: false, suspended: false }, 'suspended false');
  no(s, { joined: false, suspended: 'yes' }, 'suspended string');
});
