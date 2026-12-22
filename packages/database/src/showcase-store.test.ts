import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #124 Part A (spec .abdy/jobs/124/spec.md A13): createShowcaseStore(db)
// wraps the 0039 functions as the API role, maps raised messages to
// ShowcaseError and ModerationError (field `code`), and maps a missing
// function or table to 'unavailable'. The method names and row shapes below
// are the contract the API tests' fake store uses (tests-a.md). Loaded at run
// time so this file typechecks before the store exists.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Store = {
  showcaseList(userId: string, limit: number, offset: number): Promise<Row[]>;
  showcaseMine(userId: string): Promise<Row[]>;
  showcasePublish(userId: string, submissionId: string): Promise<string>;
  showcaseUnpublish(userId: string, entryId: string): Promise<void>;
  reportShowcaseEntry(
    userId: string,
    entryId: string,
    reason: string,
    details: string | null,
  ): Promise<void>;
  suspended(userId: string): Promise<boolean>;
  moderationQueue(
    userId: string,
    limit: number,
    offset: number,
  ): Promise<Row[]>;
  moderate(
    userId: string,
    reportId: string,
    action: string,
    reason: string,
  ): Promise<string>;
  moderationHolds(userId: string): Promise<Row[]>;
  restoreEntry(userId: string, entryId: string, reason: string): Promise<void>;
  liftSuspension(userId: string, alias: string, reason: string): Promise<void>;
};
type Index = {
  createShowcaseStore(db: Fixture['db']): Store;
  ShowcaseError: new (code: string) => Error & { code: string };
  ModerationError: new (code: string) => Error & { code: string };
};

let fixture: Fixture;
const content = { version: '', stage: '', project: '', task: '' };
const q = (text: string, params: unknown[] = [], d: Fixture = fixture) =>
  d.client.query<Row>(text, params);
const indexPath = './index.js';
async function load(): Promise<Index> {
  const index = (await import(indexPath)) as Record<string, unknown>;
  for (const name of [
    'createShowcaseStore',
    'ShowcaseError',
    'ModerationError',
  ])
    assert.equal(typeof index[name], 'function', `index.ts exports ${name}`);
  return index as unknown as Index;
}

before(async () => {
  fixture = await createTestDatabase();
  const id = async (text: string, params: unknown[]) =>
    String((await q(text, params)).rows[0].id);
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  content.version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
    [track],
  );
  content.stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'projects', 1, 'Projects') returning id`,
    [content.version],
  );
  content.project = await id(
    `insert into public.content_items (stage_version_id, content_version_id, item_key, kind, position, title_en, title_ar)
      values ($1, $2, 'project.portfolio', 'project', 1, 'Portfolio', 'معرض أعمال') returning id`,
    [content.stage, content.version],
  );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [content.version],
  );
});
after(() => fixture?.close());

let count = 0;
async function member() {
  const id = randomUUID();
  const alias = `store_${String(++count).padStart(3, '0')}`;
  await q('insert into auth.users (id) values ($1)', [id]);
  await q('insert into public.community_consent (user_id) values ($1)', [id]);
  await q(
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [id, alias],
  );
  return { id, alias };
}
async function passed(user: string) {
  const submission = String(
    (
      await q(
        `insert into public.assignment_submissions
          (user_id, content_version_id, content_item_id, stage_version_id, status,
           evidence_source, verification_status, github_url)
          values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5) returning id`,
        [
          user,
          content.version,
          content.project,
          content.stage,
          `https://github.com/learner/r${count}`,
        ],
      )
    ).rows[0].id,
  );
  await q(
    `insert into public.manual_reviews
      (user_id, submission_id, reason, state, due_at, finalized_at, rubric_version_id,
       config_version, scores, total, verdict, claimed_at)
      values ($1, $2, 'project_submission', 'finalized', now(), now(),
        (select id from public.review_rubric_versions where version = 1), 1, '{}', 80, 'pass', now())`,
    [user, submission],
  );
  return submission;
}
async function asApi<T>(fn: () => Promise<T>, d: Fixture = fixture) {
  await d.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await d.client.exec('set session authorization postgres');
  }
}
const iso = (value: unknown) => {
  const date = new Date(value as string);
  assert.ok(!Number.isNaN(date.getTime()), `a date: ${String(value)}`);
  return date.toISOString();
};
async function rejectsWith(
  run: () => Promise<unknown>,
  type: new (code: string) => Error,
  code: string,
) {
  await assert.rejects(run, (error: unknown) => {
    assert.ok(error instanceof type, `${code}: ${String(error)}`);
    assert.equal((error as unknown as { code: string }).code, code);
    return true;
  });
}

test('#124 A13: the error classes carry their code', async () => {
  const { ShowcaseError, ModerationError } = await load();
  assert.equal(new ShowcaseError('showcase_hidden').code, 'showcase_hidden');
  assert.equal(new ModerationError('moderation_self').code, 'moderation_self');
});

test('#124 A13: the learner methods return the contract shapes and map raised errors to ShowcaseError', async () => {
  const { createShowcaseStore, ShowcaseError } = await load();
  const store = createShowcaseStore(fixture.db);
  const owner = await member();
  const viewer = await member();
  const submission = await passed(owner.id);
  const entry = await asApi(() => store.showcasePublish(owner.id, submission));
  assert.match(entry, /^[0-9a-f-]{36}$/);
  const list = await asApi(() => store.showcaseList(viewer.id, 20, 0));
  const row = list.find((r) => r.entryId === entry);
  assert.ok(row, 'listed');
  assert.deepEqual(Object.keys(row).sort(), [
    'alias',
    'entryId',
    'mine',
    'publishedAt',
    'titleAr',
    'titleEn',
    'url',
  ]);
  assert.equal(row.alias, owner.alias);
  assert.equal(row.titleEn, 'Portfolio');
  assert.equal(row.titleAr, 'معرض أعمال');
  assert.equal(row.mine, false);
  iso(row.publishedAt);
  const mine = await asApi(() => store.showcaseMine(owner.id));
  assert.deepEqual(Object.keys(mine[0]).sort(), [
    'entryId',
    'entryState',
    'publishedAt',
    'removed',
    'reviewedAt',
    'submissionId',
    'titleAr',
    'titleEn',
  ]);
  assert.equal(mine[0].submissionId, submission);
  assert.equal(mine[0].entryId, entry);
  assert.equal(mine[0].entryState, 'visible');
  iso(mine[0].reviewedAt);
  assert.equal(await asApi(() => store.suspended(owner.id)), false);
  await asApi(() => store.reportShowcaseEntry(viewer.id, entry, 'spam', null));
  await rejectsWith(
    () =>
      asApi(() =>
        store.reportShowcaseEntry(viewer.id, randomUUID(), 'spam', null),
      ),
    ShowcaseError,
    'showcase_entry_not_found',
  );
  await rejectsWith(
    () => asApi(() => store.showcasePublish(viewer.id, submission)),
    ShowcaseError,
    'showcase_not_eligible',
  );
  const outsider = randomUUID();
  await q('insert into auth.users (id) values ($1)', [outsider]);
  await rejectsWith(
    () => asApi(() => store.showcaseList(outsider, 20, 0)),
    ShowcaseError,
    'community_not_joined',
  );
  await asApi(() => store.showcaseUnpublish(owner.id, entry));
  assert.equal(
    (await asApi(() => store.showcaseList(viewer.id, 20, 0))).some(
      (r) => r.entryId === entry,
    ),
    false,
  ); // A hold left by a hide maps to showcase_on_hold.
  await q(
    'insert into community_private.showcase_holds (user_id, content_item_id, entry_id) select $1, content_item_id, $2 from public.assignment_submissions where id = $3',
    [owner.id, entry, submission],
  );
  await rejectsWith(
    () => asApi(() => store.showcasePublish(owner.id, submission)),
    ShowcaseError,
    'showcase_on_hold',
  );
});

test('#124 A13: the moderator methods return the contract shapes and map raised errors to ModerationError', async () => {
  const { createShowcaseStore, ModerationError } = await load();
  const store = createShowcaseStore(fixture.db);
  const mod = await member();
  await q(
    "insert into admin_private.role_grants (user_id, role) values ($1, 'moderator')",
    [mod.id],
  );
  const owner = await member();
  const reporter = await member();
  const submission = await passed(owner.id);
  const real = await asApi(() => store.showcasePublish(owner.id, submission));
  await asApi(() =>
    store.reportShowcaseEntry(reporter.id, real, 'other', 'Looks copied'),
  );
  const queue = await asApi(() => store.moderationQueue(mod.id, 20, 0));
  const item = queue.find((r) => r.entryId === real);
  assert.ok(item, 'queued');
  assert.deepEqual(Object.keys(item).sort(), [
    'createdAt',
    'currentAlias',
    'entryId',
    'entryState',
    'entryTitleAr',
    'entryTitleEn',
    'entryUrl',
    'memberSuspended',
    'openReports',
    'reportDetails',
    'reportId',
    'reportReason',
    'reportedAlias',
    'targetKind',
  ]);
  assert.equal(item.reportReason, 'other');
  assert.equal(item.openReports, 1);
  iso(item.createdAt);
  await rejectsWith(
    () => asApi(() => store.moderationQueue(reporter.id, 20, 0)),
    ModerationError,
    'moderation_forbidden',
  );
  assert.equal(
    await asApi(() =>
      store.moderate(mod.id, String(item.reportId), 'hide', 'Copied work'),
    ),
    'actioned',
  );
  await rejectsWith(
    () =>
      asApi(() =>
        store.moderate(mod.id, String(item.reportId), 'hide', 'Copied work'),
      ),
    ModerationError,
    'moderation_resolved',
  );
  const held = await asApi(() => store.moderationHolds(mod.id));
  const hidden = held.find((r) => r.entryId === real);
  assert.ok(hidden);
  assert.deepEqual(Object.keys(hidden).sort(), [
    'alias',
    'entryId',
    'kind',
    'since',
    'titleAr',
    'titleEn',
  ]);
  assert.equal(hidden.kind, 'entry');
  iso(hidden.since);
  await asApi(() => store.restoreEntry(mod.id, real, 'Hidden by mistake'));
  await rejectsWith(
    () =>
      asApi(() => store.liftSuspension(mod.id, owner.alias, 'Not suspended')),
    ModerationError,
    'moderation_not_found',
  );
});

test('#124 A13: before 0039 the store answers unavailable, for a learner and a moderator call', async () => {
  const { createShowcaseStore, ShowcaseError, ModerationError } = await load();
  const dir = await mkdtemp(join(tmpdir(), 'elzero-showcase-store-'));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8')) as {
    entries: { tag: string }[];
  };
  parsed.entries = parsed.entries.filter((e) => Number(e.tag.slice(0, 4)) < 39);
  await writeFile(path, JSON.stringify(parsed));
  const old = await createTestDatabase(dir);
  await rm(dir, { force: true, recursive: true });
  try {
    const store = createShowcaseStore(old.db);
    await rejectsWith(
      () => asApi(() => store.showcaseList(old.userA, 20, 0), old),
      ShowcaseError,
      'unavailable',
    );
    await rejectsWith(
      () => asApi(() => store.suspended(old.userA), old),
      ShowcaseError,
      'unavailable',
    );
    await rejectsWith(
      () => asApi(() => store.moderationQueue(old.userA, 20, 0), old),
      ModerationError,
      'unavailable',
    );
  } finally {
    await old.close();
  }
});
