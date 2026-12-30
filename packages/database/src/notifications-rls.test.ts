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

// #38 (38a) AC1-AC3: migration 0028_notifications, its three tables, RLS,
// grants and the notifications_private security-definer functions. The
// database is migrated to every entry before 0028 (0026 today, 0027 once
// PR #138 is merged), hostile default privileges are set (as in
// review-queue-rls.test.ts) and then 0028 is applied, so the migration has
// to revoke explicitly. Function names are not fixed by the spec, so the
// function checks walk the catalog of schema notifications_private.
// Store behaviour is in notifications.test.ts.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
async function asRole<T>(role: string, fn: () => Promise<T>) {
  await database.client.exec(`set session authorization ${role}`);
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
function asUser<T>(sub: string, fn: () => Promise<T>) {
  return asRole('authenticated', async () => {
    await q(`select set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({ sub, role: 'authenticated' }),
    ]);
    try {
      return await fn();
    } finally {
      await q(`select set_config('request.jwt.claims', '', false)`);
    }
  });
}

const P = 'notifications_private';
const PREFS = 'public.notification_preferences';
const CONSENT = 'public.notification_consent_events';
const NOTES = 'public.notifications';
const tables = [PREFS, CONSENT, NOTES];
const clientRoles = ['anon', 'authenticated', 'service_role', 'elzero_api'];
const tag = '0028_notifications';

type Entry = { idx: number; tag: string; when: number };
const journal = () =>
  (
    JSON.parse(
      readFileSync(`${migrationsFolder}/meta/_journal.json`, 'utf8'),
    ) as { entries: Entry[] }
  ).entries;

before(async () => {
  const previous = await mkdtemp(join(tmpdir(), 'elzero-notifications-'));
  try {
    await cp(migrationsFolder, previous, { recursive: true });
    const path = join(previous, 'meta', '_journal.json');
    const parsed = JSON.parse(await readFile(path, 'utf8'));
    parsed.entries = parsed.entries.filter(
      (entry: Entry) => Number(entry.tag.slice(0, 4)) < 28,
    );
    await writeFile(path, JSON.stringify(parsed));
    database = await createTestDatabase(previous);
  } finally {
    await rm(previous, { force: true, recursive: true });
  }
  await database.client.exec(`
    alter default privileges grant all on schemas to anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on tables to public, anon, authenticated, elzero_api, service_role;
    alter default privileges grant all on functions to anon, authenticated, elzero_api, service_role;
  `);
  await migrate(database.db, { migrationsFolder });
});
after(() => database.close());

const user = async () => {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
};
// Fixture rows are written as the table owner (the migration role).
const note = async (
  userId: string,
  {
    kind = 'milestone.badge',
    key = randomUUID(),
    payload = '{}',
    status = 'visible',
  }: { kind?: string; key?: string; payload?: string; status?: string } = {},
) =>
  (
    await q(
      `insert into ${NOTES} (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, $2, $3, $4::jsonb, $5, now()) returning id`,
      [userId, kind, key, payload, status],
    )
  ).rows[0].id as string;
const consent = (userId: string, kind = 'reminders', granted = true) =>
  q(
    `insert into ${CONSENT} (user_id, kind, granted, policy_version)
     values ($1, $2, $3, 1)`,
    [userId, kind, granted],
  );
const prefs = (userId: string) =>
  q(
    `insert into ${PREFS} (user_id, reminders, milestones, weekly_summary)
     values ($1, true, false, false)`,
    [userId],
  );
const count = async (table: string, userId: string) =>
  Number(
    (
      await q(`select count(*)::int n from ${table} where user_id = $1`, [
        userId,
      ])
    ).rows[0].n,
  );
// Calls each notifications_private function with typed nulls.
const privateCalls = async () =>
  (
    await q(
      `select format('select %s(%s)', p.oid::regproc,
          coalesce(string_agg('null::' || format_type(t.type, null), ', '
            order by t.ord), '')) call
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         left join lateral unnest(p.proargtypes::oid[]) with ordinality t(type, ord) on true
        where n.nspname = $1
        group by p.oid`,
      [P],
    )
  ).rows.map((r) => String(r.call));

// --- AC1: migration and journal --------------------------------------------------

test('AC1: journal has 0028_notifications once, after every earlier entry and after 0027, followed only by 0029', () => {
  const entries = journal();
  const mine = entries.filter((e) => e.tag === tag);
  assert.equal(mine.length, 1, 'one 0028_notifications entry');
  const entry = mine[0];
  assert.ok(existsSync(`${migrationsFolder}/${tag}.sql`), 'SQL file');
  // Only 0029_analytics (39a), 0030_audit_uuid_ids (#115),
  // 0031_idempotency_key_retention (#101) and 0032_code_drafts (#126) may
  // follow 0028.
  const following: Record<number, string> = {
    [entry.idx + 1]: '0029_analytics',
    [entry.idx + 2]: '0030_audit_uuid_ids',
    [entry.idx + 3]: '0031_idempotency_key_retention',
    [entry.idx + 4]: '0032_code_drafts',
    [entry.idx + 5]: '0033_certificate_public_links',
    [entry.idx + 6]: '0034_lesson_read_ids',
    [entry.idx + 7]: '0035_content_removal', // admin-unpublish
    [entry.idx + 8]: '0036_assignment_review',
    [entry.idx + 9]: '0037_friend_challenges',
    [entry.idx + 10]: '0038_planner_schedule',
    [entry.idx + 11]: '0039_project_showcase',
    [entry.idx + 12]: '0040_placement_practical',
    [entry.idx + 13]: '0041_code_drafts_script',
    [entry.idx + 14]: '0042_assignment_results',
    [entry.idx + 15]: '0043_public_sequence_grants',
    [entry.idx + 16]: '0044_code_submissions',
    [entry.idx + 17]: '0045_placement_draw',
    [entry.idx + 18]: '0046_placement_english',
    [entry.idx + 19]: '0047_placement_projects',
  };
  const later = entries.filter((e) => e.idx > entry.idx);
  assert.ok(
    later.every((e) => following[e.idx] === e.tag),
    'only 0029_analytics, 0030_audit_uuid_ids, 0031_idempotency_key_retention, 0032_code_drafts, 0033_certificate_public_links, 0034_lesson_read_ids, 0035_content_removal, 0036_assignment_review, 0037_friend_challenges, 0038_planner_schedule, 0039_project_showcase, 0040_placement_practical, 0041_code_drafts_script, 0042_assignment_results, 0043_public_sequence_grants, 0044_code_submissions, 0045_placement_draw, 0046_placement_english and 0047_placement_projects come after 0028',
  );
  assert.ok(entry.idx > 26, 'idx after 0026');
  const others = entries.filter((e) => e !== entry && !later.includes(e));
  assert.ok(
    others.every((e) => Number(e.tag.slice(0, 4)) < 28),
    'no other entry numbered 0028 or later',
  );
  assert.ok(
    entry.when > Math.max(...others.map((e) => e.when)),
    'when after every earlier entry',
  );
  // PR #138's 0027_admin_actions takes when 1766016000000 (one day after
  // 0026); 0028 must sort after it once both are merged.
  assert.ok(entry.when > 1766016000000, 'when leaves room for 0027');
  const prior = entries.find((e) => e.tag.startsWith('0027_'));
  if (prior) assert.equal(entry.idx, prior.idx + 1, 'idx right after 0027');
  else assert.equal(entry.idx, 27, 'idx 27 until 0027 is merged');
});

test('AC1: 0028 follows the migration conventions and writes down its down-path', () => {
  const sql = readFileSync(`${migrationsFolder}/${tag}.sql`, 'utf8');
  assert.match(sql, /^--/, 'header comment');
  assert.match(sql, /--> statement-breakpoint/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/);
  assert.match(sql, /force row level security/i);
  assert.match(sql, /on delete cascade/i);
  assert.match(
    sql,
    /^--.*\bdown[- ]?(path|migration)\b/im,
    'a comment states the down-path or why it is safe',
  );
});

test('AC1: the three tables exist with the spec columns', async () => {
  const expected: Record<string, string[]> = {
    notification_preferences: [
      'milestones',
      'reminders',
      'updated_at',
      'user_id',
      'weekly_summary',
    ],
    notification_consent_events: [
      'created_at',
      'granted',
      'id',
      'kind',
      'policy_version',
      'user_id',
    ],
    notifications: [
      'created_at',
      'dedup_key',
      'id',
      'kind',
      'payload',
      'read_at',
      'status',
      'user_id',
    ],
  };
  for (const [table, columns] of Object.entries(expected)) {
    const { rows } = await q(
      `select column_name c, data_type t from information_schema.columns
        where table_schema = 'public' and table_name = $1`,
      [table],
    );
    const names = rows.map((r) => String(r.c));
    for (const column of columns)
      assert.ok(names.includes(column), `${table}.${column}`);
    const type = (c: string) => rows.find((r) => r.c === c)?.t;
    if (table === 'notification_preferences')
      for (const flag of ['reminders', 'milestones', 'weekly_summary'])
        assert.equal(type(flag), 'boolean', `${table}.${flag}`);
    if (table === 'notification_consent_events')
      assert.equal(type('granted'), 'boolean');
    if (table === 'notifications') {
      assert.equal(type('payload'), 'jsonb');
      assert.equal(type('id'), 'uuid');
    }
  }
});

test('AC1: notification_preferences has one row per learner (user_id primary key)', async () => {
  const pk = await q(
    `select a.attname c from pg_index i
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = $1::regclass and i.indisprimary`,
    [PREFS],
  );
  assert.deepEqual(
    pk.rows.map((r) => r.c),
    ['user_id'],
  );
  const u = await user();
  await prefs(u);
  await assert.rejects(prefs(u), /unique|duplicate/i);
});

test('AC1: notification and consent ids get a default; notifications are unique per (user_id, kind, dedup_key)', async () => {
  const u = await user();
  await consent(u);
  assert.equal(await count(CONSENT, u), 1);
  const id = await note(u, { key: 'k1' });
  assert.match(id, /^[0-9a-f-]{36}$/);
  await assert.rejects(note(u, { key: 'k1' }), /unique|duplicate/i);
  // Another kind or another learner may reuse the key.
  await note(u, { key: 'k1', kind: 'milestone.full_track' });
  await note(await user(), { key: 'k1' });
});

test('AC1: kind, status and consent kind are checked', async () => {
  const u = await user();
  for (const kind of [
    'reminder.daily_goal',
    'milestone.full_track',
    'milestone.badge',
    'weekly_summary',
  ])
    await note(u, { kind });
  for (const status of ['visible', 'read', 'withdrawn', 'suppressed'])
    await note(u, { status });
  await assert.rejects(note(u, { kind: 'friend.request' }), /check/);
  await assert.rejects(note(u, { status: 'deleted' }), /check/);
  for (const kind of ['reminders', 'milestones', 'weekly_summary'])
    await consent(u, kind);
  await assert.rejects(consent(u, 'email'), /check/);
});

test('AC1/AC15: the payload is a small object of allow-listed integer or short-string keys', async () => {
  const u = await user();
  for (const payload of [
    '{}',
    '{"threshold": 25}',
    '{"badge": "stage_complete:html"}',
    JSON.stringify({
      completedItems: 4,
      timerMinutes: 95,
      selfReport: 3,
      githubUrl: 1,
      streakCurrent: 2,
      streakLongest: 6,
    }),
  ])
    await note(u, { payload });
  for (const [payload, why] of [
    ['[]', 'array'],
    ['"text"', 'string'],
    ['25', 'number'],
    ['null', 'json null'],
    ['{"note": "my private note"}', 'unknown key'],
    ['{"url": "https://github.com/x/y"}', 'url key'],
    ['{"email": "a@b.test"}', 'email key'],
    ['{"userId": "6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70"}', 'learner id'],
    ['{"threshold": {"nested": 1}}', 'nested object'],
    ['{"threshold": [10, 25]}', 'array value'],
    [JSON.stringify({ badge: 'x'.repeat(2000) }), 'long string'],
    ['{"badge": "https://github.com/x/y"}', 'url badge'],
    ['{"badge": "a@b.test"}', 'email badge'],
    ['{"badge": "my private note"}', 'free-text badge'],
    ['{"badge": "stage_complete:HTML"}', 'stage key out of shape'],
  ] as const)
    await assert.rejects(note(u, { payload }), /check|violat/, why);
});

// --- AC2: RLS and two learners -----------------------------------------------------

test('AC2: all three tables have RLS enabled and forced', async () => {
  for (const table of tables) {
    const { rows } = await q(
      `select relrowsecurity r, relforcerowsecurity f from pg_class
        where oid = to_regclass($1)`,
      [table],
    );
    assert.equal(rows.length, 1, `${table} exists`);
    assert.equal(rows[0].r, true, `${table} RLS enabled`);
    assert.equal(rows[0].f, true, `${table} RLS forced`);
  }
});

// Round 2 (owner-changeable decision): learners only read the three tables;
// switches and consent events change only through set_preferences.
test('AC2/AC3: client table privileges are exactly one SELECT per table for authenticated', async () => {
  const { rows } = await q(
    `select c.oid::regclass::text || ' ' || r.role || ' ' || pr.p entry
       from pg_class c
      cross join unnest($2::text[]) r(role)
      cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'),
        ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) pr(p)
      where c.oid = any($1::regclass[])
        and has_table_privilege(r.role, c.oid, pr.p)`,
    [tables, ['public', ...clientRoles]],
  );
  assert.deepEqual(rows.map((r) => String(r.entry)).sort(), [
    'notification_consent_events authenticated SELECT',
    'notification_preferences authenticated SELECT',
    'notifications authenticated SELECT',
  ]);
});

test('AC2: anon cannot read or write any of the three tables', async () => {
  const u = await user();
  await prefs(u);
  await consent(u);
  await note(u);
  for (const table of tables)
    await assert.rejects(
      asRole('anon', () => q(`select * from ${table}`)),
      /permission denied/,
      table,
    );
  await assert.rejects(
    asRole('anon', () =>
      q(`insert into ${PREFS} (user_id, reminders) values ($1, true)`, [u]),
    ),
    /permission denied/,
  );
});

test('AC2: a learner reads only their own preferences row and cannot insert, change or delete one', async () => {
  const a = await user();
  const b = await user();
  await prefs(a);
  await prefs(b);
  const seen = await asUser(a, () => q(`select user_id from ${PREFS}`));
  assert.deepEqual(
    seen.rows.map((r) => r.user_id),
    [a],
  );
  const c = await user();
  for (const [sql, params] of [
    [`insert into ${PREFS} (user_id, reminders) values ($1, true)`, [c]],
    [
      `insert into ${PREFS} (user_id, milestones) values ($1, true)
         on conflict (user_id) do update set milestones = true`,
      [a],
    ],
    [`update ${PREFS} set milestones = true where user_id = $1`, [a]],
    [`update ${PREFS} set milestones = true where user_id = $1`, [b]],
    [`delete from ${PREFS} where user_id = $1`, [a]],
  ] as const)
    await assert.rejects(
      asUser(a, () => q(sql, [...params])),
      /permission denied/,
      sql,
    );
  const rows = await q(
    `select user_id, milestones from ${PREFS} where user_id = any($1::uuid[])`,
    [[a, b, c]],
  );
  assert.deepEqual(
    rows.rows.map((r) => [r.user_id === a ? 'a' : 'b', r.milestones]).sort(),
    [
      ['a', false],
      ['b', false],
    ],
  );
});

test('AC2: consent events are read only by their owner and never inserted, changed or deleted by a learner', async () => {
  const a = await user();
  const b = await user();
  await consent(a, 'reminders');
  await consent(b, 'milestones');
  const seen = await asUser(a, () => q(`select user_id from ${CONSENT}`));
  assert.deepEqual(
    seen.rows.map((r) => r.user_id),
    [a],
  );
  for (const [sql, params] of [
    [
      `insert into ${CONSENT} (user_id, kind, granted, policy_version)
       values ($1, 'reminders', true, 999999)`,
      [a],
    ],
    [
      `insert into ${CONSENT} (user_id, kind, granted, policy_version)
       values ($1, 'reminders', true, 1)`,
      [b],
    ],
    [`update ${CONSENT} set granted = false`, []],
    [`delete from ${CONSENT}`, []],
  ] as const)
    await assert.rejects(
      asUser(a, () => q(sql, [...params])),
      /permission denied/,
      sql,
    );
  assert.equal(await count(CONSENT, a), 1);
  assert.equal(await count(CONSENT, b), 1);
});

test('AC5/AC10: set_preferences, as elzero_api, writes the row, the consent events and the withdrawal for the actor only', async () => {
  const a = await user();
  const b = await user();
  const set = (
    actor: string,
    flags: [boolean | null, boolean | null, boolean | null],
    baseline = '[]',
  ) =>
    asRole('elzero_api', () =>
      q(`select ${P}.set_preferences($1, $2, $3, $4, 7, now(), $5::jsonb) n`, [
        actor,
        ...flags,
        baseline,
      ]),
    );
  assert.equal(
    (await set(a, [true, null, null])).rows[0].n,
    1,
    'one switch changed',
  );
  assert.equal((await set(a, [true, false, null])).rows[0].n, 0, 'no change');
  await note(a, { kind: 'reminder.daily_goal', key: 'd1' });
  await note(b, { kind: 'reminder.daily_goal', key: 'd1' });
  // Off withdraws a's unread reminder; on again stores only baselines of
  // kinds switched on.
  await set(a, [false, null, null]);
  await set(
    a,
    [null, null, true],
    JSON.stringify([
      { kind: 'weekly_summary', key: '2026-06-06', payload: {} },
      { kind: 'milestone.badge', key: 'first_project', payload: {} },
    ]),
  );
  const prefsRow = await q(
    `select reminders, milestones, weekly_summary from ${PREFS} where user_id = $1`,
    [a],
  );
  assert.deepEqual(prefsRow.rows, [
    { reminders: false, milestones: false, weekly_summary: true },
  ]);
  const events = await q(
    `select kind, granted, policy_version from ${CONSENT}
      where user_id = $1 order by created_at, kind`,
    [a],
  );
  assert.equal(events.rows.length, 3);
  assert.ok(events.rows.every((r) => r.policy_version === 7));
  const notesOf = async (owner: string) =>
    (
      await q(
        `select kind, status from ${NOTES} where user_id = $1 order by kind`,
        [owner],
      )
    ).rows.map((r) => [r.kind, r.status]);
  assert.deepEqual(await notesOf(a), [
    ['reminder.daily_goal', 'withdrawn'],
    ['weekly_summary', 'suppressed'],
  ]);
  assert.deepEqual(await notesOf(b), [['reminder.daily_goal', 'visible']]);
  assert.equal(await count(PREFS, b), 0, 'b untouched');
  assert.equal(await count(CONSENT, b), 0, 'b untouched');
  await assert.rejects(set(a, [true, null, null], '{}'), /invalid/);
});

test('AC2/AC3: a learner reads only their own notifications and cannot insert, update or delete any', async () => {
  const a = await user();
  const b = await user();
  const mine = await note(a);
  const theirs = await note(b);
  const seen = await asUser(a, () => q(`select id, user_id from ${NOTES}`));
  assert.deepEqual(
    seen.rows.map((r) => r.id),
    [mine],
  );
  const insert = (owner: string) =>
    q(
      `insert into ${NOTES} (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', 'forged', '{}', 'visible', now())`,
      [owner],
    );
  for (const owner of [a, b])
    await assert.rejects(
      asUser(a, () => insert(owner)),
      /permission denied/,
    );
  for (const [sql, params] of [
    [`update ${NOTES} set status = 'read' where id = $1`, [mine]],
    [`update ${NOTES} set status = 'read' where id = $1`, [theirs]],
    [`update ${NOTES} set payload = '{"threshold": 10}'`, []],
    [`delete from ${NOTES} where id = $1`, [mine]],
    [`delete from ${NOTES} where id = $1`, [theirs]],
  ] as const)
    await assert.rejects(
      asUser(a, () => q(sql, [...params])),
      /permission denied/,
      sql,
    );
  const statuses = await q(
    `select status from ${NOTES} where id = any($1::uuid[])`,
    [[mine, theirs]],
  );
  assert.deepEqual(
    statuses.rows.map((r) => r.status),
    ['visible', 'visible'],
  );
});

test('AC3: the API role cannot write notifications directly', async () => {
  const u = await user();
  const id = await note(u);
  for (const [sql, params] of [
    [
      `insert into ${NOTES} (user_id, kind, dedup_key, payload, status, created_at)
       values ($1, 'milestone.badge', 'direct', '{}', 'visible', now())`,
      [u],
    ],
    [`update ${NOTES} set status = 'read' where id = $1`, [id]],
    [`delete from ${NOTES} where id = $1`, [id]],
  ] as const)
    await assert.rejects(
      asRole('elzero_api', () => q(sql, [...params])),
      /permission denied/,
      sql,
    );
  assert.equal(await count(NOTES, u), 1);
});

test('AC3: notifications_private is used only by elzero_api', async () => {
  const { rows } = await q(
    `select r.rolname role, has_schema_privilege(r.oid, n.oid, 'USAGE') usage,
        has_schema_privilege(r.oid, n.oid, 'CREATE') "create"
       from pg_namespace n cross join pg_roles r
      where n.nspname = $1 and r.rolname = any($2::text[])`,
    [P, clientRoles],
  );
  assert.equal(rows.length, clientRoles.length, 'schema exists');
  for (const row of rows) {
    assert.equal(row.usage, row.role === 'elzero_api', `${row.role} usage`);
    assert.equal(row.create, false, `${row.role} create`);
  }
});

test('AC3: the private functions are security definer with an empty search_path and run only for elzero_api', async () => {
  const { rows } = await q(
    `select p.oid::regprocedure::text fn, p.prosecdef definer,
        coalesce(array_to_string(p.proconfig, ','), '') config,
        has_function_privilege('elzero_api', p.oid, 'EXECUTE') api,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') auth,
        has_function_privilege('anon', p.oid, 'EXECUTE') anon,
        has_function_privilege('service_role', p.oid, 'EXECUTE') service
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1`,
    [P],
  );
  // One function inserts, a second changes status (spec "Data model").
  assert.ok(rows.length >= 2, `at least two functions, found ${rows.length}`);
  for (const row of rows) {
    assert.equal(row.definer, true, `${row.fn} security definer`);
    assert.match(String(row.config), /search_path=""/, `${row.fn} search_path`);
    for (const role of ['auth', 'anon', 'service'])
      assert.equal(row[role], false, `${row.fn} not executable by ${role}`);
  }
  assert.ok(
    rows.filter((row) => row.api).length >= 2,
    'elzero_api executes the insert and status functions',
  );
});

test('AC3: authenticated, anon and service_role are refused when calling any private function', async () => {
  const calls = await privateCalls();
  assert.ok(calls.length >= 2, 'functions found');
  for (const role of ['authenticated', 'anon', 'service_role'])
    for (const call of calls)
      await assert.rejects(
        asRole(role, () => q(call)),
        /permission denied/,
        `${role}: ${call}`,
      );
});

test('AC1: deleting the learner removes every row of all three tables', async () => {
  const u = await user();
  await prefs(u);
  await consent(u);
  await consent(u, 'milestones', false);
  await note(u);
  await note(u, { status: 'suppressed' });
  await q('delete from auth.users where id = $1', [u]);
  for (const table of tables) assert.equal(await count(table, u), 0, table);
});
