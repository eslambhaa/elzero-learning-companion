import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Transaction } from '@electric-sql/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// admin-unpublish (owner request 2026-12-22), spec
// .abdy/jobs/admin-unpublish/spec.md, A1-A6, A8-A11, A13, A14, A22, A23 and
// the down path. Migration 0035_content_removal adds
// content_admin.withdraw(uuid, uuid) (publisher: published -> archived, no
// replacement) and content_admin.discard(uuid, uuid) (editor: hides a
// never-published draft), widens the two audit check constraints, adds the
// unique index content_admin_single_removal and replaces five function
// bodies (catalog, detail, transition, list_releases, compare_releases).
// Nothing is deleted: learner rows and the withdrawn version's rows stay.
//
// The number is a placeholder: the spec writes 0036 on the assumption that
// #123 (0035_friend_challenges) lands first. Whichever merges second is
// renumbered at integration; then `tag`, `idx`, `previousTag`, `when`
// below and the upTo() cut-offs move with it.
//
// The database is migrated to 0034 and seeded through the existing workflow
// (import, review, publish), learner rows are written on the published
// version, the catalog, constraints, function attributes and every table's
// rows are recorded, hostile default privileges are set (as in
// code-drafts-rls.test.ts) and 0035 is applied alone. The new functions are
// called in SQL as elzero_api, as the API does through the store.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number; breakpoints?: boolean };
type Result = { outcome: string; data?: Record<string, unknown> };

let database: Db;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

const tag = '0035_content_removal';
const idx = 35;
const previousTag = '0034_lesson_read_ids';
const previousWhen = 1766620800000;
const when = previousWhen + 86400000;
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const withdrawFn = 'content_admin.withdraw(uuid, uuid)';
const discardFn = 'content_admin.discard(uuid, uuid)';
const replaced = [
  'content_admin.catalog(uuid)',
  'content_admin.detail(uuid, uuid)',
  'content_admin.transition(uuid, uuid, uuid, uuid, text)',
  'release_history.list_releases(uuid)',
  'release_history.compare_releases(uuid, uuid)',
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
const sourceOf = (file: string) =>
  readFileSync(`${migrationsFolder}/${file}`, 'utf8');
/** The `create ... function name(` statement of `text`, through its `$$;`. */
const functionText = (text: string, start: string) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, start);
  return text.slice(from, text.indexOf('\n$$;', from) + 4);
};

// A copy of the migrations with the journal cut to tags numbered <= last.
async function upTo(last: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-content-removal-${last}-`));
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
  const folder = await upTo(last);
  try {
    return await createTestDatabase(folder);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

// Every relation, column ACL, policy, schema ACL, function (with its owner,
// ACL and definition), index and trigger, as text (the
// lesson-read-ids-rls.test.ts method).
async function catalog(d: Db = database) {
  const rows = await d.client.query<Row>(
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

// Every constraint of every user table, with its definition.
async function constraints(d: Db = database) {
  const { rows } = await d.client.query<Row>(
    `select c.conrelid::regclass::text || ' ' || c.conname || ' '
        || pg_get_constraintdef(c.oid) entry
       from pg_constraint c join pg_namespace n on n.oid = c.connamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname not like 'pg\\_%'
      order by 1`,
  );
  return rows.map((r) => String(r.entry));
}

// The rows of every table but the migration record, as sorted JSON text.
async function allRows(d: Db = database) {
  const { rows: tables } = await d.client.query<{ name: string }>(
    `select c.oid::regclass::text as name
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p')
        and n.nspname not in ('pg_catalog', 'information_schema', 'drizzle')
        and n.nspname not like 'pg\\_%'
      order by 1`,
  );
  const result: Record<string, string[]> = {};
  for (const { name } of tables) {
    const { rows } = await d.client.query<{ r: string }>(
      `select to_jsonb(x)::text r from ${name} x order by 1`,
    );
    result[name] = rows.map((row) => row.r);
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
async function functionInfo(signature: string, d: Db = database) {
  const { rows } = await d.client.query<Fn>(
    `select pg_get_userbyid(p.proowner) owner, p.proacl::text acl,
        p.prosecdef definer, p.provolatile::text volatile, p.proconfig config,
        format_type(p.prorettype, null) result,
        pg_get_function_identity_arguments(p.oid) args, p.prosrc src
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [signature],
  );
  assert.equal(rows.length, 1, `one ${signature}`);
  return rows[0];
}

// --- Fixture -------------------------------------------------------------------

const source = {
  url: 'https://elzero.org/roadmap',
  sourceName: 'Reference',
  retrievedOn: '2026-12-01',
  attributionNote: null,
};
// One course with two lessons and one grouped assignment, so publication
// projects stages, items, links, an assignment group and a classification.
const snapshotFor = (trackKey: string, label: string) => ({
  label,
  rights: { status: 'unknown', attribution: null, note: null },
  inventory: {
    schemaVersion: 1,
    trackKey,
    roadmap: source,
    snapshot: {
      snapshotOn: '2026-12-01',
      courseCount: 1,
      lessonCount: 2,
      assignmentCount: 1,
    },
    courses: [
      {
        courseKey: 'html',
        position: 1,
        sourceLabel: 'main',
        titleEn: 'HTML',
        lessonCount: 2,
        assignmentCount: 1,
        sources: [source],
        assignmentGroups: [
          {
            groupKey: 'html.group-one',
            position: 1,
            firstLesson: 1,
            lastLesson: 2,
            titleAr: null,
            titleEn: 'Group one',
            sources: [source],
          },
        ],
        items: [
          {
            itemKey: 'html.intro',
            kind: 'lesson',
            position: 1,
            titleAr: null,
            titleEn: 'Introduction',
            sources: [source],
          },
          {
            itemKey: 'html.tags',
            kind: 'lesson',
            position: 2,
            titleAr: null,
            titleEn: 'Tags',
            sources: [source],
          },
          {
            itemKey: 'html.task',
            kind: 'assignment',
            position: 3,
            titleAr: null,
            titleEn: 'Task',
            assignmentGroupKey: 'html.group-one',
            sources: [source],
          },
        ],
      },
    ],
  },
  prerequisites: {
    schemaVersion: 1,
    trackKey,
    courses: [{ courseKey: 'html', position: 1, sourceLabel: 'main' }],
    edges: [],
  },
});

/** Runs one content_admin (or other) call as elzero_api, like the store. */
async function asApi<T = Result>(text: string, params: unknown[] = []) {
  return database.client.transaction(async (tx) => {
    await tx.exec('set local role elzero_api');
    const { rows } = await tx.query<{ result: T }>(
      `select ${text} as result`,
      params,
    );
    return rows[0].result;
  });
}
const withdraw = (actor: string, target: string) =>
  asApi('content_admin.withdraw($1, $2)', [actor, target]);
const discard = (actor: string, target: string) =>
  asApi('content_admin.discard($1, $2)', [actor, target]);
const importDraft = async (actor: string, trackKey: string, label: string) => {
  const created = await asApi('content_admin.import_snapshot($1, $2)', [
    actor,
    JSON.stringify(snapshotFor(trackKey, label)),
  ]);
  assert.equal(created.outcome, 'ok', `import ${label}`);
  return String(created.data?.id);
};
const detail = (actor: string, target: string) =>
  asApi('content_admin.detail($1, $2)', [actor, target]);
const catalogOf = (actor: string) =>
  asApi('content_admin.catalog($1)', [actor]);
const baselineOf = async (actor: string, target: string) => {
  const d = await detail(actor, target);
  assert.equal(d.outcome, 'ok');
  const base = d.data?.baseline as { id: string } | null;
  return [base?.id ?? null, (d.data?.baselineRevision as string) ?? null] as [
    string | null,
    string | null,
  ];
};
const transition = async (
  actor: string,
  target: string,
  decision: 'review' | 'publish',
  pinned?: [string | null, string | null],
) => {
  const [baseline, revision] = pinned ?? (await baselineOf(actor, target));
  return asApi('content_admin.transition($1, $2, $3, $4, $5)', [
    actor,
    target,
    baseline,
    revision,
    decision,
  ]);
};
async function publishNew(actor: string, trackKey: string, label: string) {
  const id = await importDraft(actor, trackKey, label);
  assert.equal((await transition(actor, id, 'review')).outcome, 'ok');
  assert.equal((await transition(actor, id, 'publish')).outcome, 'ok');
  return id;
}
async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
const setGrant = (user: string, role: 'editor' | 'publisher') =>
  q('select content_admin.set_grant($1, $2, true)', [user, role]);
const statusOf = async (id: string) =>
  (await q('select status from public.content_versions where id = $1', [id]))
    .rows[0]?.status;
const auditCount = async () =>
  Number(
    (await q('select count(*)::int n from content_admin.audit')).rows[0].n,
  );
const revisionOf = async (trackKey: string) =>
  (
    await q(
      `select r.revision from content_admin.baseline_revisions r
         join public.tracks t on t.id = r.track_id where t.key = $1`,
      [trackKey],
    )
  ).rows[0]?.revision as string | undefined;
const versionRow = async (id: string) =>
  (await q('select * from public.content_versions where id = $1', [id]))
    .rows[0];

// The learner tables A6 names, and the content rows of one version.
const learnerTables = [
  'public.lesson_progress',
  'public.lesson_notes',
  'public.lesson_note_revisions',
  'public.assignment_submissions',
  'public.stage_progress',
  'public.certificates',
  'public.code_drafts',
];
const versionTables = [
  'public.stage_versions',
  'public.content_items',
  'public.source_links',
  'public.assignment_groups',
  'public.assignment_group_sources',
  'public.assignment_group_items',
  'public.stage_classifications',
];
async function rowsOf(tables: string[], version?: string) {
  const out: Record<string, string[]> = {};
  for (const table of tables) {
    const { rows } = await q(
      `select to_jsonb(x)::text r from ${table} x${version ? ' where content_version_id = $1' : ''} order by 1`,
      version ? [version] : [],
    );
    out[table] = rows.map((row) => String(row.r));
  }
  return out;
}

let editor: string; // editor grant only
let publisher: string; // publisher grant only
let both: string; // both grants
let nobody: string; // no grant
let learner: string;
let superseded: string; // front-end, archived by the publication of `current`
let current: string; // front-end, published: the one withdrawn
let draftOne: string; // front-end, never reviewed: discarded
let draftTwo: string; // front-end, reviewed against `current`: discarded
let legacyVersion: string; // operator-created, published, no import row
let catalogBefore: string[];
let constraintsBefore: string[];
let rowsBefore: Record<string, string[]>;
const functionsBefore = new Map<string, Fn>();

before(async () => {
  database = await databaseAt(34);
  editor = await newUser();
  publisher = await newUser();
  both = await newUser();
  nobody = await newUser();
  learner = await newUser();
  await setGrant(editor, 'editor');
  await setGrant(publisher, 'publisher');
  await setGrant(both, 'editor');
  await setGrant(both, 'publisher');

  superseded = await publishNew(both, 'front-end', 'first');
  current = await publishNew(both, 'front-end', 'second');
  draftOne = await importDraft(editor, 'front-end', 'draft-one');
  draftTwo = await importDraft(editor, 'front-end', 'draft-two');
  assert.equal((await transition(editor, draftTwo, 'review')).outcome, 'ok');
  assert.equal(await statusOf(superseded), 'archived');
  assert.equal(await statusOf(current), 'published');

  // A published version an operator created in SQL: it has no import row.
  const track = (
    await q(
      "insert into public.tracks (key) values ('legacy-track') returning id",
    )
  ).rows[0].id;
  legacyVersion = String(
    (
      await q(
        `insert into public.content_versions (track_id, label)
         values ($1, 'legacy') returning id`,
        [track],
      )
    ).rows[0].id,
  );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [legacyVersion],
  );

  // Learner rows on the published version.
  const stage = String(
    (
      await q(
        "select id from public.stage_versions where content_version_id = $1 and stage_key = 'html'",
        [current],
      )
    ).rows[0].id,
  );
  const item = async (key: string) =>
    String(
      (
        await q(
          'select id from public.content_items where content_version_id = $1 and item_key = $2',
          [current, key],
        )
      ).rows[0].id,
    );
  await q(
    `insert into public.lesson_progress
       (user_id, content_version_id, content_item_id, stage_version_id, evidence_source, verification_status)
     values ($1, $2, $3, $4, 'self_report', 'unverified')`,
    [learner, current, await item('html.intro'), stage],
  );
  await q(
    `insert into public.lesson_notes (user_id, lesson_key, body, version)
     values ($1, 'html.intro', 'My private note', 1)`,
    [learner],
  );
  await q(
    `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
     values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
       'https://github.com/learner/html-task')`,
    [learner, current, await item('html.task'), stage],
  );
  await q(
    `insert into public.stage_progress (user_id, content_version_id, stage_version_id, source, outcome)
     values ($1, $2, $3, 'server', 'completed_learning')`,
    [learner, current, stage],
  );
  await q(
    `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
     values ($1, $2, 'abcdefghjkmnpqrstvwxyz0123456789', 'Test Learner')`,
    [learner, current],
  );
  await q(
    `insert into public.code_drafts (user_id, assignment_key, html, css, version)
     values ($1, 'html.task', '<p>draft</p>', 'p { color: red; }', 1)`,
    [learner],
  );

  catalogBefore = await catalog();
  constraintsBefore = await constraints();
  rowsBefore = await allRows();
  for (const signature of [...replaced])
    functionsBefore.set(signature, await functionInfo(signature));

  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0035 alone on the 0034 database.
  const upTo35 = await upTo(idx);
  try {
    await migrate(database.db, { migrationsFolder: upTo35 });
  } finally {
    await rm(upTo35, { force: true, recursive: true });
  }
});
after(() => database?.close());

// --- A1: journal and file ------------------------------------------------------

test(`A1: journal has ${tag} once, idx ${idx}, right after ${previousTag}, one day later, with breakpoints, followed only by 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects`, () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, `one ${tag} entry`);
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx, `idx ${idx}`);
  // Only 0036_assignment_review (#41), 0037_friend_challenges (#123), 0038_planner_schedule (#84c), 0039_project_showcase (#124), 0040_placement_practical (#117), 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) may follow 0035.
  const following: Record<number, string> = {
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
    'only 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0035',
  );
  assert.equal(
    entries.find((e) => e.idx === idx - 1)?.tag,
    previousTag,
    `stacked on ${previousTag}`,
  );
  assert.equal(
    entries.find((e) => e.tag === previousTag)?.when,
    previousWhen,
    'the previous tail',
  );
  assert.equal(entry.when, when, 'when = previous tail + 86400000');
  assert.equal(entry.breakpoints, true, 'breakpoints: true');
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < idx),
    `no other entry numbered ${idx} before it`,
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('A1/A23: the file names the owner request and the down path, uses breakpoints, and holds only the planned statements', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = sql.slice(0, sql.search(/^[^-\n]/m));
  assert.match(header, /2026-12-22/, 'the owner request date');
  assert.match(header, /down[- ]path|revers/i, 'the down path');
  assert.match(sql, /^--> statement-breakpoint$/m, 'statement breakpoints');
  const statements = statementsOnly(sql);
  assert.match(
    statements,
    /\bcreate\s+function\s+content_admin\.withdraw\s*\(\s*actor\s+uuid\s*,\s*target\s+uuid\s*\)\s*returns\s+jsonb/i,
  );
  assert.match(
    statements,
    /\bcreate\s+function\s+content_admin\.discard\s*\(\s*actor\s+uuid\s*,\s*target\s+uuid\s*\)\s*returns\s+jsonb/i,
  );
  for (const name of [
    'content_admin.catalog',
    'content_admin.detail',
    'content_admin.transition',
    'release_history.list_releases',
    'release_history.compare_releases',
  ])
    assert.match(
      statements,
      new RegExp(
        `\\bcreate\\s+or\\s+replace\\s+function\\s+${name.replace('.', '\\.')}\\s*\\(`,
        'i',
      ),
      name,
    );
  assert.match(
    statements,
    /\bcreate\s+unique\s+index\s+content_admin_single_removal\s+on\s+content_admin\.audit\s*\(\s*import_id\s*\)\s*where\b/i,
  );
  // Step 9: only the two new signatures are revoked and granted; no
  // schema-wide revoke, so every other ACL stays.
  assert.doesNotMatch(
    statements,
    /\bon\s+all\s+(functions|tables|sequences)\b/i,
  );
  const topLevel = statements
    .split(';')
    .map((part) => part.replace(/\s+/g, ' ').trim().toLowerCase())
    .filter((part) => /^(grant|revoke)\b/.test(part));
  assert.ok(topLevel.length >= 2, `grant and revoke: ${topLevel.join(' | ')}`);
  for (const statement of topLevel)
    assert.match(
      statement,
      /^(grant execute|revoke all|revoke execute) on function content_admin\.(withdraw|discard)\(uuid, ?uuid\)(, content_admin\.(withdraw|discard)\(uuid, ?uuid\))? (to|from) /,
      statement,
    );
  for (const [pattern, name] of [
    [/\bcreate\s+table\b/i, 'create table'],
    [/\bdrop\s+table\b/i, 'drop table'],
    [/\bdrop\s+function\b/i, 'drop function'],
    [/\bdrop\s+index\b/i, 'drop index'],
    [/\bcreate\s+schema\b/i, 'create schema'],
    [/\bpolicy\b/i, 'policy'],
    [/\btruncate\b/i, 'truncate'],
    [/\bdelete\s+from\b/i, 'delete'],
    [/\bon\s+delete\b/i, 'foreign key action'],
    [/\breferences\b/i, 'foreign key'],
    [/\bsecurity\s+invoker\b/i, 'security invoker'],
    [/\balter\s+function\b/i, 'alter function'],
    [/\bowner\s+to\b/i, 'owner change'],
    [/\balter\s+table\s+public\./i, 'public table change'],
    [/\bdisable\s+trigger\b/i, 'trigger disabled'],
  ] as [RegExp, string][])
    assert.doesNotMatch(statements, pattern, `no ${name}`);
});

// --- A2, A3: catalog after 0035 -----------------------------------------------------

test('A2: 0035 adds only withdraw, discard and content_admin_single_removal and replaces only the five bodies, under hostile default privileges', async () => {
  const now = await catalog();
  const added = now.filter((entry) => !catalogBefore.includes(entry));
  const removed = catalogBefore.filter((entry) => !now.includes(entry));
  const head = (entry: string) => entry.split(' ').slice(0, -1).join(' ');
  const signature = (sig: string) => sig.replace(/,\s*/g, ',');
  const prefixes = replaced.map((sig) => `fn ${signature(sig)} `);
  assert.equal(
    removed.length,
    5,
    `five bodies replaced:\n${removed.join('\n')}`,
  );
  for (const prefix of prefixes) {
    const was = removed.filter((entry) => entry.startsWith(prefix));
    const is = added.filter((entry) => entry.startsWith(prefix));
    assert.equal(was.length, 1, `${prefix}was replaced`);
    assert.equal(is.length, 1, `${prefix}is replaced`);
    // Same owner and ACL; only the definition hash differs.
    assert.equal(head(is[0]), head(was[0]), prefix);
  }
  const rest = added.filter(
    (entry) => !prefixes.some((prefix) => entry.startsWith(prefix)),
  );
  assert.equal(rest.length, 3, `three new entries:\n${rest.join('\n')}`);
  assert.ok(
    rest.some((e) => e.startsWith(`fn ${signature(withdrawFn)} `)),
    'withdraw',
  );
  assert.ok(
    rest.some((e) => e.startsWith(`fn ${signature(discardFn)} `)),
    'discard',
  );
  const index = rest.find((e) =>
    e.startsWith('index content_admin.content_admin_single_removal '),
  );
  assert.ok(index, 'the new index');
  assert.match(
    index,
    /CREATE UNIQUE INDEX content_admin_single_removal ON content_admin\.audit USING btree \(import_id\) WHERE /,
  );
  const where = index.slice(index.indexOf(' WHERE '));
  assert.ok(where.includes("'withdraw'") && where.includes("'discard'"));
  for (const other of ['import', 'review', 'publish', 'grant', 'revoke'])
    assert.ok(!where.includes(`'${other}'`), `the index leaves out ${other}`);
});

test('A2: only the two audit check constraints change, under the same names, widened to withdraw and discard', async () => {
  const now = await constraints();
  const added = now.filter((entry) => !constraintsBefore.includes(entry));
  const removed = constraintsBefore.filter((entry) => !now.includes(entry));
  const names = (list: string[]) =>
    list.map((entry) => entry.split(' ').slice(0, 2).join(' ')).sort();
  assert.deepEqual(names(removed), [
    'content_admin.audit audit_action_check',
    'content_admin.audit audit_check',
  ]);
  assert.deepEqual(names(added), names(removed), 'the same names');
  const action = added.find((e) => e.includes(' audit_action_check '))!;
  for (const value of [
    'import',
    'review',
    'publish',
    'grant',
    'revoke',
    'withdraw',
    'discard',
  ])
    assert.ok(action.includes(`'${value}'`), `audit_action_check: ${value}`);
});

test('A2: the five replaced functions keep owner, security definer, empty search_path, volatility and ACL', async () => {
  for (const signature of replaced) {
    const was = functionsBefore.get(signature)!;
    const now = await functionInfo(signature);
    assert.equal(now.owner, was.owner, `${signature} owner`);
    assert.equal(now.acl, was.acl, `${signature} ACL`);
    assert.equal(now.definer, true, `${signature} security definer`);
    assert.equal(now.volatile, was.volatile, `${signature} volatility`);
    assert.deepEqual(now.config, ['search_path=""'], `${signature} path`);
    assert.equal(now.result, 'jsonb', `${signature} returns jsonb`);
    assert.equal(now.args, was.args, `${signature} arguments`);
  }
});

test('A2/A3: withdraw and discard are volatile security definer jsonb functions with an empty search_path, owned like transition', async () => {
  const transitionOwner = functionsBefore.get(replaced[2])!.owner;
  for (const signature of [withdrawFn, discardFn]) {
    const fn = await functionInfo(signature);
    assert.equal(fn.args, 'actor uuid, target uuid', signature);
    assert.equal(fn.result, 'jsonb', signature);
    assert.equal(fn.definer, true, `${signature} security definer`);
    assert.equal(fn.volatile, 'v', `${signature} volatile`);
    assert.deepEqual(fn.config, ['search_path=""'], signature);
    assert.equal(fn.owner, transitionOwner, `${signature} owner`);
  }
});

// The bodies: the old body plus only the lines the spec lists. Whitespace,
// comments and case are ignored; an alias of content_admin.audit is free.
const strip = (src: string) =>
  src.replace(/--.*$/gm, '').replace(/\s+/g, '').toLowerCase();
const auditExists = (key: string, action: string) => {
  const column = (name: string) => `(?:\\w+\\.)?${name}`;
  const a = `${column('import_id')}=${key.replace(/\./g, '\\.')}`;
  const b = `${column('action')}='${action}'`;
  return `exists\\(select1fromcontent_admin\\.audit(?:as)?\\w*where(?:${a}and${b}|${b}and${a})\\)`;
};
const guard = (outcome: string) =>
  new RegExp(
    `if${auditExists('target', 'discard')}thenreturn'\\{"outcome":"${outcome}"\\}';endif;`,
  );

test('A2: catalog is the 0007 body plus the discard filter on imports', async () => {
  const before = strip(functionsBefore.get(replaced[0])!.src);
  const now = strip((await functionInfo(replaced[0])).src);
  const filter = new RegExp(`wherenot${auditExists('i.id', 'discard')}`, 'g');
  assert.equal((now.match(filter) ?? []).length, 1, 'one discard filter');
  assert.equal(now.replace(filter, ''), before);
});

test('A2: detail is the 0030 body plus a discard check, right after the import lookup, answering missing', async () => {
  const before = strip(functionsBefore.get(replaced[1])!.src);
  const now = strip((await functionInfo(replaced[1])).src);
  const check = guard('missing');
  assert.match(now, check);
  const lookup = `ifnotfoundthenreturn'{"outcome":"missing"}';endif;`;
  assert.ok(
    now.indexOf(lookup) >= 0 &&
      now.search(check) === now.indexOf(lookup) + lookup.length,
    'right after the import lookup',
  );
  assert.equal(now.replace(check, ''), before);
});

test('A2: transition is the 0007 body plus a discard check, right after the track lock, answering conflict', async () => {
  const before = strip(functionsBefore.get(replaced[2])!.src);
  const now = strip((await functionInfo(replaced[2])).src);
  const check = guard('conflict');
  assert.match(now, check);
  const lock = 'perform1frompublic.trackswhereid=draft.track_idforupdate;';
  assert.ok(
    now.indexOf(lock) >= 0 &&
      now.search(check) === now.indexOf(lock) + lock.length,
    'right after the track lock',
  );
  assert.equal(now.replace(check, ''), before);
});

test('A2: list_releases and compare_releases are the 0008 bodies plus the withdraw filter on every archived-version predicate', async () => {
  const filter = new RegExp(`andnot${auditExists('v.id', 'withdraw')}`, 'g');
  for (const [signature, count] of [
    [replaced[3], 2],
    [replaced[4], 1],
  ] as [string, number][]) {
    const before = strip(functionsBefore.get(signature)!.src);
    const now = strip((await functionInfo(signature)).src);
    assert.equal(
      (before.match(/v\.status='archived'/g) ?? []).length,
      count,
      `${signature}: archived predicates`,
    );
    assert.equal(
      (now.match(filter) ?? []).length,
      count,
      `${signature}: one filter per archived predicate`,
    );
    assert.equal(now.replace(filter, ''), before, signature);
  }
});

test('A3: only elzero_api can execute withdraw and discard; public and the client roles cannot', async () => {
  for (const signature of [withdrawFn, discardFn]) {
    for (const role of ['public', ...roles]) {
      const { rows } = await q(
        "select has_function_privilege($1, $2, 'EXECUTE') allowed",
        [role, signature],
      );
      assert.equal(
        rows[0].allowed,
        role === 'elzero_api',
        `${signature} ${role}`,
      );
    }
    for (const role of ['anon', 'authenticated', 'service_role'])
      await assert.rejects(
        database.client.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query(
            `select ${signature.replace('(uuid, uuid)', '')}($1, $2)`,
            [both, current],
          );
        }),
        /permission denied/,
        `${signature} ${role}`,
      );
  }
  // The content tables stay ungranted to every client role and the API.
  for (const table of [
    'content_admin.audit',
    'content_admin.imports',
    'public.content_versions',
  ])
    for (const role of roles)
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const { rows } = await q(
          'select has_table_privilege($1, $2, $3) allowed',
          [role, table, privilege],
        );
        assert.equal(rows[0].allowed, false, `${role} ${privilege} ${table}`);
      }
});

test('A23: applying 0035 writes, changes and deletes no row in any table', async () => {
  assert.deepEqual(await allRows(), rowsBefore);
});

// --- A11: the audit table ----------------------------------------------------------

const insertAudit = (
  tx: Transaction,
  action: string,
  fields: Record<string, unknown>,
) => {
  const names = Object.keys(fields);
  return tx.query(
    `insert into content_admin.audit (action, ${names.join(', ')})
     values ($1, ${names.map((_, i) => `$${i + 2}`).join(', ')})`,
    [action, ...names.map((name) => fields[name])],
  );
};
const rolledBack = (run: (tx: Transaction) => Promise<unknown>) =>
  database.client.transaction(async (tx) => {
    await run(tx);
    throw new Error('rolled-back-on-purpose');
  });

test('A11: the audit allows withdraw and discard only with actor and import set and the operator and role columns null', async () => {
  const count = await auditCount();
  for (const action of ['withdraw', 'discard'])
    await assert.rejects(
      rolledBack((tx) =>
        insertAudit(tx, action, { actor_id: both, import_id: draftOne }),
      ),
      /rolled-back-on-purpose/,
      `${action} with actor and import is allowed`,
    );
  for (const action of ['withdraw', 'discard'])
    for (const fields of [
      { import_id: draftOne },
      { actor_id: both },
      { actor_id: both, import_id: draftOne, operator_name: 'postgres' },
      { actor_id: both, import_id: draftOne, target_user_id: learner },
      { actor_id: both, import_id: draftOne, target_role: 'editor' },
    ])
      await assert.rejects(
        rolledBack((tx) => insertAudit(tx, action, fields)),
        /audit_check|check constraint/,
        `${action} ${JSON.stringify(Object.keys(fields))}`,
      );
  await assert.rejects(
    rolledBack((tx) =>
      insertAudit(tx, 'delete', { actor_id: both, import_id: draftOne }),
    ),
    /audit_action_check|check constraint/,
    'an unknown action',
  );
  // The old shapes still hold.
  await assert.rejects(
    rolledBack((tx) =>
      insertAudit(tx, 'publish', { actor_id: both, import_id: draftOne }),
    ),
    /rolled-back-on-purpose/,
  );
  await assert.rejects(
    rolledBack((tx) =>
      insertAudit(tx, 'grant', {
        operator_name: 'postgres',
        target_user_id: learner,
        target_role: 'editor',
      }),
    ),
    /rolled-back-on-purpose/,
  );
  assert.equal(await auditCount(), count, 'nothing written');
});

test('A11: a second removal row for the same import violates content_admin_single_removal', async () => {
  for (const [first, second] of [
    ['withdraw', 'discard'],
    ['discard', 'discard'],
    ['withdraw', 'withdraw'],
  ])
    await assert.rejects(
      rolledBack(async (tx) => {
        await insertAudit(tx, first, { actor_id: both, import_id: draftOne });
        await insertAudit(tx, second, { actor_id: both, import_id: draftOne });
      }),
      /content_admin_single_removal/,
      `${first} then ${second}`,
    );
  // Removal rows of two imports do not collide.
  await assert.rejects(
    rolledBack(async (tx) => {
      await insertAudit(tx, 'discard', { actor_id: both, import_id: draftOne });
      await insertAudit(tx, 'discard', { actor_id: both, import_id: draftTwo });
    }),
    /rolled-back-on-purpose/,
  );
});

test('A11: client roles still cannot write the audit, and it stays append-only', async () => {
  for (const role of roles) {
    for (const statement of [
      `insert into content_admin.audit (action, actor_id, import_id) values ('withdraw', '${both}', '${current}')`,
      `insert into content_admin.audit (action, actor_id, import_id) values ('discard', '${both}', '${draftOne}')`,
      "update content_admin.audit set action = 'withdraw'",
      'delete from content_admin.audit',
      'truncate content_admin.audit',
    ])
      await assert.rejects(
        database.client.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          return tx.query(statement);
        }),
        /permission denied/,
        `${role}: ${statement}`,
      );
  }
  for (const statement of [
    "update content_admin.audit set action = 'withdraw' where action = 'publish'",
    "delete from content_admin.audit where action = 'review'",
    'truncate content_admin.audit',
    'delete from content_admin.imports',
  ])
    await assert.rejects(q(statement), /append-only/, statement);
});

// --- A5, A9: refusals before any removal ----------------------------------------------

test('A5: withdraw is denied without the publisher grant, missing for an unknown id or a version with no import row, and a conflict for a draft or an archived version; a refusal writes nothing', async () => {
  const count = await auditCount();
  const statuses = async () =>
    Promise.all([superseded, current, legacyVersion].map((id) => statusOf(id)));
  const was = await statuses();
  const revision = await revisionOf('front-end');
  for (const actor of [nobody, editor, randomUUID()])
    assert.deepEqual(await withdraw(actor, current), { outcome: 'denied' });
  assert.deepEqual(await withdraw(publisher, randomUUID()), {
    outcome: 'missing',
  });
  assert.deepEqual(await withdraw(publisher, legacyVersion), {
    outcome: 'missing',
  });
  for (const target of [draftOne, draftTwo, superseded])
    assert.deepEqual(await withdraw(publisher, target), {
      outcome: 'conflict',
    });
  assert.equal(await auditCount(), count, 'no audit row');
  assert.deepEqual(await statuses(), was, 'no status changed');
  assert.equal(await revisionOf('front-end'), revision, 'no revision change');
});

test('A9: discard is denied without the editor grant, missing for an unknown id, and a conflict for a published or archived version; a refusal writes nothing', async () => {
  const count = await auditCount();
  for (const actor of [nobody, publisher, randomUUID()])
    assert.deepEqual(await discard(actor, draftOne), { outcome: 'denied' });
  assert.deepEqual(await discard(editor, randomUUID()), {
    outcome: 'missing',
  });
  assert.deepEqual(await discard(editor, legacyVersion), {
    outcome: 'missing',
  });
  for (const target of [current, superseded])
    assert.deepEqual(await discard(editor, target), { outcome: 'conflict' });
  assert.equal(await auditCount(), count, 'no audit row');
  const listed = (await catalogOf(editor)).data?.versions as { id: string }[];
  assert.ok(
    listed.some((v) => v.id === draftOne),
    'draft one still listed',
  );
});

// --- A4, A6: withdraw ------------------------------------------------------------------

test('A4/A6: a publisher withdraws the published version: archived, no baseline, a new revision, one audit row, and no learner or content row changed', async () => {
  const learnerBefore = await rowsOf(learnerTables);
  const contentBefore = await rowsOf(versionTables, current);
  const supersededRowsBefore = await rowsOf(versionTables, superseded);
  const versionBefore = await versionRow(current);
  const revisionBefore = await revisionOf('front-end');
  const count = await auditCount();
  // Spot checks so the comparison is not vacuous.
  for (const table of learnerTables.filter((t) => !t.includes('revisions')))
    assert.ok(learnerBefore[table].length > 0, `${table} has a row`);
  for (const table of versionTables)
    assert.ok(contentBefore[table].length > 0, `${table} has a row`);

  const started = Date.now();
  const result = await withdraw(publisher, current);
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  const event = result.data!;
  assert.deepEqual(Object.keys(event).sort(), [
    'action',
    'actor',
    'at',
    'baselineId',
    'baselineRevision',
  ]);
  assert.equal(event.action, 'withdraw');
  assert.equal(event.actor, publisher);
  assert.equal(event.baselineId, current);
  assert.ok(Math.abs(Date.parse(String(event.at)) - started) < 60_000, 'at');

  const versionAfter = await versionRow(current);
  assert.equal(versionAfter.status, 'archived');
  assert.ok(versionAfter.archived_at, 'archived_at set');
  const others = (row: Row) =>
    Object.fromEntries(
      Object.entries(row).filter(
        ([name]) => name !== 'status' && name !== 'archived_at',
      ),
    );
  assert.deepEqual(
    others(versionAfter),
    others(versionBefore),
    'every other column unchanged',
  );
  const baseline = await q(
    "select content_admin.baseline(id) b from public.tracks where key = 'front-end'",
  );
  assert.equal(baseline.rows[0].b, null, 'no publication on the track');
  const revisionAfter = await revisionOf('front-end');
  assert.notEqual(revisionAfter, revisionBefore, 'the revision changed');
  assert.equal(event.baselineRevision, revisionAfter, 'the new revision');

  assert.equal(await auditCount(), count + 1, 'one audit row');
  const { rows } = await q(
    `select action, actor_id, import_id, baseline_id, baseline_revision,
        operator_name, target_user_id, target_role
       from content_admin.audit where import_id = $1 and action = 'withdraw'`,
    [current],
  );
  assert.deepEqual(rows, [
    {
      action: 'withdraw',
      actor_id: publisher,
      import_id: current,
      baseline_id: current,
      baseline_revision: revisionAfter,
      operator_name: null,
      target_user_id: null,
      target_role: null,
    },
  ]);

  assert.deepEqual(await rowsOf(learnerTables), learnerBefore, 'learner rows');
  assert.deepEqual(
    await rowsOf(versionTables, current),
    contentBefore,
    'the withdrawn version rows',
  );
  assert.deepEqual(
    await rowsOf(versionTables, superseded),
    supersededRowsBefore,
    'the older version rows',
  );
  assert.equal(await statusOf(superseded), 'archived', 'no older version back');
  const { rows: published } = await q(
    "select count(*)::int n from public.content_versions v join public.tracks t on t.id = v.track_id where t.key = 'front-end' and v.status = 'published'",
  );
  assert.equal(published[0].n, 0);
});

test('A5: a second withdraw, by any publisher, is a conflict and writes nothing', async () => {
  const count = await auditCount();
  for (const actor of [publisher, both])
    assert.deepEqual(await withdraw(actor, current), { outcome: 'conflict' });
  assert.equal(await auditCount(), count);
});

test('A13/D5: detail of the withdrawn version is archived with its events ending in withdraw; catalog lists it as archived; a draft reviewed against it is stale', async () => {
  const d = await detail(both, current);
  assert.equal(d.outcome, 'ok');
  const draft = d.data?.draft as { status: string };
  assert.equal(draft.status, 'archived');
  const events = d.data?.events as { action: string; actor: string }[];
  assert.deepEqual(
    events.map((e) => e.action),
    ['import', 'review', 'publish', 'withdraw'],
  );
  assert.equal(events.at(-1)?.actor, publisher);
  const listed = (await catalogOf(editor)).data?.versions as {
    id: string;
    status: string;
  }[];
  assert.equal(listed.find((v) => v.id === current)?.status, 'archived');
  assert.equal(listed.find((v) => v.id === superseded)?.status, 'archived');
  // The draft reviewed against the withdrawn version must be reviewed again.
  const stale = await detail(editor, draftTwo);
  assert.equal(stale.data?.baseline, null);
  assert.equal(stale.data?.reviewed, false);
});

// --- A8, A9: discard -------------------------------------------------------------------

test('A8: an editor discards a never-published draft: catalog omits it, detail is missing, review and publish are conflicts, and its import row is unchanged', async () => {
  const importBefore = (
    await q(
      'select to_jsonb(i)::text r, snapshot::text s from content_admin.imports i where id = $1',
      [draftOne],
    )
  ).rows[0];
  const revision = await revisionOf('front-end');
  const count = await auditCount();
  const result = await discard(editor, draftOne);
  assert.equal(result.outcome, 'ok', JSON.stringify(result));
  const event = result.data!;
  assert.deepEqual(Object.keys(event).sort(), [
    'action',
    'actor',
    'at',
    'baselineId',
    'baselineRevision',
  ]);
  assert.equal(event.action, 'discard');
  assert.equal(event.actor, editor);
  // The track has no publication since the withdraw.
  assert.equal(event.baselineId, null);
  assert.equal(event.baselineRevision, revision);
  assert.ok(Number.isFinite(Date.parse(String(event.at))));
  assert.equal(await auditCount(), count + 1);
  assert.equal(await revisionOf('front-end'), revision, 'no revision change');

  for (const actor of [editor, publisher, both]) {
    const listed = (await catalogOf(actor)).data?.versions as { id: string }[];
    assert.ok(!listed.some((v) => v.id === draftOne), `catalog of ${actor}`);
    assert.ok(
      listed.some((v) => v.id === draftTwo),
      'other drafts listed',
    );
    assert.deepEqual(await detail(actor, draftOne), { outcome: 'missing' });
  }
  const pinned: [null, string | null] = [null, revision ?? null];
  assert.deepEqual(await transition(both, draftOne, 'review', pinned), {
    outcome: 'conflict',
  });
  assert.deepEqual(await transition(both, draftOne, 'publish', pinned), {
    outcome: 'conflict',
  });
  assert.equal(await auditCount(), count + 1, 'the refusals write nothing');
  const importAfter = (
    await q(
      'select to_jsonb(i)::text r, snapshot::text s from content_admin.imports i where id = $1',
      [draftOne],
    )
  ).rows[0];
  assert.deepEqual(importAfter, importBefore, 'the import row, byte-identical');
  assert.equal(await statusOf(draftOne), undefined, 'no registry row');
});

test('A8: a reviewed draft, once discarded, cannot be published even with the current baseline', async () => {
  const revision = (await revisionOf('front-end')) ?? null;
  assert.equal(
    (await transition(editor, draftTwo, 'review', [null, revision])).outcome,
    'ok',
    'reviewed against the current (empty) baseline',
  );
  assert.equal((await discard(both, draftTwo)).outcome, 'ok');
  assert.deepEqual(
    await transition(both, draftTwo, 'publish', [null, revision]),
    { outcome: 'conflict' },
  );
  assert.equal(await statusOf(draftTwo), undefined);
});

test('A9: a second discard is a conflict and writes nothing; a withdrawn version cannot be discarded', async () => {
  const count = await auditCount();
  for (const actor of [editor, both]) {
    assert.deepEqual(await discard(actor, draftOne), { outcome: 'conflict' });
    assert.deepEqual(await discard(actor, current), { outcome: 'conflict' });
  }
  assert.deepEqual(await withdraw(both, draftOne), { outcome: 'conflict' });
  assert.equal(await auditCount(), count);
});

// --- A14: the global audit feed ----------------------------------------------------------

test('A14: audit_feed returns the removals as content.withdraw and content.discard with the version id and the actor', async () => {
  const admin = await newUser();
  await q("select admin_private.operator_set_role($1, 'admin', true)", [admin]);
  const { rows } = await database.client.transaction(async (tx) => {
    await tx.exec('set local role elzero_api');
    return tx.query<Row>(
      'select * from admin_private.audit_feed($1, null, null, null, 100)',
      [admin],
    );
  });
  const removals = rows
    .filter((r) => String(r.action).match(/^content\.(withdraw|discard)$/))
    .map((r) => ({
      src: Number(r.src),
      action: r.action,
      actor_id: r.actor_id,
      by_operator: r.by_operator,
      content_version_id: r.content_version_id,
      target_user_id: r.target_user_id,
      role: r.role,
    }))
    .sort((a, b) =>
      String(a.content_version_id).localeCompare(String(b.content_version_id)),
    );
  const expected = [
    { action: 'content.withdraw', actor_id: publisher, id: current },
    { action: 'content.discard', actor_id: editor, id: draftOne },
    { action: 'content.discard', actor_id: both, id: draftTwo },
  ]
    .map(({ action, actor_id, id }) => ({
      src: 2,
      action,
      actor_id,
      by_operator: false,
      content_version_id: id,
      target_user_id: null,
      role: null,
    }))
    .sort((a, b) => a.content_version_id.localeCompare(b.content_version_id));
  assert.deepEqual(removals, expected);
});

// --- A10: races ------------------------------------------------------------------------

// One PGlite connection runs the two calls one after the other, so each order
// is checked on its own track: whichever runs first wins and the other is a
// conflict (real concurrency is part of the live check, as in friends.test.ts).
async function publishedTrackWithReviewedDraft(trackKey: string) {
  const live = await publishNew(both, trackKey, `${trackKey}-live`);
  const next = await importDraft(both, trackKey, `${trackKey}-next`);
  const pinned = await baselineOf(both, next);
  assert.equal((await transition(both, next, 'review', pinned)).outcome, 'ok');
  return { live, next, pinned };
}
const publishedCount = async (trackKey: string) =>
  Number(
    (
      await q(
        "select count(*)::int n from public.content_versions v join public.tracks t on t.id = v.track_id where t.key = $1 and v.status = 'published'",
        [trackKey],
      )
    ).rows[0].n,
  );
const outcomes = (settled: PromiseSettledResult<Result>[]) =>
  settled.map((s) => (s.status === 'fulfilled' ? s.value.outcome : 'error'));

test('A10: a publish and a withdraw on the same track give one ok and one conflict, in either order, and at most one publication', async () => {
  for (const [trackKey, withdrawFirst] of [
    ['race-withdraw-first', true],
    ['race-publish-first', false],
  ] as [string, boolean][]) {
    const { live, next, pinned } =
      await publishedTrackWithReviewedDraft(trackKey);
    const calls = [
      () => withdraw(both, live),
      () => transition(both, next, 'publish', pinned),
    ];
    if (!withdrawFirst) calls.reverse();
    const settled = await Promise.allSettled(calls.map((call) => call()));
    assert.deepEqual(outcomes(settled), ['ok', 'conflict'], trackKey);
    assert.ok((await publishedCount(trackKey)) <= 1, trackKey);
    assert.equal(
      await statusOf(next),
      withdrawFirst ? undefined : 'published',
      trackKey,
    );
    assert.equal(await statusOf(live), 'archived', trackKey);
  }
});

test('A10: a publish and a discard of the same draft give one ok and one conflict, in either order', async () => {
  for (const [trackKey, discardFirst] of [
    ['race-discard-first', true],
    ['race-publish-then-discard', false],
  ] as [string, boolean][]) {
    const { next, pinned } = await publishedTrackWithReviewedDraft(trackKey);
    const calls = [
      () => discard(both, next),
      () => transition(both, next, 'publish', pinned),
    ];
    if (!discardFirst) calls.reverse();
    const settled = await Promise.allSettled(calls.map((call) => call()));
    assert.deepEqual(outcomes(settled), ['ok', 'conflict'], trackKey);
    assert.equal((await publishedCount(trackKey)) <= 1, true);
    assert.equal(
      await statusOf(next),
      discardFirst ? undefined : 'published',
      trackKey,
    );
  }
});

// --- A22: docs -------------------------------------------------------------------------

const root = join(migrationsFolder, '..', '..', '..');
const doc = (name: string) => readFileSync(join(root, 'docs', name), 'utf8');
/** The text from the heading at `start` up to the next heading of level 1-3. */
const sectionAt = (text: string, start: number) => {
  const firstLine = text.indexOf('\n', start);
  const next = text.slice(firstLine).search(/^#{1,3} /m);
  return next < 0 ? text.slice(start) : text.slice(start, firstLine + next);
};

test('A22: docs/environments.md has a "Content removal migration" section after the lesson read ids one, with checks and the down path', () => {
  const environments = doc('environments.md');
  const start = environments.search(/^#+ .*Content removal migration/im);
  const previous = environments.search(/^#+ .*Lesson read ids migration/im);
  assert.ok(start > 0, 'a "Content removal migration" section');
  assert.ok(previous >= 0 && start > previous, 'after the lesson read ids one');
  const section = sectionAt(environments, start);
  assert.match(section, new RegExp(tag));
  assert.match(section, /```sql/, 'verification queries');
  assert.match(
    section,
    /has_function_privilege\([^)]*content_admin\.withdraw\(uuid, uuid\)/,
  );
  assert.match(
    section,
    /has_function_privilege\([^)]*content_admin\.discard\(uuid, uuid\)/,
  );
  // The down path.
  assert.match(section, /drop function content_admin\.withdraw\(uuid, uuid\)/i);
  assert.match(section, /drop function content_admin\.discard\(uuid, uuid\)/i);
  assert.match(
    section,
    /drop index content_admin\.content_admin_single_removal/i,
  );
  for (const file of [
    '0007_content_admin.sql',
    '0030_audit_uuid_ids.sql',
    '0008_release_history.sql',
  ])
    assert.ok(section.includes(file), `names ${file}`);
  assert.match(
    section,
    /count\(\*\)[\s\S]{0,120}content_admin\.audit[\s\S]{0,120}'withdraw'[\s\S]{0,20}'discard'/,
    'the audit row count that decides the constraints',
  );
  assert.ok(
    section.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'the exact migration record delete',
  );
  assert.match(
    section,
    /deploy[\s\S]{0,200}(previous|old|earlier)/i,
    'deploy the previous API and web first',
  );
});

test('A22: docs/architecture.md describes withdraw and discard, the no-delete rule and the release-history exclusion', () => {
  const architecture = doc('architecture.md');
  const start = architecture.search(/^#+ .*Audited content administration/im);
  assert.ok(start >= 0);
  const section = sectionAt(architecture, start);
  assert.match(section, /`POST \/:id\/withdraw`/, 'routes table: withdraw');
  assert.match(section, /`POST \/:id\/discard`/, 'routes table: discard');
  assert.match(section, /\bwithdraw/i);
  assert.match(section, /\bdiscard/i);
  assert.match(
    section,
    /(never|not|nothing is|no hard)\s+(be\s+)?delet/i,
    'the no-delete rule',
  );
  assert.match(
    section,
    /withdraw[\s\S]{0,400}release history|release history[\s\S]{0,400}withdraw/i,
    'the release-history exclusion',
  );
});

// --- The down path ---------------------------------------------------------------------

// The reversal of the spec ("Migration design", Reversal): drop the two
// functions, recreate the five functions from 0007, 0030 and 0008 with
// `create or replace`, drop the index, restore the 0007 checks only when no
// removal row exists, and delete the migration record.
const audit0007Checks = `alter table content_admin.audit
  drop constraint audit_action_check, drop constraint audit_check,
  add constraint audit_action_check check (action in ('import', 'review', 'publish', 'grant', 'revoke')),
  add constraint audit_check check (
    (action in ('grant', 'revoke') and operator_name is not null
      and target_user_id is not null and target_role is not null
      and actor_id is null and import_id is null and baseline_id is null and baseline_revision is null)
    or (action in ('import', 'review', 'publish') and actor_id is not null
      and import_id is not null and operator_name is null
      and target_user_id is null and target_role is null)
  );`;
function downScript(restoreChecks: boolean) {
  const orReplace = (text: string) =>
    text.replace(/^create function/, 'create or replace function');
  const v7 = sourceOf('0007_content_admin.sql');
  const v8 = sourceOf('0008_release_history.sql');
  const v30 = sourceOf('0030_audit_uuid_ids.sql');
  return [
    'begin;',
    `drop function ${withdrawFn};`,
    `drop function ${discardFn};`,
    orReplace(functionText(v7, 'create function content_admin.catalog(')),
    orReplace(functionText(v7, 'create function content_admin.transition(')),
    functionText(v30, 'create or replace function content_admin.detail('),
    orReplace(
      functionText(v8, 'create function release_history.list_releases('),
    ),
    orReplace(
      functionText(v8, 'create function release_history.compare_releases('),
    ),
    'drop index content_admin.content_admin_single_removal;',
    restoreChecks ? audit0007Checks : '',
    `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    'commit;',
  ].join('\n');
}

test('down path: with no removal rows, the reversal gives back the 0034 catalog and constraints', async () => {
  const d = await databaseAt(idx);
  const reference = await databaseAt(34);
  try {
    const record = async () =>
      (
        await d.client.query<Row>(
          `select count(*)::int n from drizzle.__drizzle_migrations where created_at = ${when}`,
        )
      ).rows[0].n;
    assert.equal(await record(), 1, 'the 0035 record');
    const removals = await d.client.query<Row>(
      "select count(*)::int n from content_admin.audit where action in ('withdraw', 'discard')",
    );
    assert.equal(removals.rows[0].n, 0);
    await d.client.exec(downScript(true));
    assert.equal(await record(), 0, 'the 0035 record is gone');
    assert.deepEqual(await catalog(d), await catalog(reference), 'catalog');
    assert.deepEqual(
      await constraints(d),
      await constraints(reference),
      'constraints',
    );
  } finally {
    await d.close();
    await reference.close();
  }
});

test('down path: with removal rows, the reversal keeps the rows and the wider checks, and the old code reads the withdrawn version and the discarded draft again', async () => {
  const saved = database;
  const d = await databaseAt(idx);
  const reference = await databaseAt(34);
  try {
    database = d;
    const actor = await newUser();
    await setGrant(actor, 'editor');
    await setGrant(actor, 'publisher');
    const live = await publishNew(actor, 'front-end', 'test content');
    const draft = await importDraft(actor, 'front-end', 'test draft');
    assert.equal((await withdraw(actor, live)).outcome, 'ok');
    assert.equal((await discard(actor, draft)).outcome, 'ok');
    const auditBefore = await q(
      'select to_jsonb(a)::text r from content_admin.audit a order by 1',
    );
    const constraintsAt35 = await constraints(d);
    assert.equal(
      (
        await asApi<{ prior: { id: string }[] }>(
          'release_history.list_releases(null)',
        )
      ).prior.length,
      0,
      'hidden while 0035 is live',
    );

    await d.client.exec(downScript(false));
    assert.deepEqual(await catalog(d), await catalog(reference), 'catalog');
    assert.deepEqual(
      await constraints(d),
      constraintsAt35,
      'the wider checks stay',
    );
    assert.deepEqual(
      (
        await q(
          'select to_jsonb(a)::text r from content_admin.audit a order by 1',
        )
      ).rows,
      auditBefore.rows,
      'every audit row stays',
    );
    assert.equal(await statusOf(live), 'archived', 'still archived');
    const releases = await asApi<{
      current: unknown;
      prior: { id: string }[];
    }>('release_history.list_releases(null)');
    assert.equal(releases.current, null);
    assert.deepEqual(
      releases.prior.map((r) => r.id),
      [live],
      'back in the history',
    );
    const listed = (await catalogOf(actor)).data?.versions as {
      id: string;
      status: string;
    }[];
    assert.equal(listed.find((v) => v.id === draft)?.status, 'draft');
    assert.equal((await detail(actor, draft)).outcome, 'ok');
  } finally {
    database = saved;
    await d.close();
    await reference.close();
  }
});
