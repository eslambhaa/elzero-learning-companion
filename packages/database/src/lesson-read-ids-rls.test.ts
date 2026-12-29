import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #81b AC1-AC2: migration 0034_lesson_read_ids replaces only
// lesson_read.get_lesson(text) so it also returns the content item id of the
// lesson and of each outline entry. The database is migrated to 0033 and
// seeded, the catalog and every answer of the function are recorded, hostile
// default privileges are set (as in code-drafts-rls.test.ts) and 0034 is
// applied alone, so the function keeps exactly the owner and grants it had.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number };
type Read = {
  versionId: string;
  stageId: string;
  lesson: Record<string, unknown>;
  course: Record<string, unknown>;
  outline: Record<string, unknown>[];
} | null;

let database: Db;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

const tag = '0034_lesson_read_ids';
const fn = 'lesson_read.get_lesson(text)';
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () => readFileSync(migrationPath, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');

// A copy of the migrations with the journal cut to tags numbered <= last.
async function upTo(last: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-lesson-read-ids-${last}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  parsed.entries = parsed.entries.filter(
    (entry: Entry) => Number(entry.tag.slice(0, 4)) <= last,
  );
  await writeFile(path, JSON.stringify(parsed));
  return dir;
}

// Every relation, column ACL, policy, schema ACL, function (with its owner,
// ACL and definition) and index, as text (the code-drafts-rls.test.ts method).
async function catalog() {
  const rows = await q(
    `select 'rel ' || c.oid::regclass::text || ' ' || c.relkind::text || ' '
        || coalesce(c.relacl::text, '-') || ' ' || c.relrowsecurity
        || c.relforcerowsecurity entry
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind <> 'i'
        and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'col ' || a.attrelid::regclass::text || '.' || a.attname || ' '
        || coalesce(a.attacl::text, '-')
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       join pg_namespace n on n.oid = c.relnamespace
      where a.attnum > 0 and not a.attisdropped and c.relkind <> 'i'
        and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'policy ' || polrelid::regclass::text || ' ' || polname || ' '
        || polcmd::text || ' ' || polpermissive || ' ' || polroles::text || ' '
        || coalesce(pg_get_expr(polqual, polrelid), '') || ' '
        || coalesce(pg_get_expr(polwithcheck, polrelid), '')
       from pg_policy
     union all
     select 'schema ' || nspname || ' ' || coalesce(nspacl::text, '-')
       from pg_namespace
      where nspname not in ('pg_catalog', 'information_schema')
        and nspname not like 'pg\\_%'
     union all
     select 'fn ' || p.oid::regprocedure::text || ' '
        || pg_get_userbyid(p.proowner) || ' '
        || coalesce(p.proacl::text, '-') || ' ' || md5(pg_get_functiondef(p.oid))
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%' and p.prokind in ('f', 'p')
     union all
     select 'index ' || i.indexrelid::regclass::text || ' '
        || pg_get_indexdef(i.indexrelid)
       from pg_index i join pg_class c on c.oid = i.indrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'trigger ' || t.tgrelid::regclass::text || ' ' || t.tgname || ' '
        || t.tgtype || ' ' || t.tgfoid::regprocedure::text
       from pg_trigger t where not t.tgisinternal
     order by 1`,
  );
  return rows.rows.map((r) => String(r.entry));
}

type Fn = {
  owner: string;
  acl: string | null;
  definer: boolean;
  volatile: string;
  config: string[] | null;
  result: string;
  args: string;
  src: string;
};
async function functionInfo(): Promise<Fn> {
  const { rows } = await q(
    `select pg_get_userbyid(p.proowner) owner, p.proacl::text acl,
        p.prosecdef definer, p.provolatile::text volatile, p.proconfig config,
        format_type(p.prorettype, null) result,
        pg_get_function_identity_arguments(p.oid) args, p.prosrc src
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [fn],
  );
  assert.equal(rows.length, 1, 'one lesson_read.get_lesson(text)');
  return rows[0] as unknown as Fn;
}

async function call(key: string): Promise<Read> {
  return database.client.transaction(async (tx) => {
    await tx.exec('set local role elzero_api');
    const { rows } = await tx.query<{ result: Read }>(
      'select lesson_read.get_lesson($1) as result',
      [key],
    );
    return rows[0].result;
  });
}

// Removes the ids 0034 adds, so an answer can be compared with 0033's.
const dropId = (value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== 'id'));
const withoutIds = (read: Read): Read =>
  read && {
    ...read,
    lesson: dropId(read.lesson),
    outline: read.outline.map(dropId),
  };

const keys = [
  'base.lesson-one',
  'base.lesson-two',
  'base.lesson-three',
  'side.lesson-solo',
  'base.task',
  'draft.only',
  'archived.only',
  'nope',
];
let items: Record<string, string>;
let currentVersion: string;
let draftVersion: string;
let catalogBefore: string[];
let functionBefore: Fn;
const answersBefore = new Map<string, Read>();

async function insertId(text: string, params: unknown[]) {
  const { rows } = await q(`${text} returning id`, params);
  return String(rows[0].id);
}

// One version: "base" has lessons between an assignment and out of insert
// order, "side" has one lesson. Returns the item ids by key.
async function seedVersion(
  track: string,
  label: string,
  extra: [stage: string, key: string][] = [],
) {
  const version = await insertId(
    'insert into public.content_versions (track_id, label) values ($1, $2)',
    [track, label],
  );
  const stages: Record<string, string> = {};
  for (const [index, stage] of ['base', 'side', 'draft', 'archived'].entries())
    stages[stage] = await insertId(
      `insert into public.stage_versions
         (content_version_id, stage_key, position, title_en, title_ar)
       values ($1, $2, $3, $2, $4)`,
      [version, stage, index + 1, stage === 'base' ? 'الأساس' : null],
    );
  const layout: [stage: string, key: string, kind: string, position: number][] =
    [
      ['base', 'base.lesson-three', 'lesson', 5],
      ['base', 'base.task', 'assignment', 2],
      ['base', 'base.lesson-one', 'lesson', 3],
      ['base', 'base.lesson-two', 'lesson', 1],
      ['side', 'side.lesson-solo', 'lesson', 6],
      ...extra.map(
        ([stage, key], index) =>
          [stage, key, 'lesson', 10 + index] as [
            string,
            string,
            string,
            number,
          ],
      ),
    ];
  const ids: Record<string, string> = {};
  for (const [stage, key, kind, position] of layout)
    ids[key] = await insertId(
      `insert into public.content_items
         (stage_version_id, content_version_id, item_key, kind, position, title_en, title_ar)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [stages[stage], version, key, kind, position, `Title ${key}`, null],
    );
  const link = (item: string, url: string) =>
    q(
      `insert into public.source_links
         (content_item_id, content_version_id, url, source_name, retrieved_on)
       values ($1, $2, $3, 'Source', '2026-01-01')`,
      [item, version, url],
    );
  await link(ids['base.lesson-one'], 'https://example.com/elsewhere');
  await link(ids['base.lesson-one'], 'https://elzero.org/lesson-one');
  await link(ids['base.lesson-two'], 'https://elzero.org.evil.example/x');
  return { version, ids };
}

const setStatus = (id: string, status: 'published' | 'archived') =>
  q('update public.content_versions set status = $2 where id = $1', [
    id,
    status,
  ]);

before(async () => {
  const previous = await upTo(33);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  const track = await insertId(
    "insert into public.tracks (key) values ('front-end')",
    [],
  );
  const archived = await seedVersion(track, 'old', [
    ['archived', 'archived.only'],
  ]);
  await setStatus(archived.version, 'published');
  await setStatus(archived.version, 'archived');
  const current = await seedVersion(track, 'current');
  await setStatus(current.version, 'published');
  currentVersion = current.version;
  items = current.ids;
  draftVersion = (await seedVersion(track, 'next', [['draft', 'draft.only']]))
    .version;

  catalogBefore = await catalog();
  functionBefore = await functionInfo();
  for (const key of keys) answersBefore.set(key, await call(key));

  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0034 alone on the 0033 database.
  const upTo34 = await upTo(34);
  try {
    await migrate(database.db, { migrationsFolder: upTo34 });
  } finally {
    await rm(upTo34, { force: true, recursive: true });
  }
});
after(() => database.close());

// --- AC1: journal and file -----------------------------------------------------

test('AC1: journal has 0034_lesson_read_ids once, idx 34, right after 0033_certificate_public_links, followed only by 0035, 0036, 0037 and 0038', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0034_lesson_read_ids entry');
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, 34, 'idx 34');
  // Only 0035_content_removal (admin-unpublish), 0036_assignment_review (#41), 0037_friend_challenges (#123), 0038_planner_schedule (#84c), 0039_project_showcase (#124), 0040_placement_practical (#117), 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) may follow.
  const following: Record<number, string> = {
    35: '0035_content_removal', // admin-unpublish
    36: '0036_assignment_review',
    37: '0037_friend_challenges',
    38: '0038_planner_schedule',
    39: '0039_project_showcase',
    40: '0040_placement_practical',
    41: '0041_code_drafts_script',
    42: '0042_assignment_results',
    43: '0043_public_sequence_grants',
    44: '0044_code_submissions',
    45: '0045_placement_draw',
    46: '0046_placement_english',
    47: '0047_placement_projects',
  };
  const later = entries.filter((e) => e.idx > entry.idx);
  assert.ok(
    later.every((e) => following[e.idx] === e.tag),
    'only 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0034',
  );
  assert.equal(
    entries.find((e) => e.idx === 33)?.tag,
    '0033_certificate_public_links',
    'stacked on 0033',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 34),
    'no other entry numbered 0034 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0034 only replaces lesson_read.get_lesson, with no table, grant, revoke or policy statement', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const statements = statementsOnly(sql);
  const creates = statements.match(/\bcreate\b[^;$]*?\bfunction\b/gi) ?? [];
  assert.equal(creates.length, 1, 'one function statement');
  assert.match(
    statements,
    /\bcreate\s+or\s+replace\s+function\s+lesson_read\.get_lesson\s*\(\s*lesson_key\s+text\s*\)/i,
  );
  assert.match(statements, /\breturns\s+jsonb\b/i);
  assert.match(statements, /\bstable\b/i);
  assert.match(statements, /\bsecurity\s+definer\b/i);
  assert.match(statements, /set\s+search_path\s*=\s*''/i);
  assert.match(statements, /conflicting publications/);
  assert.ok(
    statements.includes("'^https://(www\\.)?elzero\\.org([/?#]|$)'"),
    'elzero.org source filter',
  );
  for (const [pattern, name] of [
    [/\bcreate\s+table\b/i, 'create table'],
    [/\balter\s+table\b/i, 'alter table'],
    [/\bgrant\b/i, 'grant'],
    [/\brevoke\b/i, 'revoke'],
    [/\bpolicy\b/i, 'policy'],
    [/\bdrop\b/i, 'drop'],
    [/\bcreate\s+schema\b/i, 'create schema'],
    [/\balter\s+function\b/i, 'alter function'],
    [/\bsecurity\s+invoker\b/i, 'security invoker'],
    [/\binsert\s+into\b/i, 'insert'],
    [/\bupdate\s+public\./i, 'update'],
    [/\bdelete\s+from\b/i, 'delete'],
  ] as [RegExp, string][])
    assert.doesNotMatch(statements, pattern, `no ${name}`);
});

// --- AC2: the function after 0034 ---------------------------------------------

test('AC2: 0034 changes nothing in the catalog but the body of lesson_read.get_lesson, under hostile default privileges', async () => {
  const now = await catalog();
  const added = now.filter((entry) => !catalogBefore.includes(entry));
  const removed = catalogBefore.filter((entry) => !now.includes(entry));
  const prefix = `fn ${fn} `;
  assert.equal(removed.length, 1, `one entry replaced: ${removed.join('\n')}`);
  assert.equal(added.length, 1, `one entry replaced: ${added.join('\n')}`);
  assert.ok(removed[0].startsWith(prefix), removed[0]);
  assert.ok(added[0].startsWith(prefix), added[0]);
  // Same owner and ACL; only the definition hash differs.
  const head = (entry: string) => entry.split(' ').slice(0, -1).join(' ');
  assert.equal(head(added[0]), head(removed[0]));
});

test('AC2: the function keeps its owner, ACL, signature, stable security definer and empty search_path', async () => {
  const now = await functionInfo();
  assert.equal(now.owner, functionBefore.owner, 'owner');
  assert.equal(now.acl, functionBefore.acl, 'ACL');
  assert.equal(now.args, 'lesson_key text');
  assert.equal(now.result, 'jsonb');
  assert.equal(now.definer, true, 'security definer');
  assert.equal(now.volatile, 's', 'stable');
  assert.deepEqual(now.config, ['search_path=""']);
});

test('AC2: only elzero_api can execute lesson_read.get_lesson(text)', async () => {
  for (const role of roles) {
    const { rows } = await q(
      "select has_function_privilege($1, $2, 'EXECUTE') allowed",
      [role, fn],
    );
    assert.equal(rows[0].allowed, role === 'elzero_api', role);
  }
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        return tx.query("select lesson_read.get_lesson('base.lesson-one')");
      }),
      /permission denied/,
      role,
    );
  }
  // Content tables stay ungranted.
  for (const role of roles) {
    const { rows } = await q(
      "select has_table_privilege($1, 'public.content_items', 'SELECT') allowed",
      [role],
    );
    assert.equal(rows[0].allowed, false, role);
  }
});

test('AC2: the body is the 0033 body plus the two ids', async () => {
  const strip = (src: string) =>
    src.replace(/--.*$/gm, '').replace(/\s+/g, '').toLowerCase();
  const before = strip(functionBefore.src);
  let now = strip((await functionInfo()).src);
  for (const alias of ['i', 'o']) {
    const id = `'id',${alias}.id`;
    assert.equal(now.split(id).length - 1, 1, `one ${id}`);
    now = now.includes(`${id},`)
      ? now.replace(`${id},`, '')
      : now.replace(`,${id}`, '');
  }
  assert.equal(now, before);
});

test('AC2: the returned ids equal the content item ids of the lesson and its outline, in position order', async () => {
  for (const key of [
    'base.lesson-one',
    'base.lesson-two',
    'base.lesson-three',
  ]) {
    const read = await call(key);
    assert.ok(read, key);
    assert.equal(read.lesson.id, items[key], `${key} lesson id`);
    assert.deepEqual(
      read.outline.map((item) => [item.key, item.id]),
      ['base.lesson-two', 'base.lesson-one', 'base.lesson-three'].map(
        (outlineKey) => [outlineKey, items[outlineKey]],
      ),
      `${key} outline ids`,
    );
  }
  const solo = await call('side.lesson-solo');
  assert.ok(solo);
  assert.equal(solo.lesson.id, items['side.lesson-solo']);
  assert.deepEqual(
    solo.outline.map((item) => item.id),
    [items['side.lesson-solo']],
  );
  // The ids belong to the published version.
  const { rows } = await q(
    'select count(*)::int n from public.content_items where id = any($1::uuid[]) and content_version_id = $2',
    [Object.values(items), currentVersion],
  );
  assert.equal(rows[0].n, Object.keys(items).length);
});

test('AC2: every key the function returned before 0034 is unchanged', async () => {
  for (const key of keys) {
    const now = await call(key);
    assert.deepEqual(withoutIds(now), answersBefore.get(key), key);
  }
  // Spot checks of what 0033 returned, so the comparison is not vacuous.
  assert.equal(answersBefore.get('base.task'), null);
  assert.equal(answersBefore.get('draft.only'), null);
  assert.equal(answersBefore.get('archived.only'), null);
  assert.equal(answersBefore.get('nope'), null);
  const one = answersBefore.get('base.lesson-one');
  assert.equal(one?.lesson.sourceUrl, 'https://elzero.org/lesson-one');
  assert.equal(answersBefore.get('base.lesson-two')?.lesson.sourceUrl, null);
  const lessonKeys = Object.keys((await call('base.lesson-one'))!.lesson);
  assert.deepEqual(lessonKeys.sort(), [
    'id',
    'key',
    'sourceUrl',
    'titleAr',
    'titleEn',
  ]);
  const outlineKeys = Object.keys((await call('base.lesson-one'))!.outline[0]);
  assert.deepEqual(outlineKeys.sort(), ['id', 'key', 'titleAr', 'titleEn']);
});

test('AC2: conflicting publications still raise', async () => {
  await setStatus(draftVersion, 'published');
  await assert.rejects(call('base.lesson-one'), /conflicting publications/);
});
