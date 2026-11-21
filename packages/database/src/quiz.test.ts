import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from './testing.js';
import { createRoadmapStore } from './index.js';

test('versioned quiz facts are published-only, immutable and attributable', async () => {
  const db = await createTestDatabase();
  try {
    const {
      rows: [track],
    } = await db.client.query<{ id: string }>(
      "insert into tracks(key) values ('quiz-test') returning id",
    );
    const { rows: versions } = await db.client.query<{ id: string }>(
      "insert into content_versions(track_id,label) values ($1,'one'),($1,'two') returning id",
      [track!.id],
    );
    const { rows: stages } = await db.client.query<{ id: string }>(
      "insert into stage_versions(content_version_id,stage_key,position,title_en) values ($1,'a',1,'A'),($1,'b',2,'B'),($1,'c',3,'C'),($2,'d',1,'D') returning id",
      [versions[0]!.id, versions[1]!.id],
    );
    const insert =
      'insert into official_quiz_availability(stage_version_id,content_version_id,state,quiz_url,source_url,source_name,retrieved_on) values ($1,$2,$3,$4,$5,$6,$7)';
    const args = (
      stage: string,
      version: string,
      state: string,
      url: string | null,
    ) => [
      stage,
      version,
      state,
      url,
      'https://example.org/source',
      'Example',
      '2026-01-02',
    ];
    await db.client.query(
      insert,
      args(stages[1]!.id, versions[0]!.id, 'absent', null),
    );
    await db.client.query(
      insert,
      args(
        stages[2]!.id,
        versions[0]!.id,
        'available',
        'https://example.org/quiz',
      ),
    );
    await db.client.query(
      insert,
      args(stages[3]!.id, versions[1]!.id, 'absent', null),
    );
    await assert.rejects(
      db.client.query(
        insert,
        args(stages[0]!.id, versions[1]!.id, 'absent', null),
      ),
    );
    await assert.rejects(
      db.client.query(
        insert,
        args(stages[0]!.id, versions[0]!.id, 'available', null),
      ),
    );
    await assert.rejects(
      db.client.query(
        insert,
        args(stages[0]!.id, versions[0]!.id, 'absent', 'https://example.org'),
      ),
    );
    await assert.rejects(
      db.client.query(
        insert,
        args(stages[1]!.id, versions[0]!.id, 'absent', null),
      ),
    );
    await assert.rejects(
      db.client.query(
        insert,
        args(stages[0]!.id, versions[0]!.id, 'available', 'http://example.org'),
      ),
    );
    await db.client.query(
      "update official_quiz_availability set source_name='Updated' where stage_version_id=$1",
      [stages[1]!.id],
    );
    await db.client.query(
      "update content_versions set status='published' where id=$1",
      [versions[0]!.id],
    );
    const result = await createRoadmapStore(db.db).get(db.userA, 'quiz-test');
    assert.deepEqual(
      result.stages.map((s) => s.quiz.state),
      ['unknown', 'absent', 'available'],
    );
    assert.deepEqual(
      await createRoadmapStore(db.db).get(db.userB, 'quiz-test'),
      result,
    );
    for (const statement of [
      "update official_quiz_availability set source_name='changed'",
      'delete from official_quiz_availability',
    ])
      await assert.rejects(db.client.query(statement), /immutable/);
    await assert.rejects(
      db.client.query(
        insert,
        args(stages[0]!.id, versions[0]!.id, 'absent', null),
      ),
      /immutable/,
    );
    await assert.rejects(
      db.client.query(
        'update official_quiz_availability set content_version_id=$1,stage_version_id=$2 where stage_version_id=$3',
        [versions[1]!.id, stages[3]!.id, stages[1]!.id],
      ),
      /immutable/,
    );
    await db.client.query(
      "update content_versions set status='archived' where id=$1",
      [versions[0]!.id],
    );
    await assert.rejects(
      db.client.query(
        'delete from official_quiz_availability where content_version_id=$1',
        [versions[0]!.id],
      ),
      /immutable/,
    );
    await db.client.query(
      "update content_versions set status='published' where id=$1",
      [versions[1]!.id],
    );
    await db.client.transaction(async (tx) => {
      await tx.exec('set local role authenticated');
      const rows = await tx.query('select * from official_quiz_availability');
      assert.equal(rows.rows.length, 1);
    });
    await assert.rejects(
      db.client.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query("update official_quiz_availability set state='absent'");
      }),
      /permission denied/,
    );
    for (const role of ['anon', 'elzero_api'])
      await assert.rejects(
        db.client.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query('select * from official_quiz_availability');
        }),
        /permission denied/,
      );
  } finally {
    await db.close();
  }
});

test('quiz migration preserves existing published data without inventing facts', async () => {
  const db = await createTestDatabase();
  try {
    await db.client.exec(
      'drop table official_quiz_availability; revoke select (id) on stage_versions from authenticated',
    );
    const {
      rows: [track],
    } = await db.client.query<{ id: string }>(
      "insert into tracks(key) values ('old') returning id",
    );
    const {
      rows: [version],
    } = await db.client.query<{ id: string }>(
      "insert into content_versions(track_id,label) values ($1,'old') returning id",
      [track!.id],
    );
    await db.client.query(
      "insert into stage_versions(content_version_id,stage_key,position,title_en) values ($1,'old-stage',1,'Old')",
      [version!.id],
    );
    await db.client.query(
      "update content_versions set status='published' where id=$1",
      [version!.id],
    );
    const before = (await db.client.query('select * from stage_versions')).rows;
    const { readFile } = await import('node:fs/promises');
    await db.client.exec(
      await readFile(
        new URL('../migrations/0004_official_quiz.sql', import.meta.url),
        'utf8',
      ),
    );
    assert.deepEqual(
      (await db.client.query('select * from stage_versions')).rows,
      before,
    );
    assert.equal(
      (await createRoadmapStore(db.db).get(db.userA, 'old')).stages[0]!.quiz
        .state,
      'unknown',
    );
  } finally {
    await db.close();
  }
});
