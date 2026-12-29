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

// assignments-live (#41 part) AC6 and the migration part of AC21: migration
// 0036_assignment_review (the lead numbered it 0036; 0035 is the admin
// content-removal job, which lands first) widens one check constraint and
// replaces two functions, each with one changed predicate:
// - manual_reviews_reason_check also accepts 'assignment_submission';
// - manual_review_private.open_review(uuid, text) also accepts it;
// - manual_review_private.review_queue(uuid, integer) hides a stuck check of a
//   submission that already has an assignment_submission review.
// The database is migrated to the entry before 0036 (0035_content_removal) and
// seeded; the catalog, every
// constraint, every row and the queue are recorded; hostile default
// privileges are set; then 0036 is applied alone. The documented down path
// (docs/environments.md "Assignment submission review migration") is run on
// fresh databases.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number };

const tag = '0036_assignment_review';
const idx = 36;
const when = 1766793600000;
const P = 'manual_review_private';
const openFn = `${P}.open_review(uuid,text)`;
const queueFn = `${P}.review_queue(uuid,integer)`;
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const good = {
  correctness: 35,
  structure_semantics: 20,
  styling_responsive: 15,
  code_quality: 10,
};
const weak = {
  correctness: 30,
  structure_semantics: 15,
  styling_responsive: 10,
  code_quality: 5,
};

const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () => readFileSync(migrationPath, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');
const root = join(migrationsFolder, '..', '..', '..');
const environments = () =>
  readFileSync(join(root, 'docs', 'environments.md'), 'utf8');

// A copy of the migrations with the journal cut to tags numbered <= last.
async function upTo(last: number) {
  const dir = await mkdtemp(
    join(tmpdir(), `elzero-assignment-review-${last}-`),
  );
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

const query = (d: Db, text: string, params: unknown[] = []) =>
  d.client.query<Row>(text, params);

// Every relation, column ACL, policy, schema ACL, function (owner, ACL and
// definition hash), index and trigger, as text (lesson-read-ids-rls.test.ts).
async function catalog(d: Db) {
  const rows = await query(
    d,
    `select 'rel ' || c.oid::regclass::text || ' ' || c.relkind::text || ' '
        || coalesce(c.relacl::text, '-') || ' ' || c.relrowsecurity
        || c.relforcerowsecurity entry
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind <> 'i'
        and n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
     union all
     select 'col ' || a.attrelid::regclass::text || '.' || a.attname || ' '
        || format_type(a.atttypid, a.atttypmod) || ' '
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

// Every constraint of every user schema, with its definition.
async function constraints(d: Db) {
  const { rows } = await query(
    d,
    `select c.conrelid::regclass::text || ' ' || c.conname || ' '
        || pg_get_constraintdef(c.oid) || ' ' || c.convalidated entry
       from pg_constraint c join pg_namespace n on n.oid = c.connamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
      order by 1`,
  );
  return rows.map((r) => String(r.entry));
}

// Every row of every user table as one hash per table, except the migration
// journal, so applying 0036 can be shown to write no data.
async function data(d: Db) {
  const { rows } = await query(
    d,
    `select n.nspname || '.' || c.relname as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p')
        and n.nspname not in ('pg_catalog', 'information_schema', 'drizzle')
        and n.nspname not like 'pg\\_%'
      order by 1`,
  );
  const result: Record<string, string> = {};
  for (const { name } of rows) {
    const { rows: hashed } = await query(
      d,
      `select count(*)::int || ' ' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) h
         from ${String(name)} t`,
    );
    result[String(name)] = String(hashed[0].h);
  }
  return result;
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
async function functionInfo(d: Db, signature: string): Promise<Fn> {
  const { rows } = await query(
    d,
    `select pg_get_userbyid(p.proowner) owner, p.proacl::text acl,
        p.prosecdef definer, p.provolatile::text volatile, p.proconfig config,
        format_type(p.prorettype, null) result,
        pg_get_function_identity_arguments(p.oid) args, p.prosrc src
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [signature],
  );
  assert.equal(rows.length, 1, signature);
  return rows[0] as unknown as Fn;
}

// Helpers bound to one database: a published version with one stage, direct
// submissions (as before 0036, with no review) and the review functions, run
// as elzero_api like the API.
async function world(d: Db) {
  const q = (text: string, params: unknown[] = []) => query(d, text, params);
  const one = async (text: string, params: unknown[] = []) =>
    String((await q(text, params)).rows[0].id);
  const track = await one(
    "insert into public.tracks (key) values ('front-end') returning id",
  );
  const version = await one(
    "insert into public.content_versions (track_id, label) values ($1, 'v') returning id",
    [track],
  );
  const stage = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  let seq = 0;
  async function asApi<T>(fn: () => Promise<T>) {
    await d.client.exec('set session authorization elzero_api');
    try {
      return await fn();
    } finally {
      await d.client.exec('set session authorization postgres');
    }
  }
  const call = <T = Row>(fn: string, ...args: unknown[]) =>
    asApi(async () => {
      const marks = args.map((_, i) => `$${i + 1}`).join(', ');
      return (await q(`select ${P}.${fn}(${marks}) as r`, args)).rows[0].r as T;
    });
  async function user() {
    const id = randomUUID();
    await q('insert into auth.users (id) values ($1)', [id]);
    return id;
  }
  async function reviewer() {
    const id = await user();
    await q(`select ${P}.set_reviewer($1, true)`, [id]);
    return id;
  }
  async function submission(owner: string) {
    const n = ++seq;
    const key = `task.${n}`;
    const item = await one(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, $3, 'assignment', $4, $5) returning id`,
      [stage, version, key, n, `Assignment ${n}`],
    );
    const id = await one(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5)
       returning id`,
      [owner, version, item, stage, `https://github.com/learner/repo-${n}`],
    );
    return { id, key, item };
  }
  type Sub = Awaited<ReturnType<typeof submission>>;
  // Another submission by the same learner for the same assignment.
  async function resubmit(owner: string, sub: Sub, url = 'again') {
    const id = await one(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5)
       returning id`,
      [owner, version, sub.item, stage, `https://github.com/learner/${url}`],
    );
    return { id, key: sub.key, item: sub.item };
  }
  const job = (owner: string, sub: Sub, state = 'needs_review') =>
    one(
      `insert into public.assignment_check_jobs
       (user_id, submission_id, content_item_id, state, attempt_count, criteria)
       values ($1, $2, $3, $4, 3, '[]') returning id`,
      [owner, sub.id, sub.item, state],
    );
  const open = async (sub: Sub, reason: string) =>
    String((await call<Row>('open_review', sub.id, reason)).id);
  const decide = async (actor: string, review: string, scores: object) => {
    await call('claim_review', actor, review, 1);
    await call('save_scores', actor, review, JSON.stringify(scores), 'ok');
    await call('finalize_review', actor, review);
  };
  const queue = (actor: string) =>
    call<{ reviews: Row[]; checks: Row[] }>('review_queue', actor, 100);
  return {
    q,
    user,
    reviewer,
    submission,
    resubmit,
    job,
    open,
    decide,
    queue,
    call,
  };
}

let database: Db;
let w: Awaited<ReturnType<typeof world>>;
let actor: string;
let catalogBefore: string[];
let constraintsBefore: string[];
let dataBefore: Record<string, string>;
let dataAfter: Record<string, string>;
let recordsBefore: number;
let recordsAfter: number;
let openBefore: Fn;
let queueFnBefore: Fn;
let queueBefore: unknown;
let seeded: Record<string, string>;

const records = async (d: Db) =>
  Number(
    (await query(d, 'select count(*)::int n from drizzle.__drizzle_migrations'))
      .rows[0].n,
  );

before(async () => {
  database = await databaseAt(idx - 1);
  w = await world(database);
  actor = await w.reviewer();
  const second = await w.reviewer();
  const learner = await w.user();
  // Every kind of row 0036 could touch: a waiting project review, a stuck
  // check with its check_failed review, a stuck check with no review, a
  // failed review with an appeal, and a finalized pass with its XP.
  const project = await w.submission(learner);
  const failedCheck = await w.submission(learner);
  const stuck = await w.submission(learner);
  const appealed = await w.submission(learner);
  const passed = await w.submission(learner);
  const projectReview = await w.open(project, 'project_submission');
  await w.job(learner, failedCheck);
  const checkReview = await w.open(failedCheck, 'check_failed');
  const stuckJob = await w.job(learner, stuck);
  const appealedReview = await w.open(appealed, 'project_submission');
  await w.decide(second, appealedReview, weak);
  const appeal = await w.call<Row>('appeal_review', learner, appealedReview);
  const passedReview = await w.open(passed, 'check_failed');
  await w.decide(actor, passedReview, good);
  seeded = {
    learner,
    projectReview,
    checkReview,
    stuckJob,
    appeal: String(appeal.id),
  };

  catalogBefore = await catalog(database);
  constraintsBefore = await constraints(database);
  dataBefore = await data(database);
  recordsBefore = await records(database);
  openBefore = await functionInfo(database, openFn);
  queueFnBefore = await functionInfo(database, queueFn);
  queueBefore = await w.queue(actor);

  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0036 alone on the database before it.
  const next = await upTo(idx);
  try {
    await migrate(database.db, { migrationsFolder: next });
  } finally {
    await rm(next, { force: true, recursive: true });
  }
  dataAfter = await data(database);
  recordsAfter = await records(database);
});
after(() => database.close());

// --- AC6: journal and file -----------------------------------------------------

test('AC6: journal has 0036_assignment_review once, idx 36, when 1766793600000, stacked on the entry before it, followed only by 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0036_assignment_review entry');
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx, 'idx 36');
  assert.equal(entry.when, when, 'when');
  // Only 0037_friend_challenges (#123), 0038_planner_schedule (#84c), 0039_project_showcase (#124), 0040_placement_practical (#117), 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) may follow 0036.
  const following: Record<number, string> = {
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
    later.every((e) => following[e.idx] === e.tag && e.when > entry.when),
    'only 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0036, and later',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < idx),
    'no other entry numbered 0036 or later',
  );
  assert.equal(
    others.reduce((a, b) => (b.idx > a.idx ? b : a)).tag,
    '0035_content_removal',
    'stacked on 0035_content_removal',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC6: 0036 only widens manual_reviews_reason_check and replaces open_review and review_queue', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^\s*[a-z]/im));
  assert.match(header, /assignments-live|#41/i, 'names the job');
  assert.match(header, /owner/i, 'names the owner request');
  assert.match(header, /unavoidable|only way/i, 'says why it is needed');
  const statements = statementsOnly(sql);
  const alters = statements.match(/\balter\s+table\b/gi) ?? [];
  assert.equal(alters.length, 1, 'one alter table');
  assert.match(
    statements,
    /\balter\s+table\s+public\.manual_reviews\s+drop\s+constraint\s+manual_reviews_reason_check\s*,\s*add\s+constraint\s+manual_reviews_reason_check\s+check\s*\(\s*reason\s+in\s*\(\s*'project_submission'\s*,\s*'check_failed'\s*,\s*'appeal'\s*,\s*'assignment_submission'\s*\)\s*\)/i,
  );
  const creates = statements.match(/\bcreate\b[^;$]*?\bfunction\b/gi) ?? [];
  assert.equal(creates.length, 2, 'two function statements');
  assert.match(
    statements,
    /\bcreate\s+or\s+replace\s+function\s+manual_review_private\.open_review\s*\(\s*submission\s+uuid\s*,\s*review_reason\s+text\s*\)/i,
  );
  assert.match(
    statements,
    /\bcreate\s+or\s+replace\s+function\s+manual_review_private\.review_queue\s*\(\s*actor\s+uuid\s*,\s*max_rows\s+integer\s*\)/i,
  );
  // Outside the two function bodies (the 0017 body inserts its review).
  const outside = statements.replace(/\$\$[\s\S]*?\$\$/g, '$$$$');
  assert.equal(
    (outside.match(/\bdrop\b/gi) ?? []).length,
    1,
    'the only drop is the constraint',
  );
  for (const [pattern, name] of [
    [/\bcreate\s+table\b/i, 'create table'],
    [/\bgrant\b/i, 'grant'],
    [/\brevoke\b/i, 'revoke'],
    [/\bpolicy\b/i, 'policy'],
    [/\bcreate\s+schema\b/i, 'create schema'],
    [/\bcreate\s+(unique\s+)?index\b/i, 'create index'],
    [/\btrigger\b/i, 'trigger'],
    [/\balter\s+function\b/i, 'alter function'],
    [/\bsecurity\s+invoker\b/i, 'security invoker'],
    [/\binsert\s+into\b/i, 'insert'],
    [/\bupdate\s+public\./i, 'update'],
    [/\bdelete\s+from\b/i, 'delete'],
    [/\btruncate\b/i, 'truncate'],
    [/\badd\s+column\b/i, 'add column'],
    [/\bnot\s+valid\b/i, 'not valid'],
  ] as [RegExp, string][])
    assert.doesNotMatch(outside, pattern, `no ${name}`);
});

// --- AC6: the catalog after 0036 -------------------------------------------------

test('AC6: 0036 changes no relation, column, policy, schema, index, trigger or other function, under hostile default privileges', async () => {
  const now = await catalog(database);
  const added = now.filter((entry) => !catalogBefore.includes(entry));
  const removed = catalogBefore.filter((entry) => !now.includes(entry));
  const prefixes = [`fn ${P}.open_review(`, `fn ${P}.review_queue(`];
  const changed = (list: string[]) =>
    prefixes.map((prefix) => list.filter((e) => e.startsWith(prefix)).length);
  assert.deepEqual(changed(removed), [1, 1], removed.join('\n'));
  assert.deepEqual(changed(added), [1, 1], added.join('\n'));
  assert.equal(removed.length, 2, removed.join('\n'));
  assert.equal(added.length, 2, added.join('\n'));
  // Same owner and ACL; only the definition hash differs.
  const head = (entry: string) => entry.split(' ').slice(0, -1).join(' ');
  assert.deepEqual(added.map(head).sort(), removed.map(head).sort());
});

test('AC6: the only constraint that changes is manual_reviews_reason_check, now with the four reasons', async () => {
  const now = await constraints(database);
  const added = now.filter((entry) => !constraintsBefore.includes(entry));
  const removed = constraintsBefore.filter((entry) => !now.includes(entry));
  assert.equal(removed.length, 1, removed.join('\n'));
  assert.equal(added.length, 1, added.join('\n'));
  for (const entry of [...added, ...removed])
    assert.ok(
      entry.startsWith('manual_reviews manual_reviews_reason_check ') ||
        entry.startsWith('public.manual_reviews manual_reviews_reason_check '),
      entry,
    );
  const values = (entry: string) =>
    [...entry.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
  assert.deepEqual(values(removed[0]), [
    'project_submission',
    'check_failed',
    'appeal',
  ]);
  assert.deepEqual(values(added[0]), [
    'project_submission',
    'check_failed',
    'appeal',
    'assignment_submission',
  ]);
  assert.ok(added[0].endsWith(' true'), 'validated');
});

test('AC6: both functions keep their owner, ACL, signature, volatility, security definer and empty search_path', async () => {
  for (const [signature, before, args, volatile] of [
    [openFn, openBefore, 'submission uuid, review_reason text', 'v'],
    [queueFn, queueFnBefore, 'actor uuid, max_rows integer', 's'],
  ] as [string, Fn, string, string][]) {
    const now = await functionInfo(database, signature);
    assert.equal(now.owner, before.owner, `${signature} owner`);
    assert.equal(now.acl, before.acl, `${signature} ACL`);
    assert.equal(now.args, args, `${signature} args`);
    assert.equal(now.result, 'jsonb', `${signature} result`);
    assert.equal(now.definer, true, `${signature} security definer`);
    assert.equal(now.volatile, volatile, `${signature} volatility`);
    assert.deepEqual(now.config, ['search_path=""'], `${signature} config`);
  }
});

test('AC6: only elzero_api can execute open_review and review_queue', async () => {
  for (const signature of [openFn, queueFn])
    for (const role of roles) {
      const { rows } = await query(
        database,
        "select has_function_privilege($1, $2, 'EXECUTE') allowed",
        [role, signature],
      );
      assert.equal(
        rows[0].allowed,
        role === 'elzero_api',
        `${signature} ${role}`,
      );
    }
});

const strip = (src: string) =>
  src.replace(/--.*$/gm, '').replace(/\s+/g, '').toLowerCase();

// Round 2 (review finding 2): open_review also opens no second unclaimed
// assignment_submission review for the same learner and assignment key.
const dedupe = strip(`
  if review_reason = 'assignment_submission' then
    select i.item_key into assignment_key
      from public.assignment_submissions s
      join public.content_items i
        on i.id = s.content_item_id and i.content_version_id = s.content_version_id
      where s.id = submission;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      'manual_review_private.open_review:' || owner_id::text || ':' || assignment_key, 0));
    select * into saved from public.manual_reviews r
      where r.submission_id = submission and r.reason = review_reason;
    if found then return to_jsonb(saved); end if;
    select r.* into saved from public.manual_reviews r
      join public.assignment_submissions s on s.id = r.submission_id
      join public.content_items i
        on i.id = s.content_item_id and i.content_version_id = s.content_version_id
      where r.user_id = owner_id and r.reason = 'assignment_submission'
        and r.state = 'review_needed' and r.reviewer_id is null
        and i.item_key = assignment_key
      order by r.created_at, r.id
      limit 1
      for update of r;
    if found then return to_jsonb(saved); end if;
  end if;`);

test('AC6: the open_review body is the 0017 body with assignment_submission added to the accepted reasons and the one-open-review block', async () => {
  const before = strip(openBefore.src);
  const now = strip((await functionInfo(database, openFn)).src);
  const old = "notin('project_submission','check_failed')";
  const next =
    "notin('project_submission','check_failed','assignment_submission')";
  const declared = 'owner_iduuid;';
  const anchor =
    "ifnotfoundthenraiseexception'review_not_found:submission';endif;";
  assert.equal(before.split(old).length - 1, 1, 'the 0017 reasons');
  assert.equal(before.split(declared).length - 1, 1, 'the 0017 declarations');
  assert.equal(before.split(anchor).length - 1, 1, 'the 0017 owner lookup');
  assert.equal(
    now,
    before
      .replace(old, next)
      .replace(declared, `${declared}assignment_keytext;`)
      .replace(anchor, `${anchor}${dedupe}`),
  );
});

test('AC6: the review_queue body is the 0026 body with one changed predicate', async () => {
  const before = strip(queueFnBefore.src);
  const now = strip((await functionInfo(database, queueFn)).src);
  const old = "r.reason='check_failed'";
  const next = "r.reasonin('check_failed','assignment_submission')";
  assert.equal(before.split(old).length - 1, 1, 'the 0026 predicate');
  assert.equal(now, before.replace(old, next));
});

// --- AC6: no data change ------------------------------------------------------

test('AC6: applying 0036 writes, changes and deletes no row; it only records itself', () => {
  assert.ok(Object.keys(dataBefore).length > 40, 'every table hashed');
  assert.ok(
    Number(dataBefore['public.manual_reviews'].split(' ')[0]) >= 5,
    'the seeded reviews',
  );
  assert.deepEqual(dataAfter, dataBefore);
  assert.equal(recordsAfter, recordsBefore + 1, 'one migration record');
});

test('AC6: the queue answers exactly as before 0036 for the existing rows', async () => {
  assert.deepEqual(await w.queue(actor), queueBefore);
  const before = queueBefore as { reviews: Row[]; checks: Row[] };
  assert.ok(
    before.reviews.some((r) => r.id === seeded.projectReview),
    'a waiting project review',
  );
  assert.ok(
    before.reviews.some((r) => r.id === seeded.appeal),
    'an appeal',
  );
  assert.deepEqual(
    before.checks.map((c) => c.jobId),
    [seeded.stuckJob],
    'only the stuck check with no review',
  );
});

// --- AC6 and AC21: the constraint and the two functions -------------------------

test('AC21: the constraint accepts assignment_submission and still refuses other reasons', async () => {
  const learner = await w.user();
  const sub = await w.submission(learner);
  const insert = (reason: string) =>
    query(
      database,
      `insert into public.manual_reviews (user_id, submission_id, reason, due_at)
       values ($1, $2, $3, now() + interval '72 hours') returning id`,
      [learner, sub.id, reason],
    );
  await assert.rejects(insert('submission'), /manual_reviews_reason_check/);
  await assert.rejects(insert('assignment'), /manual_reviews_reason_check/);
  await assert.rejects(insert(''), /manual_reviews_reason_check/);
  const { rows } = await insert('assignment_submission');
  assert.equal(rows.length, 1);
  // One review per submission and reason still holds.
  await assert.rejects(insert('assignment_submission'), /unique|duplicate/i);
});

test('AC6: open_review opens an assignment_submission review once; appeal and unknown reasons stay invalid', async () => {
  const learner = await w.user();
  const sub = await w.submission(learner);
  const first = await w.call<Row>(
    'open_review',
    sub.id,
    'assignment_submission',
  );
  assert.equal(first.reason, 'assignment_submission');
  assert.equal(first.state, 'review_needed');
  assert.equal(first.user_id, learner);
  assert.equal(first.reviewer_id, null);
  assert.equal(
    new Date(String(first.due_at)).getTime() -
      new Date(String(first.created_at)).getTime(),
    72 * 3600 * 1000,
  );
  const again = await w.call<Row>(
    'open_review',
    sub.id,
    'assignment_submission',
  );
  assert.deepEqual(again, first, 'the same review');
  const { rows } = await query(
    database,
    `select action from public.manual_review_audit where review_id = $1`,
    [first.id],
  );
  assert.deepEqual(rows, [{ action: 'created' }], 'one created audit row');
  for (const reason of ['appeal', 'assignment', 'bogus'])
    await assert.rejects(
      w.call('open_review', sub.id, reason),
      /review_invalid/,
      reason,
    );
  // The other reasons still open.
  const other = await w.submission(learner);
  assert.equal(
    (await w.call<Row>('open_review', other.id, 'project_submission')).reason,
    'project_submission',
  );
});

test('AC6 (round 2): a resubmission while the learner has an unclaimed review for the same assignment opens no second review', async () => {
  const learner = await w.user();
  const sub = await w.submission(learner);
  const first = await w.call<Row>(
    'open_review',
    sub.id,
    'assignment_submission',
  );
  const audits = async () =>
    Number(
      (
        await query(
          database,
          `select count(*)::int n from public.manual_review_audit a
             join public.manual_reviews r on r.id = a.review_id
            where r.user_id = $1`,
          [learner],
        )
      ).rows[0].n,
    );
  const reviews = async () =>
    (
      await query(
        database,
        `select id, submission_id from public.manual_reviews
          where user_id = $1 and reason = 'assignment_submission'
          order by created_at, id`,
        [learner],
      )
    ).rows;
  assert.equal(await audits(), 1, 'the created audit row');
  const again = await w.resubmit(learner, sub);
  const answer = await w.call<Row>(
    'open_review',
    again.id,
    'assignment_submission',
  );
  assert.deepEqual(answer, first, 'the open review is returned');
  // A replay of the resubmission answers the same way.
  assert.deepEqual(
    await w.call<Row>('open_review', again.id, 'assignment_submission'),
    first,
  );
  for (let n = 0; n < 5; n++) {
    const more = await w.resubmit(learner, sub, `flood-${n}`);
    await w.call('open_review', more.id, 'assignment_submission');
  }
  assert.deepEqual(
    await reviews(),
    [{ id: first.id, submission_id: sub.id }],
    'still one review, on the first submission',
  );
  assert.equal(await audits(), 1, 'no audit row for the resubmissions');
  assert.equal(
    (await w.queue(actor)).reviews.filter((r) => r.id === first.id).length,
    1,
    'listed once',
  );
  // The resubmissions are stored.
  const { rows } = await query(
    database,
    `select count(*)::int n from public.assignment_submissions
      where user_id = $1 and content_item_id = $2`,
    [learner, sub.item],
  );
  assert.equal(rows[0].n, 7, 'every submission stored');
  // Another learner on the same assignment, and the same learner on another
  // assignment, each get their own review.
  const other = await w.user();
  const theirs = await w.resubmit(other, sub);
  const theirReview = await w.call<Row>(
    'open_review',
    theirs.id,
    'assignment_submission',
  );
  assert.notEqual(theirReview.id, first.id);
  assert.equal(theirReview.user_id, other);
  const next = await w.submission(learner);
  const nextReview = await w.call<Row>(
    'open_review',
    next.id,
    'assignment_submission',
  );
  assert.notEqual(nextReview.id, first.id);
  assert.equal(nextReview.submission_id, next.id);
});

test('AC6 (round 2): once the review is claimed or finalized, a resubmission opens a new review; other reasons are not deduplicated', async () => {
  const learner = await w.user();
  const sub = await w.submission(learner);
  const first = String(
    (await w.call<Row>('open_review', sub.id, 'assignment_submission')).id,
  );
  await w.call('claim_review', actor, first, 1);
  const claimed = await w.resubmit(learner, sub, 'after-claim');
  const second = await w.call<Row>(
    'open_review',
    claimed.id,
    'assignment_submission',
  );
  assert.notEqual(second.id, first, 'a claimed review does not absorb it');
  assert.equal(second.submission_id, claimed.id);
  assert.equal(second.state, 'review_needed');
  // The second is unclaimed: the next resubmission joins it.
  const third = await w.resubmit(learner, sub, 'third');
  assert.equal(
    (await w.call<Row>('open_review', third.id, 'assignment_submission')).id,
    second.id,
  );
  await w.decide(actor, String(second.id), good);
  const fourth = await w.resubmit(learner, sub, 'after-final');
  const after = await w.call<Row>(
    'open_review',
    fourth.id,
    'assignment_submission',
  );
  assert.notEqual(after.id, second.id, 'a finalized review does not absorb it');
  assert.equal(after.submission_id, fourth.id);
  // check_failed still opens one review per submission.
  const failedA = await w.submission(learner);
  const failedB = await w.resubmit(learner, failedA, 'failed-b');
  const a = await w.call<Row>('open_review', failedA.id, 'check_failed');
  const b = await w.call<Row>('open_review', failedB.id, 'check_failed');
  assert.notEqual(a.id, b.id);
});

test('AC6: the queue lists an assignment_submission review and hides its stuck check; a check_failed one still hides its check', async () => {
  const learner = await w.user();
  const sub = await w.submission(learner);
  const job = await w.job(learner, sub);
  assert.ok(
    (await w.queue(actor)).checks.some((c) => c.jobId === job),
    'listed while the submission has no review',
  );
  const review = await w.open(sub, 'assignment_submission');
  const queue = await w.queue(actor);
  assert.ok(!queue.checks.some((c) => c.jobId === job), 'hidden by the review');
  const row = queue.reviews.find((r) => r.id === review);
  assert.ok(row, 'the review is listed');
  assert.equal(row.reason, 'assignment_submission');
  assert.equal(row.claim, 'none');
  assert.deepEqual(row.assignment, {
    key: sub.key,
    titleAr: null,
    titleEn: `Assignment ${sub.key.split('.')[1]}`,
  });
  // A check_failed review hides its check as before; the stuck check of the
  // seed stays listed.
  const failed = await w.submission(learner);
  const failedJob = await w.job(learner, failed);
  await w.open(failed, 'check_failed');
  const later = await w.queue(actor);
  assert.ok(!later.checks.some((c) => c.jobId === failedJob));
  assert.ok(later.checks.some((c) => c.jobId === seeded.stuckJob));
  // A finalized assignment_submission review leaves the queue too.
  await w.decide(actor, review, good);
  assert.ok(!(await w.queue(actor)).reviews.some((r) => r.id === review));
});

test('AC6: the existing reviews are untouched and nothing is backfilled', async () => {
  const { rows } = await query(
    database,
    `select count(*)::int n from public.manual_reviews
      where reason = 'assignment_submission' and user_id = $1`,
    [seeded.learner],
  );
  assert.equal(rows[0].n, 0, 'no review opened for an existing submission');
});

// --- AC6: the documented down path -----------------------------------------------

const heading = /^### Assignment submission review migration\s*$/m;
function section() {
  const lines = environments().split('\n');
  const start = lines.findIndex((line) => heading.test(line));
  assert.ok(start >= 0, 'an "Assignment submission review migration" section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,3} /.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}
const openLine =
  '-- here: the manual_review_private.open_review function of 0017_manual_review.sql, as create or replace function';
const queueLine =
  '-- here: the manual_review_private.review_queue function of 0026_review_queue.sql, as create or replace function';

// The down path script of the section (a ```sql block from begin; to
// commit;), with the two old functions pasted where its comments say.
function downScript() {
  const script = /```sql\n(begin;\n[\s\S]*?\ncommit;)\n```/.exec(
    section(),
  )?.[1];
  assert.ok(script, 'the down path script');
  assert.ok(script.includes(openLine), 'the open_review placeholder');
  assert.ok(script.includes(queueLine), 'the review_queue placeholder');
  const source = (file: string) =>
    readFileSync(`${migrationsFolder}/${file}`, 'utf8');
  const between = (text: string, start: string) => {
    const from = text.indexOf(start);
    assert.ok(from >= 0, start);
    return text
      .slice(from, text.indexOf('\n$$;', from) + 4)
      .replace('create function', 'create or replace function');
  };
  const openBody = between(
    source('0017_manual_review.sql'),
    'create function manual_review_private.open_review(',
  );
  const queueBody = between(
    source('0026_review_queue.sql'),
    'create function manual_review_private.review_queue(',
  );
  // Function replacers: a replacement string would read $$ as $.
  return script
    .replace(openLine, () => openBody)
    .replace(queueLine, () => queueBody);
}

test('AC6: the documented down path gives back the catalog and constraints of the database before 0036 and removes the record', async () => {
  const d = await databaseAt(idx);
  const reference = await databaseAt(idx - 1);
  try {
    const record = async () =>
      Number(
        (
          await query(
            d,
            `select count(*)::int n from drizzle.__drizzle_migrations where created_at = ${when}`,
          )
        ).rows[0].n,
      );
    assert.equal(await record(), 1, 'the 0036 record');
    // Existing reviews of the old reasons survive the rollback.
    const dw = await world(d);
    const learner = await dw.user();
    const kept = await dw.open(await dw.submission(learner), 'check_failed');
    await d.client.exec(downScript());
    assert.equal(await record(), 0, 'the 0036 record is gone');
    assert.deepEqual(await catalog(d), await catalog(reference), 'catalog');
    assert.deepEqual(
      await constraints(d),
      await constraints(reference),
      'constraints',
    );
    const { rows } = await query(
      d,
      'select reason from public.manual_reviews where id = $1',
      [kept],
    );
    assert.deepEqual(rows, [{ reason: 'check_failed' }]);
    await assert.rejects(
      dw.call(
        'open_review',
        (await dw.submission(learner)).id,
        'assignment_submission',
      ),
      /review_invalid/,
      'open_review refuses the new reason again',
    );
  } finally {
    await d.close();
    await reference.close();
  }
});

test('AC6: the documented down path never deletes or changes an assignment_submission review', async () => {
  const d = await databaseAt(idx);
  try {
    const dw = await world(d);
    const learner = await dw.user();
    const review = await dw.open(
      await dw.submission(learner),
      'assignment_submission',
    );
    const before = await data(d);
    // With such a review the old constraint cannot come back; the script must
    // keep the row whether it stops or leaves the constraint wide.
    await d.client.exec(downScript()).catch(() => d.client.exec('rollback'));
    const { rows } = await query(
      d,
      'select reason, state from public.manual_reviews where id = $1',
      [review],
    );
    assert.deepEqual(rows, [
      { reason: 'assignment_submission', state: 'review_needed' },
    ]);
    const now = await data(d);
    for (const table of [
      'public.manual_reviews',
      'public.manual_review_audit',
      'public.assignment_submissions',
    ])
      assert.equal(now[table], before[table], table);
  } finally {
    await d.close();
  }
});

test('AC6: docs/environments.md describes the migration after the lesson read ids section, with checks and the down path', () => {
  const text = environments();
  const headings = text.split('\n').filter((line) => /^#{1,6} /.test(line));
  const mine = headings.findIndex((line) => heading.test(line));
  const previous = headings.findIndex((line) =>
    /^### Content removal migration\s*$/.test(line),
  );
  assert.ok(mine >= 0, 'the section heading');
  assert.ok(previous >= 0 && mine > previous, 'after the 0035 section');
  const body = section();
  for (const name of [
    tag,
    'manual_reviews_reason_check',
    'manual_review_private.open_review(uuid, text)',
    'manual_review_private.review_queue(uuid, integer)',
    'assignment_submission',
    'db:migrate',
    'MIGRATION_DATABASE_URL',
    'verify:staging',
    'has_function_privilege',
    'pg_get_constraintdef',
  ])
    assert.ok(body.includes(name), name);
  assert.match(body, /backfill/i, 'says nothing is backfilled');
  assert.ok(
    body.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the exact migration record delete',
  );
});
