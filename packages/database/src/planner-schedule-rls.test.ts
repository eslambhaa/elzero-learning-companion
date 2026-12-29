import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.js';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #84 part 84c, Part A (spec .abdy/jobs/84c/spec.md A1-A6 and A33, with the
// reversal given after A6). Migration 0038_planner_schedule adds
// public.study_week_plans (learner-written under RLS),
// public.lesson_review_schedule and public.learner_milestones (written only
// through planner_private, by elzero_api), the schema planner_private with
// save_review, record_milestones and the trigger function
// clear_review_schedule, and the trigger lesson_notes_review_cleared on
// public.lesson_notes.
//
// 0036 and 0037 are taken by open PRs (#192, #191), so this branch may not
// have them yet. The database is migrated to everything numbered below 0038,
// learner rows are written, the catalog and every row are recorded, hostile
// default privileges are set (as in code-drafts-rls.test.ts) and 0038 is
// applied alone.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number; breakpoints?: boolean };
type Tx = Parameters<Parameters<Db['client']['transaction']>[0]>[0];

let database: Db;
const q = (text: string, params: unknown[] = [], d: Db = database) =>
  d.client.query<Row>(text, params);

const tag = '0038_planner_schedule';
const idx = 38;
const when = 1766966400000;
// The entries around 0038 on the integration branch: each must match, and
// only 0039_project_showcase (#124), 0040_placement_practical (#117), 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41)
// follow 0038.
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
const fiveRoles = ['public', ...roles] as const;
const plans = 'public.study_week_plans';
const reviews = 'public.lesson_review_schedule';
const milestones = 'public.learner_milestones';
const saveReview =
  'planner_private.save_review(uuid, text, integer, integer, date, date)';
const recordMilestones =
  'planner_private.record_milestones(uuid, integer[], text)';
const clearReview = 'planner_private.clear_review_schedule()';
const guard = 'public.learner_milestones_guard()';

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
  const dir = await mkdtemp(join(tmpdir(), `elzero-planner-${last}-`));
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

// Every relation, column ACL, policy, schema ACL, function, index and
// trigger, as text (the code-drafts-rls.test.ts method), plus constraints.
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

// Every row of every table that exists, as text (content-removal-rls).
async function allRows(d: Db = database, only?: string[]) {
  const { rows: tables } = await q(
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
  for (const { name } of tables) {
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

let catalogBefore: string[];
let rowsBefore: Record<string, string[]>;
let tablesBefore: string[];

async function newUser(d: Db = database) {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id], d);
  return id;
}
// A published front-end version with lessons, so save_note and get_lesson
// work (the habits.test.ts seed).
async function seedContent(d: Db) {
  const id = async (text: string, params: unknown[]) =>
    String((await q(text, params, d)).rows[0].id);
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  const version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
    [track],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en, title_ar)
      values ($1, 'html', 1, 'html', 'html-ar') returning id`,
    [version],
  );
  let position = 0;
  for (const lesson of ['html.lesson-01', 'html.lesson-02', 'html.lesson-03'])
    await q(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en, title_ar)
        values ($1, $2, $3, 'lesson', $4, $3, 'عنوان ' || $3)`,
      [stage, version, lesson, ++position],
      d,
    );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
    d,
  );
}
const note = (
  user: string,
  key: string,
  reviewLater: boolean,
  d: Db = database,
) =>
  q(
    `insert into public.lesson_notes (user_id, lesson_key, body, version, review_later)
      values ($1, $2, 'note', 1, $3)`,
    [user, key, reviewLater],
    d,
  );

before(async () => {
  database = await databaseAt(idx - 1);
  await seedContent(database);
  // Rows of the tables 0038 touches or reads, written before it.
  const { userA, userB } = database;
  await note(userA, 'html.lesson-01', true);
  await note(userA, 'html.lesson-02', false);
  await note(userB, 'html.lesson-01', true);
  await q(
    `insert into public.user_preferences (user_id, locale, time_zone, daily_minutes_goal, daily_tasks_goal)
      values ($1, 'ar', 'Africa/Cairo', 60, 2)`,
    [userA],
  );
  await q(
    `insert into public.streak_days (user_id, attributed_date, source_kind, source_ref,
        event_at, event_timezone, rule_version, grace)
      values ($1, '2026-12-20', 'lesson', 'seed-1', '2026-12-20T10:00:00Z', 'UTC', 1, false)`,
    [userA],
  );
  catalogBefore = await catalog();
  rowsBefore = await allRows();
  tablesBefore = Object.keys(rowsBefore);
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
  user?: string,
  d: Db = database,
) {
  return d.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    if (user)
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: user, role: 'authenticated' }),
      ]);
    return run(tx);
  });
}
const asLearner = <T>(user: string, run: (tx: Tx) => Promise<T>) =>
  as('authenticated', run, user);
const learnerRows = (user: string, statement: string, params: unknown[] = []) =>
  asLearner(user, async (tx) => (await tx.query<Row>(statement, params)).rows);

type Review = {
  outcome: string;
  item?: { step: number; dueOn: string | null; lastReviewedOn: string | null };
};
const callReview = async (
  user: string | null,
  key: string | null,
  expected: number | null,
  next: number | null,
  dueOn: string | null,
  reviewedOn: string | null,
  d: Db = database,
) =>
  as(
    'elzero_api',
    async (tx) =>
      (
        await tx.query<{ r: Review }>(
          `select planner_private.save_review($1::uuid, $2::text, $3::integer, $4::integer, $5::date, $6::date) r`,
          [user, key, expected, next, dueOn, reviewedOn],
        )
      ).rows[0].r,
    undefined,
    d,
  );
const callRecord = (
  user: string | null,
  thresholds: number[] | null,
  label: string | null,
  d: Db = database,
) =>
  as(
    'elzero_api',
    (tx) =>
      tx.query(
        'select planner_private.record_milestones($1::uuid, $2::integer[], $3::text)',
        [user, thresholds, label],
      ),
    undefined,
    d,
  );
const callSaveNote = (
  user: string,
  key: string,
  body: string,
  reviewLater: boolean,
  base: number,
) =>
  as('elzero_api', async (tx) => {
    const { rows } = await tx.query<{ r: { outcome: string } }>(
      'select lesson_notes_private.save_note($1::uuid, $2::text, $3::text, $4::boolean, $5::integer) r',
      [user, key, body, reviewLater, base],
    );
    return rows[0].r;
  });
const scheduleOf = async (user: string, key: string, d: Db = database) =>
  (
    await q(
      `select step, to_char(due_on, 'YYYY-MM-DD') due, to_char(last_reviewed_on, 'YYYY-MM-DD') last
         from public.lesson_review_schedule where user_id = $1 and lesson_key = $2`,
      [user, key],
      d,
    )
  ).rows;

// --- A6: journal and file ---------------------------------------------------------

test(`#84c A6 A33: journal has ${tag} once, idx ${idx}, when ${when}, last, with breakpoints`, () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, `one ${tag} entry`);
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx);
  assert.equal(entry.when, when);
  assert.equal(entry.breakpoints, true);
  const later = entries.filter((e) => e.idx > idx);
  assert.ok(
    later.every((e) => allowed[e.idx] === e.tag),
    'only 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects follow 0038',
  );
  for (const e of entries)
    if (allowed[e.idx] !== undefined)
      assert.equal(e.tag, allowed[e.idx], `idx ${e.idx}`);
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < idx),
    'no other entry numbered 0038 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('#84c A5 A6: the file has a header with the down path, breakpoints and only planned statements', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^[^-\n]/m));
  assert.match(header, /down[- ]path|revers/i, 'the down path');
  assert.ok(
    sql.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the migration record line',
  );
  assert.match(sql, /^--> statement-breakpoint$/m);
  const statements = statementsOnly(sql);
  for (const name of [
    plans,
    reviews,
    milestones,
    'planner_private.save_review',
    'planner_private.record_milestones',
    'planner_private.clear_review_schedule',
    'public.learner_milestones_guard',
    'lesson_notes_review_cleared',
  ])
    assert.ok(statements.includes(name), name);
  assert.match(statements, /\bsecurity\s+definer\b/i);
  assert.match(statements, /set\s+search_path\s*=\s*''/i);
  assert.doesNotMatch(statements, /\bdrop\b/i, 'no drop');
  assert.doesNotMatch(
    statements,
    /\bcreate\s+or\s+replace\b/i,
    'no existing function replaced',
  );
  for (const match of statements.matchAll(
    /\bon\s+all\s+\w+\s+in\s+schema\s+(\w+)/gi,
  ))
    assert.equal(match[1], 'planner_private', `schema-wide: ${match[0]}`);
  for (const match of statements.matchAll(/\balter\s+table\s+([\w.]+)/gi))
    assert.ok(
      [plans, reviews, milestones].includes(match[1]),
      `alter table only on new tables: ${match[1]}`,
    );
  assert.doesNotMatch(statements, /\breview_queue\b/i, 'no review_queue table');
});

test('#84c A6: the Drizzle schema declares the three tables with their columns', () => {
  const tables = new Map<string, string[]>();
  for (const value of Object.values(schema))
    if (is(value, PgTable)) {
      const config = getTableConfig(value);
      tables.set(
        `${config.schema ?? 'public'}.${config.name}`,
        config.columns.map((c) => c.name),
      );
    }
  assert.deepEqual(tables.get(plans)?.sort(), [
    'minutes',
    'updated_at',
    'user_id',
  ]);
  assert.deepEqual(tables.get(reviews)?.sort(), [
    'created_at',
    'due_on',
    'last_reviewed_on',
    'lesson_key',
    'step',
    'updated_at',
    'user_id',
  ]);
  assert.deepEqual(tables.get(milestones)?.sort(), [
    'recorded_at',
    'threshold',
    'user_id',
    'version_label',
  ]);
});

// --- A5: nothing else changes --------------------------------------------------------

test('#84c A5: 0038 changes no existing object, under hostile default privileges', async () => {
  const now = await catalog();
  const removed = catalogBefore.filter((entry) => !now.includes(entry));
  assert.deepEqual(removed, [], 'no existing object changed');
  const added = now.filter((entry) => !catalogBefore.includes(entry));
  assert.ok(added.length > 0);
  for (const entry of added)
    assert.match(
      entry,
      /study_week_plans|lesson_review_schedule|learner_milestones|planner_private|lesson_notes_review_cleared/,
      `only 0038 objects: ${entry}`,
    );
  // The one object on an existing table is the trigger.
  const onExisting = added.filter((entry) =>
    /^(trigger|policy|constraint|index|col|rel) (public\.)?(?!study_week_plans|lesson_review_schedule|learner_milestones)\w+[ .]/.test(
      entry,
    ),
  );
  assert.equal(onExisting.length, 1, onExisting.join(' | '));
  assert.match(
    onExisting[0],
    /^trigger (public\.)?lesson_notes lesson_notes_review_cleared /,
  );
});

test('#84c A5: applying 0038 writes, changes and deletes no row, and backfills nothing', async () => {
  assert.deepEqual(await allRows(database, tablesBefore), rowsBefore);
  const fresh = await databaseAt(idx - 1);
  try {
    await note(fresh.userA, 'html.lesson-01', true, fresh);
    const dir = await upTo(idx);
    try {
      await migrate(fresh.db, { migrationsFolder: dir });
    } finally {
      await rm(dir, { force: true, recursive: true });
    }
    for (const table of [plans, reviews, milestones]) {
      const { rows } = await q(
        `select count(*)::int n from ${table}`,
        [],
        fresh,
      );
      assert.equal(rows[0].n, 0, `${table} starts empty`);
    }
  } finally {
    await fresh.close();
  }
});

// --- A1: study_week_plans --------------------------------------------------------------

const tableInfo = async (table: string) => {
  const [name] = table.split('.').slice(1);
  const columns = await q(
    `select column_name::text name, data_type::text type, is_nullable::text nullable
       from information_schema.columns
      where table_schema = 'public' and table_name = $1
      order by ordinal_position`,
    [name],
  );
  const rls = await q(
    `select relrowsecurity rls, relforcerowsecurity forced from pg_class where oid = to_regclass($1)`,
    [table],
  );
  const pk = await q(
    `select array_agg(a.attname::text order by k.ord) cols
       from pg_constraint con
       cross join unnest(con.conkey) with ordinality k(attnum, ord)
       join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum
      where con.conrelid = to_regclass($1) and con.contype = 'p'`,
    [table],
  );
  const policies = await q(
    `select polname::text name, polcmd::text cmd,
            (select array_agg(rolname::text order by rolname) from pg_roles r where r.oid = any(polroles)) roles,
            0 = any(polroles) to_public
       from pg_policy where polrelid = to_regclass($1) order by polname`,
    [table],
  );
  return {
    columns: columns.rows.map((r) => [r.name, r.type, r.nullable]),
    rls: rls.rows[0],
    pk: pk.rows[0]?.cols,
    policies: policies.rows,
  };
};
const privilege = async (role: string, table: string, kind: string) =>
  (await q('select has_table_privilege($1, $2, $3) ok', [role, table, kind]))
    .rows[0].ok as boolean;

test('#84c A1: study_week_plans has its columns, forced RLS, four own-row policies for authenticated and no owner policy', async () => {
  const info = await tableInfo(plans);
  assert.deepEqual(info.columns, [
    ['user_id', 'uuid', 'NO'],
    ['minutes', 'ARRAY', 'NO'],
    ['updated_at', 'timestamp with time zone', 'NO'],
  ]);
  assert.deepEqual(info.rls, { rls: true, forced: true });
  assert.deepEqual(info.pk, ['user_id']);
  assert.deepEqual(
    info.policies.map((p) => [p.name, p.cmd, p.roles, p.to_public]),
    [
      ['study_week_plans_delete_own', 'd', ['authenticated'], false],
      ['study_week_plans_insert_own', 'a', ['authenticated'], false],
      ['study_week_plans_select_own', 'r', ['authenticated'], false],
      ['study_week_plans_update_own', 'w', ['authenticated'], false],
    ],
  );
  const type = await q(
    `select format_type(atttypid, atttypmod) t from pg_attribute
      where attrelid = to_regclass($1) and attname = 'minutes'`,
    [plans],
  );
  assert.equal(type.rows[0].t, 'integer[]');
});

test('#84c A1: only authenticated has select, insert, update and delete on study_week_plans', async () => {
  for (const role of roles)
    for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
      assert.equal(
        await privilege(role, plans, kind),
        role === 'authenticated',
        `${role} ${kind}`,
      );
  for (const role of roles)
    assert.equal(await privilege(role, plans, 'TRUNCATE'), false, role);
  const acl = await q(
    'select relacl::text acl from pg_class where oid = to_regclass($1)',
    [plans],
  );
  assert.doesNotMatch(
    String(acl.rows[0].acl),
    /(^|[{,])=/,
    'nothing for PUBLIC',
  );
});

test('#84c A1 A33: the minutes check refuses 6 or 8 days, a null, -5, 485 and two dimensions, and takes 0 to 480', async () => {
  const user = await newUser();
  const refused = [
    'array[0,0,0,0,0,0]',
    'array[0,0,0,0,0,0,0,0]',
    'array[0,0,null,0,0,0,0]',
    'array[-5,0,0,0,0,0,0]',
    'array[485,0,0,0,0,0,0]',
    "'{{0,0,0,0,0,0,0}}'::integer[]",
    "'{}'::integer[]",
  ];
  for (const value of refused)
    await assert.rejects(
      q(
        `insert into public.study_week_plans (user_id, minutes) values ($1, ${value})`,
        [user],
      ),
      /violates check constraint/,
      value,
    );
  await q(
    'insert into public.study_week_plans (user_id, minutes) values ($1, array[0,480,60,60,60,60,0])',
    [user],
  );
  await assert.rejects(
    q(
      'insert into public.study_week_plans (user_id, minutes) values ($1, array[0,0,0,0,0,0,0])',
      [user],
    ),
    /duplicate key|unique/,
    'one row per learner',
  );
});

test('#84c A1 A33: a learner writes and reads only their own week plan', async () => {
  const a = await newUser();
  const b = await newUser();
  const week = '{30,30,30,30,30,0,0}';
  await asLearner(a, (tx) =>
    tx.query(
      'insert into public.study_week_plans (user_id, minutes) values ($1, $2)',
      [a, week],
    ),
  );
  await asLearner(a, (tx) =>
    tx.query(
      "update public.study_week_plans set minutes = '{60,60,60,60,60,0,0}', updated_at = now() where user_id = $1",
      [a],
    ),
  );
  assert.deepEqual(
    (await learnerRows(a, 'select minutes from public.study_week_plans')).map(
      (r) => r.minutes,
    ),
    [[60, 60, 60, 60, 60, 0, 0]],
  );
  assert.deepEqual(
    await learnerRows(
      b,
      'select * from public.study_week_plans where user_id = $1',
      [a],
    ),
    [],
    'B reads nothing of A',
  );
  await assert.rejects(
    asLearner(b, (tx) =>
      tx.query(
        'insert into public.study_week_plans (user_id, minutes) values ($1, $2)',
        [a, week],
      ),
    ),
    /row-level security|duplicate key/,
    'B cannot write a row for A',
  );
  await assert.rejects(
    asLearner(b, (tx) =>
      tx.query(
        'insert into public.study_week_plans (user_id, minutes) values ($1, $2)',
        [randomUUID(), week],
      ),
    ),
    /row-level security|foreign key/,
  );
  const touched = await asLearner(b, async (tx) => {
    const updated = await tx.query(
      "update public.study_week_plans set minutes = '{0,0,0,0,0,0,0}' where user_id = $1",
      [a],
    );
    const deleted = await tx.query(
      'delete from public.study_week_plans where user_id = $1',
      [a],
    );
    return [updated.affectedRows, deleted.affectedRows];
  });
  assert.deepEqual(touched, [0, 0], 'B updates and deletes nothing of A');
  await assert.rejects(
    asLearner(a, (tx) =>
      tx.query(
        'update public.study_week_plans set user_id = $1 where user_id = $2',
        [b, a],
      ),
    ),
    /row-level security/,
    'A cannot move the row to B',
  );
  await asLearner(a, (tx) =>
    tx.query('delete from public.study_week_plans where user_id = $1', [a]),
  );
  const left = await q(
    'select count(*)::int n from public.study_week_plans where user_id = $1',
    [a],
  );
  assert.equal(left.rows[0].n, 0, 'A deletes their own plan');
});

// --- A2: lesson_review_schedule --------------------------------------------------------

test('#84c A2: lesson_review_schedule has its columns, forced RLS, the composite key, the cascading note key and the step check', async () => {
  const info = await tableInfo(reviews);
  assert.deepEqual(info.columns, [
    ['user_id', 'uuid', 'NO'],
    ['lesson_key', 'text', 'NO'],
    ['step', 'smallint', 'NO'],
    ['due_on', 'date', 'NO'],
    ['last_reviewed_on', 'date', 'YES'],
    ['created_at', 'timestamp with time zone', 'NO'],
    ['updated_at', 'timestamp with time zone', 'NO'],
  ]);
  assert.deepEqual(info.rls, { rls: true, forced: true });
  assert.deepEqual(info.pk, ['user_id', 'lesson_key']);
  const fk = await q(
    `select confrelid::regclass::text target, confdeltype del
       from pg_constraint where conrelid = to_regclass($1) and contype = 'f'`,
    [reviews],
  );
  assert.deepEqual(
    fk.rows.map((r) => [r.target, r.del]),
    [['lesson_notes', 'c']],
  );
  assert.equal(
    info.policies.some(
      (p) => p.cmd === 'r' && (p.roles as string[]).includes('authenticated'),
    ),
    true,
    'a select-own policy for authenticated',
  );
  assert.equal(info.policies.length, 2, 'select-own and the owner policy');
  const user = await newUser();
  await note(user, 'html.lesson-01', true);
  for (const step of [-1, 11])
    await assert.rejects(
      q(
        `insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on)
          values ($1, 'html.lesson-01', $2, '2026-12-22')`,
        [user, step],
      ),
      /violates check constraint/,
      `step ${step}`,
    );
  await assert.rejects(
    q(
      `insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on)
        values ($1, 'html.lesson-09', 0, '2026-12-22')`,
      [user],
    ),
    /foreign key/,
    'needs the note row',
  );
});

test('#84c A2 A33: authenticated reads every column of its own schedule rows and writes none', async () => {
  for (const column of [
    'user_id',
    'lesson_key',
    'step',
    'due_on',
    'last_reviewed_on',
    'created_at',
    'updated_at',
  ]) {
    const { rows } = await q(
      `select has_column_privilege('authenticated', $1, $2, 'SELECT') ok`,
      [reviews, column],
    );
    assert.equal(rows[0].ok, true, column);
  }
  for (const role of roles) {
    for (const kind of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'])
      assert.equal(
        await privilege(role, reviews, kind),
        false,
        `${role} ${kind}`,
      );
    const select = await q(
      `select has_any_column_privilege($1, $2, 'SELECT') ok`,
      [role, reviews],
    );
    assert.equal(select.rows[0].ok, role === 'authenticated', `${role} SELECT`);
  }
  const a = await newUser();
  const b = await newUser();
  await note(a, 'html.lesson-01', true);
  await q(
    `insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on)
      values ($1, 'html.lesson-01', 2, '2026-12-30')`,
    [a],
  );
  assert.deepEqual(
    (
      await learnerRows(a, 'select step from public.lesson_review_schedule')
    ).map((r) => r.step),
    [2],
  );
  assert.deepEqual(
    await learnerRows(
      b,
      'select * from public.lesson_review_schedule where user_id = $1',
      [a],
    ),
    [],
  );
  for (const statement of [
    "insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on) values ($1, 'html.lesson-01', 0, '2026-12-22')",
    'update public.lesson_review_schedule set step = 5 where user_id = $1',
    'delete from public.lesson_review_schedule where user_id = $1',
  ])
    await assert.rejects(
      asLearner(a, (tx) => tx.query(statement, [a])),
      /permission denied/,
      statement,
    );
});

// --- A3: learner_milestones --------------------------------------------------------------

test('#84c A3: learner_milestones has its columns, checks, key, forced RLS and select-only for authenticated', async () => {
  const info = await tableInfo(milestones);
  assert.deepEqual(info.columns, [
    ['user_id', 'uuid', 'NO'],
    ['threshold', 'smallint', 'NO'],
    ['version_label', 'text', 'NO'],
    ['recorded_at', 'timestamp with time zone', 'NO'],
  ]);
  assert.deepEqual(info.rls, { rls: true, forced: true });
  assert.deepEqual(info.pk, ['user_id', 'threshold']);
  assert.equal(info.policies.length, 2, 'select-own and the owner policy');
  for (const role of roles) {
    assert.equal(
      await privilege(role, milestones, 'SELECT'),
      role === 'authenticated',
      role,
    );
    for (const kind of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'])
      assert.equal(
        await privilege(role, milestones, kind),
        false,
        `${role} ${kind}`,
      );
  }
  const user = await newUser();
  for (const [threshold, label] of [
    [30, 'v1'],
    [0, 'v1'],
    [10, ''],
    [10, 'x'.repeat(101)],
  ] as const)
    await assert.rejects(
      q(
        'insert into public.learner_milestones (user_id, threshold, version_label) values ($1, $2, $3)',
        [user, threshold, label],
      ),
      /violates check constraint/,
      `${threshold} ${label.length}`,
    );
  await q(
    'insert into public.learner_milestones (user_id, threshold, version_label) values ($1, 100, $2)',
    [user, 'x'.repeat(100)],
  );
});

test('#84c A3 A33: learner_milestones refuses update, direct delete and truncate, even for the owner', async () => {
  const user = await newUser();
  await q(
    "insert into public.learner_milestones (user_id, threshold, version_label) values ($1, 10, 'v1')",
    [user],
  );
  await assert.rejects(
    q(
      "update public.learner_milestones set version_label = 'v2' where user_id = $1",
      [user],
    ),
    /milestones_immutable/,
  );
  await assert.rejects(
    q('delete from public.learner_milestones where user_id = $1', [user]),
    /milestone/i,
    'direct delete',
  );
  await assert.rejects(
    database.client.transaction(async (tx) => {
      await tx.exec('truncate public.learner_milestones');
    }),
    /milestone/i,
    'truncate',
  );
  const { rows } = await q(
    'select count(*)::int n from public.learner_milestones where user_id = $1',
    [user],
  );
  assert.equal(rows[0].n, 1);
  for (const role of fiveRoles) {
    if (role === 'public') continue;
    const fn = await q(`select has_function_privilege($1, $2, 'EXECUTE') ok`, [
      role,
      guard,
    ]);
    assert.equal(fn.rows[0].ok, false, `${role} executes the guard`);
  }
  const acl = await q(
    'select coalesce(proacl::text, $2) acl from pg_proc where oid = to_regprocedure($1)',
    [guard, ''],
  );
  assert.doesNotMatch(
    String(acl.rows[0].acl),
    /(^|[{,])=X/,
    'no PUBLIC execute',
  );
});

test('#84c A1-A3 A33: learner B reads no row of A in any of the three tables', async () => {
  const a = await newUser();
  const b = await newUser();
  await note(a, 'html.lesson-02', true);
  await q(
    "insert into public.study_week_plans (user_id, minutes) values ($1, '{5,5,5,5,5,5,5}')",
    [a],
  );
  await q(
    "insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on) values ($1, 'html.lesson-02', 1, '2026-12-23')",
    [a],
  );
  await q(
    "insert into public.learner_milestones (user_id, threshold, version_label) values ($1, 25, 'v1')",
    [a],
  );
  for (const table of [plans, reviews, milestones]) {
    assert.equal(
      (await learnerRows(a, `select * from ${table}`)).length,
      1,
      `A ${table}`,
    );
    assert.deepEqual(
      await learnerRows(b, `select * from ${table}`),
      [],
      `B ${table}`,
    );
    const none = await as(
      'authenticated',
      async (tx) => (await tx.query(`select * from ${table}`)).rows,
    );
    assert.deepEqual(none, [], `no claims ${table}`);
  }
});

test('#84c A1-A3 A33: deleting the account cascades all three tables and leaves others', async () => {
  const gone = await newUser();
  const stays = await newUser();
  for (const user of [gone, stays]) {
    await note(user, 'html.lesson-03', true);
    await q(
      "insert into public.study_week_plans (user_id, minutes) values ($1, '{5,5,5,5,5,5,5}')",
      [user],
    );
    await q(
      "insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on) values ($1, 'html.lesson-03', 1, '2026-12-23')",
      [user],
    );
    await q(
      "insert into public.learner_milestones (user_id, threshold, version_label) values ($1, 50, 'v1')",
      [user],
    );
  }
  await q('delete from auth.users where id = $1', [gone]);
  for (const table of [plans, reviews, milestones]) {
    const { rows } = await q(
      `select user_id::text u from ${table} where user_id = any($1::uuid[])`,
      [[gone, stays]],
    );
    assert.deepEqual(
      rows.map((r) => r.u),
      [stays],
      table,
    );
  }
});

// --- A4: planner_private -------------------------------------------------------------------

test('#84c A4: only elzero_api uses planner_private and executes save_review and record_milestones; nobody executes the trigger function', async () => {
  for (const role of roles) {
    const { rows } = await q(
      `select has_schema_privilege($1, 'planner_private', 'USAGE') usage,
              has_function_privilege($1, $2, 'EXECUTE') review,
              has_function_privilege($1, $3, 'EXECUTE') record,
              has_function_privilege($1, $4, 'EXECUTE') clear`,
      [role, saveReview, recordMilestones, clearReview],
    );
    assert.deepEqual(
      rows[0],
      {
        usage: role === 'elzero_api',
        review: role === 'elzero_api',
        record: role === 'elzero_api',
        clear: false,
      },
      role,
    );
  }
  const fns = await q(
    `select p.oid::regprocedure::text sig, p.prosecdef definer, p.proconfig config,
            coalesce(p.proacl::text, '') acl, format_type(p.prorettype, null) returns
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'planner_private' order by 1`,
  );
  const bare = (sig: unknown) => String(sig).replace(/\s+/g, '');
  assert.deepEqual(
    fns.rows.map((r) => bare(r.sig)),
    [clearReview, recordMilestones, saveReview].map(bare).sort(),
    'exactly three functions',
  );
  for (const row of fns.rows) {
    assert.equal(row.definer, true, `${row.sig} security definer`);
    assert.deepEqual(row.config, ['search_path=""'], `${row.sig} search_path`);
    assert.doesNotMatch(String(row.acl), /(^|[{,])=X/, `${row.sig} no PUBLIC`);
  }
  assert.deepEqual(
    Object.fromEntries(fns.rows.map((r) => [bare(r.sig), r.returns])),
    {
      [bare(clearReview)]: 'trigger',
      [bare(recordMilestones)]: 'void',
      [bare(saveReview)]: 'jsonb',
    },
  );
  const schemaAcl = await q(
    "select coalesce(nspacl::text, '') acl from pg_namespace where nspname = 'planner_private'",
  );
  assert.doesNotMatch(
    String(schemaAcl.rows[0].acl),
    /(^|[{,])=U/,
    'no PUBLIC usage',
  );
  for (const role of ['anon', 'authenticated', 'service_role'])
    await assert.rejects(
      as(role, (tx) =>
        tx.query(
          "select planner_private.save_review($1, 'html.lesson-01', 0, 1, '2026-12-23', '2026-12-22')",
          [database.userA],
        ),
      ),
      /permission denied/,
      role,
    );
});

test('#84c A4: the trigger fires after update of review_later, per row, only when the flag goes off', async () => {
  const { rows } = await q(
    `select pg_get_triggerdef(t.oid) def, t.tgfoid::regprocedure::text fn
       from pg_trigger t where t.tgrelid = 'public.lesson_notes'::regclass
        and t.tgname = 'lesson_notes_review_cleared'`,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].fn, clearReview);
  const def = String(rows[0].def);
  assert.match(def, /AFTER UPDATE OF review_later ON public\.lesson_notes/);
  assert.match(def, /FOR EACH ROW/);
  assert.match(
    def,
    /WHEN \(\(old\.review_later AND \(NOT new\.review_later\)\)\)/,
  );
});

// --- A4: save_review ---------------------------------------------------------------------------

test('#84c A4: save_review refuses bad arguments with "invalid review request"', async () => {
  const user = await newUser();
  await note(user, 'html.lesson-01', true);
  const bad: [
    string | null,
    string | null,
    number | null,
    number | null,
    string | null,
    string | null,
  ][] = [
    [null, 'html.lesson-01', 0, 1, '2026-12-23', null],
    [user, null, 0, 1, '2026-12-23', null],
    [user, 'html.lesson-01', null, 1, '2026-12-23', null],
    [user, 'html.lesson-01', 0, null, '2026-12-23', null],
    [user, 'html.lesson-01', 0, 1, null, null],
    [user, 'Bad Key', 0, 1, '2026-12-23', null],
    [user, 'x'.repeat(101), 0, 1, '2026-12-23', null],
    [user, 'html.lesson-01', -1, 1, '2026-12-23', null],
    [user, 'html.lesson-01', 0, 11, '2026-12-23', null],
    [user, 'html.lesson-01', 11, 1, '2026-12-23', null],
    [user, 'html.lesson-01', 0, 1, '2026-12-23', '2026-12-24'],
  ];
  for (const args of bad)
    await assert.rejects(
      callReview(...args),
      /invalid review request/,
      JSON.stringify(args).slice(0, 80),
    );
  assert.deepEqual(await scheduleOf(user, 'html.lesson-01'), []);
});

test('#84c A4 A33: save_review answers not_flagged without a flagged note', async () => {
  const user = await newUser();
  await note(user, 'html.lesson-02', false);
  assert.deepEqual(
    await callReview(user, 'html.lesson-01', 0, 1, '2026-12-23', '2026-12-22'),
    { outcome: 'not_flagged' },
    'no note',
  );
  assert.deepEqual(
    await callReview(user, 'html.lesson-02', 0, 1, '2026-12-23', '2026-12-22'),
    { outcome: 'not_flagged' },
    'note not flagged',
  );
  assert.deepEqual(
    await callReview(
      database.userB,
      'html.lesson-02',
      0,
      1,
      '2026-12-23',
      null,
    ),
    { outcome: 'not_flagged' },
    "another learner's note is not mine",
  );
  assert.deepEqual(await scheduleOf(user, 'html.lesson-02'), []);
});

test('#84c A4 A33: save_review writes on the expected step, answers changed with the current item on a stale one, and keeps the last review date on a reschedule', async () => {
  const user = await newUser();
  await note(user, 'html.lesson-01', true);
  assert.deepEqual(
    await callReview(user, 'html.lesson-01', 1, 2, '2026-12-25', '2026-12-22'),
    {
      outcome: 'changed',
      item: { step: 0, dueOn: null, lastReviewedOn: null },
    },
    'no row is step 0',
  );
  assert.deepEqual(
    await scheduleOf(user, 'html.lesson-01'),
    [],
    'nothing written',
  );
  assert.deepEqual(
    await callReview(user, 'html.lesson-01', 0, 1, '2026-12-23', '2026-12-22'),
    {
      outcome: 'ok',
      item: { step: 1, dueOn: '2026-12-23', lastReviewedOn: '2026-12-22' },
    },
  );
  assert.deepEqual(
    await callReview(user, 'html.lesson-01', 0, 1, '2026-12-24', '2026-12-23'),
    {
      outcome: 'changed',
      item: { step: 1, dueOn: '2026-12-23', lastReviewedOn: '2026-12-22' },
    },
    'stale expected_step',
  );
  assert.deepEqual(
    await callReview(user, 'html.lesson-01', 1, 1, '2027-01-10', null),
    {
      outcome: 'ok',
      item: { step: 1, dueOn: '2027-01-10', lastReviewedOn: '2026-12-22' },
    },
    'a reschedule keeps lastReviewedOn',
  );
  assert.deepEqual(await scheduleOf(user, 'html.lesson-01'), [
    { step: 1, due: '2027-01-10', last: '2026-12-22' },
  ]);
  const other = await scheduleOf(database.userA, 'html.lesson-01');
  assert.deepEqual(other, [], "A's flag is untouched");
});

test('#84c A4 A33: two concurrent first saves give one row, one ok and one changed', async () => {
  const user = await newUser();
  await note(user, 'html.lesson-03', true);
  const results = await Promise.all(
    ['2026-12-23', '2026-12-24'].map((due) =>
      callReview(user, 'html.lesson-03', 0, 1, due, '2026-12-22'),
    ),
  );
  assert.deepEqual(results.map((r) => r.outcome).sort(), ['changed', 'ok']);
  const winner = results.find((r) => r.outcome === 'ok');
  const loser = results.find((r) => r.outcome === 'changed');
  assert.deepEqual(loser?.item, winner?.item);
  assert.equal((await scheduleOf(user, 'html.lesson-03')).length, 1);
});

// --- A4: the trigger through save_note ---------------------------------------------------------

test('#84c A4 A33: unflagging through save_note deletes the schedule row; editing the text keeps it; re-flagging starts at step 0', async () => {
  const user = await newUser();
  assert.equal(
    (await callSaveNote(user, 'html.lesson-02', 'first', true, 0)).outcome,
    'ok',
  );
  await callReview(user, 'html.lesson-02', 0, 1, '2026-12-23', '2026-12-22');
  assert.equal((await scheduleOf(user, 'html.lesson-02')).length, 1);
  assert.equal(
    (await callSaveNote(user, 'html.lesson-02', 'edited', true, 1)).outcome,
    'ok',
  );
  assert.deepEqual(
    await scheduleOf(user, 'html.lesson-02'),
    [{ step: 1, due: '2026-12-23', last: '2026-12-22' }],
    'editing the text keeps the schedule',
  );
  assert.equal(
    (await callSaveNote(user, 'html.lesson-02', 'edited', false, 2)).outcome,
    'ok',
  );
  assert.deepEqual(
    await scheduleOf(user, 'html.lesson-02'),
    [],
    'unflag deletes it',
  );
  assert.equal(
    (await callSaveNote(user, 'html.lesson-02', 'edited', true, 3)).outcome,
    'ok',
  );
  assert.deepEqual(
    await scheduleOf(user, 'html.lesson-02'),
    [],
    'no row again',
  );
  assert.deepEqual(
    await callReview(user, 'html.lesson-02', 1, 2, '2026-12-25', '2026-12-22'),
    {
      outcome: 'changed',
      item: { step: 0, dueOn: null, lastReviewedOn: null },
    },
    're-flagged starts at step 0',
  );
  // An unflag of another learner's note leaves this learner's schedule.
  const other = await newUser();
  await callSaveNote(other, 'html.lesson-02', 'x', true, 0);
  await callReview(user, 'html.lesson-02', 0, 1, '2026-12-23', '2026-12-22');
  await callSaveNote(other, 'html.lesson-02', 'x', false, 1);
  assert.equal((await scheduleOf(user, 'html.lesson-02')).length, 1);
});

// --- A4: record_milestones -------------------------------------------------------------------

test('#84c A4 A33: record_milestones is idempotent, keeps the first time and refuses bad input', async () => {
  const user = await newUser();
  await callRecord(user, [10, 25], 'v1');
  const first = await q(
    'select threshold, version_label label, recorded_at at from public.learner_milestones where user_id = $1 order by threshold',
    [user],
  );
  await callRecord(user, [10, 25, 50], 'v2');
  await callRecord(user, [], 'v2');
  const second = await q(
    'select threshold, version_label label, recorded_at at from public.learner_milestones where user_id = $1 order by threshold',
    [user],
  );
  assert.deepEqual(
    second.rows.map((r) => [r.threshold, r.label]),
    [
      [10, 'v1'],
      [25, 'v1'],
      [50, 'v2'],
    ],
  );
  assert.deepEqual(
    second.rows.slice(0, 2),
    first.rows,
    'first recorded time kept',
  );
  for (const [thresholds, label] of [
    [[30], 'v1'],
    [[10, 5], 'v1'],
    [null, 'v1'],
    [[10], null],
    [[10], ''],
    [[10], 'x'.repeat(101)],
  ] as [number[] | null, string | null][])
    await assert.rejects(
      callRecord(user, thresholds, label),
      /invalid milestone request/,
      JSON.stringify([thresholds, label?.length]),
    );
  await assert.rejects(
    callRecord(null, [10], 'v1'),
    /invalid milestone request/,
  );
  const count = await q(
    'select count(*)::int n from public.learner_milestones where user_id = $1',
    [user],
  );
  assert.equal(count.rows[0].n, 3, 'a refused call writes nothing');
});

// --- The reversal (spec, after A6) --------------------------------------------------------

const pause = `revoke execute on function ${saveReview}, ${recordMilestones} from elzero_api;
revoke insert, update, delete on public.study_week_plans from authenticated;`;
const restore = `grant execute on function ${saveReview}, ${recordMilestones} to elzero_api;
grant insert, update, delete on public.study_week_plans to authenticated;`;
const removal = `begin;
drop trigger lesson_notes_review_cleared on public.lesson_notes;
drop schema planner_private cascade;
drop table public.lesson_review_schedule, public.study_week_plans, public.learner_milestones;
drop function public.learner_milestones_guard();
delete from drizzle.__drizzle_migrations where created_at = ${when};
commit;`;

test('#84c reversal: the pause stops the writes and keeps reads; the restore gives back the 0038 catalog', async () => {
  const d = await databaseAt(idx);
  try {
    const before = await catalog(d);
    await d.client.exec(pause);
    const p = await q(
      `select has_function_privilege('elzero_api', $1, 'EXECUTE') review,
              has_function_privilege('elzero_api', $2, 'EXECUTE') record,
              has_table_privilege('authenticated', $3, 'INSERT') ins,
              has_table_privilege('authenticated', $3, 'UPDATE') upd,
              has_table_privilege('authenticated', $3, 'DELETE') del,
              has_table_privilege('authenticated', $3, 'SELECT') sel`,
      [saveReview, recordMilestones, plans],
      d,
    );
    assert.deepEqual(p.rows[0], {
      review: false,
      record: false,
      ins: false,
      upd: false,
      del: false,
      sel: true,
    });
    await d.client.exec(restore);
    assert.deepEqual(await catalog(d), before, 'restored');
  } finally {
    await d.close();
  }
});

test('#84c reversal: full removal gives back the catalog before 0038 and keeps notes, flags and streak', async () => {
  const d = await databaseAt(idx);
  const reference = await databaseAt(idx - 1);
  try {
    await seedContent(d);
    await note(d.userA, 'html.lesson-01', true, d);
    await q(
      "insert into public.study_week_plans (user_id, minutes) values ($1, '{5,5,5,5,5,5,5}')",
      [d.userA],
      d,
    );
    await q(
      "insert into public.lesson_review_schedule (user_id, lesson_key, step, due_on) values ($1, 'html.lesson-01', 1, '2026-12-23')",
      [d.userA],
      d,
    );
    await q(
      "insert into public.learner_milestones (user_id, threshold, version_label) values ($1, 10, 'v1')",
      [d.userA],
      d,
    );
    const record = async () =>
      (
        await q(
          `select count(*)::int n from drizzle.__drizzle_migrations where created_at = ${when}`,
          [],
          d,
        )
      ).rows[0].n;
    assert.equal(await record(), 1, 'the 0038 record');
    await d.client.exec(removal);
    assert.equal(await record(), 0, 'the 0038 record is gone');
    assert.deepEqual(await catalog(d), await catalog(reference), 'catalog');
    const notes = await q(
      'select lesson_key, review_later from public.lesson_notes where user_id = $1',
      [d.userA],
      d,
    );
    assert.deepEqual(notes.rows, [
      { lesson_key: 'html.lesson-01', review_later: true },
    ]);
    await q(
      'update public.lesson_notes set review_later = false where user_id = $1',
      [d.userA],
      d,
    );
  } finally {
    await d.close();
    await reference.close();
  }
});
