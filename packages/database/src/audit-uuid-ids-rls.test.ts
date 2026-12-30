import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as databasePackage from './index.js';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #115 AC1-AC11, AC13-AC16 (SQL and store part): migration
// 0030_audit_uuid_ids turns the id of the four audit tables
// (content_admin.audit, public.manual_review_audit,
// manual_review_private.reviewer_audit, admin_private.audit_events) from
// bigint identity into uuid default gen_random_uuid(), in place; the old
// numeric id stays as the hidden ordering column seq (round 2, fix-r2). The
// database is migrated to 0029, rows of every kind are written (with ties on
// time),
// the catalog, rows, content_admin.detail output and the audit feed are
// recorded, hostile default privileges are set (as in analytics-rls.test.ts)
// and 0030 is applied alone.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Db;
const query = (d: Db, text: string, params: unknown[] = []) =>
  d.client.query<Row>(text, params);
const q = (text: string, params: unknown[] = []) =>
  query(database, text, params);
async function asRole<T>(role: string, fn: () => Promise<T>, d = database) {
  await d.client.exec(`set session authorization ${role}`);
  try {
    return await fn();
  } finally {
    await d.client.exec('set session authorization postgres');
  }
}
const asApi = <T>(fn: () => Promise<T>, d = database) =>
  asRole('elzero_api', fn, d);

const tag = '0030_audit_uuid_ids';
const clientRoles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
const tables = [
  'content_admin.audit',
  'public.manual_review_audit',
  'manual_review_private.reviewer_audit',
  'admin_private.audit_events',
];
const appendOnly: Record<string, { trigger: string; message: RegExp }> = {
  'content_admin.audit': {
    trigger: 'audit_append_only',
    message: /append-only/,
  },
  'admin_private.audit_events': {
    trigger: 'audit_events_append_only',
    message: /admin_audit_append_only/,
  },
};
const feedSignature =
  'admin_private.audit_feed(uuid, timestamp with time zone, integer, uuid, integer)';
const oldFeedSignature =
  'admin_private.audit_feed(uuid, timestamp with time zone, integer, bigint, integer)';
const detailSignature = 'content_admin.detail(uuid, uuid)';
const uuidText =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const eventId =
  /^[1-4]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Entry = { idx: number; tag: string; when: number };
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;

// A copy of the migrations with the journal cut to tags numbered <= max.
async function upTo(max: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-audit-uuid-${max}-`));
  await cp(migrationsFolder, dir, { recursive: true });
  const path = join(dir, 'meta', '_journal.json');
  const parsed = JSON.parse(await readFile(path, 'utf8'));
  parsed.entries = parsed.entries.filter(
    (entry: Entry) => Number(entry.tag.slice(0, 4)) <= max,
  );
  await writeFile(path, JSON.stringify(parsed));
  return dir;
}

// Every relation (indexes aside), policy, column privilege, schema privilege
// and function, as text (the analytics-rls.test.ts method).
async function catalog(d = database) {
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
     order by 1`,
  );
  return rows.rows.map((r) => String(r.entry));
}
// Index name and definition (columns, uniqueness, predicate) on the tables.
const indexes = async (d = database) =>
  (
    await query(
      d,
      `select i.indexrelid::regclass::text || ' ' || pg_get_indexdef(i.indexrelid) entry
         from pg_index i where i.indrelid = any($1::regclass[]) order by 1`,
      [tables],
    )
  ).rows.map((r) => String(r.entry));
const triggers = async (d = database) =>
  (
    await query(
      d,
      `select t.tgrelid::regclass::text || ' ' || t.tgname || ' ' || t.tgtype
          || ' ' || t.tgfoid::regprocedure::text || ' ' || t.tgenabled::text entry
         from pg_trigger t
        where t.tgrelid = any($1::regclass[]) and not t.tgisinternal
        order by 1`,
      [tables],
    )
  ).rows.map((r) => String(r.entry));
// Every row of a table without its uuid id, as sorted JSON text (a
// multiset). Before 0030 the numeric id is listed as seq, the name it has
// after 0030, so the two can be compared directly.
const rowsOf = async (table: string, d = database, before0030 = false) =>
  (
    await query(
      d,
      before0030
        ? `select ((to_jsonb(t) - 'id') || jsonb_build_object('seq', t.id))::text j
             from ${table} t order by 1`
        : `select (to_jsonb(t) - 'id')::text j from ${table} t order by 1`,
    )
  ).rows.map((r) => String(r.j));
const functionDef = async (signature: string, d = database) =>
  (
    await query(
      d,
      `select pg_get_functiondef(to_regprocedure($1)) def,
              (select proacl::text from pg_proc where oid = to_regprocedure($1)) acl`,
      [signature],
    )
  ).rows[0] as { def: string | null; acl: string | null };
const identitySequences = async (column: 'id' | 'seq', d = database) =>
  (
    await query(
      d,
      `select t, pg_get_serial_sequence(t, $2) s from unnest($1::text[]) t`,
      [tables, column],
    )
  ).rows
    .map((r) => r.s)
    .filter((s): s is string => typeof s === 'string');

type Seed = {
  admin: string;
  editor: string;
  reviewer: string;
  learner: string;
  importId: string;
  reviewId: string;
};
let seed: Seed;
const at = (seconds: number) =>
  new Date(Date.UTC(2030, 0, 1, 0, 0, seconds)).toISOString();

// A track, a version, a stage and an assignment item, as the owner.
async function content(d: Db, key: string) {
  const one = async (text: string, params: unknown[] = []) =>
    (await query(d, text, params)).rows[0].id as string;
  const track = await one(
    'insert into public.tracks (key) values ($1) returning id',
    [key],
  );
  const version = await one(
    `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
    [track],
  );
  const stage = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [version],
  );
  const item = await one(
    `insert into public.content_items
     (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, 'task.audit', 'assignment', 1, 'task') returning id`,
    [stage, version],
  );
  return { track, version, stage, item };
}
async function newUser(d = database) {
  const id = randomUUID();
  await query(d, 'insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function review(
  d: Db,
  fixture: Awaited<ReturnType<typeof content>>,
  learner: string,
) {
  const submission = (
    await query(
      d,
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
        'https://github.com/owner/repo') returning id`,
      [learner, fixture.version, fixture.item, fixture.stage],
    )
  ).rows[0].id as string;
  return (
    await query(
      d,
      `insert into public.manual_reviews (user_id, submission_id, reason, due_at)
       values ($1, $2, 'project_submission', now()) returning id`,
      [learner, submission],
    )
  ).rows[0].id as string;
}

// Rows of every action kind in all four tables, written as the owner, with
// ties on time inside one source and across sources.
async function writeRows(d: Db): Promise<Seed> {
  const dq = (text: string, params: unknown[] = []) => query(d, text, params);
  const admin = await newUser(d);
  await dq(
    `select admin_private.operator_set_role($1, 'admin', true, 'Initial admin')`,
    [admin],
  );
  const editor = await newUser(d);
  await dq(
    `insert into content_admin.grants (user_id, role) values ($1, 'editor')`,
    [editor],
  );
  const reviewer = await newUser(d);
  const learner = await newUser(d);
  const fixture = await content(d, 'front-end');
  const importId = (
    await dq(
      `insert into content_admin.imports (track_id, label, snapshot)
       values ($1, 'spring', '{}'::jsonb) returning id`,
      [fixture.track],
    )
  ).rows[0].id as string;
  // content_admin.audit (src 2): grant, revoke, import, review, publish; the
  // revoke and the import share a time.
  await dq(
    `insert into content_admin.audit (action, operator_name, target_user_id, target_role, occurred_at)
     values ('grant', 'eslam_owner', $1, 'editor', $2),
            ('revoke', 'eslam_owner', $1, 'publisher', $3)`,
    [editor, at(1), at(2)],
  );
  for (const [action, seconds] of [
    ['import', 2],
    ['review', 3],
    ['publish', 4],
  ] as const)
    await dq(
      `insert into content_admin.audit (action, actor_id, import_id, occurred_at)
       values ($1, $2, $3, $4)`,
      [action, editor, importId, at(seconds)],
    );
  // public.manual_review_audit (src 4): created, claimed, scored; claimed and
  // scored share a time.
  const reviewId = await review(d, fixture, learner);
  for (const [action, from, to, actor, seconds] of [
    ['created', null, 'review_needed', null, 5],
    ['claimed', 'review_needed', 'in_review', reviewer, 6],
    ['scored', 'in_review', 'in_review', reviewer, 6],
  ] as const)
    await dq(
      `insert into public.manual_review_audit (review_id, actor, action, from_state, to_state, at)
       values ($1, $2, $3, $4, $5, $6)`,
      [reviewId, actor, action, from, to, at(seconds)],
    );
  // manual_review_private.reviewer_audit (src 1): grant and revoke.
  await dq(
    `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id, at)
     values ('grant', 'eslam_owner', $1, $2), ('revoke', 'eslam_owner', $1, $3)`,
    [reviewer, at(7), at(8)],
  );
  // admin_private.audit_events (src 3): the five actions; two share a time,
  // and one shares its time with the content import (src 2).
  await dq(
    `insert into admin_private.audit_events (action, actor_id, target_user_id, role, reason, occurred_at)
     values ('role.grant', $1, $2, 'moderator', 'Needs access for the term', $3),
            ('role.revoke', $1, $2, 'moderator', 'Term is over now', $4)`,
    [admin, learner, at(9), at(10)],
  );
  await dq(
    `insert into admin_private.audit_events (action, actor_id, target_user_id, reason, xp_ledger_id, xp_delta, occurred_at)
     values ('xp.reverse', $1, $2, 'Copied project', $3, -60, $4)`,
    [admin, learner, randomUUID(), at(10)],
  );
  await dq(
    `insert into admin_private.audit_events (action, actor_id, target_user_id, reason, certificate_id, occurred_at)
     values ('certificate.revoke', $1, $2, 'Plagiarism', $3, $4)`,
    [admin, learner, randomUUID(), at(11)],
  );
  await dq(
    `insert into admin_private.audit_events (action, operator_name, rubric_version, occurred_at)
     values ('rubric.approve', 'eslam_owner', 3, $1)`,
    [at(2)],
  );
  return { admin, editor, reviewer, learner, importId, reviewId };
}

const detail = async (d = database) =>
  (
    await asApi(
      () =>
        query(d, 'select content_admin.detail($1, $2) r', [
          seed.editor,
          seed.importId,
        ]),
      d,
    )
  ).rows[0].r as { data?: { events?: unknown[] } };
// The whole feed newest first, as the API role; the same call works on the
// bigint and the uuid signature (untyped nulls).
const feedRows = async (d = database) =>
  (
    await asApi(
      () =>
        query(
          d,
          'select * from admin_private.audit_feed($1, null, null, null, 100)',
          [seed.admin],
        ),
      d,
    )
  ).rows;
// Feed rows without their id, in feed order. Inside a run of equal
// (occurred_at, src) the order is the numeric id's before 0030 and seq's
// (the same numbers) after it, so the whole list is compared in order.
const feedWithoutIds = (rows: Row[]) =>
  rows.map((row) => {
    const rest: Row = { ...row };
    delete rest.id;
    return JSON.stringify({
      ...rest,
      occurred_at: new Date(row.occurred_at as string).toISOString(),
    });
  });
// The seq of every audit row, by `${src}-${id}` (the owner reads the tables).
const seqs = async (d = database) =>
  new Map(
    (
      await query(
        d,
        `select '4-' || id seq_key, seq from public.manual_review_audit
         union all select '3-' || id, seq from admin_private.audit_events
         union all select '2-' || id, seq from content_admin.audit
         union all select '1-' || id, seq from manual_review_private.reviewer_audit`,
      )
    ).rows.map((r) => [String(r.seq_key), Number(r.seq)]),
  );

const in2030 = (row: Row) =>
  new Date(row.occurred_at as string).getUTCFullYear() === 2030;

type Recorded = {
  catalog: string[];
  indexes: string[];
  triggers: string[];
  rows: Record<string, string[]>;
  detailEvents: unknown;
  feed: string[];
  detail: { def: string | null; acl: string | null };
  feedDef: { def: string | null; acl: string | null };
  sequences: string[];
  maxIds: Record<string, number>;
};
let recorded: Recorded;

before(async () => {
  const previous = await upTo(29);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  seed = await writeRows(database);
  const rows: Record<string, string[]> = {};
  const maxIds: Record<string, number> = {};
  for (const table of tables) {
    rows[table] = await rowsOf(table, database, true);
    maxIds[table] = Number(
      (await q(`select max(id)::bigint m from ${table}`)).rows[0].m,
    );
  }
  recorded = {
    catalog: await catalog(),
    indexes: await indexes(),
    triggers: await triggers(),
    rows,
    detailEvents: (await detail()).data?.events,
    feed: feedWithoutIds((await feedRows()).filter(in2030)),
    detail: await functionDef(detailSignature),
    feedDef: await functionDef(oldFeedSignature),
    sequences: await identitySequences('id'),
    maxIds,
  };
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0030 alone, on a database that already holds audit rows.
  const upTo30 = await upTo(30);
  try {
    await migrate(database.db, { migrationsFolder: upTo30 });
  } finally {
    await rm(upTo30, { force: true, recursive: true });
  }
});
after(() => database.close());

// --- AC1-AC2: migration file and journal ------------------------------------------

test('AC1: journal has 0030_audit_uuid_ids once, right after 0029_analytics, followed only by 0031_idempotency_key_retention and 0032_code_drafts', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0030_audit_uuid_ids entry');
  const entry = mine[0];
  assert.ok(existsSync(`${migrationsFolder}/${tag}.sql`), 'SQL file');
  assert.equal(entry.idx, 30, 'idx 30');
  // Only 0031_idempotency_key_retention (#101) and 0032_code_drafts (#126)
  // may follow 0030.
  const following: Record<number, string> = {
    31: '0031_idempotency_key_retention',
    32: '0032_code_drafts',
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
    'only 0031_idempotency_key_retention, 0032_code_drafts, 0033_certificate_public_links, 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0030',
  );
  assert.equal(
    entries.find((e) => e.idx === 29)?.tag,
    '0029_analytics',
    'stacked on 0029',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 30),
    'no other entry numbered 0030 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC2: 0030 follows the migration conventions and names the four tables and two functions', () => {
  const sql = readFileSync(`${migrationsFolder}/${tag}.sql`, 'utf8');
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /^--.*\bowner\b.*\bapprov/im, 'mentions owner approval');
  assert.match(sql, /--> statement-breakpoint/);
  for (const name of [
    ...tables,
    'content_admin.detail',
    'admin_private.audit_feed',
  ])
    assert.ok(sql.includes(name), name);
  assert.doesNotMatch(sql, /\buuidv7\s*\(/i, 'no uuidv7 (Postgres 18 only)');
  assert.doesNotMatch(sql, /\bupdate\s+\S+\s+set\b/i, 'no update of the rows');
  assert.doesNotMatch(
    sql,
    /\bcreate\s+(unlogged\s+|temp(orary)?\s+)?(table|view|sequence|policy|trigger|index)\b/i,
    'no new table, view, sequence, policy, trigger or index',
  );
  assert.doesNotMatch(
    sql,
    /\b(enable|disable|force|no force)\s+row\s+level\s+security\b/i,
  );
  assert.doesNotMatch(sql, /\bdrop\s+(table|policy|trigger|index)\b/i);
  assert.doesNotMatch(sql, /\blegacy_id\b/i, 'no legacy id column');
  assert.doesNotMatch(sql, /\bdrop\s+identity\b/i, 'the identity is kept');
  assert.doesNotMatch(sql, /\bset\s+data\s+type\b/i, 'no type rewrite');
  for (const table of tables)
    assert.ok(
      sql.includes(`alter table ${table} rename column id to seq;`),
      `${table}: id renamed to seq`,
    );
});

// --- AC3-AC4: the id column ------------------------------------------------------------

test('AC3: each id is uuid, not null, the primary key, defaults to gen_random_uuid() and is no identity', async () => {
  for (const table of tables) {
    const { rows } = await q(
      `select format_type(a.atttypid, a.atttypmod) type, a.attnotnull "notnull",
              a.attidentity identity, pg_get_expr(d.adbin, d.adrelid) def,
              exists (select 1 from pg_constraint c where c.conrelid = a.attrelid
                and c.contype = 'p' and c.conkey = array[a.attnum]) pk
         from pg_attribute a
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = $1::regclass and a.attname = 'id'`,
      [table],
    );
    assert.deepEqual(
      rows[0],
      {
        type: 'uuid',
        notnull: true,
        identity: '',
        def: 'gen_random_uuid()',
        pk: true,
      },
      table,
    );
  }
});

test('AC3: seq is the old id: bigint identity with its sequence, unique, not the key', async () => {
  assert.equal(
    recorded.sequences.length,
    4,
    'four identity sequences before 0030',
  );
  for (const [table, name] of [
    ['content_admin.audit', 'audit'],
    ['public.manual_review_audit', 'manual_review_audit'],
    ['manual_review_private.reviewer_audit', 'reviewer_audit'],
    ['admin_private.audit_events', 'audit_events'],
  ]) {
    const { rows } = await q(
      `select format_type(a.atttypid, a.atttypmod) type, a.attnotnull "notnull",
              a.attidentity identity,
              (select array_agg(c.conname::text order by c.conname) from pg_constraint c
                where c.conrelid = a.attrelid and c.conkey = array[a.attnum]
                  and c.contype in ('p', 'u')) keys
         from pg_attribute a
        where a.attrelid = $1::regclass and a.attname = 'seq'`,
      [table],
    );
    assert.deepEqual(
      rows[0],
      {
        type: 'bigint',
        notnull: true,
        identity: 'a',
        keys: [`${name}_seq_key`],
      },
      table,
    );
    const pk = await q(
      `select c.conname::text n from pg_constraint c
        where c.conrelid = $1::regclass and c.contype = 'p'`,
      [table],
    );
    assert.deepEqual(pk.rows, [{ n: `${name}_pkey` }], `${table} key name`);
  }
  assert.deepEqual(
    await identitySequences('seq'),
    recorded.sequences,
    'the identity sequences are kept and now belong to seq',
  );
  assert.deepEqual(await identitySequences('id'), [], 'id has no sequence');
  const { rows } = await q(
    `select c.oid::regclass::text s from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'S'
        and n.nspname in ('content_admin', 'manual_review_private', 'admin_private', 'public')
        and c.relname ~ '(audit|audit_events|reviewer_audit|manual_review_audit)_(id|seq)_seq$'
      order by 1`,
  );
  assert.deepEqual(
    rows.map((r) => String(r.s)).sort(),
    recorded.sequences.map((s) => s.replace(/^public\./, '')).sort(),
    'no new sequence',
  );
  // The sequences continue after the old numbers; seq is never supplied.
  const target = await newUser();
  const next = {
    'content_admin.audit': await q(
      `insert into content_admin.audit (action, operator_name, target_user_id, target_role)
       values ('grant', 'eslam_owner', $1, 'publisher') returning seq`,
      [target],
    ),
    'public.manual_review_audit': await q(
      `insert into public.manual_review_audit (review_id, action, to_state)
       values ($1, 'created', 'review_needed') returning seq`,
      [seed.reviewId],
    ),
    'manual_review_private.reviewer_audit': await q(
      `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id)
       values ('grant', 'eslam_owner', $1) returning seq`,
      [target],
    ),
    'admin_private.audit_events': await q(
      `insert into admin_private.audit_events (action, operator_name, target_user_id, role)
       values ('role.grant', 'eslam_owner', $1, 'editor') returning seq`,
      [target],
    ),
  };
  for (const [table, result] of Object.entries(next))
    assert.ok(
      Number(result.rows[0].seq) > recorded.maxIds[table],
      `${table} seq continues after the old ids`,
    );
  await assert.rejects(
    q(
      `insert into admin_private.audit_events (seq, action, operator_name, target_user_id, role)
       values (1, 'role.grant', 'eslam_owner', $1, 'editor')`,
      [target],
    ),
    /seq/,
    'seq stays generated always',
  );
});

test('AC4: an insert without an id gets a uuid; the owner may supply its own uuid', async () => {
  const target = await newUser();
  const own = randomUUID();
  const inserted = [
    await q(
      `insert into content_admin.audit (action, operator_name, target_user_id, target_role)
       values ('grant', 'eslam_owner', $1, 'publisher') returning id`,
      [target],
    ),
    await q(
      `insert into public.manual_review_audit (review_id, action, to_state)
       values ($1, 'created', 'review_needed') returning id`,
      [seed.reviewId],
    ),
    await q(
      `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id)
       values ('grant', 'eslam_owner', $1) returning id`,
      [target],
    ),
    await q(
      `insert into admin_private.audit_events (action, operator_name, target_user_id, role)
       values ('role.grant', 'eslam_owner', $1, 'editor') returning id`,
      [target],
    ),
  ];
  for (const result of inserted)
    assert.match(String(result.rows[0].id), uuidText);
  const supplied = await q(
    `insert into admin_private.audit_events (id, action, operator_name, target_user_id, role)
     values ($1, 'role.revoke', 'eslam_owner', $2, 'editor') returning id`,
    [own, target],
  );
  assert.equal(supplied.rows[0].id, own, 'identity "always" is gone');
  const suppliedContent = await q(
    `insert into content_admin.audit (id, action, operator_name, target_user_id, target_role)
     values ($1, 'revoke', 'eslam_owner', $2, 'publisher') returning id`,
    [randomUUID(), target],
  );
  assert.match(String(suppliedContent.rows[0].id), uuidText);
});

test('AC4: no client role can insert into any of the four tables, with or without an id', async () => {
  const target = await newUser();
  // [columns, values] of a valid row per table; the id is added in front.
  const inserts: Record<string, [string, string]> = {
    'content_admin.audit': [
      'action, operator_name, target_user_id, target_role',
      `'grant', 'x', '${target}', 'editor'`,
    ],
    'public.manual_review_audit': [
      'review_id, action, to_state',
      `'${seed.reviewId}', 'created', 'review_needed'`,
    ],
    'manual_review_private.reviewer_audit': [
      'action, operator_name, target_user_id',
      `'grant', 'x', '${target}'`,
    ],
    'admin_private.audit_events': [
      'action, operator_name, target_user_id, role',
      `'role.grant', 'x', '${target}', 'editor'`,
    ],
  };
  for (const role of clientRoles)
    for (const [table, [columns, values]] of Object.entries(inserts)) {
      await assert.rejects(
        asRole(role, () =>
          q(`insert into ${table} (${columns}) values (${values})`),
        ),
        /permission denied/,
        `${role} on ${table}`,
      );
      await assert.rejects(
        asRole(role, () =>
          q(
            `insert into ${table} (id, ${columns}) values ('${randomUUID()}', ${values})`,
          ),
        ),
        /permission denied/,
        `${role} on ${table} with an id`,
      );
    }
});

// --- AC5-AC7: the rows survive -------------------------------------------------------

const year = (column: string) =>
  `${column} >= '2030-01-01T00:00:00Z' and ${column} < '2031-01-01T00:00:00Z'`;

test('AC5: every table keeps its row count and every non-id column, seq holds the old id; ids are non-null and distinct', async () => {
  for (const table of tables) {
    const before0030 = recorded.rows[table];
    assert.ok(before0030.length >= 2, `${table} was seeded`);
    const { rows } = await q(
      `select (to_jsonb(t) - 'id')::text j, t.id::text id from ${table} t`,
    );
    // Rows written by other tests in this file come later; compare the
    // seeded rows only (all have a 2030 time or predate the tests). Each
    // recorded row lists its old numeric id as seq, so this also checks that
    // seq holds exactly the old id of every row.
    const now = rows
      .map((r) => String(r.j))
      .filter((j) => before0030.includes(j))
      .sort();
    assert.deepEqual(now, before0030, `${table} rows`);
    const ids = rows.map((r) => r.id);
    assert.ok(
      ids.every((id) => typeof id === 'string' && uuidText.test(id)),
      `${table} ids are uuids`,
    );
    assert.equal(new Set(ids).size, ids.length, `${table} ids are distinct`);
  }
  const counts = await q(
    `select (select count(*)::int from content_admin.audit where ${year('occurred_at')}) a,
            (select count(*)::int from public.manual_review_audit where ${year('at')}) b,
            (select count(*)::int from manual_review_private.reviewer_audit where ${year('at')}) c,
            (select count(*)::int from admin_private.audit_events where ${year('occurred_at')}) d`,
  );
  assert.deepEqual(counts.rows[0], { a: 5, b: 3, c: 2, d: 5 });
});

test('AC6: content_admin.detail returns the same events in the same order after 0030', async () => {
  const events = recorded.detailEvents as Row[];
  assert.equal(events?.length, 3, 'import, review and publish');
  assert.deepEqual(
    events.map((e) => e.action),
    ['import', 'review', 'publish'],
  );
  assert.deepEqual((await detail()).data?.events, events);
});

test('AC7: the audit feed returns the same events in the same order after 0030, ties included, ids aside', async () => {
  assert.ok(recorded.feed.length >= 15, 'the seeded events');
  assert.deepEqual(
    feedWithoutIds((await feedRows()).filter(in2030)),
    recorded.feed,
  );
});

// --- AC8-AC11: guards, grants and RLS ---------------------------------------------------

test('AC8: outside the two functions and the new seq columns the catalog is unchanged', async () => {
  const changed = (entry: string) =>
    entry.startsWith('fn content_admin.detail(') ||
    entry.startsWith('fn admin_private.audit_feed(');
  const now = await catalog();
  // regclass text leaves out the schema of objects in public.
  assert.deepEqual(
    now.filter((e) => !recorded.catalog.includes(e) && !changed(e)).sort(),
    [
      'col admin_private.audit_events.seq -',
      'col content_admin.audit.seq -',
      'col manual_review_audit.seq -',
      'col manual_review_private.reviewer_audit.seq -',
    ],
    'only the seq columns are added, with no column privilege',
  );
  assert.deepEqual(
    recorded.catalog.filter((e) => !now.includes(e) && !changed(e)),
    [],
    'nothing removed or changed (the identity sequences included)',
  );
  assert.ok(
    recorded.catalog.filter((e) =>
      recorded.sequences
        .map((s) => s.replace(/^public\./, ''))
        .some((s) => e.startsWith(`rel ${s} `)),
    ).length === 4,
    'the four identity sequences are in the catalog before and after',
  );
});

test('AC8: index names are kept: the old id indexes now list seq, the key is on id, seq is unique', async () => {
  assert.ok(recorded.indexes.length >= 10, 'the audit indexes');
  const expected = [
    ...recorded.indexes.map((entry) =>
      / USING btree \(id\)$/.test(entry) && /_pkey /.test(entry)
        ? entry
        : entry.replace(/\bid\b/g, 'seq'),
    ),
    'admin_private.audit_events_seq_key CREATE UNIQUE INDEX audit_events_seq_key ON admin_private.audit_events USING btree (seq)',
    'content_admin.audit_seq_key CREATE UNIQUE INDEX audit_seq_key ON content_admin.audit USING btree (seq)',
    'manual_review_audit_seq_key CREATE UNIQUE INDEX manual_review_audit_seq_key ON public.manual_review_audit USING btree (seq)',
    'manual_review_private.reviewer_audit_seq_key CREATE UNIQUE INDEX reviewer_audit_seq_key ON manual_review_private.reviewer_audit USING btree (seq)',
  ];
  assert.equal(
    recorded.indexes.filter((e) => /_pkey .* USING btree \(id\)$/.test(e))
      .length,
    4,
    'four primary keys on id before 0030',
  );
  assert.deepEqual((await indexes()).sort(), expected.sort());
});

test('AC9: content_admin.detail differs from 0029 only in its events order; its ACL is unchanged', async () => {
  const old = recorded.detail.def ?? '';
  assert.equal(
    old.split('order by id)').length,
    2,
    'one "order by id)" before 0030',
  );
  const now = await functionDef(detailSignature);
  assert.equal(
    now.def,
    old.replace('order by id)', 'order by occurred_at, seq)'),
  );
  assert.equal(now.acl, recorded.detail.acl);
  const { rows } = await q(
    `select p.prosecdef definer, array_to_string(p.proconfig, ',') config,
            p.proowner = (select relowner from pg_class where oid = 'content_admin.audit'::regclass) owned
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [detailSignature],
  );
  assert.deepEqual(rows[0], {
    definer: true,
    config: 'search_path=""',
    owned: true,
  });
});

// The exact edits 0030 makes to the 0027 audit_feed: the two types, the
// cursor row's seq looked up in the table before_src names (refused as
// admin_invalid when absent), seq in each source, and seq in place of id in
// the cursor comparison and the order. Nothing else.
const feedEdits: [string, string][] = [
  ['before_id bigint', 'before_id uuid'],
  ['TABLE(src integer, id bigint,', 'TABLE(src integer, id uuid,'],
  [
    '  wanted integer := greatest(1, least(100, coalesce(page_size, 50)));\n',
    '  wanted integer := greatest(1, least(100, coalesce(page_size, 50)));\n  before_seq bigint;\n',
  ],
  [
    "    raise exception 'admin_invalid';\n  end if;\n",
    "    raise exception 'admin_invalid';\n  end if;\n" +
      '  if before_at is not null then\n' +
      '    before_seq := case before_src\n' +
      '      when 4 then (select m.seq from public.manual_review_audit m where m.id = before_id)\n' +
      '      when 3 then (select e.seq from admin_private.audit_events e where e.id = before_id)\n' +
      '      when 2 then (select a.seq from content_admin.audit a where a.id = before_id)\n' +
      '      when 1 then (select r.seq from manual_review_private.reviewer_audit r where r.id = before_id)\n' +
      '    end;\n' +
      '    if before_seq is null then\n' +
      "      raise exception 'admin_invalid';\n" +
      '    end if;\n' +
      '  end if;\n',
  ],
  [
    'select 4 as src, m.id, m.at as occurred_at,',
    'select 4 as src, m.id, m.seq, m.at as occurred_at,',
  ],
  ['select 3, e.id, e.occurred_at,', 'select 3, e.id, e.seq, e.occurred_at,'],
  ['select 2, a.id, a.occurred_at,', 'select 2, a.id, a.seq, a.occurred_at,'],
  ['select 1, r.id, r.at,', 'select 1, r.id, r.seq, r.at,'],
  [
    'or (f.occurred_at, f.src, f.id) < (before_at, before_src, before_id)',
    'or (f.occurred_at, f.src, f.seq) < (before_at, before_src, before_seq)',
  ],
  [
    'order by f.occurred_at desc, f.src desc, f.id desc',
    'order by f.occurred_at desc, f.src desc, f.seq desc',
  ],
];

test('AC10: audit_feed exists once with a uuid cursor id and returns id uuid; its body is the 0027 one plus the seq edits', async () => {
  const { rows } = await q(
    `select to_regprocedure($1) old, to_regprocedure($2) new,
            (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'admin_private' and p.proname = 'audit_feed') n,
            pg_get_function_result(to_regprocedure($2)) result`,
    [oldFeedSignature, feedSignature],
  );
  assert.equal(rows[0].old, null, 'the bigint signature is gone');
  assert.ok(rows[0].new, 'the uuid signature exists');
  assert.equal(rows[0].n, 1, 'one audit_feed');
  assert.equal(
    rows[0].result,
    'TABLE(src integer, id uuid, occurred_at timestamp with time zone, action text, actor_id uuid, by_operator boolean, target_user_id uuid, role text, content_version_id uuid, reason text, review_id uuid, xp_ledger_id uuid, xp_delta integer, rubric_version integer)',
    'seq is not returned',
  );
  const old = recorded.feedDef.def ?? '';
  assert.ok(old.includes('before_id bigint'), '0027 body recorded');
  let expected = old;
  for (const [from, to] of feedEdits) {
    assert.equal(expected.split(from).length, 2, `once: ${from}`);
    expected = expected.replace(from, to);
  }
  const now = await functionDef(feedSignature);
  assert.equal(now.def, expected);
});

test('AC10: only elzero_api can execute audit_feed', async () => {
  const { rows } = await q(
    `select r, has_function_privilege(r, to_regprocedure($1), 'EXECUTE') ok
       from unnest(array['elzero_api', 'anon', 'authenticated', 'service_role', 'public']) r`,
    [feedSignature],
  );
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.r, r.ok])), {
    elzero_api: true,
    anon: false,
    authenticated: false,
    service_role: false,
    public: false,
  });
  for (const role of ['anon', 'authenticated', 'service_role'])
    await assert.rejects(
      asRole(role, () =>
        q('select * from admin_private.audit_feed($1, null, null, null, 10)', [
          seed.admin,
        ]),
      ),
      /permission denied/,
      role,
    );
});

test('AC11: the append-only triggers are unchanged and still refuse update, delete and truncate', async () => {
  assert.deepEqual(await triggers(), recorded.triggers);
  for (const [table, guard] of Object.entries(appendOnly)) {
    const { rows } = await q(
      `select t.tgtype from pg_trigger t
        where t.tgrelid = $1::regclass and t.tgname = $2`,
      [table, guard.trigger],
    );
    assert.equal(rows.length, 1, `${guard.trigger} present`);
    // before (2) | delete (8) | update (16) | truncate (32); row bit (1) off.
    assert.equal(
      Number(rows[0].tgtype),
      2 + 8 + 16 + 32,
      `${guard.trigger} shape`,
    );
    await assert.rejects(
      q(`update ${table} set occurred_at = occurred_at`),
      guard.message,
    );
    await assert.rejects(q(`delete from ${table} where false`), guard.message);
    await assert.rejects(q(`truncate ${table}`), guard.message);
  }
});

test('AC11: manual_review_audit and reviewer_audit keep forced RLS, their owner policies and no client privilege', async () => {
  for (const [table, policy] of [
    ['public.manual_review_audit', 'manual_review_audit_owner'],
    ['manual_review_private.reviewer_audit', 'reviewer_audit_owner'],
  ]) {
    const { rows } = await q(
      `select c.relrowsecurity rls, c.relforcerowsecurity forced,
              exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = $2) policy
         from pg_class c where c.oid = $1::regclass`,
      [table, policy],
    );
    assert.deepEqual(rows[0], { rls: true, forced: true, policy: true }, table);
  }
  for (const table of tables)
    for (const role of [...clientRoles, 'public'])
      for (const privilege of [
        'SELECT',
        'INSERT',
        'UPDATE',
        'DELETE',
        'TRUNCATE',
        'REFERENCES',
        'TRIGGER',
      ]) {
        const { rows } = await q(
          `select has_table_privilege($1, $2::regclass, $3) ok`,
          [role, table, privilege],
        );
        assert.equal(rows[0].ok, false, `${role} ${privilege} on ${table}`);
      }
});

test('AC11: deleting a review still cascades its audit rows', async () => {
  const learner = await newUser();
  const fixture = await content(
    database,
    `cascade-${randomUUID().slice(0, 8)}`,
  );
  const id = await review(database, fixture, learner);
  await q(
    `insert into public.manual_review_audit (review_id, action, to_state)
     values ($1, 'created', 'review_needed'), ($1, 'claimed', 'in_review')`,
    [id],
  );
  await q('delete from public.manual_reviews where id = $1', [id]);
  const { rows } = await q(
    'select count(*)::int n from public.manual_review_audit where review_id = $1',
    [id],
  );
  assert.equal(rows[0].n, 0);
});

// --- AC13-AC16: behaviour -------------------------------------------------------------

type FeedRow = { src: number; id: string; occurred_at: Date | string };
const feedPage = async (
  cursor: [string, number, string] | null,
  size: number,
) =>
  (
    await asApi(() =>
      q('select * from admin_private.audit_feed($1, $2, $3, $4, $5)', [
        seed.admin,
        cursor?.[0] ?? null,
        cursor?.[1] ?? null,
        cursor?.[2] ?? null,
        size,
      ]),
    )
  ).rows as unknown as FeedRow[];
const iso = (value: Date | string) => new Date(value).toISOString();
// Pages of `size` from the newest event, until the page reaches an event
// older than the window (rows of other tests are newer or older).
const pageThrough = async (
  inWindow: (r: FeedRow) => boolean,
  older: (r: FeedRow) => boolean,
  size: number,
) => {
  const paged: FeedRow[] = [];
  let cursor: [string, number, string] | null = null;
  for (let guard = 0; guard < 200; guard++) {
    const page = await feedPage(cursor, size);
    assert.ok(page.length <= size);
    paged.push(...page.filter(inWindow));
    if (page.length < size || page.some(older)) break;
    const last = page[page.length - 1];
    assert.match(String(last.id), uuidText);
    cursor = [iso(last.occurred_at), last.src, String(last.id)];
  }
  return paged;
};

test('AC13: paging by 2 returns every event once, ordered by (time, source, seq) descending', async () => {
  // Nine events in 2040: ties on time across sources and on (time, source).
  const t = (s: number) =>
    new Date(Date.UTC(2040, 0, 1, 0, 0, s)).toISOString();
  const target = seed.learner;
  const put = {
    3: (s: number) =>
      q(
        `insert into admin_private.audit_events (action, operator_name, target_user_id, role, occurred_at)
         values ('role.grant', 'eslam_owner', $1, 'editor', $2)`,
        [target, t(s)],
      ),
    2: (s: number) =>
      q(
        `insert into content_admin.audit (action, operator_name, target_user_id, target_role, occurred_at)
         values ('grant', 'eslam_owner', $1, 'editor', $2)`,
        [target, t(s)],
      ),
    4: (s: number) =>
      q(
        `insert into public.manual_review_audit (review_id, action, to_state, at)
         values ($1, 'created', 'review_needed', $2)`,
        [seed.reviewId, t(s)],
      ),
    1: (s: number) =>
      q(
        `insert into manual_review_private.reviewer_audit (action, operator_name, target_user_id, at)
         values ('grant', 'eslam_owner', $1, $2)`,
        [target, t(s)],
      ),
  };
  for (let n = 0; n < 3; n++) await put[3](5);
  await put[2](5);
  await put[4](5);
  await put[1](5);
  await put[2](4);
  await put[2](4);
  await put[4](3);
  const inWindow = (r: FeedRow) =>
    new Date(r.occurred_at).getUTCFullYear() === 2040;
  const older = (r: FeedRow) => new Date(r.occurred_at).getUTCFullYear() < 2040;
  const all = (await feedPage(null, 100)).filter(inWindow);
  assert.equal(all.length, 9);
  const seq = await seqs();
  const seqOf = (r: FeedRow) => seq.get(`${r.src}-${r.id}`) ?? NaN;
  assert.ok(
    all.every((r) => Number.isFinite(seqOf(r))),
    'every row has a seq',
  );
  const expected = [...all].sort(
    (x, y) =>
      new Date(y.occurred_at).getTime() - new Date(x.occurred_at).getTime() ||
      y.src - x.src ||
      seqOf(y) - seqOf(x),
  );
  assert.deepEqual(all, expected, 'newest first, then source, then seq');
  // The three source-3 events at second 5 come out newest written first.
  assert.deepEqual(
    all.filter((r) => r.src === 3).map(seqOf),
    all
      .filter((r) => r.src === 3)
      .map(seqOf)
      .sort((x, y) => y - x),
  );
  const paged = await pageThrough(inWindow, older, 2);
  assert.deepEqual(
    paged.map((r) => `${r.src}-${r.id}`),
    expected.map((r) => `${r.src}-${r.id}`),
    'every event once, in order',
  );
});

test('AC13: rows written in one transaction keep their written order in content_admin.detail and audit_feed', async () => {
  // Everything below shares one transaction time (now()), so only seq tells
  // the rows apart: eight content events of one import and eight admin events
  // plus three review events in one second, each written in a known order.
  const fixture = await content(
    database,
    `same-tx-${randomUUID().slice(0, 8)}`,
  );
  const importId = (
    await q(
      `insert into content_admin.imports (track_id, label, snapshot)
       values ($1, 'same-transaction', '{}'::jsonb) returning id`,
      [fixture.track],
    )
  ).rows[0].id as string;
  const revisions = Array.from({ length: 6 }, () => randomUUID());
  const reasons = Array.from(
    { length: 8 },
    (_, n) => `Same transaction event ${n + 1}`,
  );
  const when = new Date(Date.UTC(2045, 0, 1, 0, 0, 0)).toISOString();
  await database.client.transaction(async (tx) => {
    const tq = (text: string, params: unknown[] = []) => tx.query(text, params);
    await tq(
      `insert into content_admin.audit (action, actor_id, import_id, occurred_at)
       values ('import', $1, $2, now())`,
      [seed.editor, importId],
    );
    for (const revision of revisions)
      await tq(
        `insert into content_admin.audit (action, actor_id, import_id, baseline_revision, occurred_at)
         values ('review', $1, $2, $3, now())`,
        [seed.editor, importId, revision],
      );
    await tq(
      `insert into content_admin.audit (action, actor_id, import_id, occurred_at)
       values ('publish', $1, $2, now())`,
      [seed.editor, importId],
    );
    for (const reason of reasons)
      await tq(
        `insert into admin_private.audit_events (action, actor_id, target_user_id, role, reason, occurred_at)
         values ('role.grant', $1, $2, 'editor', $3, $4)`,
        [seed.admin, seed.learner, reason, when],
      );
    for (const action of ['created', 'claimed', 'scored'])
      await tq(
        `insert into public.manual_review_audit (review_id, action, to_state, at)
         values ($1, $2, 'in_review', $3)`,
        [seed.reviewId, action, when],
      );
  });
  const times = await q(
    `select count(distinct occurred_at)::int n from content_admin.audit where import_id = $1`,
    [importId],
  );
  assert.equal(times.rows[0].n, 1, 'the content events share one time');
  const events = (
    (
      await asApi(() =>
        q('select content_admin.detail($1, $2) r', [seed.editor, importId]),
      )
    ).rows[0].r as { data: { events: Row[] } }
  ).data.events;
  assert.deepEqual(
    events.map((e) => [e.action, e.baselineRevision]),
    [
      ['import', null],
      ...revisions.map((r) => ['review', r]),
      ['publish', null],
    ],
    'detail lists the events in the order they were written',
  );
  // The feed, newest first: source 4 before source 3 at the same time, each
  // newest written first; the same when paged by 3.
  const inWindow = (r: FeedRow) =>
    new Date(r.occurred_at).getUTCFullYear() === 2045;
  const older = (r: FeedRow) => new Date(r.occurred_at).getUTCFullYear() < 2045;
  const all = (await feedPage(null, 100)).filter(inWindow) as (FeedRow & {
    action: string;
    reason: string | null;
  })[];
  assert.deepEqual(
    all.map((r) => (r.src === 3 ? r.reason : r.action)),
    [
      'review.scored',
      'review.claimed',
      'review.created',
      ...[...reasons].reverse(),
    ],
    'the feed lists them newest written first',
  );
  for (const size of [1, 2, 3])
    assert.deepEqual(
      (await pageThrough(inWindow, older, size)).map((r) => `${r.src}-${r.id}`),
      all.map((r) => `${r.src}-${r.id}`),
      `pages of ${size}: every event once, in order`,
    );
});

type Store = {
  auditFeed: (
    actor: string,
    cursor: string | null,
    limit: number,
  ) => Promise<{
    events: { id: string; occurredAt: string }[];
    nextCursor: string | null;
  }>;
};
const store = () =>
  (
    (databasePackage as Record<string, unknown>).createAdminRoleStore as (
      db: unknown,
    ) => Store
  )(database.db);
const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

test('AC13/AC15: the store pages by 2 to the end; event ids are <src>-<uuid> and unique', async () => {
  const s = store();
  const seen: string[] = [];
  let cursor: string | null = null;
  let last: { nextCursor: string | null; events: unknown[] } | null = null;
  for (let guard = 0; guard < 200; guard++) {
    const page: Awaited<ReturnType<Store['auditFeed']>> = await asApi(() =>
      s.auditFeed(seed.admin, cursor, 2),
    );
    seen.push(...page.events.map((e) => e.id));
    last = page;
    if (!page.nextCursor) break;
    assert.equal(page.events.length, 2, 'a page with a cursor is full');
    const inside = JSON.parse(
      Buffer.from(page.nextCursor, 'base64url').toString('utf8'),
    ) as { id: unknown };
    assert.equal(typeof inside.id, 'string', 'the cursor id is a string');
    assert.match(String(inside.id), uuidText, 'the cursor id is a uuid');
    cursor = page.nextCursor;
  }
  assert.equal(last?.nextCursor, null, 'the last page has no cursor');
  assert.ok(seen.length >= 15);
  for (const id of seen) assert.match(id, eventId);
  assert.equal(new Set(seen).size, seen.length, 'unique across the sources');
  assert.deepEqual(
    [...new Set(seen.map((id) => id[0]))].sort(),
    ['1', '2', '3', '4'],
    'all four sources',
  );
});

test('AC14: the store accepts a lowercase uuid cursor id of a real row and refuses any other id as invalid', async () => {
  const s = store();
  const now = new Date().toISOString();
  const real = String(
    (
      await q(
        `select id::text id from admin_private.audit_events
          where action = 'certificate.revoke' limit 1`,
      )
    ).rows[0].id,
  );
  assert.match(real, uuidText);
  const ok = await asApi(() =>
    s.auditFeed(seed.admin, encode({ at: now, src: 3, id: real }), 10),
  );
  assert.ok(ok.events.length > 0);
  // A well-formed uuid that names no row of the cursor's source is refused
  // like a malformed cursor (audit_feed raises admin_invalid), so a page can
  // never start at an unknown place.
  for (const [src, id] of [
    [3, randomUUID()],
    [2, real],
    [1, real],
    [4, real],
  ] as const) {
    const error = await asApi(() =>
      s.auditFeed(seed.admin, encode({ at: now, src, id }), 10),
    ).then(
      () => assert.fail(`expected invalid for ${src}-${id}`),
      (e: unknown) => e as Error & { code?: string },
    );
    assert.equal(error.code, 'invalid', `${src}-${id}`);
  }
  await assert.rejects(
    asApi(() =>
      q('select * from admin_private.audit_feed($1, $2, 3, $3, 10)', [
        seed.admin,
        now,
        randomUUID(),
      ]),
    ),
    /admin_invalid/,
    'the function refuses an unknown cursor row',
  );
  for (const id of [
    1,
    42,
    '42',
    '9223372036854775807',
    randomUUID().toUpperCase(),
    'not-a-uuid',
    `${randomUUID()}0`,
    '',
    null,
  ]) {
    const error = await asApi(() =>
      s.auditFeed(seed.admin, encode({ at: now, src: 3, id }), 10),
    ).then(
      () => assert.fail(`expected invalid for ${String(id)}`),
      (e: unknown) => e as Error & { code?: string },
    );
    assert.equal(error.code, 'invalid', `id ${String(id)}`);
  }
  const missing = await asApi(() =>
    s.auditFeed(seed.admin, encode({ at: now, src: 3 }), 10),
  ).then(
    () => assert.fail('expected invalid without an id'),
    (e: unknown) => e as Error & { code?: string },
  );
  assert.equal(missing.code, 'invalid');
});

test('AC16: rows written by the operator and workflow functions get uuid ids', async () => {
  const target = await newUser();
  const newest = (table: string, time: string) =>
    q(
      `select id::text id from ${table} where target_user_id = $1
        order by ${time} desc limit 1`,
      [target],
    );
  await q(`select content_admin.set_grant($1, 'publisher', true)`, [target]);
  assert.match(
    String((await newest('content_admin.audit', 'occurred_at')).rows[0].id),
    uuidText,
  );
  await q('select manual_review_private.set_reviewer($1, true)', [target]);
  assert.match(
    String(
      (await newest('manual_review_private.reviewer_audit', 'at')).rows[0].id,
    ),
    uuidText,
  );
  await q(
    `select admin_private.operator_set_role($1, 'moderator', true, 'Covering the term')`,
    [target],
  );
  assert.match(
    String(
      (await newest('admin_private.audit_events', 'occurred_at')).rows[0].id,
    ),
    uuidText,
  );
  const fixture = await content(
    database,
    `workflow-${randomUUID().slice(0, 8)}`,
  );
  const submission = (
    await q(
      `insert into public.assignment_submissions
       (user_id, content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
       values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
        'https://github.com/owner/repo') returning id`,
      [target, fixture.version, fixture.item, fixture.stage],
    )
  ).rows[0].id;
  const opened = (
    await q(
      `select manual_review_private.open_review($1, 'project_submission') r`,
      [submission],
    )
  ).rows[0].r as { id: string };
  const { rows } = await q(
    'select id::text id from public.manual_review_audit where review_id = $1',
    [opened.id],
  );
  assert.equal(rows.length, 1);
  assert.match(String(rows[0].id), uuidText);
});

// --- Down path (docs): the documented rollback runs -------------------------------------

// The down path script of docs/environments.md "Audit ids migration", with
// the two functions pasted where its comments say.
const downScript = () => {
  const root = join(migrationsFolder, '..', '..', '..');
  const environments = readFileSync(
    join(root, 'docs', 'environments.md'),
    'utf8',
  );
  const section = environments.slice(
    environments.search(/^#+ .*Audit ids migration/im),
  );
  const script = /```sql\n(begin;\n[\s\S]*?\ncommit;)\n```/.exec(section)?.[1];
  assert.ok(script, 'the down path script');
  const source = (file: string) =>
    readFileSync(`${migrationsFolder}/${file}`, 'utf8');
  const between = (text: string, start: string) => {
    const from = text.indexOf(start);
    assert.ok(from >= 0, start);
    return text.slice(from, text.indexOf('\n$$;', from) + 4);
  };
  const detailLine =
    '-- here: the content_admin.detail function of 0007_content_admin.sql, as create or replace function';
  const feedLine =
    '-- here: the admin_private.audit_feed function of 0027_admin_actions.sql, unchanged';
  assert.ok(script.includes(detailLine) && script.includes(feedLine));
  const detailBody = between(
    source('0007_content_admin.sql'),
    'create function content_admin.detail(',
  ).replace('create function', 'create or replace function');
  const feedBody = between(
    source('0027_admin_actions.sql'),
    'create function admin_private.audit_feed(',
  );
  // Function replacers: a replacement string would read $$ as $.
  return script
    .replace(detailLine, () => detailBody)
    .replace(feedLine, () => feedBody);
};

test('down path: the documented rollback gives back the old numeric ids, the 0029 catalog and the 0027 feed', async () => {
  const full = await upTo(30);
  const d = await createTestDatabase(full).finally(() =>
    rm(full, { force: true, recursive: true }),
  );
  const previous = await upTo(29);
  const reference = await createTestDatabase(previous).finally(() =>
    rm(previous, { force: true, recursive: true }),
  );
  try {
    const dq = (text: string) => d.client.exec(text);
    const typeOf = async (table: string) =>
      (
        await query(
          d,
          `select format_type(atttypid, atttypmod) t from pg_attribute
            where attrelid = $1::regclass and attname = 'id'`,
          [table],
        )
      ).rows[0].t;
    for (const table of tables)
      assert.equal(await typeOf(table), 'uuid', `${table} after 0030`);
    await writeRows(d);
    const numbers = async (column: string) =>
      Promise.all(
        tables.map(async (t) =>
          (
            await query(d, `select ${column}::bigint n from ${t} order by 1`)
          ).rows.map((r) => Number(r.n)),
        ),
      );
    const before = await numbers('seq');
    const record = () =>
      query(
        d,
        'select count(*)::int n from drizzle.__drizzle_migrations where created_at = 1766275200000',
      );
    assert.equal((await record()).rows[0].n, 1, 'the 0030 record');
    await dq(downScript());
    assert.equal((await record()).rows[0].n, 0, 'the 0030 record is gone');
    for (const table of tables)
      assert.equal(await typeOf(table), 'bigint', `${table} rolled back`);
    assert.deepEqual(await numbers('id'), before, 'the old numbers come back');
    assert.deepEqual(
      await catalog(d),
      await catalog(reference),
      'the catalog is the 0029 one',
    );
    assert.deepEqual(
      await indexes(d),
      await indexes(reference),
      'the indexes are the 0029 ones',
    );
    assert.deepEqual(
      await identitySequences('id', d),
      await identitySequences('id', reference),
      'the identity sequences are the 0029 ones',
    );
    const { rows } = await query(d, 'select to_regprocedure($1) p', [
      oldFeedSignature,
    ]);
    assert.ok(rows[0].p, 'the 0027 feed signature exists');
    const inserted = await query(
      d,
      `insert into admin_private.audit_events (action, operator_name, target_user_id, role)
       values ('role.grant', 'eslam_owner', $1, 'editor') returning id`,
      [randomUUID()],
    );
    assert.match(
      String(inserted.rows[0].id),
      /^\d+$/,
      'new inserts get bigint ids',
    );
    assert.ok(
      Number(inserted.rows[0].id) > Math.max(...before[3]),
      'after the old numbers',
    );
    const admins = await query(
      d,
      `select target_user_id from admin_private.audit_events where role = 'admin' limit 1`,
    );
    const page = await asApi(
      () =>
        query(
          d,
          'select * from admin_private.audit_feed($1, null, null, null, 5)',
          [admins.rows[0].target_user_id],
        ),
      d,
    );
    assert.equal(
      page.rows.length,
      5,
      'the 0027 feed reads the rolled-back tables',
    );
  } finally {
    await d.close();
    await reference.close();
  }
});

// --- AC21: docs ---------------------------------------------------------------------------

test('AC21: docs describe the audit ids migration after the analytics one, with the down path', () => {
  const root = join(migrationsFolder, '..', '..', '..');
  const environments = readFileSync(
    join(root, 'docs', 'environments.md'),
    'utf8',
  );
  const section = environments.search(/^#+ .*Audit ids migration/im);
  const analytics = environments.search(/^#+ .*Analytics migration/im);
  assert.ok(section > 0, 'an "Audit ids migration" section');
  assert.ok(
    analytics >= 0 && section > analytics,
    'after the analytics section',
  );
  const text = environments.slice(section);
  assert.match(text, /0030_audit_uuid_ids/);
  assert.match(text, /audit_feed\(uuid, timestamptz, integer, uuid, integer\)/);
  assert.match(text, /rename column seq to id/i, 'the down path');
  assert.match(
    text,
    /delete from drizzle\.__drizzle_migrations where created_at = 1766275200000;/,
    'the exact migration record delete',
  );
  const architecture = readFileSync(
    join(root, 'docs', 'architecture.md'),
    'utf8',
  );
  assert.match(architecture, /uuid[\s\S]{0,200}0030|0030[\s\S]{0,200}uuid/i);
});
