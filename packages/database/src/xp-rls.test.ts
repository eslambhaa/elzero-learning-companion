import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from './testing.js';

// B027 real-role tests for migration 0021 (xp_ledger + xp_private).
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let reviewer = '';

const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, string>>(text, params);
async function asRole<T>(role: string, fn: () => Promise<T>, sub?: string) {
  await database.client.exec(`set session authorization ${role}`);
  if (sub)
    await database.client.query(
      `select set_config('request.jwt.claims', $1, false)`,
      [JSON.stringify({ sub })],
    );
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const award = (user: string, kind: string, source: string, xp = 20) =>
  asRole(
    'elzero_api',
    async () =>
      (
        await q('select xp_private.award($1, $2, $3, 1, $4) as r', [
          user,
          kind,
          source,
          xp,
        ])
      ).rows[0].r,
  );
const reverse = (user: string, ledger: string) =>
  asRole(
    'elzero_api',
    async () =>
      (
        await q('select xp_private.reverse($1, $2, $3, $4) as r', [
          user,
          ledger,
          'mistake',
          reviewer,
        ])
      ).rows[0].r,
  );
const balance = async (user: string) =>
  Number(
    (
      await q(
        'select coalesce(sum(xp), 0) as s from public.xp_ledger where user_id = $1',
        [user],
      )
    ).rows[0].s,
  );
const rows = async (user: string) =>
  (await q('select id from public.xp_ledger where user_id = $1', [user])).rows;

before(async () => {
  database = await createTestDatabase();
  reviewer = crypto.randomUUID();
  await q('insert into auth.users (id) values ($1)', [reviewer]);
});
after(() => database.close());

test('xp_ledger has RLS on and no write grants for any API role', async () => {
  const { rows: t } = await q(
    `select relrowsecurity::text as r from pg_class where oid = 'public.xp_ledger'::regclass`,
  );
  assert.equal(t[0].r, 'true');
  for (const role of ['anon', 'authenticated', 'service_role', 'elzero_api'])
    for (const priv of ['INSERT', 'UPDATE', 'DELETE'])
      assert.equal(
        (
          await q(
            `select has_table_privilege($1, 'public.xp_ledger', $2)::text as g`,
            [role, priv],
          )
        ).rows[0].g,
        'false',
        `${role} ${priv}`,
      );
});

test('elzero_api cannot insert into xp_ledger directly', async () => {
  await assert.rejects(
    asRole('elzero_api', () =>
      q(
        `insert into public.xp_ledger (user_id, event_kind, source_id, award_version, entry_kind, xp)
         values ($1, 'assignment_pass', 'x', 1, 'award', 20)`,
        [database.userA],
      ),
    ),
    /permission denied/,
  );
});

for (const role of ['authenticated', 'anon', 'service_role']) {
  test(`${role} cannot execute xp_private award or reverse`, async () => {
    await assert.rejects(
      asRole(role, () =>
        q(`select xp_private.award($1, 'assignment_pass', 'p', 1, 20)`, [
          database.userA,
        ]),
      ),
      /permission denied/,
    );
    await assert.rejects(
      asRole(role, () =>
        q(`select xp_private.reverse($1, $1, 'r', $1)`, [database.userA]),
      ),
      /permission denied/,
    );
  });
}

test('duplicate award is a no-op: awarded then duplicate, one row', async () => {
  const user = database.userA;
  assert.equal(await award(user, 'assignment_pass', 'dup-1'), 'awarded');
  assert.equal(await award(user, 'assignment_pass', 'dup-1'), 'duplicate');
  assert.equal(
    (await q(`select 1 as x from public.xp_ledger where source_id = 'dup-1'`))
      .rows.length,
    1,
  );
});

test('unknown event kinds and non-positive xp are rejected (0 XP by construction)', async () => {
  for (const kind of ['lesson_complete', 'video_watched', 'self_reported'])
    await assert.rejects(award(database.userA, kind, 'z'));
  await assert.rejects(award(database.userA, 'assignment_pass', 'z0', 0));
  await assert.rejects(award(database.userA, 'assignment_pass', 'zn', -5));
  assert.equal(
    (await q(`select 1 as x from public.xp_ledger where source_id like 'z%'`))
      .rows.length,
    0,
  );
});

test('reverse inserts an equal negative row once and restores the balance', async () => {
  const user = database.userB;
  const before = await balance(user);
  await award(user, 'project_accepted', 'rev-1', 60);
  assert.equal(await balance(user), before + 60);
  const original = (
    await q(`select id from public.xp_ledger where source_id = 'rev-1'`)
  ).rows[0].id;
  assert.equal(await reverse(user, original), 'reversed');
  const back = (
    await q(
      `select xp, reverses_id, reason, reviewer_id as reviewer from public.xp_ledger where reverses_id = $1`,
      [original],
    )
  ).rows;
  assert.equal(back.length, 1);
  assert.equal(Number(back[0].xp), -60);
  assert.equal(back[0].reason, 'mistake');
  assert.equal(back[0].reviewer, reviewer);
  assert.equal(await balance(user), before);
  assert.equal(await reverse(user, original), 'already_reversed');
  assert.equal(await balance(user), before);
});

test('reverse of an unknown id is not_found and a reversal cannot be reversed', async () => {
  const user = database.userB;
  assert.equal(await reverse(user, crypto.randomUUID()), 'not_found');
  const reversal = (
    await q(
      `select id from public.xp_ledger where user_id = $1 and reverses_id is not null`,
      [user],
    )
  ).rows[0].id;
  await assert.rejects(reverse(user, reversal));
});

test('authenticated reads only their own ledger rows', async () => {
  await award(database.userA, 'placement_pass', 'own-a', 30);
  await award(database.userB, 'placement_pass', 'own-b', 30);
  const seen = await asRole(
    'authenticated',
    async () =>
      (await q('select user_id from public.xp_ledger')).rows.map(
        (r) => r.user_id,
      ),
    database.userA,
  );
  assert.ok(seen.length > 0);
  assert.ok(seen.every((u) => u === database.userA));
  assert.ok((await rows(database.userB)).length > 0);
});

test('UPDATE, DELETE and TRUNCATE fail even as the table owner', async () => {
  await assert.rejects(q(`update public.xp_ledger set xp = 999`));
  await assert.rejects(q(`delete from public.xp_ledger`));
  await assert.rejects(q(`truncate public.xp_ledger`));
});

test('deleting the auth user still cascades the ledger rows', async () => {
  const user = crypto.randomUUID();
  await q('insert into auth.users (id) values ($1)', [user]);
  await award(user, 'assignment_pass', 'cascade-1');
  await q('delete from auth.users where id = $1', [user]);
  assert.equal((await rows(user)).length, 0);
});

test('deleting the auth user cascades an award and its reversal', async () => {
  const user = crypto.randomUUID();
  await q('insert into auth.users (id) values ($1)', [user]);
  await award(user, 'project_accepted', 'cascade-2', 60);
  const original = (
    await q(`select id from public.xp_ledger where user_id = $1`, [user])
  ).rows[0].id;
  assert.equal(await reverse(user, original), 'reversed');
  assert.equal(await reverse(database.userA, original), 'not_found');
  await q('delete from auth.users where id = $1', [user]);
  assert.equal((await rows(user)).length, 0);
});

test('a reversal needs a reviewer: the function and the table both refuse none', async () => {
  const user = database.userA;
  await award(user, 'assignment_pass', 'no-reviewer');
  const original = (
    await q(`select id from public.xp_ledger where source_id = 'no-reviewer'`)
  ).rows[0].id;
  await assert.rejects(
    asRole('elzero_api', () =>
      q(`select xp_private.reverse($1, $2, 'mistake', null)`, [user, original]),
    ),
    /invalid xp reversal/,
  );
  await assert.rejects(
    q(
      `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, reverses_id, reason)
       values ($1, 'reversal', 'assignment_pass', 'no-reviewer', 1, -20, $2, 'mistake')`,
      [user, original],
    ),
    /check constraint/,
  );
  assert.equal(
    (
      await q(`select 1 as x from public.xp_ledger where reverses_id = $1`, [
        original,
      ])
    ).rows.length,
    0,
  );
});
