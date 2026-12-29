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

// #124 Part A (spec .abdy/jobs/124/spec.md A1-A11 and A28, with the reversal
// after A11). Migration 0039_project_showcase adds six private tables in
// community_private (showcase_entries, showcase_removals, showcase_holds,
// showcase_report_items, suspensions and the append-only moderation_actions), widens public.reports to showcase entries,
// replaces is_member and leaderboard_for (suspension filter) and adds the
// learner and moderator functions.
//
// 0036 to 0038 are taken by open work (#192, #191, #84c), so this branch may
// not have them yet. The database is migrated to everything numbered below
// 0039, community rows and reports are written, the catalog and every row are
// recorded, hostile default privileges are set and 0039 is applied alone.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number; breakpoints?: boolean };
type Tx = Parameters<Parameters<Db['client']['transaction']>[0]>[0];

let database: Db;
const q = (text: string, params: unknown[] = [], d: Db = database) =>
  d.client.query<Row>(text, params);

const tag = '0039_project_showcase';
const idx = 39;
const when = 1767052800000;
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
const tables = [
  'community_private.showcase_entries',
  'community_private.showcase_removals',
  'community_private.showcase_holds',
  'community_private.showcase_report_items',
  'community_private.suspensions',
  'community_private.moderation_actions',
];
const granted = [
  'community_private.showcase_list(uuid, integer, integer)',
  'community_private.showcase_mine(uuid)',
  'community_private.showcase_publish(uuid, uuid)',
  'community_private.showcase_unpublish(uuid, uuid)',
  'community_private.report_showcase_entry(uuid, uuid, text, text)',
  'community_private.suspended(uuid)',
  'community_private.moderation_queue(uuid, integer, integer)',
  'community_private.moderate(uuid, uuid, text, text)',
  'community_private.moderation_holds(uuid)',
  'community_private.restore_entry(uuid, uuid, text)',
  'community_private.lift_suspension(uuid, text, text)',
];
const helpers = [
  'community_private.check_moderator(uuid)',
  'community_private.hold_moderator(uuid)',
  'community_private.passed_project(uuid, uuid)',
];
const replaced = [
  'community_private.is_member(uuid)',
  'community_private.leaderboard_for(uuid, integer, integer)',
];
// Granted to elzero_api by 0023; they must stay so.
const granted0023 = [
  'community_private.join(uuid, text)',
  'community_private.withdraw(uuid)',
  'community_private.set_alias(uuid, text)',
  'community_private.find_member(uuid, text)',
  'community_private.request_friend(uuid, text)',
  'community_private.respond_friend(uuid, uuid, boolean)',
  'community_private.cancel_friend_request(uuid, uuid)',
  'community_private.remove_friend(uuid, text)',
  'community_private.block_member(uuid, text)',
  'community_private.unblock_member(uuid, text)',
  'community_private.report_member(uuid, text, text, text)',
  'community_private.relations(uuid)',
  'community_private.leaderboard_for(uuid, integer, integer)',
];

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
  const dir = await mkdtemp(join(tmpdir(), `elzero-showcase-${last}-`));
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

// The code-drafts-rls.test.ts catalog, plus constraints.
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
async function allRows(d: Db = database, only?: string[]) {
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
    if (only && !only.includes(String(name))) continue;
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
            pg_get_function_result(p.oid) result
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
async function member(alias: string, d: Db = database) {
  const id = await newUser(d);
  await q(
    'insert into public.community_consent (user_id) values ($1)',
    [id],
    d,
  );
  await q(
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [id, alias],
    d,
  );
  return id;
}
const memberReport = (
  reporter: string,
  reported: string,
  alias: string,
  d: Db = database,
) =>
  q(
    `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason)
      values ($1, $2, $3, 'spam')`,
    [reporter, reported, alias],
    d,
  );

let catalogBefore: string[];
let rowsBefore: Record<string, string[]>;
let reportConstraintsBefore: Row[];
const fnBefore = new Map<string, Row>();

async function reportConstraints(d: Db = database) {
  return (
    await q(
      `select conname::text name, pg_get_constraintdef(oid) def
         from pg_constraint where conrelid = 'public.reports'::regclass and contype = 'c'
        order by conname`,
      [],
      d,
    )
  ).rows;
}

before(async () => {
  database = await databaseAt(idx - 1);
  const a = await member('alpha_one');
  const b = await member('bravo_two');
  await memberReport(a, b, 'bravo_two');
  await q(
    'insert into public.member_blocks (blocker_id, blocked_id) values ($1, $2)',
    [b, a],
  );
  catalogBefore = await catalog();
  rowsBefore = await allRows();
  reportConstraintsBefore = await reportConstraints();
  for (const signature of [...replaced, ...granted0023])
    fnBefore.set(signature, await fnInfo(signature));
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

async function as<T>(
  role: string,
  run: (tx: Tx) => Promise<T>,
  d: Db = database,
) {
  return d.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    return run(tx);
  });
}

// --- A11: journal and file -----------------------------------------------------------

test(`#124 A11 A28: journal has ${tag} once, idx ${idx}, when ${when}, with breakpoints, followed only by 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects`, () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1);
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx);
  assert.equal(entry.when, when);
  assert.equal(entry.breakpoints, true);
  // Only 0040_placement_practical (#117), 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) may follow 0039.
  const later = entries.filter((e) => e.idx > idx);
  assert.ok(
    later.every((e) => allowed[e.idx] === e.tag && e.when > entry.when),
    'only 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects follow 0039, and later',
  );
  for (const e of entries)
    if (allowed[e.idx] !== undefined)
      assert.equal(e.tag, allowed[e.idx], `idx ${e.idx}`);
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(others.every((e) => Number(e.tag.slice(0, 4)) < idx));
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'greatest when of the earlier entries',
  );
});

test('#124 A10 A11: the file has the header, lock order and down path, and no schema-wide revoke', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^[^-\n]/m));
  assert.match(header, /down[- ]path|revers/i, 'the down path');
  assert.match(
    header,
    /lock order|locks?[^.]*moderator grant[^.]*report/i,
    'the lock order',
  );
  assert.match(header, /public\.reports/, 'the change to reports');
  assert.match(header, /is_member/);
  assert.match(header, /leaderboard_for/);
  assert.ok(
    sql.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the migration record line',
  );
  assert.match(sql, /^--> statement-breakpoint$/m);
  const statements = statementsOnly(sql);
  assert.doesNotMatch(
    statements,
    /\bon\s+all\s+functions\s+in\s+schema\s+community_private\b/i,
    'no schema-wide revoke (it would revoke 0037 grants)',
  );
  const replacedNames = [
    ...statements.matchAll(/\bcreate\s+or\s+replace\s+function\s+([\w.]+)/gi),
  ].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(replacedNames)].sort(),
    ['community_private.is_member', 'community_private.leaderboard_for'],
    'only the two helpers are replaced',
  );
  for (const match of statements.matchAll(/\balter\s+table\s+([\w.]+)/gi))
    assert.ok(
      match[1] === 'public.reports' || tables.includes(match[1]),
      `alter table ${match[1]}`,
    );
  assert.doesNotMatch(statements, /\bdrop\s+(table|function|schema|index)\b/i);
});

// --- A1-A6: catalog -----------------------------------------------------------------

test('#124 A5 A6 A10: 0039 changes only the two report checks and the two helper bodies, under hostile default privileges', async () => {
  const now = await catalog();
  const removed = catalogBefore.filter((entry) => !now.includes(entry));
  for (const entry of removed)
    assert.match(
      entry,
      /^fn community_private\.(is_member|leaderboard_for)\(|^constraint (public\.)?reports /,
      `changed: ${entry}`,
    );
  assert.equal(
    removed.filter((e) => e.startsWith('fn ')).length,
    2,
    'the two helper bodies changed',
  );
  const added = now.filter((entry) => !catalogBefore.includes(entry));
  for (const entry of added)
    assert.match(
      entry,
      /showcase|moderation|suspension|suspended|moderat|passed_project|restore_entry|lift_suspension|is_member|leaderboard_for|reports_open_showcase|^constraint (public\.)?reports /,
      `added: ${entry}`,
    );
});

test('#124 A5 A11: applying 0039 writes, changes and deletes no row, and the new tables start empty', async () => {
  assert.deepEqual(
    await allRows(database, Object.keys(rowsBefore)),
    rowsBefore,
  );
  for (const table of tables) {
    const { rows } = await q(`select count(*)::int n from ${table}`);
    assert.equal(rows[0].n, 0, `${table} starts empty`);
  }
});

test('#124 A6 A10: is_member and leaderboard_for keep their signature, owner, ACL, security definer and empty search_path; the 0023 grants stay', async () => {
  for (const signature of [...replaced, ...granted0023])
    assert.deepEqual(
      { ...(await fnInfo(signature)) },
      { ...fnBefore.get(signature) },
      signature,
    );
  for (const signature of granted0023) {
    const { rows } = await q(
      `select has_function_privilege('elzero_api', $1, 'EXECUTE') ok`,
      [signature],
    );
    assert.equal(rows[0].ok, true, signature);
  }
});

test('#124 A1-A4 A28: the six tables are private: forced RLS, an owner policy, no privilege for any client role or elzero_api', async () => {
  for (const table of tables) {
    const { rows } = await q(
      'select relrowsecurity rls, relforcerowsecurity forced, relacl::text acl from pg_class where oid = to_regclass($1)',
      [table],
    );
    assert.equal(rows.length, 1, `${table} exists`);
    assert.equal(rows[0].rls, true, `${table} RLS`);
    assert.equal(rows[0].forced, true, `${table} forced`);
    assert.doesNotMatch(
      String(rows[0].acl ?? ''),
      /(^|[{,])=/,
      `${table} nothing for PUBLIC`,
    );
    const policies = await q(
      `select polname::text name, 0 = any(polroles) to_public,
              (select array_agg(rolname::text) from pg_roles where oid = any(polroles)) roles
         from pg_policy where polrelid = to_regclass($1)`,
      [table],
    );
    assert.equal(policies.rows.length, 1, `${table}: only the owner policy`);
    for (const role of roles)
      for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
        const p = await q('select has_table_privilege($1, $2, $3) ok', [
          role,
          table,
          kind,
        ]);
        assert.equal(p.rows[0].ok, false, `${role} ${kind} ${table}`);
      }
    for (const role of roles)
      await assert.rejects(
        as(role, (tx) => tx.query(`select * from ${table}`)),
        /permission denied/,
        `${role} reads ${table}`,
      );
  }
});

test('#124 A1: showcase_entries has its columns, the one-per-item key, the state check and the listing index', async () => {
  const columns = await q(
    `select column_name::text name, data_type::text type, is_nullable::text nullable
       from information_schema.columns
      where table_schema = 'community_private' and table_name = 'showcase_entries'
      order by ordinal_position`,
  );
  assert.deepEqual(
    columns.rows.map((r) => [r.name, r.type, r.nullable]),
    [
      ['id', 'uuid', 'NO'],
      ['user_id', 'uuid', 'NO'],
      ['content_item_id', 'uuid', 'NO'],
      ['submission_id', 'uuid', 'NO'],
      ['state', 'text', 'NO'],
      ['hidden_at', 'timestamp with time zone', 'YES'],
      ['published_at', 'timestamp with time zone', 'NO'],
    ],
  );
  const defs = (
    await q(
      `select pg_get_constraintdef(oid) def from pg_constraint
        where conrelid = 'community_private.showcase_entries'::regclass`,
    )
  ).rows.map((r) => String(r.def));
  assert.ok(
    defs.some((d) => /UNIQUE \(user_id, content_item_id\)/.test(d)),
    'one per item',
  );
  assert.ok(
    defs.some((d) => /UNIQUE \(submission_id\)/.test(d)),
    'submission unique',
  );
  assert.ok(
    defs.some((d) =>
      /REFERENCES assignment_submissions\(id\) ON DELETE CASCADE|REFERENCES public\.assignment_submissions\(id\) ON DELETE CASCADE/.test(
        d,
      ),
    ),
    'submission cascade',
  );
  assert.ok(
    defs.some((d) => /'visible'.*'hidden'/.test(d)),
    'state check',
  );
  assert.ok(
    defs.some((d) => /hidden_at IS NOT NULL/.test(d)),
    'hidden_at check',
  );
  const index = await q(
    `select pg_get_indexdef(indexrelid) def from pg_index
      where indrelid = 'community_private.showcase_entries'::regclass`,
  );
  assert.ok(
    index.rows.some((r) =>
      /\(state, published_at DESC, id\)/.test(String(r.def)),
    ),
    'listing index',
  );
});

test('#124 A2 A3: showcase_removals and suspensions have their keys and cascades', async () => {
  const pk = async (table: string) =>
    (
      await q(
        `select array_agg(a.attname::text order by k.ord) cols
           from pg_constraint con
           cross join unnest(con.conkey) with ordinality k(attnum, ord)
           join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
          where con.conrelid = to_regclass($1) and con.contype = 'p'`,
        [table],
      )
    ).rows[0]?.cols;
  assert.deepEqual(await pk('community_private.showcase_removals'), [
    'user_id',
    'content_item_id',
  ]);
  assert.deepEqual(await pk('community_private.suspensions'), ['user_id']);
  const fks = await q(
    `select conrelid::regclass::text t, a.attname::text col, confdeltype del
       from pg_constraint con
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
      where con.contype = 'f' and conrelid = any(array[
        'community_private.showcase_removals'::regclass,
        'community_private.suspensions'::regclass])
      order by 1, 2`,
  );
  assert.deepEqual(
    fks.rows.map((r) => [r.t, r.col, r.del]),
    [
      ['community_private.showcase_removals', 'user_id', 'c'],
      ['community_private.suspensions', 'suspended_by', 'n'],
      ['community_private.suspensions', 'user_id', 'c'],
    ],
  );
});

test('#124 A2 D6: showcase_holds keeps one hold per learner and item with a unique entry id; showcase_report_items cascades from its report', async () => {
  const pk = async (table: string) =>
    (
      await q(
        `select array_agg(a.attname::text order by k.ord) cols
           from pg_constraint con
           cross join unnest(con.conkey) with ordinality k(attnum, ord)
           join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
          where con.conrelid = to_regclass($1) and con.contype = 'p'`,
        [table],
      )
    ).rows[0]?.cols;
  assert.deepEqual(await pk('community_private.showcase_holds'), [
    'user_id',
    'content_item_id',
  ]);
  assert.deepEqual(await pk('community_private.showcase_report_items'), [
    'report_id',
  ]);
  const defs = (
    await q(
      `select pg_get_constraintdef(oid) def from pg_constraint
        where conrelid = 'community_private.showcase_holds'::regclass`,
    )
  ).rows.map((r) => String(r.def));
  assert.ok(
    defs.some((d) => /^UNIQUE \(entry_id\)$/.test(d)),
    'entry id unique',
  );
  const fks = await q(
    `select conrelid::regclass::text t, a.attname::text col,
            confrelid::regclass::text ref, confdeltype del
       from pg_constraint con
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
      where con.contype = 'f' and conrelid = any(array[
        'community_private.showcase_holds'::regclass,
        'community_private.showcase_report_items'::regclass])
      order by 1, 2`,
  );
  assert.deepEqual(
    fks.rows.map((r) => [r.t, r.col, r.ref, r.del]),
    [
      ['community_private.showcase_holds', 'user_id', 'auth.users', 'c'],
      ['community_private.showcase_report_items', 'report_id', 'reports', 'c'],
    ],
  );
});

test('#124 A4 A28: moderation_actions is append-only, even for the owner, has no user foreign key and checks action and reason', async () => {
  const fks = await q(
    "select count(*)::int n from pg_constraint where conrelid = 'community_private.moderation_actions'::regclass and contype = 'f'",
  );
  assert.equal(fks.rows[0].n, 0, 'the log outlives accounts');
  const insert = (action: string, reason: string) =>
    q(
      `insert into community_private.moderation_actions (moderator_id, action, target_user_id, reason)
        values ($1, $2, $3, $4)`,
      [randomUUID(), action, randomUUID(), reason],
    );
  await insert('report.dismiss', 'Not a problem');
  for (const action of [
    'entry.hide',
    'entry.remove',
    'member.suspend',
    'entry.restore',
    'member.lift',
  ])
    await insert(action, 'A valid reason');
  await assert.rejects(
    insert('member.ban', 'A valid reason'),
    /violates check constraint/,
  );
  for (const reason of ['ab', ' padded ', 'x'.repeat(501), 'bad\u200breason'])
    await assert.rejects(
      insert('entry.hide', reason),
      /violates check constraint/,
      JSON.stringify(reason),
    );
  for (const statement of [
    "update community_private.moderation_actions set reason = 'Changed reason'",
    'delete from community_private.moderation_actions',
    'truncate community_private.moderation_actions',
    'delete from community_private.moderation_actions where false',
  ])
    await assert.rejects(q(statement), /admin_audit_append_only/, statement);
  const { rows } = await q(
    'select count(*)::int n from community_private.moderation_actions',
  );
  assert.equal(rows[0].n, 6);
});

// --- A5: reports ------------------------------------------------------------------------

test('#124 A5 A28: reports takes showcase_entry reports only with target_ref, member reports only without, and dedupes open showcase reports', async () => {
  const reporter = await member('charlie_3');
  const reported = await member('delta_four');
  const entry = randomUUID();
  const report = (kind: string, ref: string | null) =>
    q(
      `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, target_kind, target_ref)
        values ($1, $2, 'delta_four', 'spam', $3, $4)`,
      [reporter, reported, kind, ref],
    );
  await assert.rejects(
    report('showcase_entry', null),
    /violates check constraint/,
    'no ref',
  );
  await assert.rejects(
    report('member', entry),
    /violates check constraint/,
    'member with ref',
  );
  await assert.rejects(
    report('comment', entry),
    /violates check constraint/,
    'unknown kind',
  );
  await report('showcase_entry', entry);
  await assert.rejects(
    report('showcase_entry', entry),
    /duplicate key|unique/,
    'one open per entry',
  );
  await report('showcase_entry', randomUUID());
  await report('member', null);
  await q(
    "update public.reports set state = 'dismissed', resolved_at = now() where target_ref = $1",
    [entry],
  );
  await report('showcase_entry', entry);
  const index = await q(
    "select pg_get_indexdef(to_regclass('public.reports_open_showcase')::oid) def",
  );
  assert.match(
    String(index.rows[0].def),
    /UNIQUE INDEX reports_open_showcase ON public\.reports USING btree \(reporter_id, target_ref\) WHERE \(\(state = 'open'::text\) AND \(target_kind = 'showcase_entry'::text\)\)/,
  );
});

test('#124 A5: the report checks are replaced and nothing else on reports changes', async () => {
  const now = await reportConstraints();
  const old = reportConstraintsBefore.map((r) => String(r.def));
  const fresh = now.map((r) => String(r.def));
  assert.equal(
    now.length,
    reportConstraintsBefore.length,
    'same number of checks',
  );
  const gone = old.filter((d) => !fresh.includes(d));
  const added = fresh.filter((d) => !old.includes(d));
  assert.equal(gone.length, 2, gone.join(' | '));
  assert.ok(
    gone.some((d) =>
      /target_kind = 'member'::text|ARRAY\['member'::text\]/.test(d),
    ),
  );
  assert.equal(added.length, 2, added.join(' | '));
  assert.ok(added.some((d) => /'showcase_entry'/.test(d)));
  assert.ok(added.some((d) => /target_ref IS NULL/.test(d)));
});

// --- A7-A10: functions --------------------------------------------------------------------

test('#124 A7-A10 A28: every new function is a security definer with an empty search_path; only elzero_api executes the 11, and nobody the helpers', async () => {
  for (const signature of [...granted, ...helpers]) {
    const info = await fnInfo(signature);
    assert.ok(info, `${signature} exists`);
    assert.equal(info.definer, true, `${signature} security definer`);
    assert.deepEqual(
      info.config,
      ['search_path=""'],
      `${signature} search_path`,
    );
    assert.doesNotMatch(
      String(info.acl ?? ''),
      /(^|[{,])=X/,
      `${signature} no PUBLIC execute`,
    );
    for (const role of roles) {
      const { rows } = await q(
        `select has_function_privilege($1, $2, 'EXECUTE') ok`,
        [role, signature],
      );
      assert.equal(
        rows[0].ok,
        role === 'elzero_api' && granted.includes(signature),
        `${role} executes ${signature}`,
      );
    }
  }
  for (const signature of [
    'community_private.check_moderator(uuid)',
    'community_private.suspended(uuid)',
  ])
    assert.equal((await fnInfo(signature)).vol, 's', `${signature} stable`);
  const usage = await q(
    "select r.role, has_schema_privilege(r.role, 'community_private', 'USAGE') ok from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) r(role)",
  );
  assert.deepEqual(
    usage.rows.map((r) => [r.role, r.ok]),
    roles.map((role) => [role, role === 'elzero_api']),
  );
});

test('#124 A9 D7: no community_private function outputs reporter_id, reported_user_id or user_id; only moderation_queue outputs report text', async () => {
  const { rows } = await q(
    `select p.proname::text name, coalesce(p.proargnames, '{}')::text[] args,
            coalesce(p.proargmodes, '{}')::text[] modes
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'community_private'`,
  );
  const outputs = (row: Row) =>
    (row.args as string[]).filter((_, i) =>
      ['o', 't', 'b'].includes((row.modes as string[])[i]),
    );
  for (const row of rows)
    for (const column of outputs(row))
      assert.ok(
        !['reporter_id', 'reported_user_id', 'user_id'].includes(column),
        `${String(row.name)} outputs ${column}`,
      );
  const queue = rows.find((r) => r.name === 'moderation_queue');
  assert.ok(queue, 'moderation_queue');
  assert.deepEqual(outputs(queue), [
    'report_id',
    'created_at',
    'target_kind',
    'report_reason',
    'report_details',
    'reported_alias',
    'current_alias',
    'entry_id',
    'entry_title_ar',
    'entry_title_en',
    'entry_url',
    'entry_state',
    'open_reports',
    'member_suspended',
  ]);
  const holds = rows.find((r) => r.name === 'moderation_holds');
  assert.deepEqual(holds && outputs(holds), [
    'kind',
    'entry_id',
    'alias',
    'title_ar',
    'title_en',
    'since',
  ]);
  const list = rows.find((r) => r.name === 'showcase_list');
  assert.deepEqual(list && outputs(list), [
    'entry_id',
    'alias',
    'title_ar',
    'title_en',
    'url',
    'published_at',
    'mine',
  ]);
  const mine = rows.find((r) => r.name === 'showcase_mine');
  assert.deepEqual(mine && outputs(mine), [
    'submission_id',
    'title_ar',
    'title_en',
    'reviewed_at',
    'entry_id',
    'entry_state',
    'published_at',
    'removed',
  ]);
});

test('#124 A9: writes hold the moderator grant for share before locking the report', async () => {
  const def = async (signature: string) =>
    String(
      (await q('select pg_get_functiondef(to_regprocedure($1)) d', [signature]))
        .rows[0].d,
    );
  assert.match(
    await def('community_private.hold_moderator(uuid)'),
    /for\s+share/i,
  );
  assert.match(
    await def('community_private.hold_moderator(uuid)'),
    /role_grants/,
  );
  assert.match(
    await def('community_private.check_moderator(uuid)'),
    /'moderator'/,
  );
  for (const signature of [
    'community_private.moderate(uuid, uuid, text, text)',
    'community_private.restore_entry(uuid, uuid, text)',
    'community_private.lift_suspension(uuid, text, text)',
  ]) {
    const body = await def(signature);
    const hold = body.search(/hold_moderator\s*\(/);
    const lock = body.search(/for\s+update/i);
    assert.ok(hold >= 0, `${signature} holds the grant`);
    assert.ok(lock < 0 || hold < lock, `${signature}: grant before row locks`);
  }
  // Hide and remove take the learner's advisory lock after the report and
  // before the entry; publish takes it before reading the entry, so the two
  // never interleave.
  const moderateBody = await def(
    'community_private.moderate(uuid, uuid, text, text)',
  );
  const reportLock = moderateBody.search(
    /from public\.reports r[^;]*for update/i,
  );
  const advisory = moderateBody.search(/pg_advisory_xact_lock/);
  const entryLock = moderateBody.search(
    /from community_private\.showcase_entries e[^;]*for update/i,
  );
  assert.ok(reportLock >= 0 && advisory > reportLock, 'report, then learner');
  assert.ok(entryLock > advisory, 'learner, then entry');
  const publishBody = await def(
    'community_private.showcase_publish(uuid, uuid)',
  );
  const publishLock = publishBody.search(/pg_advisory_xact_lock/);
  assert.ok(publishLock >= 0, 'publish takes the learner lock');
  assert.ok(
    publishLock < publishBody.search(/showcase_removals/) &&
      publishLock < publishBody.search(/showcase_holds/) &&
      publishLock <
        publishBody.search(/from community_private\.showcase_entries/),
    'publish locks the learner before its checks',
  );
  assert.equal(
    moderateBody.match(/'community_private\.showcase:'/g)?.length,
    1,
  );
  assert.ok(publishBody.includes("'community_private.showcase:'"), 'same key');
  const restoreBody = await def(
    'community_private.restore_entry(uuid, uuid, text)',
  );
  assert.ok(
    restoreBody.search(/showcase_entries e[^;]*for update/i) <
      restoreBody.search(/showcase_holds/),
    'restore: entry, then hold',
  );
  const unpublishBody = await def(
    'community_private.showcase_unpublish(uuid, uuid)',
  );
  assert.doesNotMatch(
    unpublishBody,
    /is_member/,
    'unpublish needs no membership',
  );
  assert.doesNotMatch(unpublishBody, /showcase_holds/, 'unpublish keeps holds');
  for (const signature of [
    'community_private.moderation_queue(uuid, integer, integer)',
    'community_private.moderation_holds(uuid)',
  ])
    assert.match(
      await def(signature),
      /check_moderator\s*\(/,
      `${signature} checks the grant`,
    );
});

// --- The reversal (spec, after A11) -----------------------------------------------------

const functionText = (text: string, start: string) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, start);
  return text.slice(from, text.indexOf('\n$$;', from) + 4);
};

test('#124 reversal: the pause revokes the 11 functions; the community keeps working and suspensions keep applying', async () => {
  const d = await databaseAt(idx);
  try {
    const before = await catalog(d);
    await d.client.exec(
      `revoke execute on function ${granted.join(', ')} from elzero_api;`,
    );
    for (const signature of granted) {
      const { rows } = await q(
        `select has_function_privilege('elzero_api', $1, 'EXECUTE') ok`,
        [signature],
        d,
      );
      assert.equal(rows[0].ok, false, signature);
    }
    for (const signature of granted0023) {
      const { rows } = await q(
        `select has_function_privilege('elzero_api', $1, 'EXECUTE') ok`,
        [signature],
        d,
      );
      assert.equal(rows[0].ok, true, signature);
    }
    const suspended = await member('foxtrot_6', d);
    await q(
      'insert into community_private.suspensions (user_id) values ($1)',
      [suspended],
      d,
    );
    const check = await q(
      'select community_private.is_member($1) ok',
      [suspended],
      d,
    );
    assert.equal(check.rows[0].ok, false, 'a suspension still applies');
    await d.client.exec('delete from community_private.suspensions;');
    const lifted = await q(
      'select community_private.is_member($1) ok',
      [suspended],
      d,
    );
    assert.equal(lifted.rows[0].ok, true, 'clearing suspensions lifts them');
    await d.client.exec(
      `grant execute on function ${granted.join(', ')} to elzero_api;`,
    );
    assert.deepEqual(await catalog(d), before, 'restored');
  } finally {
    await d.close();
  }
});

test('#124 reversal: full removal gives back the catalog before 0039 and keeps member reports', async () => {
  const d = await databaseAt(idx);
  const reference = await databaseAt(idx - 1);
  try {
    const a = await member('golf_seven', d);
    const b = await member('hotel_eight', d);
    await memberReport(a, b, 'hotel_eight', d);
    await q(
      `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, target_kind, target_ref)
        values ($1, $2, 'hotel_eight', 'spam', 'showcase_entry', $3)`,
      [a, b, randomUUID()],
      d,
    );
    const v23 = readFileSync(
      `${migrationsFolder}/0023_community_friends.sql`,
      'utf8',
    );
    const orReplace = (text: string) =>
      text.replace(/^create function/, 'create or replace function');
    const current = await reportConstraints(d);
    const changed = current.filter(
      (r) => !reportConstraintsBefore.some((o) => o.def === r.def),
    );
    const restoreChecks = reportConstraintsBefore
      .filter((o) => !current.some((r) => r.def === o.def))
      .map(
        (o) =>
          `alter table public.reports add constraint ${String(o.name)} ${String(o.def)};`,
      );
    const down = [
      'begin;',
      orReplace(
        functionText(v23, 'create function community_private.is_member('),
      ),
      orReplace(
        functionText(v23, 'create function community_private.leaderboard_for('),
      ),
      ...[
        'showcase_list(uuid, integer, integer)',
        'showcase_mine(uuid)',
        'showcase_publish(uuid, uuid)',
        'showcase_unpublish(uuid, uuid)',
        'report_showcase_entry(uuid, uuid, text, text)',
        'suspended(uuid)',
        'moderation_queue(uuid, integer, integer)',
        'moderate(uuid, uuid, text, text)',
        'moderation_holds(uuid)',
        'restore_entry(uuid, uuid, text)',
        'lift_suspension(uuid, text, text)',
        'check_moderator(uuid)',
        'hold_moderator(uuid)',
        'passed_project(uuid, uuid)',
      ].map((s) => `drop function community_private.${s};`),
      'drop table community_private.moderation_actions, community_private.suspensions, community_private.showcase_report_items, community_private.showcase_holds, community_private.showcase_removals, community_private.showcase_entries;',
      "delete from public.reports where target_kind = 'showcase_entry';",
      'drop index public.reports_open_showcase;',
      ...changed.map(
        (r) => `alter table public.reports drop constraint ${String(r.name)};`,
      ),
      ...restoreChecks,
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
      'commit;',
    ].join('\n');
    await d.client.exec(down);
    assert.deepEqual(await catalog(d), await catalog(reference), 'catalog');
    const left = await q('select target_kind from public.reports', [], d);
    assert.deepEqual(
      left.rows,
      [{ target_kind: 'member' }],
      'member reports stay',
    );
  } finally {
    await d.close();
    await reference.close();
  }
});
