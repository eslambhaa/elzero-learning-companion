import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createTestDatabase } from './testing.js';
import { createReleaseHistoryStore } from './release-history.js';

test('release projections are bounded, allowlisted and restricted to the API role', async () => {
  const d = await createTestDatabase();
  try {
    const track = randomUUID();
    const other = randomUUID();
    const current = randomUUID();
    const prior = randomUUID();
    const draft = randomUUID();
    await d.client.query(
      "insert into public.tracks (id, key) values ($1, 'front-end'), ($2, 'other')",
      [track, other],
    );
    const date = '2024-01-01T00:00:00Z';
    for (let i = 0; i < 12; i++) {
      await d.client.query(
        "insert into public.content_versions (id, track_id, label, status, published_at, archived_at) values ($1,$2,$3,'archived',$4,$4)",
        [i === 0 ? prior : randomUUID(), track, `old-${i}`, date],
      );
    }
    await d.client.query(
      "insert into public.content_versions (id, track_id, label, status, published_at) values ($1,$2,'current','published',$3), ($4,$5,'other','published',$3)",
      [current, track, date, randomUUID(), other],
    );
    await d.client.query(
      "insert into public.content_versions (id, track_id, label) values ($1,$2,'private-sentinel')",
      [draft, track],
    );
    const oldStage = randomUUID();
    const newStage = randomUUID();
    const addedStage = randomUUID();
    // Synthetic rows are inserted as drafts before publication in production. Seed
    // under the owner with the immutable-row guard disabled for this fixture only.
    await d.client.exec(
      'alter table public.stage_versions disable trigger stage_versions_guard',
    );
    await d.client.query(
      "insert into public.stage_versions (id, content_version_id, stage_key, position, title_en) values ($1,$2,'same',1,'Old'), ($3,$4,'same',2,'New')",
      [oldStage, prior, newStage, current],
    );
    await d.client.query(
      "insert into public.stage_versions (id,content_version_id,stage_key,position,title_en) values ($1,$2,'added',3,'Added')",
      [addedStage, current],
    );
    await d.client.exec(
      'alter table public.stage_versions enable trigger stage_versions_guard',
    );
    await d.client.exec(
      'alter table public.content_items disable trigger content_items_guard',
    );
    await d.client.query(
      "insert into public.content_items (content_version_id,stage_version_id,item_key,kind,position,title_en) values ($1,$2,'moved','lesson',1,'private-item-sentinel'),($1,$2,'removed','lesson',2,'private-item-sentinel'),($3,$4,'moved','project',2,'private-item-sentinel'),($3,$4,'added','lesson',1,'private-item-sentinel')",
      [prior, oldStage, current, addedStage],
    );
    await d.client.exec(
      'alter table public.content_items enable trigger content_items_guard',
    );
    await d.client.query(
      "insert into public.stage_progress (user_id,content_version_id,stage_version_id,source,outcome) values ($1,$3,$4,'server','completed_learning'),($2,$3,$4,'server','incomplete')",
      [d.userA, d.userB, current, newStage],
    );
    const before = await d.client.query(
      'select * from public.stage_progress order by user_id',
    );
    const versionsBefore = await d.client.query(
      'select * from public.content_versions order by id',
    );
    await d.client.exec('set role elzero_api');
    const first = await d.client.query<{
      result: {
        current: { id: string };
        prior: { id: string }[];
        nextCursor: string;
      };
    }>('select release_history.list_releases(null) as result');
    const next = await d.client.query<{
      result: { prior: { id: string }[]; nextCursor: string | null };
    }>('select release_history.list_releases($1) as result', [
      first.rows[0]!.result.nextCursor,
    ]);
    assert.equal(first.rows[0]!.result.current.id, current);
    assert.match(JSON.stringify(first.rows), /2024-01-01/);
    assert.equal(first.rows[0]!.result.prior.length, 10);
    assert.equal(
      first.rows[0]!.result.nextCursor,
      first.rows[0]!.result.prior[9]!.id,
    );
    assert.equal(next.rows[0]!.result.prior.length, 2);
    assert.equal(next.rows[0]!.result.nextCursor, null);
    const ids = [
      ...first.rows[0]!.result.prior,
      ...next.rows[0]!.result.prior,
    ].map((x) => x.id);
    assert.deepEqual(ids, [...ids].sort().reverse());
    const comparison = await d.client.query<{ result: unknown }>(
      'select release_history.compare_releases($1, $2) as result',
      [prior, current],
    );
    assert.match(JSON.stringify(comparison.rows), /"key":"same"/);
    const result = await createReleaseHistoryStore(d.db).compare(
      prior.toUpperCase(),
      current.toUpperCase(),
    );
    assert.match(JSON.stringify(result), /"changed"/);
    assert.match(JSON.stringify(result), /"Old"/);
    assert.match(JSON.stringify(result), /"New"/);
    assert.match(
      JSON.stringify(result),
      /"items":\{"added":1,"removed":1,"moved":1,"reordered":1,"kindChanged":1\}/,
    );
    assert.doesNotMatch(
      JSON.stringify(result),
      /private-item-sentinel|"key":"moved"/,
    );
    assert.doesNotMatch(
      JSON.stringify([first.rows, next.rows, comparison.rows]),
      /private-sentinel/,
    );
    const missing = await d.client.query<{ result: { state: string } }>(
      'select release_history.compare_releases($1, $2) as result',
      [draft, current],
    );
    assert.equal(missing.rows[0]!.result.state, 'missing');
    const stale = await d.client.query<{ result: { state: string } }>(
      'select release_history.compare_releases($1, $2) as result',
      [prior, randomUUID()],
    );
    assert.equal(stale.rows[0]!.result.state, 'stale');
    await d.client.exec('reset role');
    assert.deepEqual(
      (
        await d.client.query(
          'select * from public.stage_progress order by user_id',
        )
      ).rows,
      before.rows,
    );
    assert.deepEqual(
      (
        await d.client.query(
          'select * from public.content_versions order by id',
        )
      ).rows,
      versionsBefore.rows,
    );
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await d.client.exec(`set role ${role}`);
      await assert.rejects(
        d.client.query('select release_history.list_releases(null)'),
      );
      await assert.rejects(
        d.client.query('select release_history.compare_releases($1,$2)', [
          prior,
          current,
        ]),
      );
      await assert.rejects(
        d.client.query('select item_key from public.content_items'),
      );
      await d.client.exec('reset role');
    }
    const privileges = await d.client.query<{ allowed: boolean }>(
      "select has_function_privilege('public', 'release_history.list_releases(uuid)', 'execute') as allowed",
    );
    assert.equal(privileges.rows[0]!.allowed, false);
    await d.client.query(
      "update public.content_versions set status='archived' where id=$1",
      [current],
    );
    await d.client.exec('set role elzero_api');
    const noCurrent = await d.client.query<{
      result: { current: null; prior: unknown[] };
    }>('select release_history.list_releases(null) as result');
    assert.equal(noCurrent.rows[0]!.result.current, null);
    assert.equal(noCurrent.rows[0]!.result.prior.length, 10);
    const noLongerCurrent = await d.client.query<{ result: { state: string } }>(
      'select release_history.compare_releases($1,$2) as result',
      [prior, current],
    );
    assert.equal(noLongerCurrent.rows[0]!.result.state, 'stale');
    await d.client.exec('reset role');
    await d.client.query(
      "insert into public.content_versions (id,track_id,label,status,published_at) values ($1,$3,'one','published',now()),($2,$3,'two','published',now())",
      [randomUUID(), randomUUID(), track],
    );
    await d.client.exec('set role elzero_api');
    await assert.rejects(
      d.client.query('select release_history.list_releases(null)'),
    );
    await assert.rejects(
      d.client.query('select release_history.compare_releases($1,$2)', [
        prior,
        current,
      ]),
    );
    await d.client.exec('reset role');
  } finally {
    await d.close();
  }
});

test('upgrade from 0007 preserves populated registry and learner progress', async () => {
  const { cp, mkdtemp, readFile, writeFile, rm } =
    await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  const { migrationsFolder } = await import('./migrations.js');
  const folder = await mkdtemp(join(tmpdir(), 'release-upgrade-'));
  let d: Awaited<ReturnType<typeof createTestDatabase>> | undefined;
  try {
    await cp(migrationsFolder, folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    journal.entries = journal.entries.filter(
      (entry: { idx: number }) => entry.idx <= 7,
    );
    await writeFile(journalPath, JSON.stringify(journal));
    d = await createTestDatabase(folder);
    const track = randomUUID(),
      version = randomUUID(),
      stage = randomUUID();
    await d.client.query(
      "insert into public.tracks (id,key) values ($1,'front-end')",
      [track],
    );
    await d.client.query(
      "insert into public.content_versions (id,track_id,label) values ($1,$2,'original')",
      [version, track],
    );
    await d.client.query(
      "insert into public.stage_versions (id,content_version_id,stage_key,position,title_en) values ($1,$2,'html',1,'HTML')",
      [stage, version],
    );
    await d.client.query(
      "update public.content_versions set status='published' where id=$1",
      [version],
    );
    await d.client.query(
      "insert into public.stage_progress (user_id,content_version_id,stage_version_id,source,outcome) values ($1,$3,$4,'server','incomplete'),($2,$3,$4,'server','completed_learning')",
      [d.userA, d.userB, version, stage],
    );
    const before = await Promise.all(
      ['tracks', 'content_versions', 'stage_versions', 'stage_progress'].map(
        (table) => d!.client.query(`select * from public.${table} order by 1`),
      ),
    );
    await migrate(d.db, { migrationsFolder });
    await d.client.exec('set role elzero_api');
    for (const user of [d.userA, d.userB]) {
      await d.client.query(
        "select set_config('request.jwt.claims', $1, false)",
        [JSON.stringify({ sub: user, role: 'authenticated' })],
      );
      const response: {
        rows: { result: { current: { id: string }; prior: unknown[] } }[];
      } = await d.client.query<{
        result: { current: { id: string }; prior: unknown[] };
      }>('select release_history.list_releases(null) as result');
      assert.equal(response.rows[0]!.result.current.id, version);
      assert.deepEqual(response.rows[0]!.result.prior, []);
    }
    await d.client.exec('reset role');
    const after = await Promise.all(
      ['tracks', 'content_versions', 'stage_versions', 'stage_progress'].map(
        (table) => d!.client.query(`select * from public.${table} order by 1`),
      ),
    );
    assert.deepEqual(
      after.map((r) => r.rows),
      before.map((r) => r.rows),
    );
  } finally {
    await d?.close();
    await rm(folder, { recursive: true });
  }
});

// admin-unpublish A12 (spec .abdy/jobs/admin-unpublish/spec.md, D2): a version
// withdrawn without a replacement (content_admin.withdraw, migration 0035,
// placeholder number) leaves the learner release history. A version archived
// because a replacement was published stays listed and comparable.
test('admin-unpublish A12: a withdrawn version leaves the release history; a version archived by a later publish stays', async () => {
  const d = await createTestDatabase();
  try {
    const actor = d.userA;
    await d.client.query(
      "select content_admin.set_grant($1, 'editor', true), content_admin.set_grant($1, 'publisher', true)",
      [actor],
    );
    const call = async <T>(text: string, params: unknown[] = []) => {
      await d.client.exec('set role elzero_api');
      try {
        const { rows } = await d.client.query<{ result: T }>(
          `select ${text} as result`,
          params,
        );
        return rows[0]!.result;
      } finally {
        await d.client.exec('reset role');
      }
    };
    const source = {
      url: 'https://elzero.org/roadmap',
      sourceName: 'Reference',
      retrievedOn: '2026-12-01',
      attributionNote: null,
    };
    const snapshot = (label: string) => ({
      label,
      rights: { status: 'unknown', attribution: null, note: null },
      inventory: {
        schemaVersion: 1,
        trackKey: 'front-end',
        roadmap: source,
        snapshot: {
          snapshotOn: '2026-12-01',
          courseCount: 1,
          lessonCount: 1,
          assignmentCount: 0,
        },
        courses: [
          {
            courseKey: 'html',
            position: 1,
            sourceLabel: 'main',
            titleEn: `HTML ${label}`,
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
        courses: [{ courseKey: 'html', position: 1, sourceLabel: 'main' }],
        edges: [],
      },
    });
    type Outcome = { outcome: string; data?: Record<string, unknown> };
    const publish = async (label: string) => {
      const created = await call<Outcome>(
        'content_admin.import_snapshot($1, $2)',
        [actor, JSON.stringify(snapshot(label))],
      );
      const id = String(created.data?.id);
      const detail = await call<Outcome>('content_admin.detail($1, $2)', [
        actor,
        id,
      ]);
      const baseline =
        (detail.data?.baseline as { id: string } | null)?.id ?? null;
      const revision = detail.data?.baselineRevision ?? null;
      for (const decision of ['review', 'publish'])
        assert.equal(
          (
            await call<Outcome>(
              'content_admin.transition($1, $2, $3, $4, $5)',
              [actor, id, baseline, revision, decision],
            )
          ).outcome,
          'ok',
          `${decision} ${label}`,
        );
      return id;
    };
    type List = {
      current: { id: string } | null;
      prior: { id: string }[];
      nextCursor: string | null;
    };
    const list = (before: string | null) =>
      call<List>('release_history.list_releases($1)', [before]);
    const compare = (prior: string, current: string | null) =>
      call<{ state: string }>('release_history.compare_releases($1, $2)', [
        prior,
        current,
      ]);

    const alpha = await publish('alpha');
    const beta = await publish('beta');
    const gamma = await publish('gamma');
    // Before the withdraw, beta is comparable with gamma (not vacuous).
    assert.equal((await compare(beta, gamma)).state, 'ok');
    assert.deepEqual(
      (await list(null)).prior.map((r) => r.id),
      [beta, alpha],
    );

    const withdrawn = await call<Outcome>('content_admin.withdraw($1, $2)', [
      actor,
      gamma,
    ]);
    assert.equal(withdrawn.outcome, 'ok', JSON.stringify(withdrawn));
    const none = await list(null);
    assert.equal(none.current, null, 'no current release');
    assert.deepEqual(
      none.prior.map((r) => r.id),
      [beta, alpha],
      'the withdrawn version is not listed',
    );
    assert.doesNotMatch(JSON.stringify(none), /gamma/);
    await assert.rejects(list(gamma), /invalid cursor/);
    assert.deepEqual(await compare(gamma, null), { state: 'missing' });

    // A new publication: beta and alpha stay comparable, gamma stays hidden.
    const delta = await publish('delta');
    const after = await list(null);
    assert.equal(after.current?.id, delta);
    assert.deepEqual(
      after.prior.map((r) => r.id),
      [beta, alpha],
      'archived by a replacement: still listed',
    );
    assert.deepEqual(
      (await list(beta)).prior.map((r) => r.id),
      [alpha],
      'a cursor on a replaced version still pages',
    );
    assert.equal((await compare(beta, delta)).state, 'ok');
    assert.equal((await compare(alpha, delta)).state, 'ok');
    assert.deepEqual(await compare(gamma, delta), { state: 'missing' });
    await assert.rejects(list(gamma), /invalid cursor/);
    const store = createReleaseHistoryStore(d.db);
    await d.client.exec('set role elzero_api');
    try {
      assert.deepEqual(await store.compare(gamma, delta), {
        state: 'missing',
      });
    } finally {
      await d.client.exec('reset role');
    }
  } finally {
    await d.close();
  }
});
