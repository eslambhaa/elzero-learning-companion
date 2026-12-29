import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #123 Part A, AC A1-A5 and A23: migration 0037_friend_challenges adds
// public.friend_challenges (RLS forced, no client grant), six
// community_private functions granted by signature, and replaces only
// remove_friend and block_member, each with one extra statement that ends the
// pair's challenges. The database is migrated to everything numbered below
// 0037, the catalog is recorded, hostile default privileges are set (as in
// code-drafts-rls.test.ts) and 0037 is applied alone.
//
// Numbering (lead decision): 0035 and 0036 belong to jobs that land first, so
// this job is 0037, journal idx 37, when 1766880000000. On a branch where 0035
// and 0036 are not there yet, 0037 follows 0034_lesson_read_ids directly.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
type Entry = { idx: number; tag: string; when: number };

let database: Db;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

const tag = '0037_friend_challenges';
const idx = 37;
const when = 1766880000000;
const roles = ['anon', 'authenticated', 'service_role', 'elzero_api'] as const;
const granted = [
  'create_challenge(uuid, text, text, text, integer, integer, date, timestamptz, timestamptz)',
  'respond_challenge(uuid, uuid, boolean)',
  'cancel_challenge(uuid, uuid)',
  'challenges(uuid)',
];
const internal = [
  'are_friends(uuid, uuid)',
  'challenge_progress(uuid, timestamptz, timestamptz, integer)',
];
const replaced = ['remove_friend(uuid, text)', 'block_member(uuid, text)'];

const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationPath = `${migrationsFolder}/${tag}.sql`;
const migrationFile = () => readFileSync(migrationPath, 'utf8');
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const docs = (name: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../docs/${name}`, import.meta.url)),
    'utf8',
  );

// A copy of the migrations with the journal cut to tags numbered <= last.
async function upTo(last: number) {
  const dir = await mkdtemp(
    join(tmpdir(), `elzero-friend-challenges-${last}-`),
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

// Every relation, column ACL, policy, schema ACL, function (with its owner,
// ACL and definition), index and trigger, as text (the
// lesson-read-ids-rls.test.ts method).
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
  src: string;
  regproc: string;
};
async function functionInfo(signature: string): Promise<Fn | null> {
  const { rows } = await q(
    `select pg_get_userbyid(p.proowner) owner, p.proacl::text acl,
        p.prosecdef definer, p.provolatile::text volatile, p.proconfig config,
        p.prosrc src, p.oid::regprocedure::text regproc
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [`community_private.${signature}`],
  );
  return (rows[0] as unknown as Fn | undefined) ?? null;
}
// Grantees of a function's ACL other than its owner ("PUBLIC" for grantee 0),
// reading a null ACL as the default (PUBLIC may execute).
async function grantees(signature: string) {
  const { rows } = await q(
    `select coalesce(array_agg(case when a.grantee = 0 then 'PUBLIC'
          else pg_get_userbyid(a.grantee) end order by 1)
          filter (where a.grantee <> p.proowner), '{}') g
       from pg_proc p
       cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      where p.oid = to_regprocedure($1)
      group by p.oid`,
    [`community_private.${signature}`],
  );
  assert.equal(rows.length, 1, `${signature} exists`);
  return rows[0].g as string[];
}

let catalogBefore: string[];
let catalogAfter: string[];
const replacedBefore = new Map<string, Fn>();

before(async () => {
  const previous = await upTo(idx - 1);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  catalogBefore = await catalog();
  for (const signature of replaced) {
    const info = await functionInfo(signature);
    assert.ok(info, `${signature} exists before 0037`);
    replacedBefore.set(signature, info);
  }
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
  `);
  // Apply 0037 alone on the database before it.
  const withMine = await upTo(idx);
  try {
    await migrate(database.db, { migrationsFolder: withMine });
  } finally {
    await rm(withMine, { force: true, recursive: true });
  }
  catalogAfter = await catalog();
});
after(() => database.close());

// --- A1: journal and file -------------------------------------------------------

test('A1: journal has 0037_friend_challenges once, idx 37, when 1766880000000, right after the previous tail, followed only by 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0037_friend_challenges entry');
  const entry = mine[0];
  assert.ok(existsSync(migrationPath), 'SQL file');
  assert.equal(entry.idx, idx, 'idx 37');
  assert.equal(entry.when, when, 'when 1766880000000');
  assert.equal(
    (entry as Entry & { breakpoints?: boolean }).breakpoints,
    true,
    'breakpoints',
  );
  // Only 0038_planner_schedule (#84c), 0039_project_showcase (#124), 0040_placement_practical (#117), 0041_code_drafts_script (#125), 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects (#41) may follow 0037.
  const following: Record<number, string> = {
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
    'only 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0037, and later',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < idx && e.idx < idx),
    'no other entry numbered 0037 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
  // The previous tail: 0034_lesson_read_ids, or the 0035/0036 jobs once they
  // have landed.
  const previous = others.reduce((a, b) => (b.idx > a.idx ? b : a));
  assert.ok(
    previous.tag === '0034_lesson_read_ids' ||
      /^003[56]_[a-z0-9_]+$/.test(previous.tag),
    `stacked on the previous tail, got ${previous.tag}`,
  );
});

test('A1: the file starts with a header comment (owner approval, what changes, down path) and uses statement breakpoints', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  const header = (sql.match(/^(?:--.*\n)+/) ?? [''])[0];
  assert.match(header, /owner/i, 'names the owner approval');
  assert.match(header, /approv/i, 'names the owner approval');
  assert.match(header, /friend_challenges/, 'says what changes');
  assert.match(header, /remove_friend/, 'names the replaced functions');
  assert.match(header, /block_member/, 'names the replaced functions');
  assert.match(header, /down/i, 'names the down path');
  assert.match(
    header,
    /drop table public\.friend_challenges/,
    'down path drops the table',
  );
  assert.match(sql, /--> statement-breakpoint/);
  const statements = statementsOnly(sql);
  assert.match(
    statements,
    /\bcreate\s+table\s+public\.friend_challenges\b/i,
    'creates the table',
  );
  for (const name of ['remove_friend', 'block_member'])
    assert.match(
      statements,
      new RegExp(
        `\\bcreate\\s+or\\s+replace\\s+function\\s+community_private\\.${name}\\s*\\(`,
        'i',
      ),
      `${name} is replaced with create or replace`,
    );
  // Grants and revokes by signature only: never schema-wide.
  assert.doesNotMatch(statements, /\ball\s+functions\s+in\s+schema\b/i);
  assert.doesNotMatch(statements, /\ball\s+tables\s+in\s+schema\b/i);
  assert.doesNotMatch(statements, /\bon\s+schema\b/i, 'no schema grant');
  assert.doesNotMatch(statements, /\bdrop\b/i, 'drops nothing');
});

// --- A2: catalog diff under hostile default privileges -------------------------

test('A2: 0037 adds only friend_challenges (table, owner policy, 3 indexes besides the key) and the 6 functions, and changes only remove_friend and block_member', () => {
  const after = new Set(catalogAfter);
  const before = new Set(catalogBefore);
  const removed = catalogBefore.filter((e) => !after.has(e));
  const added = catalogAfter.filter((e) => !before.has(e));
  // regprocedure text spells timestamptz out, so match on the name.
  const named = (list: string[]) => (e: string) =>
    list.some((s) =>
      e.startsWith(`fn community_private.${s.slice(0, s.indexOf('('))}(`),
    );
  const replacedEntry = named(replaced);
  assert.deepEqual(
    removed.map((e) => e.split(' ').slice(0, 2).join(' ')).sort(),
    [
      'fn community_private.block_member(uuid,text)',
      'fn community_private.remove_friend(uuid,text)',
    ],
    'only the two replaced function definitions change',
  );
  const ours = (e: string) =>
    /\bfriend_challenges\b/.test(e) ||
    named([...granted, ...internal])(e) ||
    replacedEntry(e);
  assert.deepEqual(
    added.filter((e) => !ours(e)),
    [],
    'nothing else is added',
  );
  // The replaced functions keep their owner and ACL (only the md5 differs).
  for (const e of removed) {
    const [, name, owner, acl] = e.split(' ');
    const now = added.find((a) => a.startsWith(`fn ${name} `));
    assert.ok(now, `${name} still exists`);
    assert.equal(now.split(' ')[2], owner, `${name} owner unchanged`);
    assert.equal(now.split(' ')[3], acl, `${name} ACL unchanged`);
  }
  // The table and its policy, indexes and columns.
  assert.ok(
    added.some((e) => /^rel (public\.)?friend_challenges r /.test(e)),
    'table',
  );
  const policies = added.filter((e) => e.startsWith('policy '));
  assert.equal(policies.length, 1, 'one policy');
  assert.match(
    policies[0],
    /^policy (public\.)?friend_challenges friend_challenges_owner \* (t|true) /,
  );
  const indexes = added.filter((e) => e.startsWith('index '));
  assert.equal(indexes.length, 4, 'primary key and 3 indexes');
  assert.equal(
    indexes.filter((e) => /\bUNIQUE\b/.test(e) && /\bWHERE\b/.test(e)).length,
    1,
    'one partial unique index for open challenges',
  );
  const fns = added.filter((e) => e.startsWith('fn ') && !replacedEntry(e));
  assert.equal(fns.length, 6, 'six new functions');
  assert.equal(
    added.filter((e) => e.startsWith('trigger ')).length,
    0,
    'no trigger',
  );
  assert.equal(
    added.filter((e) => e.startsWith('schema ')).length,
    0,
    'no schema ACL changes',
  );
});

test('A2: each replaced body is the 0023 body plus exactly one update of the pair challenges, after the friendship delete', async () => {
  for (const signature of replaced) {
    const old = replacedBefore.get(signature)!;
    const now = (await functionInfo(signature))!;
    assert.equal(now.owner, old.owner, `${signature} owner`);
    assert.equal(now.acl, old.acl, `${signature} ACL`);
    assert.equal(now.definer, true, `${signature} security definer`);
    assert.deepEqual(now.config, old.config, `${signature} config`);
    const update = /\bupdate\s+public\.friend_challenges\b[^;]*;/gi;
    const matches = now.src.match(update) ?? [];
    assert.equal(
      matches.length,
      1,
      `${signature}: one friend_challenges update`,
    );
    const statement = matches[0];
    assert.match(statement, /\bset\b[\s\S]*\bstate\s*=\s*'cancelled'/i);
    assert.match(statement, /\bresponded_at\s*=\s*(pg_catalog\.)?now\(\)/i);
    assert.match(
      statement,
      /\bstate\s+in\s*\(\s*'pending'\s*,\s*'accepted'\s*\)/i,
    );
    assert.ok(
      now.src.indexOf(statement) >
        now.src.search(/delete\s+from\s+public\.friendships\b/i),
      `${signature}: after the friendship delete`,
    );
    assert.equal(
      squash(now.src.replace(statement, '')),
      squash(old.src),
      `${signature}: otherwise the 0023 body byte for byte`,
    );
  }
});

// --- A3: table RLS and privileges ---------------------------------------------

test('A3: friend_challenges has RLS enabled and forced, and no client role has any table privilege', async () => {
  const { rows } = await q(
    `select c.relrowsecurity rls, c.relforcerowsecurity force
       from pg_class c where c.oid = to_regclass('public.friend_challenges')`,
  );
  assert.equal(rows.length, 1, 'table exists');
  assert.equal(rows[0].rls, true);
  assert.equal(rows[0].force, true);
  for (const role of [...roles, 'public'])
    for (const privilege of [
      'SELECT',
      'INSERT',
      'UPDATE',
      'DELETE',
      'TRUNCATE',
      'REFERENCES',
      'TRIGGER',
    ]) {
      const { rows: has } = await q(
        `select has_table_privilege($1, 'public.friend_challenges', $2) ok`,
        [role, privilege],
      );
      assert.equal(has[0].ok, false, `${role} ${privilege}`);
    }
  const { rows: columns } = await q(
    `select a.attname, a.attacl::text acl from pg_attribute a
      where a.attrelid = 'public.friend_challenges'::regclass
        and a.attnum > 0 and not a.attisdropped and a.attacl is not null`,
  );
  assert.deepEqual(columns, [], 'no column grants');
});

test('A3: a learner select or insert on friend_challenges fails', async () => {
  const user = randomUUID();
  await q('insert into auth.users (id) values ($1)', [user]);
  for (const statement of [
    'select * from public.friend_challenges',
    'select count(*) from public.friend_challenges',
  ])
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.exec('set local role authenticated');
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ sub: user, role: 'authenticated' }),
        ]);
        return tx.query(statement);
      }),
      /permission denied/,
      statement,
    );
  for (const role of roles)
    await assert.rejects(
      database.client.transaction(async (tx) => {
        await tx.exec(`set local role ${role}`);
        return tx.query('select * from public.friend_challenges');
      }),
      /permission denied/,
      role,
    );
});

// --- A4: functions ------------------------------------------------------------

test('A4: only elzero_api executes the 4 entry points; are_friends and challenge_progress are executable by nobody', async () => {
  for (const fn of granted) {
    assert.deepEqual(await grantees(fn), ['elzero_api'], fn);
    for (const role of roles) {
      const { rows } = await q(
        `select has_function_privilege($1, $2, 'EXECUTE') ok`,
        [role, `community_private.${fn}`],
      );
      assert.equal(rows[0].ok, role === 'elzero_api', `${role} ${fn}`);
    }
  }
  for (const fn of internal) {
    assert.deepEqual(await grantees(fn), [], fn);
    for (const role of roles) {
      const { rows } = await q(
        `select has_function_privilege($1, $2, 'EXECUTE') ok`,
        [role, `community_private.${fn}`],
      );
      assert.equal(rows[0].ok, false, `${role} ${fn}`);
    }
  }
});

test('A4: all 6 are security definer with an empty search_path, owned like xp_ledger; challenge_progress is stable', async () => {
  const { rows: owner } = await q(
    `select pg_get_userbyid(c.relowner) owner from pg_class c
      where c.oid = 'public.xp_ledger'::regclass`,
  );
  for (const fn of [...granted, ...internal]) {
    const info = await functionInfo(fn);
    assert.ok(info, `${fn} exists`);
    assert.equal(info.definer, true, `${fn} security definer`);
    assert.ok(
      info.config?.some((s) => /^search_path=(""|)$/.test(s)),
      `${fn} search_path`,
    );
    assert.equal(info.owner, owner[0].owner, `${fn} owner`);
  }
  assert.equal(
    (await functionInfo(internal[1]))!.volatile,
    's',
    'challenge_progress is stable',
  );
});

test('A4: no community_private output column is a user id; challenges(uuid) returns exactly the listed columns', async () => {
  const { rows } = await q(
    `select p.proname, a.name from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      cross join lateral unnest(p.proargnames, p.proargmodes::text[]) as a(name, mode)
      where n.nspname = 'community_private' and a.mode in ('o', 't', 'b')
        and a.name in ('user_id', 'challenger_id', 'challenged_id', 'reporter_id',
          'reported_user_id', 'requester_id', 'addressee_id')`,
  );
  assert.deepEqual(rows, []);
  const { rows: columns } = await q(
    `select a.name, format_type(t.oid, null) type from pg_proc p
      cross join lateral unnest(p.proargnames, p.proargmodes::text[], p.proallargtypes)
        as a(name, mode, type)
      join pg_type t on t.oid = a.type
      where p.oid = to_regprocedure('community_private.challenges(uuid)')
        and a.mode = 't'`,
  );
  assert.deepEqual(
    columns.map((c) => `${c.name} ${c.type}`),
    [
      'challenge_id uuid',
      'role text',
      'alias text',
      'challenge_key text',
      'kind text',
      'challenge_version integer',
      'target integer',
      'period_end date',
      'ends_at timestamp with time zone',
      'state text',
      'my_progress integer',
      'friend_progress integer',
    ],
  );
  for (const [fn, result] of [
    [granted[0], 'uuid'],
    [granted[1], 'void'],
    [granted[2], 'void'],
    [internal[0], 'boolean'],
    [internal[1], 'integer'],
  ]) {
    const { rows: r } = await q(
      `select format_type(p.prorettype, null) result from pg_proc p
        where p.oid = to_regprocedure($1)`,
      [`community_private.${fn}`],
    );
    assert.equal(r[0]?.result, result, fn);
  }
});

// --- A5: table checks ---------------------------------------------------------

test('A5: fixture-owner inserts that break a table check are refused', async () => {
  const a = randomUUID();
  const b = randomUUID();
  await q('insert into auth.users (id) values ($1), ($2)', [a, b]);
  const day = 86_400_000;
  const start = Date.parse('2026-12-05T00:00:00Z');
  const iso = (ms: number) => new Date(ms).toISOString();
  const valid = {
    challenger_id: a,
    challenged_id: b,
    challenge_key: 'weekly_verified_passes',
    kind: 'weekly',
    challenge_version: 1,
    target: 2,
    period_start: '2026-12-05',
    starts_at: iso(start),
    ends_at: iso(start + 7 * day),
    state: 'pending',
    responded_at: null as string | null,
  };
  const insert = (row: typeof valid) =>
    q(
      `insert into public.friend_challenges (challenger_id, challenged_id,
         challenge_key, kind, challenge_version, target, period_start,
         starts_at, ends_at, state, responded_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      Object.values(row),
    );
  // Both shapes that pass every check are accepted.
  assert.equal((await insert(valid)).rows.length, 1, 'valid pending');
  assert.equal(
    (
      await insert({
        ...valid,
        challenge_key: 'monthly_verified_passes',
        kind: 'monthly',
        target: 6,
        period_start: '2026-12-01',
        starts_at: '2026-12-01T00:00:00Z',
        ends_at: '2027-01-01T00:00:00Z',
        state: 'accepted',
        responded_at: iso(start),
      })
    ).rows.length,
    1,
    'valid accepted monthly',
  );
  const bad: [string, Partial<typeof valid>][] = [
    ['self', { challenged_id: a }],
    ['bad key', { challenge_key: 'Weekly Passes' }],
    ['empty key', { challenge_key: '' }],
    ['long key', { challenge_key: 'k'.repeat(81) }],
    ['bad kind', { kind: 'daily' }],
    ['version 0', { challenge_version: 0 }],
    ['target 0', { target: 0 }],
    ['target 101', { target: 101 }],
    ['3-day weekly', { ends_at: iso(start + 3 * day) }],
    [
      '40-day monthly',
      {
        kind: 'monthly',
        period_start: '2026-12-01',
        starts_at: '2026-12-01T00:00:00Z',
        ends_at: iso(Date.parse('2026-12-01T00:00:00Z') + 40 * day),
      },
    ],
    [
      'ends before start',
      { starts_at: iso(start + 7 * day), ends_at: iso(start) },
    ],
    ['bad state', { state: 'finished', responded_at: iso(start) }],
    ['pending with responded_at', { responded_at: iso(start) }],
    ['accepted without responded_at', { state: 'accepted' }],
    ['declined without responded_at', { state: 'declined' }],
  ];
  for (const [name, change] of bad)
    await assert.rejects(
      insert({ ...valid, period_start: '2026-11-28', ...change }),
      /violates check constraint/,
      name,
    );
  // Unknown learners are refused by the foreign keys.
  await assert.rejects(
    insert({
      ...valid,
      period_start: '2026-11-21',
      challenged_id: randomUUID(),
    }),
    /foreign key/,
  );
});

test('A5: the open-pair index allows one pending or accepted row per pair, key and period, either direction', async () => {
  const a = randomUUID();
  const b = randomUUID();
  await q('insert into auth.users (id) values ($1), ($2)', [a, b]);
  const insert = (
    from: string,
    to: string,
    state: string,
    start = '2026-11-07',
  ) =>
    q(
      `insert into public.friend_challenges (challenger_id, challenged_id,
         challenge_key, kind, challenge_version, target, period_start,
         starts_at, ends_at, state, responded_at)
       values ($1, $2, 'weekly_verified_passes', 'weekly', 1, 2, $4::date,
         $4::date::timestamptz, $4::date::timestamptz + interval '7 days', $3,
         case when $3 = 'pending' then null else now() end)`,
      [from, to, state, start],
    );
  await insert(a, b, 'pending');
  await assert.rejects(insert(b, a, 'accepted'), /duplicate key|unique/);
  await assert.rejects(insert(a, b, 'pending'), /duplicate key|unique/);
  // Ended rows do not block, and another period is another row.
  await insert(a, b, 'declined');
  await insert(b, a, 'cancelled');
  await insert(a, b, 'accepted', '2026-11-14');
});

// --- A23: documentation -------------------------------------------------------

test('A23: architecture.md has a "Friend challenges" section right after "Friends, blocks and reports"', () => {
  const text = docs('architecture.md');
  const headings = [...text.matchAll(/^#{2,4} .+$/gm)].map((m) => m[0]);
  const friends = headings.indexOf('### Friends, blocks and reports');
  assert.ok(friends >= 0, 'Friends section');
  assert.equal(headings[friends + 1], '### Friend challenges');
  const start = text.indexOf('### Friend challenges\n');
  const next = text.indexOf('\n### ', start + 5);
  const section = text.slice(start, next < 0 ? undefined : next);
  for (const word of [
    '0037_friend_challenges',
    'create_challenge',
    'respond_challenge',
    'cancel_challenge',
    'challenges',
    'are_friends',
    'challenge_progress',
    '/community/challenges',
    'challenge_limit',
    'xp_ledger',
  ])
    assert.ok(section.includes(word), `mentions ${word}`);
});

test('A23: environments.md has a "Friend challenges migration" section after "Lesson read ids migration", with the down path', () => {
  const text = docs('environments.md');
  const lesson = text.indexOf('### Lesson read ids migration');
  const mine = text.indexOf('### Friend challenges migration');
  assert.ok(lesson >= 0, 'Lesson read ids section');
  assert.ok(mine > lesson, 'after Lesson read ids migration');
  const next = text.indexOf('\n### ', mine + 5);
  const section = text.slice(mine, next < 0 ? undefined : next);
  assert.ok(
    section.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'removes the 0037 record',
  );
  assert.ok(section.includes('drop table public.friend_challenges'));
  for (const name of ['remove_friend', 'block_member'])
    assert.ok(section.includes(name), `restores ${name}`);
  assert.ok(section.includes('has_function_privilege'), 'staging checks');
});
