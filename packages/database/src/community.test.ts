import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { CommunityError, createCommunityStore } from './community.js';
import { createProgressStore } from './progress.js';
import { createTestDatabase } from './testing.js';

// B033: join at >= 50% Full Track on a published version, and the gate uses
// the same number as the progress page.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const lessons: { id: string; stage: string }[] = [];
let version = '';
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);

// One published version: one stage with 4 lessons (2 required for 50%).
before(async () => {
  database = await createTestDatabase();
  const id = async (text: string, params: unknown[]) =>
    (await q(text, params)).rows[0].id as string;
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  version = await id(
    'insert into public.content_versions (track_id, label) values ($1, $2) returning id',
    [track, 'v1'],
  );
  const stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
      values ($1, 'html', 1, 'HTML') returning id`,
    [version],
  );
  for (let n = 1; n <= 4; n++)
    lessons.push({
      stage,
      id: await id(
        `insert into public.content_items
          (stage_version_id, content_version_id, item_key, kind, position, title_en)
          values ($1, $2, $3, 'lesson', $4, $3) returning id`,
        [stage, version, `l${n}`, n],
      ),
    });
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [version],
  );
});
after(() => database.close());

const complete = (user: string, count: number) =>
  Promise.all(
    lessons.slice(0, count).map((lesson) =>
      q(
        `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
          stage_version_id, evidence_source, verification_status)
          values ($1, $2, $3, $4, 'self_report', 'unverified')`,
        [user, version, lesson.id, lesson.stage],
      ),
    ),
  );
const sqlPct = async (user: string) =>
  (await q('select community_private.full_track_pct($1) p', [user])).rows[0].p;

test('SQL Full Track % equals the progress store percent', async () => {
  const { db, userA, userB } = database;
  await complete(userA, 1);
  await complete(userB, 2);
  for (const user of [userA, userB])
    assert.equal(
      await sqlPct(user),
      (await createProgressStore(db).get(user)).completion.full.percent,
    );
  assert.equal(await sqlPct(userB), 50);
});

test('join at 50% writes consent and alias; below is refused', async () => {
  const store = createCommunityStore(database.db);
  const { userA, userB } = database;
  await assert.rejects(store.join(userA, 'owl_low'), {
    code: 'below_threshold',
  });
  await store.join(userB, 'owl_high');
  assert.deepEqual(await store.status(userB), {
    fullTrackPct: 50,
    joined: true,
    alias: 'owl_high',
  });
  assert.deepEqual(await store.leaderboard(userB, 10, 0), [
    { rank: 1, alias: 'owl_high', full_track_pct: 50 },
  ]);
  await assert.rejects(store.join(userB, 'owl_high'), {
    code: 'already_joined',
  });
});

test('alias clash in any case fails the whole join', async () => {
  const store = createCommunityStore(database.db);
  const { userA } = database;
  await Promise.all(
    lessons.slice(1, 3).map((lesson) =>
      q(
        `insert into public.lesson_progress (user_id, content_version_id, content_item_id,
          stage_version_id, evidence_source, verification_status)
          values ($1, $2, $3, $4, 'self_report', 'unverified')`,
        [userA, version, lesson.id, lesson.stage],
      ),
    ),
  ); // A is now at 75%
  const error = await store.join(userA, 'owl_high').catch((e: unknown) => e);
  assert.ok(error instanceof CommunityError);
  assert.equal(error.code, 'alias_taken');
  assert.equal(
    (
      await q('select 1 from public.community_consent where user_id = $1', [
        userA,
      ])
    ).rows.length,
    0,
  );
});

test('withdraw hides, keeps progress and alias; re-join restores; set_alias', async () => {
  const store = createCommunityStore(database.db);
  const { userA, userB } = database;
  await store.withdraw(userB);
  // Hidden at once: nobody is ranked, and the withdrawn learner can no longer
  // read the (caller-filtered) leaderboard either.
  assert.deepEqual(
    (await q('select alias from community_private.leaderboard(10, 0)')).rows,
    [],
  );
  await assert.rejects(store.leaderboard(userB, 10, 0), {
    code: 'not_joined',
  });
  assert.equal((await store.status(userB)).fullTrackPct, 50);
  assert.equal((await store.status(userB)).alias, 'owl_high');
  await assert.rejects(store.join(userA, 'owl_high'), { code: 'alias_taken' });
  await store.join(userB, 'owl_high');
  assert.equal(
    (
      await q(
        'select count(*)::int n from public.community_consent where user_id = $1',
        [userB],
      )
    ).rows[0].n,
    2,
  );
  await store.setAlias(userB, 'owl_new');
  await assert.rejects(store.setAlias(userA, 'owl_other'), {
    code: 'not_joined',
  });
  assert.deepEqual(await store.leaderboard(userB, 10, 0), [
    { rank: 1, alias: 'owl_new', full_track_pct: 50 },
  ]);
});

test('write functions run as elzero_api only; the pct helper as nobody', async () => {
  const can = async (role: string, fn: string) =>
    (
      await q('select has_function_privilege($1, $2, $3) h', [
        role,
        fn,
        'EXECUTE',
      ])
    ).rows[0].h;
  const writes = [
    'community_private.join(uuid, text)',
    'community_private.withdraw(uuid)',
    'community_private.set_alias(uuid, text)',
  ];
  for (const fn of writes) {
    for (const role of ['anon', 'authenticated', 'service_role'])
      assert.equal(await can(role, fn), false, `${role} ${fn}`);
    assert.equal(await can('elzero_api', fn), true, fn);
  }
  for (const role of ['anon', 'authenticated', 'service_role', 'elzero_api'])
    assert.equal(
      await can(role, 'community_private.full_track_pct(uuid)'),
      false,
      role,
    );
});

test('deleting the auth user removes their alias row', async () => {
  const { userB } = database;
  assert.equal(
    (await q('select 1 from public.public_aliases where user_id = $1', [userB]))
      .rows.length,
    1,
  );
  await q('delete from auth.users where id = $1', [userB]);
  assert.equal(
    (await q('select 1 from public.public_aliases where user_id = $1', [userB]))
      .rows.length,
    0,
  );
});
