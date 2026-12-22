import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createContentAdminStore } from './content-admin.js';
import { migrationsFolder } from './migrations.js';
import {
  contentItems,
  contentVersions,
  sourceLinks,
  stageProgress,
  stageVersions,
  tracks,
} from './schema.js';
import { createTestDatabase } from './testing.js';

const source = {
  url: 'https://elzero.org/roadmap',
  sourceName: 'Reference',
  retrievedOn: '2026-11-21',
  attributionNote: null,
};
const course = { courseKey: 'html', position: 1, sourceLabel: 'main' };
const snapshot = {
  label: 'proposed',
  rights: { status: 'unknown', attribution: null, note: null },
  inventory: {
    schemaVersion: 1,
    trackKey: 'front-end',
    roadmap: source,
    snapshot: {
      snapshotOn: '2026-11-21',
      courseCount: 1,
      lessonCount: 1,
      assignmentCount: 0,
    },
    courses: [
      {
        ...course,
        titleEn: 'HTML',
        lessonCount: 1,
        assignmentCount: 0,
        sources: [source],
        assignmentGroups: [],
        items: [
          {
            itemKey: 'html.intro',
            kind: 'lesson',
            position: 1,
            titleAr: null,
            titleEn: 'Introduction',
            sources: [source],
          },
        ],
      },
    ],
  },
  prerequisites: {
    schemaVersion: 1,
    trackKey: 'front-end',
    courses: [course],
    edges: [],
  },
};
let fixture: Awaited<ReturnType<typeof createTestDatabase>>;
let oldVersion: string;

async function withRole(
  role: 'anon' | 'authenticated' | 'elzero_api' | 'service_role',
  run: () => Promise<void>,
) {
  await fixture.client.exec(`set session authorization ${role}`);
  try {
    await run();
  } finally {
    await fixture.client.exec('set session authorization postgres');
  }
}

const oldContent = () =>
  Promise.all([
    fixture.db.select().from(tracks),
    fixture.db.select().from(contentVersions),
    fixture.db.select().from(stageVersions),
    fixture.db.select().from(contentItems),
    fixture.db.select().from(sourceLinks),
    fixture.db.select().from(stageProgress),
  ]);

let beforeUpgrade: Awaited<ReturnType<typeof oldContent>>;
before(async () => {
  const previous = await mkdtemp(join(tmpdir(), 'elzero-admin-upgrade-'));
  try {
    await cp(migrationsFolder, previous, { recursive: true });
    const path = join(previous, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(path, 'utf8'));
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 6,
    );
    await writeFile(path, JSON.stringify(journal));
    fixture = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  const { db, client, userA } = fixture;
  const [track] = await db
    .insert(tracks)
    .values({ key: 'front-end' })
    .returning();
  assert.ok(track);
  const [version] = await db
    .insert(contentVersions)
    .values({
      trackId: track.id,
      label: 'legacy',
      sourceSnapshotOn: '2026-11-20',
    })
    .returning();
  assert.ok(version);
  oldVersion = version.id;
  const [stage] = await db
    .insert(stageVersions)
    .values({
      contentVersionId: version.id,
      stageKey: 'html',
      position: 1,
      titleEn: 'HTML',
    })
    .returning();
  assert.ok(stage);
  const [item] = await db
    .insert(contentItems)
    .values({
      stageVersionId: stage.id,
      contentVersionId: version.id,
      itemKey: 'html.intro',
      kind: 'lesson',
      position: 1,
      titleEn: 'Legacy introduction',
    })
    .returning();
  assert.ok(item);
  await db.insert(sourceLinks).values({
    ...source,
    contentItemId: item.id,
    contentVersionId: version.id,
  });
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [oldVersion],
  );
  await db.insert(stageProgress).values({
    userId: userA,
    contentVersionId: version.id,
    stageVersionId: stage.id,
    source: 'server',
    outcome: 'completed_learning',
  });
  beforeUpgrade = await oldContent();
  await client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  await migrate(db, { migrationsFolder });
});
after(async () => fixture?.close());

test('migration preserves prior registry rows, links, and learner progress and starts without grants', async () => {
  assert.deepEqual(await oldContent(), beforeUpgrade);
  for (const table of ['grants', 'imports', 'audit', 'baseline_revisions']) {
    assert.equal(
      (await fixture.client.query(`select * from content_admin.${table}`)).rows
        .length,
      0,
    );
  }
});

test('direct SQL cannot confer grants, mutate snapshots or fabricate audit rows', async () => {
  const { client, db, userA } = fixture;
  const store = createContentAdminStore(db);
  for (const role of [
    'anon',
    'authenticated',
    'service_role',
    'elzero_api',
  ] as const) {
    await withRole(role, async () => {
      await assert.rejects(
        client.query('select content_admin.set_grant($1, $2, true)', [
          userA,
          'publisher',
        ]),
        /permission denied/,
      );
      await assert.rejects(
        client.query('select * from content_admin.grants'),
        /permission denied/,
      );
      await assert.rejects(
        client.query('update content_admin.imports set label = label'),
        /permission denied/,
      );
      await assert.rejects(
        client.query(
          "insert into content_admin.audit (action, actor_id) values ('publish', $1)",
          [userA],
        ),
        /permission denied/,
      );
      await assert.rejects(
        client.query('truncate content_admin.audit'),
        /permission denied/,
      );
      if (role === 'elzero_api') {
        assert.equal(await store.canImport(userA), false);
        assert.deepEqual(await store.catalog(userA), { outcome: 'denied' });
        assert.deepEqual(await store.importSnapshot(userA, snapshot), {
          outcome: 'denied',
        });
        await assert.rejects(
          client.query(
            "update public.content_versions set status = 'archived'",
          ),
          /permission denied/,
        );
        await client.exec('set role authenticated');
        await assert.rejects(
          store.catalog(userA),
          /permission denied|Failed query/,
        );
      } else {
        await assert.rejects(
          store.canImport(userA),
          /permission denied|Failed query/,
        );
        await assert.rejects(
          store.catalog(userA),
          /permission denied|Failed query/,
        );
      }
    });
  }
  await assert.rejects(
    client.query('update content_admin.audit set actor_id = null'),
    /append-only/,
  );
  await assert.rejects(
    client.query('delete from content_admin.imports'),
    /append-only/,
  );
});

test('a legacy baseline is compared and its replacement preserves rows and learner progress', async () => {
  const { client, db, userA } = fixture;
  await client.query(
    "select content_admin.set_grant($1, 'editor', true), content_admin.set_grant($1, 'publisher', true)",
    [userA],
  );
  const store = createContentAdminStore(db);
  await withRole('elzero_api', async () => {
    const created = (await store.importSnapshot(userA, snapshot)) as {
      outcome: string;
      data: { id: string };
    };
    assert.equal(created.outcome, 'ok');
    const id = created.data.id;
    const detail = (await store.detail(userA, id)) as {
      data: {
        baseline: object;
        baselineRevision: string | null;
        baselineSnapshot: unknown;
        legacyEntities: { key: string; facts: { titleEn: string } }[];
      };
    };
    assert.deepEqual(detail.data.baseline, {
      id: oldVersion,
      label: 'legacy',
      legacy: true,
    });
    assert.equal(detail.data.baselineSnapshot, null);
    assert.equal(
      detail.data.legacyEntities.find((entity) => entity.key === 'html.intro')
        ?.facts.titleEn,
      'Legacy introduction',
    );
    assert.equal(
      (
        (await store.transition(
          userA,
          id,
          oldVersion,
          detail.data.baselineRevision,
          'review',
        )) as { outcome: string }
      ).outcome,
      'ok',
    );
    assert.equal(
      (
        (await store.transition(
          userA,
          id,
          oldVersion,
          detail.data.baselineRevision,
          'publish',
        )) as { outcome: string }
      ).outcome,
      'ok',
    );
  });
  const now = await oldContent();
  assert.deepEqual(now[5], beforeUpgrade[5]);
  assert.deepEqual(
    now[2].filter((row) => row.contentVersionId === oldVersion),
    beforeUpgrade[2],
  );
  assert.deepEqual(
    now[3].filter((row) => row.contentVersionId === oldVersion),
    beforeUpgrade[3],
  );
  assert.deepEqual(
    now[4].filter((row) => row.contentVersionId === oldVersion),
    beforeUpgrade[4],
  );
  assert.equal(now[1].find((row) => row.id === oldVersion)?.status, 'archived');
  await assert.rejects(
    client.query(
      'update public.content_items set title_en = $1 where content_version_id = $2',
      ['tampered', oldVersion],
    ),
    /immutable/,
  );
});

test('a baseline that returns to no publication still requires a fresh review', async () => {
  const { client, db, userA } = fixture;
  const store = createContentAdminStore(db);
  const another = structuredClone(snapshot);
  another.inventory.trackKey = 'round-trip';
  another.prerequisites.trackKey = 'round-trip';
  let draftId: string;
  await withRole('elzero_api', async () => {
    const result = (await store.importSnapshot(userA, another)) as {
      data: { id: string };
    };
    draftId = result.data.id;
    assert.equal(
      (
        (await store.transition(userA, draftId, null, null, 'review')) as {
          outcome: string;
        }
      ).outcome,
      'ok',
    );
  });
  await client.exec(`
    insert into public.content_versions (track_id, label)
      select id, 'operator-version' from public.tracks where key = 'round-trip';
    update public.content_versions set status = 'published' where label = 'operator-version';
    update public.content_versions set status = 'archived' where label = 'operator-version';
  `);
  await withRole('elzero_api', async () => {
    const detail = (await store.detail(userA, draftId)) as {
      data: { baseline: unknown; baselineRevision: string; reviewed: boolean };
    };
    assert.equal(detail.data.baseline, null);
    assert.notEqual(detail.data.baselineRevision, null);
    assert.equal(detail.data.reviewed, false);
    assert.deepEqual(
      await store.transition(userA, draftId, null, null, 'publish'),
      { outcome: 'conflict' },
    );
    assert.deepEqual(
      await store.transition(
        userA,
        draftId,
        null,
        detail.data.baselineRevision,
        'publish',
      ),
      { outcome: 'conflict' },
    );
  });
});

// admin-unpublish A4/A8 (spec .abdy/jobs/admin-unpublish/spec.md): the store
// gains withdraw(actor, target) and discard(actor, target), with the call
// pattern of transition. They are read by name, so a missing method fails
// here alone; content-removal-rls.test.ts covers the functions themselves.
type Removal = (actor: string, target: string) => Promise<unknown>;
type Outcome = {
  outcome: string;
  data?: { action: string; actor: string; baselineId: string | null };
};
function removal(
  store: ReturnType<typeof createContentAdminStore>,
  name: 'withdraw' | 'discard',
) {
  const method = (store as unknown as Record<string, unknown>)[name];
  assert.equal(typeof method, 'function', `store.${name}`);
  return method as Removal;
}

test('admin-unpublish A4/A8: the store withdraws the published version without a replacement and discards a draft', async () => {
  const { client, db, userA } = fixture;
  const store = createContentAdminStore(db);
  const published = (
    await client.query<{ id: string }>(
      `select v.id from public.content_versions v join public.tracks t on t.id = v.track_id
        where t.key = 'front-end' and v.status = 'published'`,
    )
  ).rows[0]?.id;
  assert.ok(published, 'the release published above');
  const progressBefore = (await oldContent())[5];
  let draftId = '';
  await withRole('elzero_api', async () => {
    const withdrawn = (await removal(store, 'withdraw')(
      userA,
      published,
    )) as Outcome;
    assert.equal(withdrawn.outcome, 'ok');
    assert.equal(withdrawn.data?.action, 'withdraw');
    assert.equal(withdrawn.data?.actor, userA);
    assert.equal(withdrawn.data?.baselineId, published);
    assert.deepEqual(await removal(store, 'withdraw')(userA, published), {
      outcome: 'conflict',
    });
    const next = structuredClone(snapshot);
    next.label = 'to-discard';
    const created = (await store.importSnapshot(userA, next)) as {
      outcome: string;
      data: { id: string };
    };
    assert.equal(created.outcome, 'ok');
    draftId = created.data.id;
    const discarded = (await removal(store, 'discard')(
      userA,
      draftId,
    )) as Outcome;
    assert.equal(discarded.outcome, 'ok');
    assert.equal(discarded.data?.action, 'discard');
    assert.equal(discarded.data?.baselineId, null, 'no publication left');
    assert.deepEqual(await store.detail(userA, draftId), {
      outcome: 'missing',
    });
    const catalog = (await store.catalog(userA)) as {
      data: { versions: { id: string; status: string }[] };
    };
    assert.ok(!catalog.data.versions.some((v) => v.id === draftId));
    assert.equal(
      catalog.data.versions.find((v) => v.id === published)?.status,
      'archived',
    );
  });
  const now = await oldContent();
  assert.equal(now[1].find((row) => row.id === published)?.status, 'archived');
  assert.equal(now[1].find((row) => row.id === oldVersion)?.status, 'archived');
  assert.equal(
    now[1].filter((row) => row.status === 'published').length,
    0,
    'no older version is published again',
  );
  assert.deepEqual(now[5], progressBefore, 'learner progress unchanged');
  assert.equal(
    (
      await client.query('select id from content_admin.imports where id = $1', [
        draftId,
      ])
    ).rows.length,
    1,
    'the discarded snapshot stays',
  );
});
