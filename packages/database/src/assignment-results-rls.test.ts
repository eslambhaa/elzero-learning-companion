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

// #41 part 41b (spec .abdy/jobs/41b/spec.md AC6-AC8). Migration
// 0042_assignment_results replaces manual_review_private.reviewer_review
// (uuid, uuid) with create or replace (same owner, ACL and attributes; an
// assignment_submission review now carries the newest finished check job of
// its submission) and adds grading_private.check_target(uuid, uuid), granted
// by signature to elzero_api only. No table, column, policy, grant or row
// changes. The database is migrated to 0041, the catalog and every row are
// recorded, hostile default privileges are set and 0042 is applied alone.
// The documented down path gives back the 0041 catalog.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number; breakpoints?: boolean };

let database: Db;
const q = (text: string, params: unknown[] = [], d: Db = database) =>
  d.client.query<Row>(text, params);

const tag = '0042_assignment_results';
const idx = 42;
const when = 1767312000000;
// The entries from 0035 on: each must match; only 0043_public_sequence_grants
// (#112 112c) may follow 0042.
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
const replaced = 'manual_review_private.reviewer_review(uuid, uuid)';
const added = 'grading_private.check_target(uuid, uuid)';

const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () => readFileSync(migrationPath, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');
const environments = () =>
  readFileSync(
    new URL('../../../docs/environments.md', import.meta.url),
    'utf8',
  );

async function upTo(last: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-results-${last}-`));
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

// The code-drafts-script-rls.test.ts catalog.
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
    const { rows } = await q(
      `select to_jsonb(x)::text r from ${String(name)} x order by 1`,
      [],
      d,
    );
    result[String(name)] = rows.map((row) => String(row.r));
  }
  return result;
}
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

let catalogBefore: string[];
let rowsBefore: Record<string, string[]>;
let replacedBefore: Row;

before(async () => {
  database = await databaseAt(idx - 1);
  const learner = randomUUID();
  await q('insert into auth.users (id) values ($1)', [learner]);
  catalogBefore = await catalog();
  rowsBefore = await allRows();
  replacedBefore = await fnInfo(replaced);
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

test(`AC8: journal has ${tag} once, idx ${idx}, when ${when}, with breakpoints, followed only by 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects`, () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1);
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx);
  assert.equal(entry.when, when);
  assert.equal(entry.breakpoints, true);
  assert.ok(
    entries.filter((e) => e.idx > idx).every((e) => allowed[e.idx] === e.tag),
    'only 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects follow 0042',
  );
  for (const e of entries)
    if (allowed[e.idx] !== undefined)
      assert.equal(e.tag, allowed[e.idx], `idx ${e.idx}`);
  assert.equal(
    entries.find((e) => e.idx === idx - 1)?.tag,
    '0041_code_drafts_script',
    'stacked on 0041',
  );
  const earlier = entries.filter((e) => e.idx < idx);
  assert.ok(earlier.every((e) => Number(e.tag.slice(0, 4)) < idx));
  assert.ok(
    entry.when > Math.max(...earlier.map((e) => e.when)),
    'greater when than every earlier entry',
  );
  assert.ok(
    entries.filter((e) => e.idx > idx).every((e) => e.when > entry.when),
    'every later entry has a greater when',
  );
});

test('AC8: the file has the header, the pause line and the record line, and touches only the two functions', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^[^-\n]/m));
  assert.match(header, /#41/);
  assert.match(header, /down[- ]path|revers/i, 'the down path');
  assert.match(header, /unverified/i, 'check results stay unverified');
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
  // Check jobs answer 503 service_unavailable while check_target is paused.
  assert.match(header, /503 service_unavailable/, 'the paused answer');
  assert.doesNotMatch(header, /\b500\b/, 'no 500 while paused');
  assert.match(sql, /^--> statement-breakpoint$/m);
  const statements = statementsOnly(sql);
  assert.doesNotMatch(
    statements,
    /\bon\s+all\s+(functions|tables)\s+in\s+schema\b/i,
    'no schema-wide grant or revoke',
  );
  assert.doesNotMatch(statements, /\bdrop\s+/i);
  assert.doesNotMatch(statements, /\balter\s+/i);
  assert.doesNotMatch(statements, /\b(row level security|policy)\b/i);
  assert.doesNotMatch(statements, /\b(insert|update|delete)\b\s/i);
  const replaces = [
    ...statements.matchAll(/\bcreate\s+or\s+replace\s+function\s+([\w.]+)\(/gi),
  ].map((m) => m[1]);
  assert.deepEqual(replaces, ['manual_review_private.reviewer_review']);
  const creates = [
    ...statements.matchAll(/\bcreate\s+function\s+([\w.]+)\(/gi),
  ].map((m) => m[1]);
  assert.deepEqual(creates, ['grading_private.check_target']);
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

test('AC8: 0042 changes only the reviewer_review body and adds check_target, under hostile default privileges', async () => {
  const now = await catalog();
  const sig = (s: string) => s.replace(/, /g, ',');
  const gone = catalogBefore.filter((entry) => !now.includes(entry));
  assert.equal(gone.length, 1, gone.join('\n'));
  assert.ok(gone[0].startsWith(`fn ${sig(replaced)} `), gone[0]);
  const extra = now.filter((entry) => !catalogBefore.includes(entry)).sort();
  assert.equal(extra.length, 2, extra.join('\n'));
  assert.ok(extra[0].startsWith(`fn ${sig(added)} `), extra[0]);
  assert.ok(extra[1].startsWith(`fn ${sig(replaced)} `), extra[1]);
  // Same ACL: only the body hash moved.
  const acl = (entry: string) => entry.split(' ').slice(0, -1).join(' ');
  assert.equal(acl(extra[1]), acl(gone[0]), 'reviewer_review ACL kept');
});

test('AC8: no row changes', async () => {
  assert.deepEqual(await allRows(), rowsBefore);
});

test('AC6: reviewer_review keeps its owner, ACL, definer, search path and volatility', async () => {
  const now = await fnInfo(replaced);
  const withoutBody = (info: Row) =>
    Object.fromEntries(Object.entries(info).filter(([key]) => key !== 'body'));
  assert.deepEqual(withoutBody(now), withoutBody(replacedBefore));
  assert.notEqual(now.body, replacedBefore.body, 'the body changed');
  assert.equal(now.definer, true);
  assert.deepEqual(now.config, ['search_path=""']);
});

test('AC7: check_target is a stable security definer with an empty search path, and only elzero_api executes it', async () => {
  const info = await fnInfo(added);
  assert.ok(info, 'function exists');
  assert.equal(info.definer, true);
  assert.deepEqual(info.config, ['search_path=""']);
  assert.equal(info.vol, 's');
  assert.equal(info.result, 'jsonb');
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

test('AC7: anon, authenticated and service_role cannot call check_target', async () => {
  for (const role of ['anon', 'authenticated', 'service_role'])
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        await tx.query(
          'select grading_private.check_target($1::uuid, $2::uuid)',
          [randomUUID(), randomUUID()],
        );
      }),
      /permission denied/,
      role,
    );
});

// --- docs and the down path -----------------------------------------------------------

const heading = /^### Assignment results migration\s*$/m;
function section() {
  const lines = environments().split('\n');
  const start = lines.findIndex((line) => heading.test(line));
  assert.ok(start >= 0, 'an "Assignment results migration" section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,3} /.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}
const reviewLine =
  '-- here: the manual_review_private.reviewer_review function of 0026_review_queue.sql, as create or replace function';

function downScript() {
  const script = /```sql\n(begin;\n[\s\S]*?\ncommit;)\n```/.exec(
    section(),
  )?.[1];
  assert.ok(script, 'the down path script');
  assert.ok(script.includes(reviewLine), 'the reviewer_review placeholder');
  const source = readFileSync(
    `${migrationsFolder}/0026_review_queue.sql`,
    'utf8',
  );
  const start = 'create function manual_review_private.reviewer_review(';
  const from = source.indexOf(start);
  assert.ok(from >= 0, start);
  const body = source
    .slice(from, source.indexOf('\n$$;', from) + 4)
    .replace('create function', 'create or replace function');
  // A function replacer: a replacement string would read $$ as $.
  return script.replace(reviewLine, () => body);
}

test('AC8: docs/environments.md describes 0042 after the 0041 section, with checks and the down path', () => {
  const text = environments();
  const headings = text.split('\n').filter((line) => /^#{1,6} /.test(line));
  const mine = headings.findIndex((line) => heading.test(line));
  const previous = headings.findIndex((line) =>
    /^### Code drafts script migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'the section heading');
  assert.ok(previous >= 0 && mine > previous, 'after the 0041 section');
  const migrations = headings
    .map((line, i) => [line, i] as const)
    .filter(([line]) => /^### .* migration\s*$/.test(line));
  // Only the 0043 section (#112 112c), the 0044 section (code submissions)
  // and the 0045 to 0047 sections (#41, placement) may follow
  // it, in that order.
  const after0042 = migrations
    .filter(([, i]) => i > mine)
    .map(([line]) => line);
  assert.deepEqual(
    after0042,
    [
      '### Public sequence grants migration',
      '### Code submissions migration',
      '### Placement draw migration',
      '### Placement English migration',
      '### Placement projects migration',
    ].slice(0, after0042.length),
    'the last one, or followed only by the 0043 to 0047 sections',
  );
  const body = section();
  for (const name of [
    tag,
    replaced,
    added,
    'assignment_submission',
    'check_not_offered',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
    'has_function_privilege',
  ])
    assert.ok(body.includes(name), name);
  assert.match(body, /backfill/i, 'says nothing is backfilled');
  assert.match(body, /unverified/i);
  // Before 0042 and while paused, check jobs answer 503, never 500.
  assert.match(
    body,
    /`POST \/v1\/check-jobs` answers `503 service_unavailable`/,
  );
  assert.match(body, /check jobs then answer `503 service_unavailable`/);
  assert.doesNotMatch(body, /\b500\b/, 'no 500 in the 0042 section');
  assert.ok(
    body.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the exact migration record delete',
  );
});

test('AC8: the documented down path gives back the catalog before 0042 and removes the record', async () => {
  const d = await databaseAt(idx);
  const reference = await databaseAt(idx - 1);
  try {
    const record = async () =>
      Number(
        (
          await q(
            'select count(*)::int n from drizzle.__drizzle_migrations where created_at = $1',
            [when],
            d,
          )
        ).rows[0].n,
      );
    assert.equal(await record(), 1, 'the 0042 record');
    await d.client.exec(downScript());
    assert.equal(await record(), 0, 'the 0042 record is gone');
    assert.deepEqual(await catalog(d), await catalog(reference), 'catalog');
  } finally {
    await d.close();
    await reference.close();
  }
});
