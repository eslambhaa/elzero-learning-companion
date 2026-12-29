import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.js';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #126 AC1-AC5: migration 0032_code_drafts adds public.code_drafts (one
// private HTML/CSS editor draft per learner and assignment key) and
// code_drafts_private.save_draft, written only by elzero_api. The database is
// migrated to 0031, the catalog is recorded, hostile default privileges are
// set (as in analytics-rls.test.ts) and 0032 is applied alone, so every grant
// the table, schema and function end up with comes from the migration.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Db;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

const tag = '0032_code_drafts';
const table = 'public.code_drafts';
const privateSchema = 'code_drafts_private';
const saveDraft =
  'code_drafts_private.save_draft(uuid, text, text, text, integer)';
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const max = 50000;

type Entry = { idx: number; tag: string; when: number };
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () => readFileSync(migrationPath, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');

// A copy of the migrations with the journal cut to tags numbered <= max.
async function upTo(last: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-code-drafts-${last}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  parsed.entries = parsed.entries.filter(
    (entry: Entry) => Number(entry.tag.slice(0, 4)) <= last,
  );
  await writeFile(path, JSON.stringify(parsed));
  return dir;
}

// Every relation, column ACL, policy, schema ACL, function and index, as
// text (the idempotency-retention-rls.test.ts method).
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

let before31: string[];

before(async () => {
  const previous = await upTo(31);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  before31 = await catalog();
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0032 alone on the 0031 database (later migrations, such as 0033,
  // have their own tests).
  const upTo32 = await upTo(32);
  try {
    await migrate(database.db, { migrationsFolder: upTo32 });
  } finally {
    await rm(upTo32, { force: true, recursive: true });
  }
});
after(() => database.close());

async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
// Rows written as the fixture owner (a superuser), to test the table itself.
const insert = (
  user: string,
  key: string,
  html: string,
  css: string,
  version = 1,
) =>
  q(
    `insert into public.code_drafts (user_id, assignment_key, html, css, version)
     values ($1, $2, $3, $4, $5)`,
    [user, key, html, css, version],
  );
async function attempt(role: string, statement: string, params: unknown[]) {
  return database.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return tx.query(statement, params);
  });
}

// --- AC1: journal, file, table ----------------------------------------------

test('AC1: journal has 0032_code_drafts once, idx 32, right after 0031_idempotency_key_retention, followed only by 0033_certificate_public_links and 0034_lesson_read_ids', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0032_code_drafts entry');
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, 32, 'idx 32');
  // Only 0033_certificate_public_links (#128), 0034_lesson_read_ids (#81b)
  // and 0037_friend_challenges (#123) may follow 0032.
  const following: Record<number, string> = {
    33: '0033_certificate_public_links',
    34: '0034_lesson_read_ids',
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
    'only 0033_certificate_public_links, 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0032',
  );
  assert.equal(
    entries.find((e) => e.idx === 31)?.tag,
    '0031_idempotency_key_retention',
    'stacked on 0031',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 32),
    'no other entry numbered 0032 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC1: 0032 follows the migration conventions and writes down its down path', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /^--.*\bowner\b.*\bapprov/im, 'mentions owner approval');
  assert.match(sql, /--> statement-breakpoint/);
  const when = journal().find((e) => e.tag === tag)?.when;
  assert.ok(
    sql.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'header names the down path with the journal time',
  );
  const statements = statementsOnly(sql);
  for (const name of [table, `${privateSchema}.save_draft`])
    assert.ok(statements.includes(name), name);
  assert.match(statements, /\bsecurity\s+definer\b/i);
  assert.match(statements, /set\s+search_path\s*=\s*''/i);
  assert.doesNotMatch(statements, /\bcron\b/i, 'no expiry job');
  assert.doesNotMatch(statements, /\bdrop\b/i, 'no drop');
  assert.doesNotMatch(
    statements,
    /\bcreate\s+(unique\s+)?index\b/i,
    'no index beyond the primary key',
  );
  assert.doesNotMatch(statements, /revisions/i, 'no revisions table');
});

test('AC1: code_drafts has RLS enabled and forced, the primary key (user_id, assignment_key) and no other index', async () => {
  const { rows } = await q(
    `select c.relrowsecurity rls, c.relforcerowsecurity forced
       from pg_class c where c.oid = to_regclass($1)`,
    [table],
  );
  assert.equal(rows.length, 1, 'table exists');
  assert.equal(rows[0].rls, true, 'RLS enabled');
  assert.equal(rows[0].forced, true, 'RLS forced');
  const pk = await q(
    `select array_agg(a.attname::text order by k.ord) cols
       from pg_constraint con
       cross join unnest(con.conkey) with ordinality k(attnum, ord)
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      where con.conrelid = to_regclass($1) and con.contype = 'p'`,
    [table],
  );
  assert.deepEqual(pk.rows[0].cols, ['user_id', 'assignment_key']);
  const indexes = await q(
    'select count(*)::int n from pg_index where indrelid = to_regclass($1)',
    [table],
  );
  assert.equal(indexes.rows[0].n, 1, 'only the primary key index');
  const columns = await q(
    `select column_name::text name, data_type::text type, is_nullable::text nullable
       from information_schema.columns
      where table_schema = 'public' and table_name = 'code_drafts'
      order by ordinal_position`,
  );
  assert.deepEqual(
    columns.rows.map((r) => [r.name, r.type, r.nullable]),
    [
      ['user_id', 'uuid', 'NO'],
      ['assignment_key', 'text', 'NO'],
      ['html', 'text', 'NO'],
      ['css', 'text', 'NO'],
      ['version', 'integer', 'NO'],
      ['created_at', 'timestamp with time zone', 'NO'],
      ['updated_at', 'timestamp with time zone', 'NO'],
    ],
  );
});

test('AC1: the Drizzle schema declares codeDrafts', () => {
  const codeDrafts = (schema as Record<string, unknown>).codeDrafts as
    Record<string, unknown> | undefined;
  assert.ok(codeDrafts, 'codeDrafts is exported from schema.ts');
  for (const column of [
    'userId',
    'assignmentKey',
    'html',
    'css',
    'version',
    'createdAt',
    'updatedAt',
  ])
    assert.ok(column in codeDrafts, column);
});

test('AC1: 0032 changes nothing outside code_drafts, under hostile default privileges', async () => {
  const now = await catalog();
  const added = now.filter((entry) => !before31.includes(entry));
  const removed = before31.filter((entry) => !now.includes(entry));
  assert.deepEqual(removed, [], 'no existing object changed');
  assert.ok(added.length > 0, 'something was added');
  for (const entry of added)
    assert.match(entry, /code_drafts/, `only code_drafts objects: ${entry}`);
});

// --- AC2: check constraints --------------------------------------------------

// #126 round 2: an emptied draft is kept as a row with empty text (so a
// version is never reused), so the table accepts a row with both fields empty.
test('AC2: the checks refuse an oversized field, a bad key and version 0, and take 50000 characters and an emptied draft', async () => {
  const user = await newUser();
  const refused: [string, string, string, number][] = [
    ['base.task', 'x'.repeat(max + 1), '', 1],
    ['base.task', '', 'x'.repeat(max + 1), 1],
    ['base.task', 'x'.repeat(max + 1), 'x'.repeat(max + 1), 1],
    ['CSS.a', '<p>', '', 1],
    ['', '<p>', '', 1],
    ['../x', '<p>', '', 1],
    ['a'.repeat(101), '<p>', '', 1],
    ['base.task', '<p>', '', 0],
    ['base.task', '<p>', '', -1],
    ['base.task', '', '', 0],
  ];
  for (const [key, html, css, version] of refused)
    await assert.rejects(
      insert(user, key, html, css, version),
      /violates check constraint/,
      `${key.slice(0, 12)} ${html.length} ${css.length} v${version}`,
    );
  const { rows } = await q(
    'select count(*)::int n from public.code_drafts where user_id = $1',
    [user],
  );
  assert.equal(rows[0].n, 0);
  await insert(user, 'base.task', 'x'.repeat(max), 'y'.repeat(max));
  await insert(user, 'html.only', '<p>Hi</p>', '');
  await insert(user, 'css.only', '', 'p{}');
  await insert(user, 'a'.repeat(100), '<p>', '');
  await insert(user, 'emptied', '', '', 3);
  const kept = await q(
    'select count(*)::int n from public.code_drafts where user_id = $1',
    [user],
  );
  assert.equal(kept.rows[0].n, 5);
  // One row per learner and key.
  await assert.rejects(
    insert(user, 'base.task', 'again', ''),
    /duplicate key|unique/,
  );
});

// --- AC3: cascade ----------------------------------------------------------------

test("AC3: deleting a user deletes their drafts and no other learner's", async () => {
  const gone = await newUser();
  const stays = await newUser();
  await insert(gone, 'base.task', '<p>gone</p>', '');
  await insert(gone, 'base.other', '', 'p{}');
  await insert(stays, 'base.task', '<p>stays</p>', '');
  await q('delete from auth.users where id = $1', [gone]);
  const left = await q(
    'select user_id::text u from public.code_drafts where user_id = any($1::uuid[])',
    [[gone, stays]],
  );
  assert.deepEqual(
    left.rows.map((r) => r.u),
    [stays],
  );
});

// --- AC4: grants -------------------------------------------------------------------

test('AC4: no client role and not elzero_api can write the table; only authenticated reads it', async () => {
  for (const role of roles) {
    for (const privilege of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      const { rows } = await q(
        'select has_table_privilege($1, $2, $3) allowed',
        [role, table, privilege],
      );
      assert.equal(rows[0].allowed, false, `${role} ${privilege}`);
    }
    const select = await q(
      `select has_any_column_privilege($1, $2, 'SELECT') allowed`,
      [role, table],
    );
    assert.equal(
      select.rows[0].allowed,
      role === 'authenticated',
      `${role} SELECT`,
    );
  }
  for (const column of [
    'user_id',
    'assignment_key',
    'html',
    'css',
    'version',
    'created_at',
    'updated_at',
  ]) {
    const { rows } = await q(
      `select has_column_privilege('authenticated', $1, $2, 'SELECT') allowed`,
      [table, column],
    );
    assert.equal(rows[0].allowed, true, `authenticated reads ${column}`);
  }
  const user = database.userA;
  const statements: [string, unknown[]][] = [
    [
      "insert into public.code_drafts (user_id, assignment_key, html, css, version) values ($1, 'base.task', 'x', '', 1)",
      [user],
    ],
    ["update public.code_drafts set html = 'x' where user_id = $1", [user]],
    ['delete from public.code_drafts where user_id = $1', [user]],
  ];
  for (const role of roles)
    for (const [statement, params] of statements)
      await assert.rejects(
        attempt(role, statement, params),
        /permission denied/,
        `${role}: ${statement}`,
      );
});

test('AC4: only elzero_api uses code_drafts_private and executes save_draft, a security definer with search_path empty', async () => {
  for (const role of roles) {
    const { rows } = await q(
      `select has_function_privilege($1, $2, 'EXECUTE') fn,
              has_schema_privilege($1, $3, 'USAGE') usage`,
      [role, saveDraft, privateSchema],
    );
    assert.equal(rows[0].fn, role === 'elzero_api', `${role} executes`);
    assert.equal(rows[0].usage, role === 'elzero_api', `${role} usage`);
    if (role !== 'elzero_api')
      await assert.rejects(
        attempt(
          role,
          "select code_drafts_private.save_draft($1, 'base.task', '<p>', '', 0)",
          [database.userA],
        ),
        /permission denied/,
        role,
      );
  }
  const { rows } = await q(
    `select p.prosecdef definer, p.proconfig config, p.proacl::text acl,
            format_type(p.prorettype, null) returns,
            (select count(*)::int from pg_proc x
               join pg_namespace n on n.oid = x.pronamespace
              where n.nspname = $2) n
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [saveDraft, privateSchema],
  );
  assert.equal(rows.length, 1, 'save_draft exists with that signature');
  assert.equal(rows[0].definer, true, 'security definer');
  assert.deepEqual(rows[0].config, ['search_path=""'], 'search_path');
  assert.equal(rows[0].returns, 'jsonb');
  assert.equal(rows[0].n, 1, 'one function in code_drafts_private');
  assert.doesNotMatch(String(rows[0].acl), /(^|[{,])=X/, 'no PUBLIC execute');
  const acl = await q(
    "select coalesce(nspacl::text, '') acl from pg_namespace where nspname = $1",
    [privateSchema],
  );
  assert.doesNotMatch(String(acl.rows[0].acl), /(^|[{,])=U/, 'no PUBLIC usage');
});

test('AC4: code_drafts_private is not exposed through the Data API', () => {
  const config = readFileSync(
    new URL('../../../supabase/config.toml', import.meta.url),
    'utf8',
  );
  const line = config.split('\n').find((l) => /^\s*schemas\s*=/.test(l));
  assert.ok(line, 'schemas line');
  assert.ok(!line.includes(privateSchema), line);
});

// --- AC5: RLS ------------------------------------------------------------------------

test('AC5: a learner selects only their own drafts, even when another learner has one for the same assignment', async () => {
  const { userA, userB } = database;
  await insert(userA, 'shared.task', '<p>A</p>', 'p{color:red}');
  await insert(userA, 'a-only.task', '', 'a{}');
  await insert(userB, 'shared.task', '<p>B</p>', '');
  const as = (user: string, statement: string, params: unknown[] = []) =>
    database.client.transaction(async (tx) => {
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: user, role: 'authenticated' }),
      ]);
      return (await tx.query<Row>(statement, params)).rows;
    });
  const mine = await as(
    userA,
    'select user_id::text u, assignment_key k, html from public.code_drafts order by k',
  );
  assert.deepEqual(
    mine.map((r) => [r.u, r.k, r.html]),
    [
      [userA, 'a-only.task', ''],
      [userA, 'shared.task', '<p>A</p>'],
    ],
  );
  assert.deepEqual(
    await as(userA, 'select * from public.code_drafts where user_id = $1', [
      userB,
    ]),
    [],
  );
  const theirs = await as(
    userB,
    "select html from public.code_drafts where assignment_key = 'shared.task'",
  );
  assert.deepEqual(
    theirs.map((r) => r.html),
    ['<p>B</p>'],
  );
  // No claims: nothing.
  const none = await database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    return (await tx.query('select * from public.code_drafts')).rows;
  });
  assert.deepEqual(none, []);
});
