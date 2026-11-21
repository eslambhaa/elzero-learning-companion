import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '@electric-sql/pglite';
import { createTestDatabase } from './testing.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;

before(async () => {
  database = await createTestDatabase();
});
after(async () => {
  await database.close();
});

// Runs fn in its own transaction as role, with claims for sub when given,
// so a failing statement never aborts the next case.
function as<T>(
  role: string,
  sub: string | null,
  fn: (tx: Transaction) => Promise<T>,
) {
  return database.client.transaction(async (tx) => {
    await tx.query(`set local role ${role}`);
    if (sub) {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub, role: 'authenticated' }),
      ]);
    }
    return fn(tx);
  });
}
// Runs as the superuser test client, which bypasses RLS but fires triggers.
function run(sql: string, params: unknown[] = []) {
  return database.client.query<Record<string, unknown>>(sql, params);
}
async function insertId(sql: string, params: unknown[]) {
  const { rows } = await run(`${sql} returning id`, params);
  return rows[0]!.id as string;
}

const immutable = /published content is immutable/;
const invalidTransition = /invalid content version status change/;
const uniqueViolation = /unique constraint/;
const checkViolation = /check constraint/;
const foreignKeyViolation = /foreign key constraint/;
const permissionDenied = /permission denied/;

let counter = 0;
function uniqueKey(prefix: string) {
  counter += 1;
  return `${prefix}-${counter}`;
}

const createTrack = (key = uniqueKey('track')) =>
  insertId('insert into public.tracks (key) values ($1)', [key]);
const createVersion = (trackId: string, label = uniqueKey('v')) =>
  insertId(
    'insert into public.content_versions (track_id, label) values ($1, $2)',
    [trackId, label],
  );
const addStage = (versionId: string, stageKey: string, position: number) =>
  insertId(
    `insert into public.stage_versions
       (content_version_id, stage_key, position, title_ar)
     values ($1, $2, $3, 'مرحلة')`,
    [versionId, stageKey, position],
  );
const addItem = (
  stageId: string,
  versionId: string,
  itemKey: string,
  position: number,
) =>
  insertId(
    `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, $3, 'lesson', $4, 'Lesson')`,
    [stageId, versionId, itemKey, position],
  );
const addLink = (itemId: string, versionId: string, url: string) =>
  insertId(
    `insert into public.source_links
       (content_item_id, content_version_id, url, source_name, retrieved_on)
     values ($1, $2, $3, 'Example source', '2026-11-19')`,
    [itemId, versionId, url],
  );

// A draft version with one stage, one item and one source link.
async function draftVersion(trackId?: string) {
  const track = trackId ?? (await createTrack());
  const version = await createVersion(track);
  const stage = await addStage(version, 'basics', 1);
  const item = await addItem(stage, version, 'intro', 1);
  const link = await addLink(item, version, 'https://example.com/intro');
  return { track, version, stage, item, link };
}
const publish = (versionId: string) =>
  run(`update public.content_versions set status = 'published' where id = $1`, [
    versionId,
  ]);
const archive = (versionId: string) =>
  run(`update public.content_versions set status = 'archived' where id = $1`, [
    versionId,
  ]);
async function versionStatus(versionId: string) {
  const { rows } = await run(
    'select status, published_at, archived_at from public.content_versions where id = $1',
    [versionId],
  );
  return rows[0];
}
// Every row of a version, so a test can assert nothing changed.
async function versionRows(versionId: string) {
  const rows = async (table: string) =>
    (
      await run(
        `select * from public.${table} where ${
          table === 'content_versions' ? 'id' : 'content_version_id'
        } = $1 order by id`,
        [versionId],
      )
    ).rows;
  return {
    version: await rows('content_versions'),
    stages: await rows('stage_versions'),
    items: await rows('content_items'),
    links: await rows('source_links'),
  };
}

const contentTables = [
  'tracks',
  'content_versions',
  'stage_versions',
  'content_items',
  'source_links',
] as const;

test('a duplicate track key fails with a unique violation', async () => {
  const key = uniqueKey('dup');
  await createTrack(key);
  await assert.rejects(createTrack(key), uniqueViolation);
});

test('stage and item keys are unique within a version, even across stages', async () => {
  const { version, stage } = await draftVersion();
  await assert.rejects(addStage(version, 'basics', 2), uniqueViolation);
  const other = await addStage(version, 'advanced', 2);
  await assert.rejects(addItem(other, version, 'intro', 1), uniqueViolation);
  await assert.rejects(addItem(stage, version, 'intro', 2), uniqueViolation);
});

test('the same logical keys repeat across versions with distinct ids', async () => {
  const trackKey = uniqueKey('track');
  const first = await draftVersion(await createTrack(trackKey));
  const second = await draftVersion(first.track);
  assert.notEqual(first.stage, second.stage);
  assert.notEqual(first.item, second.item);
  const { rows } = await run(
    `select i.id, i.content_version_id
     from public.content_items i
     join public.content_versions v on v.id = i.content_version_id
     join public.tracks t on t.id = v.track_id
     where t.key = $1 and i.item_key = $2
     order by v.created_at, v.id`,
    [trackKey, 'intro'],
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(
    new Set(rows.map((row) => row.content_version_id)),
    new Set([first.version, second.version]),
  );
  assert.deepEqual(
    new Set(rows.map((row) => row.id)),
    new Set([first.item, second.item]),
  );
});

test('malformed logical keys are rejected by a check constraint', async () => {
  const version = await createVersion(await createTrack());
  const stage = await addStage(version, 'ok', 1);
  for (const bad of ['Bad Key', '', 'a--b', 'x'.repeat(101), '-a', 'a.']) {
    await assert.rejects(createTrack(bad), checkViolation, `track ${bad}`);
    await assert.rejects(
      addStage(version, bad, 9),
      checkViolation,
      `stage ${bad}`,
    );
    await assert.rejects(
      addItem(stage, version, bad, 9),
      checkViolation,
      `item ${bad}`,
    );
  }
  await createTrack(`a${'b'.repeat(99)}`);
  await createTrack(uniqueKey('lesson.01_part'));
});

test('a track key cannot be changed', async () => {
  const track = await createTrack();
  await assert.rejects(
    run('update public.tracks set key = $1 where id = $2', [
      uniqueKey('renamed'),
      track,
    ]),
    /track key is immutable/,
  );
});

test('draft versions allow inserting, updating and deleting their rows', async () => {
  const { version, stage, item, link } = await draftVersion();
  await run(
    `update public.content_versions
     set label = $1, source_snapshot_on = '2026-11-19',
         source_course_count = 3, source_lesson_count = 431,
         source_assignment_count = 461
     where id = $2`,
    [uniqueKey('renamed'), version],
  );
  await run(
    `update public.stage_versions set title_en = 'Basics' where id = $1`,
    [stage],
  );
  await run(
    `update public.content_items set kind = 'assignment' where id = $1`,
    [item],
  );
  await run(
    `update public.source_links set attribution_note = 'Note' where id = $1`,
    [link],
  );
  const extraItem = await addItem(stage, version, 'extra', 2);
  const extraLink = await addLink(
    extraItem,
    version,
    'https://example.com/extra',
  );
  await run('delete from public.source_links where id = $1', [extraLink]);
  await run('delete from public.content_items where id = $1', [extraItem]);
  const extraStage = await addStage(version, 'extra-stage', 2);
  await run('delete from public.stage_versions where id = $1', [extraStage]);
  const rows = await versionRows(version);
  assert.equal(rows.version[0]!.source_lesson_count, 431);
  assert.equal(rows.stages.length, 1);
  assert.equal(rows.stages[0]!.title_en, 'Basics');
  assert.equal(rows.items[0]!.kind, 'assignment');
  assert.equal(rows.links[0]!.attribution_note, 'Note');
});

test('deleting a draft version cascades to its stages, items and links', async () => {
  const { version } = await draftVersion();
  await run('delete from public.content_versions where id = $1', [version]);
  assert.deepEqual(await versionRows(version), {
    version: [],
    stages: [],
    items: [],
    links: [],
  });
});

test('publishing sets published_at, even when the update leaves it null', async () => {
  const { version } = await draftVersion();
  await publish(version);
  const published = await versionStatus(version);
  assert.equal(published!.status, 'published');
  assert.ok(published!.published_at instanceof Date);
  assert.equal(published!.archived_at, null);

  const other = await draftVersion();
  await run(
    `update public.content_versions
     set status = 'published', published_at = null
     where id = $1`,
    [other.version],
  );
  assert.ok((await versionStatus(other.version))!.published_at instanceof Date);
});

// Every write that must fail on a version that is no longer a draft.
function immutableWrites(ids: Awaited<ReturnType<typeof draftVersion>>) {
  return [
    [
      'update version label',
      `update public.content_versions set label = 'changed' where id = '${ids.version}'`,
    ],
    [
      'update version snapshot',
      `update public.content_versions set source_lesson_count = 1 where id = '${ids.version}'`,
    ],
    [
      'delete version',
      `delete from public.content_versions where id = '${ids.version}'`,
    ],
    [
      'insert stage',
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
       values ('${ids.version}', 'new-stage', 5, 'New')`,
    ],
    [
      'update stage',
      `update public.stage_versions set title_en = 'Changed' where id = '${ids.stage}'`,
    ],
    [
      'delete stage',
      `delete from public.stage_versions where id = '${ids.stage}'`,
    ],
    [
      'insert item',
      `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ('${ids.stage}', '${ids.version}', 'new-item', 'lesson', 5, 'New')`,
    ],
    [
      'update item',
      `update public.content_items set position = 7 where id = '${ids.item}'`,
    ],
    [
      'delete item',
      `delete from public.content_items where id = '${ids.item}'`,
    ],
    [
      'insert link',
      `insert into public.source_links
         (content_item_id, content_version_id, url, source_name, retrieved_on)
       values ('${ids.item}', '${ids.version}', 'https://example.com/new', 'New', '2026-11-19')`,
    ],
    [
      'update link',
      `update public.source_links set source_name = 'Changed' where id = '${ids.link}'`,
    ],
    ['delete link', `delete from public.source_links where id = '${ids.link}'`],
  ] as const;
}

test('a published version and every row under it are immutable', async () => {
  const ids = await draftVersion();
  await publish(ids.version);
  const before = await versionRows(ids.version);
  for (const [name, sql] of immutableWrites(ids)) {
    await assert.rejects(run(sql), immutable, name);
  }

  // Moving a stage or item from a draft into the published version.
  const draft = await draftVersion(ids.track);
  await assert.rejects(
    run(
      `update public.stage_versions set content_version_id = $1, stage_key = 'moved'
       where id = $2`,
      [ids.version, draft.stage],
    ),
    immutable,
  );
  await assert.rejects(
    run(
      `update public.content_items
       set stage_version_id = $1, content_version_id = $2, item_key = 'moved', position = 9
       where id = $3`,
      [ids.stage, ids.version, draft.item],
    ),
    immutable,
  );
  // And moving a published row out into a draft.
  await assert.rejects(
    run(
      `update public.stage_versions set content_version_id = $1, stage_key = 'moved'
       where id = $2`,
      [draft.version, ids.stage],
    ),
    immutable,
  );

  assert.deepEqual(await versionRows(ids.version), before);
});

test('archiving sets archived_at and may change nothing else', async () => {
  const ids = await draftVersion();
  await publish(ids.version);
  const published = await versionStatus(ids.version);
  await assert.rejects(
    run(
      `update public.content_versions set status = 'archived', label = 'renamed'
       where id = $1`,
      [ids.version],
    ),
    immutable,
  );
  await assert.rejects(
    run(
      `update public.content_versions
       set status = 'archived', published_at = now() + interval '1 day'
       where id = $1`,
      [ids.version],
    ),
    immutable,
  );
  await archive(ids.version);
  const archived = await versionStatus(ids.version);
  assert.equal(archived!.status, 'archived');
  assert.ok(archived!.archived_at instanceof Date);
  assert.deepEqual(archived!.published_at, published!.published_at);

  const before = await versionRows(ids.version);
  for (const [name, sql] of immutableWrites(ids)) {
    await assert.rejects(run(sql), immutable, name);
  }
  await assert.rejects(archive(ids.version), immutable);
  assert.deepEqual(await versionRows(ids.version), before);
});

test('invalid status transitions are rejected', async () => {
  const draft = await draftVersion();
  await assert.rejects(archive(draft.version), invalidTransition);

  const published = await draftVersion();
  await publish(published.version);
  await assert.rejects(
    run(
      `update public.content_versions set status = 'draft', published_at = null
       where id = $1`,
      [published.version],
    ),
    immutable,
  );
  await assert.rejects(publish(published.version), immutable);

  const archived = await draftVersion();
  await publish(archived.version);
  await archive(archived.version);
  await assert.rejects(publish(archived.version), immutable);
  await assert.rejects(
    run(
      `update public.content_versions
       set status = 'draft', published_at = null, archived_at = null
       where id = $1`,
      [archived.version],
    ),
    immutable,
  );
  assert.equal((await versionStatus(draft.version))!.status, 'draft');
  assert.equal((await versionStatus(published.version))!.status, 'published');
  assert.equal((await versionStatus(archived.version))!.status, 'archived');
});

test('check constraints reject bad counts, titles, kinds, statuses and URLs', async () => {
  const { track, version, stage, item } = await draftVersion();
  await assert.rejects(
    run(
      'update public.content_versions set source_lesson_count = -1 where id = $1',
      [version],
    ),
    checkViolation,
  );
  await assert.rejects(
    run(
      `insert into public.content_versions (track_id, label, status)
       values ($1, $2, 'retired')`,
      [track, uniqueKey('v')],
    ),
    checkViolation,
  );
  await assert.rejects(
    run(
      `insert into public.content_versions (track_id, label, status)
       values ($1, $2, 'published')`,
      [track, uniqueKey('v')],
    ),
    checkViolation,
  );
  await assert.rejects(
    run(
      `insert into public.stage_versions (content_version_id, stage_key, position)
       values ($1, 'untitled', 3)`,
      [version],
    ),
    checkViolation,
  );
  await assert.rejects(
    run(
      `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position)
       values ($1, $2, 'untitled', 'lesson', 3)`,
      [stage, version],
    ),
    checkViolation,
  );
  await assert.rejects(
    run(
      `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, 'quiz', 'quiz', 3, 'Quiz')`,
      [stage, version],
    ),
    checkViolation,
  );
  for (const url of [
    'http://example.com/a',
    'javascript:alert(1)',
    `https://example.com/${'a'.repeat(2048)}`,
  ]) {
    await assert.rejects(addLink(item, version, url), checkViolation, url);
  }
});

test('a source link must belong to its item version', async () => {
  const first = await draftVersion();
  const second = await draftVersion(first.track);
  await assert.rejects(
    addLink(first.item, second.version, 'https://example.com/mismatch'),
    foreignKeyViolation,
  );
  await assert.rejects(
    addItem(first.stage, second.version, 'mismatch', 9),
    foreignKeyViolation,
  );
});

const missingVersion = /content version .* is missing or not visible/;

test('child inserts and updates fail closed when the version is missing', async () => {
  const { version, stage, item, link } = await draftVersion();
  const missing = randomUUID();
  await assert.rejects(
    run(
      `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
       values ($1, 'orphan', 9, 'Orphan')`,
      [missing],
    ),
    missingVersion,
  );
  for (const [table, id] of [
    ['stage_versions', stage],
    ['content_items', item],
    ['source_links', link],
  ] as const) {
    await assert.rejects(
      run(`update public.${table} set content_version_id = $1 where id = $2`, [
        missing,
        id,
      ]),
      missingVersion,
      table,
    );
  }
  assert.equal((await versionRows(version)).stages.length, 1);
});

test('child inserts and updates fail closed when RLS hides the version', async () => {
  // A test-only writer that can write stages but cannot see any version,
  // as a future role with RLS might.
  await database.client.exec(`
    create role content_hidden_writer nologin;
    grant select, update on public.content_versions to content_hidden_writer;
    grant select, insert, update on public.stage_versions to content_hidden_writer;
    create policy hidden_versions on public.content_versions
      for all to content_hidden_writer using (false);
    create policy writable_stages on public.stage_versions
      for all to content_hidden_writer using (true) with check (true);
  `);
  const draft = await draftVersion();
  const published = await draftVersion(draft.track);
  await publish(published.version);
  const before = await versionRows(published.version);
  for (const versionId of [draft.version, published.version]) {
    await assert.rejects(
      as('content_hidden_writer', null, (tx) =>
        tx.query(
          `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
           values ($1, 'hidden', 9, 'Hidden')`,
          [versionId],
        ),
      ),
      missingVersion,
    );
  }
  await assert.rejects(
    as('content_hidden_writer', null, (tx) =>
      tx.query(
        `update public.stage_versions set title_en = 'Changed' where id = $1`,
        [published.stage],
      ),
    ),
    missingVersion,
  );
  assert.deepEqual(await versionRows(published.version), before);
});

for (const table of contentTables) {
  test(`${table}: anon and authenticated cannot read or write`, async () => {
    for (const [role, sub] of [
      ['anon', null],
      ['authenticated', database.userA],
    ] as const) {
      for (const sql of [
        ...(table === 'stage_versions' && role === 'authenticated'
          ? []
          : [`select * from public.${table}`]),
        `insert into public.${table} default values`,
        `update public.${table} set id = id`,
        `delete from public.${table}`,
      ]) {
        await assert.rejects(
          as(role, sub, (tx) => tx.query(sql)),
          permissionDenied,
          `${role}: ${sql}`,
        );
      }
    }
  });

  test(`${table}: elzero_api cannot read with or without SET ROLE`, async () => {
    await assert.rejects(
      as('elzero_api', database.userA, (tx) =>
        tx.query(`select * from public.${table}`),
      ),
      permissionDenied,
    );
    if (table === 'stage_versions') return; // Published-only authenticated reads are covered in roadmap.test.ts.
    await assert.rejects(
      as('elzero_api', database.userA, async (tx) => {
        await tx.query('set local role authenticated');
        return tx.query(`select * from public.${table}`);
      }),
      permissionDenied,
    );
  });
}

test('row level security is enabled and forced on every content table', async () => {
  const { rows } = await run(
    `select relname, relrowsecurity, relforcerowsecurity
     from pg_class
     where relnamespace = 'public'::regnamespace and relname = any($1)
     order by relname`,
    [contentTables],
  );
  assert.deepEqual(
    rows,
    [...contentTables].sort().map((relname) => ({
      relname,
      relrowsecurity: true,
      relforcerowsecurity: true,
    })),
  );
});
