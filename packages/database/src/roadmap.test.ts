import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createTestDatabase } from './testing.js';
import { createRoadmapStore } from './index.js';

test('published summaries only, fail closed on conflicting versions, deny direct roles', async () => {
  const db = await createTestDatabase();
  try {
    const store = createRoadmapStore(db.db);
    assert.deepEqual(await store.get(db.userA, 'test'), {
      version: null,
      stages: [],
    });
    const {
      rows: [track],
    } = await db.client.query<{ id: string }>(
      "insert into tracks (key) values ('test') returning id",
    );
    const { rows: versions } = await db.client.query<{ id: string }>(
      "insert into content_versions (track_id,label) values ($1,'v1'),($1,'v2'),($1,'v3') returning id",
      [track!.id],
    );
    for (let i = 0; i < versions.length; i++)
      await db.client.query(
        'insert into stage_versions (content_version_id,stage_key,position,title_en) values ($1,$2,1,$2)',
        [versions[i]!.id, `stage-${i}`],
      );
    await db.client.query(
      "update content_versions set status='published' where id in ($1,$2)",
      [versions[0]!.id, versions[2]!.id],
    );
    await db.client.query(
      "update content_versions set status='archived' where id=$1",
      [versions[2]!.id],
    );
    assert.deepEqual(await store.get(db.userA, 'test'), {
      version: { label: 'v1' },
      stages: [
        {
          key: 'stage-0',
          position: 1,
          titleAr: null,
          titleEn: 'stage-0',
          quiz: { state: 'unknown' },
          access: { state: 'unknown' },
        },
      ],
    });
    assert.deepEqual(
      await store.get(db.userB, 'test'),
      await store.get(db.userA, 'test'),
    );
    await assert.rejects(
      db.client.transaction(async (tx) => {
        await tx.exec('set local role anon');
        await tx.query('select id, key from tracks');
      }),
      /permission denied/,
    );
    await assert.rejects(
      db.client.transaction(async (tx) => {
        await tx.exec('set local role elzero_api');
        await tx.query('select id, key from tracks');
      }),
      /permission denied/,
    );
    await assert.rejects(
      db.client.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query('select * from content_versions');
      }),
      /permission denied/,
    );
    await assert.rejects(
      db.client.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query("update content_versions set label='changed'");
      }),
      /permission denied/,
    );
    await db.client.query(
      "update content_versions set status='published' where id=$1",
      [versions[1]!.id],
    );
    await assert.rejects(
      store.get(db.userA, 'test'),
      /Conflicting published versions/,
    );
  } finally {
    await db.close();
  }
});

test('roadmap migration adds access without changing existing published rows', async () => {
  const db = await createTestDatabase();
  try {
    await db.client.exec(`drop policy tracks_published_read on public.tracks;
      drop policy versions_published_read on public.content_versions;
      drop policy stages_published_read on public.stage_versions;
      revoke select (id, key) on public.tracks from authenticated;
      revoke select (id, track_id, label, status) on public.content_versions from authenticated;
      revoke select (content_version_id, stage_key, position, title_ar, title_en) on public.stage_versions from authenticated;`);
    const {
      rows: [track],
    } = await db.client.query<{ id: string }>(
      "insert into tracks (key) values ('upgrade') returning id",
    );
    const {
      rows: [version],
    } = await db.client.query<{ id: string }>(
      "insert into content_versions (track_id,label) values ($1,'original') returning id",
      [track!.id],
    );
    await db.client.query(
      "insert into stage_versions (content_version_id,stage_key,position,title_en) values ($1,'stage',1,'Original')",
      [version!.id],
    );
    await db.client.query(
      "update content_versions set status='published' where id=$1",
      [version!.id],
    );
    const before = await db.client.query('select * from stage_versions');
    const migration = await readFile(
      new URL('../migrations/0003_roadmap_read.sql', import.meta.url),
      'utf8',
    );
    await db.client.exec(migration);
    assert.deepEqual(
      (await db.client.query('select * from stage_versions')).rows,
      before.rows,
    );
    assert.equal(
      (await createRoadmapStore(db.db).get(db.userA, 'upgrade')).stages[0]
        ?.titleEn,
      'Original',
    );
  } finally {
    await db.close();
  }
});
