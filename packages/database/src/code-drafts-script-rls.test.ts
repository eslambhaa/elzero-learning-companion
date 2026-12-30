import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #125 part 125a (spec .abdy/jobs/125/spec.md §2.4, AC12). Migration
// 0041_code_drafts_script adds public.code_drafts.script (text, null, at
// most 50,000 characters), the learner's column read of it, and the
// script-aware code_drafts_private.save_draft(uuid, text, text, text, text,
// integer), granted by signature to elzero_api only. The #126 save_draft
// (five arguments), the table's RLS, policies, grants and other columns are
// untouched. The database is migrated to 0040, drafts are written, the
// catalog and every row are recorded, hostile default privileges are set and
// 0041 is applied alone.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number; breakpoints?: boolean };

let database: Db;
const q = (text: string, params: unknown[] = [], d: Db = database) =>
  d.client.query<Row>(text, params);

const tag = '0041_code_drafts_script';
const idx = 41;
const when = 1767225600000;
// The entries from 0035 on: each must match, and only 0042_assignment_results
// (#41) follows 0041.
const allowed: Record<number, string> = {
  35: '0035_content_removal',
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
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const table = 'public.code_drafts';
const added =
  'code_drafts_private.save_draft(uuid, text, text, text, text, integer)';
const kept = 'code_drafts_private.save_draft(uuid, text, text, text, integer)';
const max = 50000;

const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () => readFileSync(migrationPath, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');

async function upTo(last: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-drafts-script-${last}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  parsed.entries = parsed.entries.filter(
    (entry: Entry) => Number(entry.tag.slice(0, 4)) <= last,
  );
  await writeFile(path, JSON.stringify(parsed));
  return dir;
}
async function databaseAt(last: number) {
  const dir = await upTo(last);
  try {
    return await createTestDatabase(dir);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

// The placement-practical-rls.test.ts catalog.
async function catalog(d: Db = database) {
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
     union all
     select 'constraint ' || con.conrelid::regclass::text || ' ' || con.conname
        || ' ' || pg_get_constraintdef(con.oid)
       from pg_constraint con join pg_namespace n on n.oid = con.connamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     order by 1`,
    [],
    d,
  );
  return rows.rows.map((r) => String(r.entry));
}
async function allRows(d: Db = database) {
  const { rows: list } = await q(
    `select c.oid::regclass::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p')
        and n.nspname not in ('pg_catalog', 'information_schema', 'drizzle')
        and n.nspname not like 'pg\\_%'
      order by 1`,
    [],
    d,
  );
  const result: Record<string, string[]> = {};
  for (const { name } of list) {
    // code_drafts gains a column; it is compared column by column below.
    if (name === table || name === 'code_drafts') continue;
    const { rows } = await q(
      `select to_jsonb(x)::text r from ${String(name)} x order by 1`,
      [],
      d,
    );
    result[String(name)] = rows.map((row) => String(row.r));
  }
  return result;
}
const draftRows = (d: Db = database) =>
  q(
    `select user_id, assignment_key, html, css, version, created_at, updated_at
       from public.code_drafts order by user_id, assignment_key`,
    [],
    d,
  ).then((r) => r.rows);
async function fnInfo(signature: string, d: Db = database) {
  const { rows } = await q(
    `select p.proacl::text acl, pg_get_userbyid(p.proowner)::text owner,
            p.prosecdef definer, p.proconfig config, p.provolatile vol,
            pg_get_function_result(p.oid) result, md5(pg_get_functiondef(p.oid)) body
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [signature],
    d,
  );
  return rows[0];
}
async function newUser(d: Db = database) {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id], d);
  return id;
}

let catalogBefore: string[];
let rowsBefore: Record<string, string[]>;
let draftsBefore: Row[];
let keptBefore: Row;
let learner = '';

before(async () => {
  database = await databaseAt(idx - 1);
  learner = await newUser();
  await q(
    `insert into public.code_drafts (user_id, assignment_key, html, css, version)
     values ($1, 'css.assignment-01', '<p>old</p>', 'p{}', 3),
            ($1, 'html.assignment-02', '', '', 2)`,
    [learner],
  );
  catalogBefore = await catalog();
  rowsBefore = await allRows();
  draftsBefore = await draftRows();
  keptBefore = await fnInfo(kept);
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  const dir = await upTo(idx);
  try {
    await migrate(database.db, { migrationsFolder: dir });
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
});
after(() => database?.close());

// --- journal and file ---------------------------------------------------------------

test(`AC12: journal has ${tag} once, idx ${idx}, when ${when}, with breakpoints, followed only by 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects`, () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1);
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx);
  assert.equal(entry.when, when);
  assert.equal(entry.breakpoints, true);
  for (const e of entries)
    if (allowed[e.idx] !== undefined)
      assert.equal(e.tag, allowed[e.idx], `idx ${e.idx}`);
  // Only 0042_assignment_results (#41), 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#112) may follow 0041.
  const later = entries.filter((e) => e.idx > idx);
  assert.ok(
    later.every((e) => allowed[e.idx] === e.tag && e.when > entry.when),
    'only 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects follow 0041, and later',
  );
  assert.equal(
    entries.find((e) => e.idx === idx - 1)?.tag,
    '0040_placement_practical',
    'stacked on 0040',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(others.every((e) => Number(e.tag.slice(0, 4)) < idx));
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'greatest when',
  );
});

test('AC12: the file has the header, the down path and the record line, and changes only the script column and the new function', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^[^-\n]/m));
  assert.match(header, /#125/);
  assert.match(header, /down[- ]path|revers/i, 'the down path');
  assert.match(header, /never (run|executed|parsed)|not run/i, 'inert text');
  assert.ok(
    header.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the migration record line',
  );
  assert.ok(
    header.includes(`revoke execute on function ${added} from elzero_api;`),
    'the pause line',
  );
  assert.match(sql, /^--> statement-breakpoint$/m);
  const statements = statementsOnly(sql);
  assert.doesNotMatch(
    statements,
    /\bon\s+all\s+(functions|tables)\s+in\s+schema\b/i,
    'no schema-wide grant or revoke (it would touch the 0032 grant)',
  );
  assert.doesNotMatch(statements, /\bcreate\s+or\s+replace\b/i);
  assert.doesNotMatch(statements, /\bdrop\s+/i);
  assert.doesNotMatch(statements, /\b(row level security|policy)\b/i);
  const alters = [...statements.matchAll(/\balter\s+table\s+([^;]+);/gi)].map(
    (m) => m[1].replace(/\s+/g, ' ').trim(),
  );
  assert.equal(alters.length, 1, 'one alter table');
  assert.match(
    alters[0],
    /^public\.code_drafts add column script text null check \(char_length\(script\) <= 50000\)$/,
  );
  assert.doesNotMatch(
    statements,
    /\balter\s+(function|schema|role|default)\b/i,
  );
  for (const match of statements.matchAll(
    /\b(?:grant|revoke)\b[^;]*?\bon\s+function\s+([^;]+?)\s+(?:to|from)\b/gi,
  ))
    assert.equal(
      match[1].replace(/\s+/g, ' '),
      added,
      'function grants only by the new signature',
    );
});

// --- catalog and rows ----------------------------------------------------------------

test('AC12: 0041 changes no existing object and adds only the column, its check and the function, under hostile default privileges', async () => {
  const now = await catalog();
  assert.deepEqual(
    catalogBefore.filter((entry) => !now.includes(entry)),
    [],
    'nothing existing changed (RLS, policies, grants, other columns)',
  );
  const extra = now.filter((entry) => !catalogBefore.includes(entry)).sort();
  assert.equal(extra.length, 3, extra.join('\n'));
  assert.match(extra[0], /^col (public\.)?code_drafts\.script /);
  assert.match(
    extra[1],
    /^constraint (public\.)?code_drafts code_drafts_script_check CHECK /,
  );
  // regprocedure text has no space after the commas.
  assert.ok(extra[2].startsWith(`fn ${added.replace(/, /g, ',')} `), extra[2]);
});

test('AC12: no other row changes, and existing drafts read back with script = null', async () => {
  assert.deepEqual(await allRows(), rowsBefore);
  assert.deepEqual(await draftRows(), draftsBefore);
  const { rows } = await q(
    'select script from public.code_drafts where user_id = $1',
    [learner],
  );
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.script === null));
});

test('AC12: the #126 save_draft keeps body, owner, ACL and attributes', async () => {
  assert.deepEqual({ ...(await fnInfo(kept)) }, { ...keptBefore });
});

test('AC12: the column is text, nullable, at most 50000 characters', async () => {
  const { rows } = await q(
    `select data_type, is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'code_drafts' and column_name = 'script'`,
  );
  assert.deepEqual(rows, [{ data_type: 'text', is_nullable: 'YES' }]);
  await q(
    `insert into public.code_drafts (user_id, assignment_key, html, css, script, version)
     values ($1, 'js.max', '', '', $2, 1)`,
    [learner, 'x'.repeat(max)],
  );
  await assert.rejects(
    q(
      `insert into public.code_drafts (user_id, assignment_key, html, css, script, version)
       values ($1, 'js.over', '', '', $2, 1)`,
      [learner, 'x'.repeat(max + 1)],
    ),
    /code_drafts_script_check|check constraint/,
  );
  await q("delete from public.code_drafts where assignment_key = 'js.max'");
});

test('AC12: authenticated reads script as a column; no role may write it or the table', async () => {
  for (const role of roles) {
    const read = await q(
      "select has_column_privilege($1, 'public.code_drafts', 'script', 'SELECT') ok",
      [role],
    );
    assert.equal(read.rows[0].ok, role === 'authenticated', `${role} read`);
    for (const kind of ['INSERT', 'UPDATE', 'REFERENCES']) {
      const p = await q(
        "select has_column_privilege($1, 'public.code_drafts', 'script', $2) ok",
        [role, kind],
      );
      assert.equal(p.rows[0].ok, false, `${role} ${kind} script`);
    }
    for (const kind of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
      const p = await q('select has_table_privilege($1, $2, $3) ok', [
        role,
        table,
        kind,
      ]);
      assert.equal(p.rows[0].ok, false, `${role} ${kind}`);
    }
  }
  const { rows } = await q(
    'select relrowsecurity rls, relforcerowsecurity forced from pg_class where oid = to_regclass($1)',
    [table],
  );
  assert.deepEqual(rows, [{ rls: true, forced: true }]);
});

test('AC12: as authenticated a learner reads their own script only', async () => {
  const other = await newUser();
  await q(
    `insert into public.code_drafts (user_id, assignment_key, html, css, script, version)
     values ($1, 'js.mine', '', '', 'let mine;', 1), ($2, 'js.theirs', '', '', 'let theirs;', 1)`,
    [learner, other],
  );
  const seen = await database.client.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: learner }),
    ]);
    return (
      await tx.query<Row>(
        "select assignment_key, script from public.code_drafts where assignment_key like 'js.%'",
      )
    ).rows;
  });
  assert.deepEqual(seen, [{ assignment_key: 'js.mine', script: 'let mine;' }]);
  await q("delete from public.code_drafts where assignment_key like 'js.%'");
});

test('AC12: the new save_draft is security definer with an empty search path, and only elzero_api executes it', async () => {
  const info = await fnInfo(added);
  assert.ok(info, 'function exists');
  assert.equal(info.definer, true);
  assert.deepEqual(info.config, ['search_path=""']);
  assert.equal(info.result, 'jsonb');
  // A null ACL would mean the default: EXECUTE for PUBLIC.
  assert.ok(info.acl, 'an explicit ACL');
  for (const role of [...roles, 'public']) {
    const { rows } = await q(
      role === 'public'
        ? `select exists (select 1 from aclexplode((select proacl from pg_proc where oid = to_regprocedure($1)))
             where grantee = 0 and privilege_type = 'EXECUTE') ok`
        : 'select has_function_privilege($2, $1, $3) ok',
      role === 'public' ? [added] : [added, role, 'EXECUTE'],
    );
    assert.equal(rows[0].ok, role === 'elzero_api', `${role} execute`);
  }
});

test('AC12: anon, authenticated and service_role cannot call the new save_draft', async () => {
  for (const role of ['anon', 'authenticated', 'service_role'])
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        await tx.query(
          `select code_drafts_private.save_draft($1::uuid, 'css.assignment-01', '', '', 'x', 0)`,
          [learner],
        );
      }),
      /permission denied/,
      role,
    );
});

// --- down path -------------------------------------------------------------------------

test('AC12: the down path in the header gives back the catalog before 0041', async () => {
  const d = await databaseAt(idx);
  const reference = await databaseAt(idx - 1);
  try {
    const header = migrationFile().split(/\n(?!--)/)[0];
    const down = header
      .split('\n')
      .filter((line) => /^-- {3}\S/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .filter((line) => !/^(revoke|grant) /.test(line))
      .join('\n');
    assert.match(down, /drop function/);
    assert.match(down, /drop column script/);
    await d.client.exec(`begin;\n${down}\ncommit;`);
    const expected = await catalog(reference);
    const actual = await catalog(d);
    assert.deepEqual(
      actual.filter((e) => !expected.includes(e)),
      [],
      'nothing of 0041 is left',
    );
    assert.deepEqual(
      expected.filter((e) => !actual.includes(e)),
      [],
      'nothing earlier is lost',
    );
    const record = await q(
      'select count(*)::int n from drizzle.__drizzle_migrations where created_at = $1',
      [when],
      d,
    );
    assert.equal(record.rows[0].n, 0, 'the 0041 record is gone');
  } finally {
    await d.close();
    await reference.close();
  }
});
