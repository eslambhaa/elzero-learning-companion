import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #101 AC1-AC5 and AC23: migration 0031_idempotency_key_retention replaces
// lesson_progress_private.record_completion and
// assignment_private.record_submission (same signature, owner, ACL,
// security definer and search_path) so that a stored key is honoured for 24
// hours and at most 100 are kept per learner, and trims the existing keys
// once. The database is migrated to 0030, keys of three learners are
// written, the catalog, the function sources and the rows are recorded,
// hostile default privileges are set (as in analytics-rls.test.ts) and 0031
// is applied alone.
type Db = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let database: Db;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Row>(text, params);

const tag = '0031_idempotency_key_retention';
const url = 'https://github.com/owner/repo';
const lessonKeys = 'lesson_progress_private.idempotency_keys';
const assignmentKeys = 'assignment_private.idempotency_keys';
const keyTables = [lessonKeys, assignmentKeys];
const completion =
  'lesson_progress_private.record_completion(uuid, uuid, text)';
const submission =
  'assignment_private.record_submission(uuid, text, text, text)';
// Each recorder takes a transaction advisory lock per learner (two-int
// form) with a class id of its own, so the two key tables never share a lock.
const recorders = [
  {
    signature: completion,
    table: lessonKeys,
    other: assignmentKeys,
    lockClass: 1010001,
  },
  {
    signature: submission,
    table: assignmentKeys,
    other: lessonKeys,
    lockClass: 1010002,
  },
];
const lockLine = (lockClass: number) =>
  `perform pg_catalog.pg_advisory_xact_lock(${lockClass}, pg_catalog.hashtext(actor::text));`;
const clientRoles = ['anon', 'authenticated', 'service_role'];

type Entry = { idx: number; tag: string; when: number };
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;
const migrationFile = () =>
  readFileSync(`${migrationsFolder}/${tag}.sql`, 'utf8');
// The SQL without comments (the header, statement breakpoints, the down path).
const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, '');

// A copy of the migrations with the journal cut to tags numbered <= max.
async function upTo(max: number) {
  const dir = await mkdtemp(join(tmpdir(), `elzero-key-retention-${max}-`));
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
// The catalog without the two replaced functions (regprocedure text has no
// spaces between argument types).
const outsideRecorders = (entries: string[]) =>
  entries.filter(
    (entry) =>
      !recorders.some(({ signature }) =>
        entry.startsWith(`fn ${signature.replace(/, /g, ',')} `),
      ),
  );

type Fn = {
  n: number;
  src: string | null;
  acl: string | null;
  owner: string | null;
  definer: boolean | null;
  config: string[] | null;
  returns: string | null;
};
async function fn(signature: string): Promise<Fn> {
  const [name] = signature.split('(');
  const [schema, proname] = name.split('.');
  return (
    await q(
      `select (select count(*)::int from pg_proc p
                join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = $2 and p.proname = $3) n,
              p.prosrc src, p.proacl::text acl, pg_get_userbyid(p.proowner) owner,
              p.prosecdef definer, p.proconfig config,
              format_type(p.prorettype, null) returns
         from (select 1) one
         left join pg_proc p on p.oid = to_regprocedure($1)`,
      [signature, schema, proname],
    )
  ).rows[0] as Fn;
}

// The rows of a table as sorted JSON text (a multiset).
const rowsOf = async (table: string) =>
  (await q(`select to_jsonb(t)::text j from ${table} t order by 1`)).rows.map(
    (r) => String(r.j),
  );
const keysOf = async (table: string, user: string) =>
  (
    await q(
      `select idempotency_key from ${table} where user_id = $1 order by 1`,
      [user],
    )
  ).rows.map((r) => String(r.idempotency_key));

type Seed = {
  lesson: string;
  learnerA: string;
  learnerB: string;
  learnerC: string;
};
let seed: Seed;

// A published Front-End version with one lesson and one assignment, and
// three learners with stored keys in both tables (#101 AC23):
// A: one key aged 25 hours and one aged 1 hour;
// B: 120 keys aged 1 to 120 minutes (b-key-0001 is the newest);
// C: 5 fresh keys.
async function writeRows(): Promise<Seed> {
  const one = async (text: string, params: unknown[] = []) =>
    (await q(text, params)).rows[0].id as string;
  const track = await one(
    `insert into public.tracks (key) values ('front-end') returning id`,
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
  const lesson = await one(
    `insert into public.content_items
     (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, 'base.lesson', 'lesson', 1, 'lesson') returning id`,
    [stage, version],
  );
  await q(
    `insert into public.content_items
     (stage_version_id, content_version_id, item_key, kind, position, title_en)
     values ($1, $2, 'base.task', 'assignment', 2, 'task')`,
    [stage, version],
  );
  await q(
    `update public.content_versions set status = 'published' where id = $1`,
    [version],
  );
  const users: string[] = [];
  for (let i = 0; i < 3; i++) {
    const id = randomUUID();
    await q('insert into auth.users (id) values ($1)', [id]);
    users.push(id);
  }
  const [learnerA, learnerB, learnerC] = users;
  const record = async (user: string, key: string) => {
    const done = (
      await q(
        'select lesson_progress_private.record_completion($1, $2, $3) r',
        [user, lesson, key],
      )
    ).rows[0].r as { outcome: string };
    assert.equal(done.outcome, 'ok');
    const sent = (
      await q('select assignment_private.record_submission($1, $2, $3, $4) r', [
        user,
        'base.task',
        url,
        key,
      ])
    ).rows[0].r as { outcome: string };
    assert.equal(sent.outcome, 'ok');
  };
  await record(learnerA, 'a-expired-key');
  await record(learnerA, 'a-fresh-key');
  for (const table of keyTables) {
    await q(
      `update ${table} set created_at = now() - interval '25 hours'
        where user_id = $1 and idempotency_key = 'a-expired-key'`,
      [learnerA],
    );
    await q(
      `update ${table} set created_at = now() - interval '1 hour'
        where user_id = $1 and idempotency_key = 'a-fresh-key'`,
      [learnerA],
    );
  }
  await q(
    `insert into ${lessonKeys}
       (user_id, idempotency_key, content_item_id, content_version_id, created_at)
     select $1, 'b-key-' || lpad(g::text, 4, '0'), $2, $3,
            now() - make_interval(mins => g)
       from generate_series(1, 120) g`,
    [learnerB, lesson, version],
  );
  await q(
    `insert into ${assignmentKeys}
       (user_id, idempotency_key, content_item_id, content_version_id, github_url, created_at)
     select $1, 'b-key-' || lpad(g::text, 4, '0'),
            (select id from public.content_items where item_key = 'base.task'),
            $2, $3, now() - make_interval(mins => g)
       from generate_series(1, 120) g`,
    [learnerB, version, url],
  );
  for (let i = 1; i <= 5; i++) await record(learnerC, `c-key-000${i}`);
  return { lesson, learnerA, learnerB, learnerC };
}

type Recorded = {
  catalog: string[];
  functions: Record<string, Fn>;
  progress: string[];
  submissions: string[];
};
let recorded: Recorded;

before(async () => {
  const previous = await upTo(30);
  try {
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  seed = await writeRows();
  recorded = {
    catalog: await catalog(),
    functions: {
      [completion]: await fn(completion),
      [submission]: await fn(submission),
    },
    progress: await rowsOf('public.lesson_progress'),
    submissions: await rowsOf('public.assignment_submissions'),
  };
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on sequences to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to public, anon, authenticated, elzero_api, service_role;
    alter default privileges in schema lesson_progress_private grant all on functions to public, anon, authenticated, service_role;
    alter default privileges in schema assignment_private grant all on functions to public, anon, authenticated, service_role;
  `);
  // Apply 0031 alone, on a database that already holds keys.
  const upTo31 = await upTo(31);
  try {
    await migrate(database.db, { migrationsFolder: upTo31 });
  } finally {
    await rm(upTo31, { force: true, recursive: true });
  }
});
after(() => database.close());

// --- AC1-AC2: migration file and journal ------------------------------------------

test('AC1: journal has 0031_idempotency_key_retention once, right after 0030_audit_uuid_ids, followed only by 0032_code_drafts and 0033_certificate_public_links', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0031_idempotency_key_retention entry');
  const entry = mine[0];
  assert.ok(existsSync(`${migrationsFolder}/${tag}.sql`), 'SQL file');
  assert.equal(entry.idx, 31, 'idx 31');
  // Only 0032_code_drafts (#126) and 0033_certificate_public_links (#128)
  // may follow 0031.
  const following: Record<number, string> = {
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
    'only 0032_code_drafts, 0033_certificate_public_links, 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0031',
  );
  assert.equal(
    entries.find((e) => e.idx === 30)?.tag,
    '0030_audit_uuid_ids',
    'stacked on 0030',
  );
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 31),
    'no other entry numbered 0031 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
});

test('AC2: 0031 follows the migration conventions, names both key tables and both functions, and adds no object', () => {
  const sql = migrationFile();
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /^--.*\bowner\b.*\bapprov/im, 'mentions owner approval');
  assert.match(sql, /--> statement-breakpoint/);
  for (const name of [
    lessonKeys,
    assignmentKeys,
    'lesson_progress_private.record_completion',
    'assignment_private.record_submission',
  ])
    assert.ok(sql.includes(name), name);
  const when = journal().find((e) => e.tag === tag)?.when;
  assert.ok(
    sql.includes(
      `delete from drizzle.__drizzle_migrations where created_at = ${when};`,
    ),
    'header names the down path with the journal time',
  );
  const statements = statementsOnly(sql);
  assert.doesNotMatch(
    statements,
    /\bcreate\s+(unique\s+)?(unlogged\s+|temp(orary)?\s+)?(table|index|policy|trigger|schema|extension|view|sequence)\b/i,
    'no new table, index, policy, trigger, schema, extension, view or sequence',
  );
  assert.doesNotMatch(statements, /\bgrant\b/i, 'no grant');
  assert.doesNotMatch(statements, /\brevoke\b/i, 'no revoke');
  assert.doesNotMatch(statements, /\balter\s+table\b/i, 'no alter table');
  assert.doesNotMatch(statements, /\balter\s+function\b/i, 'no alter function');
  assert.doesNotMatch(statements, /\bdrop\b/i, 'no drop');
  assert.doesNotMatch(statements, /\brow\s+level\s+security\b/i, 'no RLS');
  assert.doesNotMatch(statements, /\bcron\b/i, 'no pg_cron');
  assert.doesNotMatch(sql, /pg_cron/i, 'no pg_cron');
  // The five statements, in order: the lock on both key tables (#101 round
  // 3, held to commit so a live apply waits for recorder calls that already
  // touched a key table), the two functions, then the two trims.
  const chunks = sql
    .split('--> statement-breakpoint')
    .map((chunk) => statementsOnly(chunk).trim())
    .filter((chunk) => chunk !== '');
  assert.equal(chunks.length, 5, 'five statements');
  assert.equal(
    chunks[0],
    'lock table lesson_progress_private.idempotency_keys, assignment_private.idempotency_keys in share row exclusive mode;',
    'the first statement locks both key tables',
  );
  assert.equal(
    statements.match(/\block\s+table\b/gi)?.length,
    1,
    'one lock table statement',
  );
  assert.match(
    chunks[1],
    /^create or replace function lesson_progress_private\.record_completion\(actor uuid, lesson_id uuid, request_key text\)\s+returns jsonb language plpgsql security definer set search_path = '' as \$\$/,
  );
  assert.match(
    chunks[2],
    /^create or replace function assignment_private\.record_submission\(actor uuid, assignment_key text,\s+url text, request_key text\)\s+returns jsonb language plpgsql security definer set search_path = '' as \$\$/,
  );
  assert.match(
    chunks[3],
    /^delete from lesson_progress_private\.idempotency_keys\b[^;]*;$/,
  );
  assert.match(
    chunks[4],
    /^delete from assignment_private\.idempotency_keys\b[^;]*;$/,
  );
  for (const trim of chunks.slice(3)) {
    assert.match(trim, /interval '24 hours'/, 'trim drops expired keys');
    assert.match(trim, /row_number\(\)/, 'trim keeps the newest per learner');
    assert.match(trim, /\b100\b/, 'trim keeps 100 per learner');
  }
});

// --- AC3-AC5: the two functions and the catalog -------------------------------------

test('AC3: both recorders exist once, return jsonb, stay security definer with an empty search_path, the same owner and ACL', async () => {
  for (const { signature } of recorders) {
    const now = await fn(signature);
    const was = recorded.functions[signature];
    assert.equal(now.n, 1, `${signature}: one function of that name`);
    assert.equal(now.returns, 'jsonb', `${signature}: returns jsonb`);
    assert.equal(now.definer, true, `${signature}: security definer`);
    assert.deepEqual(
      now.config,
      ['search_path=""'],
      `${signature}: search_path`,
    );
    assert.equal(now.owner, was.owner, `${signature}: owner`);
    assert.equal(now.acl, was.acl, `${signature}: ACL`);
    for (const role of clientRoles) {
      const { rows } = await q(
        'select has_function_privilege($1, $2, $3) allowed',
        [role, signature, 'EXECUTE'],
      );
      assert.equal(rows[0].allowed, false, `${role} executes ${signature}`);
    }
    const { rows } = await q(
      `select has_function_privilege('elzero_api', $1, 'EXECUTE') allowed`,
      [signature],
    );
    assert.equal(rows[0].allowed, true, `elzero_api executes ${signature}`);
    assert.doesNotMatch(now.acl ?? '', /(^|[{,])=X/, 'no PUBLIC execute');
  }
});

test('AC4: the catalog outside the two recorders is unchanged by 0031, under hostile default privileges', async () => {
  assert.deepEqual(
    outsideRecorders(await catalog()),
    outsideRecorders(recorded.catalog),
  );
  for (const table of keyTables)
    for (const role of [...clientRoles, 'elzero_api'])
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
        const { rows } = await q(
          'select has_table_privilege($1, $2, $3) allowed',
          [role, table, privilege],
        );
        assert.equal(rows[0].allowed, false, `${role} ${privilege} ${table}`);
      }
});

// Lines of `after` that are not in `before`, when `before` is a subsequence
// of `after`; otherwise null.
function addedLines(before: string[], after: string[]) {
  const extra: { line: string; index: number }[] = [];
  let i = 0;
  after.forEach((line, index) => {
    if (i < before.length && line === before[i]) i++;
    else extra.push({ line, index });
  });
  return i === before.length ? extra : null;
}

test('AC5: each recorder keeps every line of its 0030 source in order and adds only the two constants, one per-learner advisory lock and one delete on its own key table, right before the key insert', async () => {
  for (const { signature, table, other, lockClass } of recorders) {
    const before = (recorded.functions[signature].src ?? '').split('\n');
    const after = ((await fn(signature)).src ?? '').split('\n');
    const extra = addedLines(before, after);
    assert.ok(extra, `${signature}: every 0030 line kept, in order`);
    const code = extra.filter(
      ({ line }) => line.trim() !== '' && !line.trim().startsWith('--'),
    );
    const constants = [
      "key_ttl constant interval := interval '24 hours';",
      'key_cap constant integer := 100;',
    ];
    const begin = after.findIndex((line) => line.trim() === 'begin');
    for (const constant of constants) {
      const found = code.filter(({ line }) => line.trim() === constant);
      assert.equal(found.length, 1, `${signature}: ${constant}`);
      assert.ok(found[0].index < begin, `${signature}: ${constant} declared`);
    }
    const added = code.filter(({ line }) => !constants.includes(line.trim()));
    // #101 round 2: the first added statement takes the learner's lock, held
    // to commit, before the delete touches any key.
    assert.equal(
      added[0]?.line.trim(),
      lockLine(lockClass),
      `${signature}: the advisory lock comes first`,
    );
    const rest = added.slice(1);
    assert.ok(rest.length > 0, `${signature}: a delete is added`);
    assert.ok(
      rest.every(({ line }) => !/advisory/i.test(line)),
      `${signature}: one lock`,
    );
    const indexes = added.map(({ index }) => index);
    const text = rest
      .map(({ line }) => line.trim())
      .join(' ')
      .replace(/\s+/g, ' ');
    assert.match(
      text,
      new RegExp(`^delete from ${table.replace('.', '\\.')}\\b`),
    );
    assert.match(text, /;$/);
    assert.equal(text.split(';').length, 2, `${signature}: one statement`);
    assert.equal(text.match(/\bdelete\b/gi)?.length, 1, 'one delete');
    assert.doesNotMatch(text, /\b(insert|update|truncate)\b/i);
    assert.ok(!text.includes(other), `${signature}: not the other key table`);
    assert.doesNotMatch(text, /\bpublic\./, `${signature}: no public table`);
    for (const part of ['user_id = actor', 'key_ttl', 'key_cap', 'request_key'])
      assert.ok(text.includes(part), `${signature}: ${part}`);
    // The added code lines are contiguous apart from comments and blank
    // lines, and the next code line inserts the key.
    const last = Math.max(...indexes);
    for (let i = Math.min(...indexes); i <= last; i++)
      assert.ok(
        indexes.includes(i) ||
          after[i].trim() === '' ||
          after[i].trim().startsWith('--'),
        `${signature}: the lock and the delete are one block`,
      );
    const next = after
      .slice(last + 1)
      .find((line) => line.trim() !== '' && !line.trim().startsWith('--'));
    assert.equal(
      next?.trim(),
      `insert into ${table}`,
      `${signature}: delete right before the key insert`,
    );
  }
});

// --- AC23: the one-time trim ------------------------------------------------------------

test('AC23: applying 0031 drops expired keys and keeps the newest 100 keys per learner in both tables, and no progress or submission row', async () => {
  const newest = Array.from(
    { length: 100 },
    (_, i) => `b-key-${String(i + 1).padStart(4, '0')}`,
  );
  for (const table of keyTables) {
    assert.deepEqual(
      await keysOf(table, seed.learnerA),
      ['a-fresh-key'],
      `${table}: A keeps the 1 hour key only`,
    );
    assert.deepEqual(
      await keysOf(table, seed.learnerB),
      newest,
      `${table}: B keeps the newest 100`,
    );
    assert.deepEqual(
      await keysOf(table, seed.learnerC),
      ['c-key-0001', 'c-key-0002', 'c-key-0003', 'c-key-0004', 'c-key-0005'],
      `${table}: C keeps all 5`,
    );
    const { rows } = await q(
      `select count(*)::int n from ${table} where created_at <= now() - interval '24 hours'`,
    );
    assert.equal(rows[0].n, 0, `${table}: no expired key left`);
  }
  assert.deepEqual(
    await rowsOf('public.lesson_progress'),
    recorded.progress,
    'lesson_progress unchanged',
  );
  assert.deepEqual(
    await rowsOf('public.assignment_submissions'),
    recorded.submissions,
    'assignment_submissions unchanged',
  );
  assert.equal(recorded.submissions.length, 7, '2 for A and 5 for C');
});
