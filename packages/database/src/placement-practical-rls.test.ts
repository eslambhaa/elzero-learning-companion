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

// #117 Part 117a (spec .abdy/jobs/117/spec2.md §4.1, AC12, AC25, AC26).
// Migration 0040_placement_practical adds public.placement_practical_answers,
// public.placement_practical_reviews and placement_attempts_private.
// practical_audit with forced RLS, seven functions granted by signature to
// elzero_api only and two guard functions granted to nobody. It alters no
// existing object. The database is migrated to everything numbered below
// 0040, rows are written, the catalog and every row are recorded, hostile
// default privileges are set and 0040 is applied alone.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number; breakpoints?: boolean };
type Tx = Parameters<Parameters<Db['client']['transaction']>[0]>[0];

let database: Db;
const q = (text: string, params: unknown[] = [], d: Db = database) =>
  d.client.query<Row>(text, params);

const tag = '0040_placement_practical';
const idx = 40;
const when = 1767139200000;
// The entries from 0035 on: each must match, and only 0041_code_drafts_script
// (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) follow 0040.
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
  'public.placement_practical_answers',
  'public.placement_practical_reviews',
  'placement_attempts_private.practical_audit',
];
const granted = [
  'placement_attempts_private.practical_questions(uuid, uuid)',
  'placement_attempts_private.submit_practical(uuid, uuid, jsonb)',
  'placement_attempts_private.practical_queue(uuid)',
  'placement_attempts_private.claim_practical(uuid, uuid)',
  'placement_attempts_private.release_practical(uuid, uuid)',
  'placement_attempts_private.practical_detail(uuid, uuid)',
  'placement_attempts_private.finalize_practical(uuid, uuid, jsonb, text)',
];
// Earlier functions 0040 calls or sits next to; they must stay as they are.
const kept = [
  'placement_attempts_private.record_result(uuid, numeric, text, boolean)',
  'placement_attempts_private.start_attempt(uuid, text)',
  'placement_attempts_private.get_questions(uuid, uuid)',
  'placement_attempts_private.submit_attempt(uuid, uuid, jsonb)',
  'placement_attempts_private.get_attempt(uuid, uuid)',
  'manual_review_private.hold_reviewer(uuid)',
  'manual_review_private.finalize_review(uuid, uuid)',
  'streak_private.record_activity(uuid, text, text, timestamp with time zone, text, integer, integer)',
];
const reviewColumns = [
  'attempt_id',
  'state',
  'due_at',
  'created_at',
  'finalized_at',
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
  const dir = await mkdtemp(join(tmpdir(), `elzero-practical-${last}-`));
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

// The showcase-rls.test.ts catalog.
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
const bank = `
  insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope) values
    ('pr-html', 1, '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}');
  insert into placement_private.question_revisions
    (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric) values
    ('pr-theory', 1, 'theory', '{s}', 'Theory?', 'yes', null),
    ('pr-practical', 1, 'practical', '{s}', 'Build it.', null,
      '[{"key":"a","observation":"A."},{"key":"b","observation":"B."},{"key":"c","observation":"C."}]');
  insert into placement_private.assessment_questions
    (assessment_key, assessment_revision, position, question_key, question_revision) values
    ('pr-html', 1, 1, 'pr-theory', 1), ('pr-html', 1, 2, 'pr-practical', 1);
  update placement_private.assessment_revisions set review_state = 'reviewed';
`;
async function submittedAttempt(learner: string, d: Db = database) {
  const { rows } = await q(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'pr-html', 1, 1) returning id`,
    [learner],
    d,
  );
  const id = String(rows[0].id);
  await q(
    'update public.placement_attempts set theory_score = 90, submitted_at = now() where id = $1',
    [id],
    d,
  );
  return id;
}

let catalogBefore: string[];
let rowsBefore: Record<string, string[]>;
const fnBefore = new Map<string, Row>();

before(async () => {
  database = await databaseAt(idx - 1);
  await database.client.exec(bank);
  const learner = await newUser();
  await submittedAttempt(learner);
  catalogBefore = await catalog();
  rowsBefore = await allRows();
  for (const signature of kept)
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
  user: string | null,
  run: (tx: Tx) => Promise<T>,
  d: Db = database,
) {
  return d.client.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    if (user)
      await tx.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: user }),
      ]);
    return run(tx);
  });
}

// --- AC26: journal and file ------------------------------------------------------

test(`AC26: journal has ${tag} once, idx ${idx}, when ${when}, with breakpoints, followed only by 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects`, () => {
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
  // Only 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) may follow 0040.
  const later = entries.filter((e) => e.idx > idx);
  assert.ok(
    later.every((e) => allowed[e.idx] === e.tag && e.when > entry.when),
    'only 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects follow 0040, and later',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(others.every((e) => Number(e.tag.slice(0, 4)) < idx));
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'greatest when',
  );
});

test('AC25 AC26: the file has the header, the down path and the record line, and alters, drops or replaces nothing existing', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^[^-\n]/m));
  assert.match(header, /#117/);
  assert.match(header, /Dec 22|2026-12-22/, 'the owner delegation date');
  assert.match(header, /down[- ]path|revers/i, 'the down path');
  assert.match(header, /lock order/i, 'the lock order');
  assert.match(
    header,
    /never (run|executed)|not run/i,
    'answers are never run',
  );
  assert.ok(
    header.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the migration record line',
  );
  assert.match(sql, /^--> statement-breakpoint$/m);
  const statements = statementsOnly(sql);
  assert.doesNotMatch(
    statements,
    /\bon\s+all\s+(functions|tables)\s+in\s+schema\b/i,
    'no schema-wide grant or revoke (it would touch 0014 and 0019 grants)',
  );
  assert.doesNotMatch(statements, /\bcreate\s+or\s+replace\b/i);
  assert.doesNotMatch(statements, /\bdrop\s+/i);
  assert.doesNotMatch(
    statements,
    /\bmanual_reviews\b/,
    'manual_reviews untouched',
  );
  for (const match of statements.matchAll(/\balter\s+table\s+([\w.]+)/gi))
    assert.ok(tables.includes(match[1]), `alter table ${match[1]}`);
  assert.doesNotMatch(
    statements,
    /\balter\s+(function|schema|policy|role|default)\b/i,
  );
  for (const match of statements.matchAll(
    /\b(?:grant|revoke)\b[^;]*?\bon\s+(?:function\s+)?([\w.]+)\s*\(/gi,
  ))
    assert.match(
      match[1],
      /practical/,
      `grant or revoke on ${match[1]} only for 0040 functions`,
    );
});

// --- AC25: catalog and rows ---------------------------------------------------------

test('AC25: 0040 changes no existing object and adds only its own, under hostile default privileges', async () => {
  const now = await catalog();
  const removed = catalogBefore.filter((entry) => !now.includes(entry));
  assert.deepEqual(removed, [], 'nothing existing changed');
  const added = now.filter((entry) => !catalogBefore.includes(entry));
  assert.ok(added.length > 0);
  for (const entry of added)
    assert.match(entry, /practical/, `added: ${entry}`);
});

test('AC25: applying 0040 writes, changes and deletes no row, and the new tables start empty', async () => {
  assert.deepEqual(
    await allRows(database, Object.keys(rowsBefore)),
    rowsBefore,
  );
  for (const table of tables) {
    const { rows } = await q(`select count(*)::int n from ${table}`);
    assert.equal(rows[0].n, 0, `${table} starts empty`);
  }
});

test('AC25: record_result, hold_reviewer, finalize_review and the 0014 functions keep body, owner, ACL and attributes', async () => {
  for (const signature of kept)
    assert.deepEqual(
      { ...(await fnInfo(signature)) },
      { ...fnBefore.get(signature) },
      signature,
    );
});

// --- AC12: tables ---------------------------------------------------------------------

test('AC12: the three tables have forced RLS, an owner policy, and no privilege beyond the learner read of five review columns', async () => {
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
    const owner = await q(
      `select count(*)::int n from pg_policy
        where polrelid = to_regclass($1) and polname like '%owner'`,
      [table],
    );
    assert.equal(owner.rows[0].n, 1, `${table} owner policy`);
    for (const role of roles)
      for (const kind of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
        const p = await q('select has_table_privilege($1, $2, $3) ok', [
          role,
          table,
          kind,
        ]);
        assert.equal(p.rows[0].ok, false, `${role} ${kind} ${table}`);
      }
  }
  const { rows: columns } = await q(
    `select a.attname::text name,
        has_column_privilege('authenticated', a.attrelid, a.attname, 'SELECT') learner,
        has_column_privilege('anon', a.attrelid, a.attname, 'SELECT') anon,
        has_column_privilege('elzero_api', a.attrelid, a.attname, 'SELECT') api,
        has_column_privilege('service_role', a.attrelid, a.attname, 'SELECT') service
       from pg_attribute a
      where a.attrelid = 'public.placement_practical_reviews'::regclass
        and a.attnum > 0 and not a.attisdropped order by a.attnum`,
  );
  for (const column of columns) {
    assert.equal(
      column.learner,
      reviewColumns.includes(String(column.name)),
      `authenticated reads ${String(column.name)}`,
    );
    assert.equal(column.anon, false);
    assert.equal(column.api, false);
    assert.equal(column.service, false);
  }
  const policies = await q(
    `select polname::text name, polcmd::text cmd,
        (select array_agg(rolname::text) from pg_roles where oid = any(polroles)) roles
       from pg_policy where polrelid = 'public.placement_practical_reviews'::regclass
        and polname not like '%owner'`,
  );
  assert.deepEqual(
    policies.rows.map((r) => [r.cmd, r.roles]),
    [['r', ['authenticated']]],
    'one learner select policy',
  );
  for (const table of [tables[0], tables[2]]) {
    const others = await q(
      `select count(*)::int n from pg_policy
        where polrelid = to_regclass($1) and polname not like '%owner'`,
      [table],
    );
    assert.equal(others.rows[0].n, 0, `${table}: no learner policy`);
  }
});

test('AC12: as authenticated a learner reads only their own review row, five columns, and no answers; anon reads nothing', async () => {
  const learner = await newUser();
  const other = await newUser();
  const id = await submittedAttempt(learner);
  await q(
    `select placement_attempts_private.submit_practical($1, $2,
      '[{"questionKey":"pr-practical","answer":"my work"}]'::jsonb)`,
    [learner, id],
  );
  const own = await as('authenticated', learner, (tx) =>
    tx.query<Row>(
      `select ${reviewColumns.join(', ')} from public.placement_practical_reviews`,
    ),
  );
  assert.equal(own.rows.length, 1);
  assert.equal(own.rows[0].attempt_id, id);
  assert.equal(own.rows[0].state, 'review_needed');
  const theirs = await as('authenticated', other, (tx) =>
    tx.query<Row>('select attempt_id from public.placement_practical_reviews'),
  );
  assert.equal(theirs.rows.length, 0, "not another learner's row");
  for (const column of [
    'user_id',
    'reviewer_id',
    'criteria',
    'feedback',
    'practical_score',
  ])
    await assert.rejects(
      as('authenticated', learner, (tx) =>
        tx.query(`select ${column} from public.placement_practical_reviews`),
      ),
      /permission denied/,
      column,
    );
  for (const table of [tables[0], tables[2]])
    for (const role of roles)
      await assert.rejects(
        as(role, role === 'authenticated' ? learner : null, (tx) =>
          tx.query(`select * from ${table}`),
        ),
        /permission denied/,
        `${role} reads ${table}`,
      );
  for (const role of ['anon', 'service_role', 'elzero_api'])
    await assert.rejects(
      as(role, null, (tx) =>
        tx.query('select attempt_id from public.placement_practical_reviews'),
      ),
      /permission denied/,
      `${role} reads reviews`,
    );
  await assert.rejects(
    as('authenticated', learner, (tx) =>
      tx.query(
        "update public.placement_practical_reviews set state = 'finalized'",
      ),
    ),
    /permission denied/,
  );
});

// --- AC12: functions ----------------------------------------------------------------

test('AC12: the seven functions are security definer with an empty search path, and only elzero_api executes them', async () => {
  for (const signature of granted) {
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
      /(^|[{,])=/,
      `${signature}: nothing for PUBLIC`,
    );
    for (const role of roles) {
      const { rows } = await q(
        `select has_function_privilege($1, $2, 'EXECUTE') ok`,
        [role, signature],
      );
      assert.equal(
        rows[0].ok,
        role === 'elzero_api',
        `${role} executes ${signature}`,
      );
    }
  }
  const normalized = granted.map((s) => s.replace(/,\s*/g, ','));
  const { rows: helpers } = await q(
    `select p.oid::regprocedure::text sig from pg_proc p
      where p.proname like '%practical%'`,
  );
  const others = helpers
    .map((r) => String(r.sig))
    .filter((sig) => !normalized.includes(sig));
  assert.equal(
    helpers.length - others.length,
    granted.length,
    'the seven functions',
  );
  for (const sig of others)
    for (const role of roles) {
      const { rows } = await q(
        `select has_function_privilege($1, $2, 'EXECUTE') ok`,
        [role, sig],
      );
      assert.equal(rows[0].ok, false, `${role} executes ${sig}`);
    }
});

test('AC12: elzero_api runs the functions; anon, authenticated and service_role get permission denied', async () => {
  const learner = await newUser();
  const actor = await newUser();
  await q('select manual_review_private.set_reviewer($1, true)', [actor]);
  const id = await submittedAttempt(learner);
  const submit = await as('elzero_api', null, (tx) =>
    tx.query<{ r: { outcome: string } }>(
      `select placement_attempts_private.submit_practical($1, $2,
        '[{"questionKey":"pr-practical","answer":"done"}]'::jsonb) r`,
      [learner, id],
    ),
  );
  assert.equal(submit.rows[0].r.outcome, 'ok');
  const queue = await as('elzero_api', null, (tx) =>
    tx.query<{ r: unknown[] }>(
      'select placement_attempts_private.practical_queue($1) r',
      [actor],
    ),
  );
  assert.ok(Array.isArray(queue.rows[0].r));
  for (const role of ['anon', 'authenticated', 'service_role'])
    for (const call of [
      `select placement_attempts_private.practical_questions('${learner}', '${id}')`,
      `select placement_attempts_private.practical_queue('${actor}')`,
      `select placement_attempts_private.claim_practical('${actor}', '${id}')`,
      `select placement_attempts_private.finalize_practical('${actor}', '${id}', '{}'::jsonb, null)`,
    ])
      await assert.rejects(
        as(role, role === 'authenticated' ? learner : null, (tx) =>
          tx.query(call),
        ),
        /permission denied/,
        `${role}: ${call}`,
      );
});

test('AC12: practical_audit has no select for any client role and the review guard rejects a change after finalize', async () => {
  const learner = await newUser();
  const actor = await newUser();
  await q('select manual_review_private.set_reviewer($1, true)', [actor]);
  const id = await submittedAttempt(learner);
  await q(
    `select placement_attempts_private.submit_practical($1, $2,
      '[{"questionKey":"pr-practical","answer":"done"}]'::jsonb)`,
    [learner, id],
  );
  await q('select placement_attempts_private.claim_practical($1, $2)', [
    actor,
    id,
  ]);
  const { rows } = await q(
    `select placement_attempts_private.finalize_practical($1, $2,
      '{"pr-practical":{"a":true,"b":true,"c":true}}'::jsonb, 'Good') r`,
    [actor, id],
  );
  assert.equal((rows[0].r as { outcome: string }).outcome, 'ok');
  await assert.rejects(
    q(
      "update public.placement_practical_reviews set feedback = 'x' where attempt_id = $1",
      [id],
    ),
    /immutable/,
  );
  const audit = await q(
    'select action from placement_attempts_private.practical_audit where attempt_id = $1 order by id',
    [id],
  );
  assert.deepEqual(
    audit.rows.map((r) => r.action),
    ['submitted', 'claimed', 'finalized'],
  );
});

// --- down path -------------------------------------------------------------------------

test('AC25: the down path in the header gives back the catalog before 0040', async () => {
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
    assert.match(down, /drop table/);
    await d.client.exec(`begin;\n${down}\ncommit;`);
    const expected = await catalog(reference);
    const actual = await catalog(d);
    assert.deepEqual(
      actual.filter((e) => !expected.includes(e)),
      [],
      'nothing of 0040 is left',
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
    assert.equal(record.rows[0].n, 0, 'the 0040 record is gone');
  } finally {
    await d.close();
    await reference.close();
  }
});
