import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChallengeSeed } from '@elzero/shared';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createChallengeStore } from './challenges.js';
import { createXpStore } from './xp.js';
import { createTestDatabase } from './testing.js';

// B028 AC3-AC5. Expected store contract, for the implementer:
//   createChallengeStore(db, seeds = challengeSeeds)
//   .evaluateAndAward(userId, timeZone, now) -> [{ key, periodStart, progress, target, completed, award: 'awarded'|'duplicate'|'none' }]
//   .statusFor(userId, timeZone, now) -> [{ key, kind, version, periodStart, periodEnd, progress, target, completed, xp }] (read only, no award)
// Ledger rows are inserted as postgres with chosen created_at; the store runs as elzero_api.
let database: Awaited<ReturnType<typeof createTestDatabase>>;
const q = <R extends Record<string, unknown> = Record<string, string>>(
  text: string,
  params: unknown[] = [],
) => database.client.query<R>(text, params);

const seeds = [
  {
    key: 'wk',
    kind: 'weekly',
    version: 3,
    xp: 40,
    target: 2,
    effectiveFrom: '2026-01-01',
  },
  {
    key: 'mo',
    kind: 'monthly',
    version: 1,
    xp: 90,
    target: 3,
    effectiveFrom: '2026-01-01',
  },
] as const;
// Wednesday 2026-12-09 noon UTC: week = Sat 12-05..Sat 12-12, month = December.
const now = new Date('2026-12-09T12:00:00Z');
let versionId = '';
let stageId = '';

before(async () => {
  database = await createTestDatabase();
  const one = async (text: string, params: unknown[] = []) =>
    (await q<{ id: string }>(text, params)).rows[0]!.id;
  const track = await one(
    `insert into public.tracks (key) values ('front-end') returning id`,
  );
  versionId = await one(
    `insert into public.content_versions (track_id, label) values ($1, 'v') returning id`,
    [track],
  );
  stageId = await one(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en)
     values ($1, 'base', 1, 'base') returning id`,
    [versionId],
  );
});
after(() => database.close());

async function user() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
let seq = 0;
async function row(
  u: string,
  kind: string,
  createdAt: string,
  xp = 20,
  source = `src-${++seq}`,
  version = 1,
) {
  await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, created_at)
     values ($1, 'award', $2, $3, $4, $5, $6)`,
    [u, kind, source, version, xp, createdAt],
  );
}
async function asApi<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
const run = (
  u: string,
  tz = 'UTC',
  at = now,
  list: readonly ChallengeSeed[] = seeds,
) =>
  asApi(() =>
    createChallengeStore(database.db, list).evaluateAndAward(u, tz, at),
  );
const status = (u: string, tz = 'UTC', at = now) =>
  asApi(() => createChallengeStore(database.db, seeds).statusFor(u, tz, at));
const awards = async (u: string) =>
  (
    await q<{ source_id: string; award_version: number; xp: number }>(
      `select source_id, award_version, xp from public.xp_ledger
       where user_id = $1 and event_kind = 'challenge_verified' order by source_id`,
      [u],
    )
  ).rows;
// `<key>:<periodStart>` of an award source id (the rest is its UTC window).
const periodOf = (source: string) => source.split(':').slice(0, 2).join(':');
const find = <T extends { key: string }>(list: T[], key: string) => {
  const hit = list.find((c) => c.key === key);
  assert.ok(hit, key);
  return hit;
};

test('AC3: verified kinds inside the period count toward progress', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-05T00:00:00Z');
  await row(u, 'project_accepted', '2026-12-08T09:00:00Z', 60);
  const wk = find(await status(u), 'wk');
  assert.equal(wk.progress, 2);
  assert.equal(wk.target, 2);
  assert.equal(wk.completed, true);
  assert.equal(wk.periodStart, '2026-12-05');
  assert.equal(find(await status(u), 'mo').progress, 2);
});

test('AC3: rows outside the period, other kinds and unverified work give 0', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-04T23:59:59Z'); // Friday: previous week
  await row(u, 'assignment_pass', '2026-12-12T00:00:00Z'); // next Saturday
  await row(u, 'challenge_verified', '2026-12-07T00:00:00Z', 50); // not a source event
  const wk = find(await status(u), 'wk');
  assert.equal(wk.progress, 0);
  assert.equal(wk.completed, false);
  // Both assignment passes are still in December.
  assert.equal(find(await status(u), 'mo').progress, 2);
  // Only the hand-inserted challenge row exists; the run adds nothing.
  const existing = await awards(u);
  assert.equal(existing.length, 1);
  await run(u);
  assert.deepEqual(await awards(u), existing);
});

test('AC3: the learner timezone moves the week boundary', async () => {
  const u = await user();
  // Friday 22:30Z: still last week in UTC, already Saturday in Cairo (UTC+2).
  await row(u, 'assignment_pass', '2026-12-04T22:30:00Z');
  const cairoNow = new Date('2026-12-09T12:00:00Z');
  assert.equal(find(await status(u, 'UTC', cairoNow), 'wk').progress, 0);
  assert.equal(
    find(await status(u, 'Africa/Cairo', cairoNow), 'wk').progress,
    1,
  );
});

test('AC3: the month boundary uses the learner timezone', async () => {
  const u = await user();
  // 2026-11-30T23:00Z is Dec 1 01:00 in Cairo but November in UTC.
  await row(u, 'placement_pass', '2026-11-30T23:00:00Z', 30);
  assert.equal(find(await status(u, 'UTC'), 'mo').progress, 0);
  assert.equal(find(await status(u, 'Africa/Cairo'), 'mo').progress, 1);
});

test('AC3: a reversed award does not count', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-06T11:00:00Z');
  const first = (
    await q<{ id: string; source_id: string }>(
      `select id, source_id from public.xp_ledger where user_id = $1 order by created_at limit 1`,
      [u],
    )
  ).rows[0];
  const reviewer = await user();
  await q(
    `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, reverses_id, reason, reviewer_id, created_at)
     values ($1, 'reversal', 'assignment_pass', $2, 1, -20, $3, 'mistake', $4, '2026-12-07T00:00:00Z')`,
    [u, first.source_id, first.id, reviewer],
  );
  assert.equal(find(await status(u), 'wk').progress, 1);
});

test('AC4: a met condition awards challenge xp once with key:periodStart, its UTC window and version', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const first = await run(u);
  assert.equal(find(first, 'wk').award, 'awarded');
  assert.equal(find(first, 'mo').award, 'none'); // 2 of 3
  assert.deepEqual(await awards(u), [
    {
      source_id:
        'wk:2026-12-05:2026-12-05T00:00:00.000Z/2026-12-12T00:00:00.000Z',
      award_version: 3,
      xp: 40,
    },
  ]);
  const rewards = await asApi(() => createXpStore(database.db).rewardsFor(u));
  assert.equal(rewards.balance, 40 + 40);
});

test('AC4: below target awards nothing', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'none');
  assert.deepEqual(await awards(u), []);
});

test('AC4: the monthly challenge awards under its own period start', async () => {
  const u = await user();
  for (const d of ['02', '03', '04'])
    await row(u, 'assignment_pass', `2026-12-${d}T10:00:00Z`);
  await run(u);
  const sources = (await awards(u)).map((a) => periodOf(a.source_id));
  assert.deepEqual(sources, ['mo:2026-12-01']);
});

test('AC5: repeating the run (retry) is a duplicate and adds no XP', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  assert.equal(find(await run(u), 'wk').award, 'duplicate');
  assert.equal((await awards(u)).length, 1);
});

test('AC5: concurrent runs award exactly once', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const results = await Promise.all([run(u), run(u), run(u)]);
  const outcomes = results.map((r) => find(r, 'wk').award).sort();
  assert.equal(outcomes.filter((o) => o === 'awarded').length, 1);
  assert.equal((await awards(u)).length, 1);
});

test('AC5: the award run is read committed and locks on the lowercased learner id', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const configs: unknown[] = [];
  const params: unknown[] = [];
  const dialect = new PgDialect();
  const db = database.db;
  // Records the transaction config and every bound parameter the store sends.
  const spy = new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== 'transaction') return Reflect.get(target, prop, receiver);
      return (fn: (tx: unknown) => Promise<unknown>, config?: unknown) => {
        configs.push(config);
        return target.transaction(
          (tx) =>
            fn(
              new Proxy(tx, {
                get(t, p, r) {
                  if (p !== 'execute') return Reflect.get(t, p, r);
                  return (query: SQL) => {
                    params.push(...dialect.sqlToQuery(query).params);
                    return t.execute(query);
                  };
                },
              }),
            ),
          config as Parameters<typeof target.transaction>[1],
        );
      };
    },
  }) as typeof db;
  const result = await asApi(() =>
    createChallengeStore(spy, seeds).evaluateAndAward(
      u.toUpperCase(),
      'UTC',
      now,
    ),
  );
  assert.equal(find(result, 'wk').award, 'awarded');
  assert.deepEqual(configs, [{ isolationLevel: 'read committed' }]);
  const locks = params.filter(
    (p) => typeof p === 'string' && p.startsWith('challenge_award:'),
  );
  assert.deepEqual(locks, [
    `challenge_award:${u}:mo`,
    `challenge_award:${u}:wk`,
  ]);
  assert.equal(find(await run(u), 'wk').award, 'duplicate');
});

test('AC5: a new week awards again under a new source id', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-13T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-14T10:00:00Z');
  await run(u);
  await run(u, 'UTC', new Date('2026-12-16T12:00:00Z'));
  // The four December passes also meet the monthly target (3) once.
  assert.deepEqual(
    (await awards(u)).map((a) => periodOf(a.source_id)),
    ['mo:2026-12-01', 'wk:2026-12-05', 'wk:2026-12-12'],
  );
});

test('AC5: the same passes evaluated in two zones across a week boundary award once', async () => {
  const u = await user();
  // Inside both Etc/GMT+12 week 12-05 [12-05T12Z, 12-12T12Z) and Kiritimati
  // week 12-12 [12-11T10Z, 12-18T10Z).
  await row(u, 'assignment_pass', '2026-12-11T11:00:00Z');
  await row(u, 'assignment_pass', '2026-12-11T12:00:00Z');
  const at = new Date('2026-12-11T11:30:00Z');
  assert.equal(find(await run(u, 'Etc/GMT+12', at), 'wk').award, 'awarded');
  // The Kiritimati week sees the passes as already used.
  const kiritimati = find(await status(u, 'Pacific/Kiritimati', at), 'wk');
  assert.equal(kiritimati.periodStart, '2026-12-12');
  assert.equal(kiritimati.progress, 0);
  assert.equal(
    find(await run(u, 'Pacific/Kiritimati', at), 'wk').award,
    'none',
  );
  // The other order awards once too.
  const v = await user();
  await row(v, 'assignment_pass', '2026-12-11T11:00:00Z');
  await row(v, 'assignment_pass', '2026-12-11T12:00:00Z');
  assert.equal(
    find(await run(v, 'Pacific/Kiritimati', at), 'wk').award,
    'awarded',
  );
  assert.equal(find(await run(v, 'Etc/GMT+12', at), 'wk').award, 'none');
  for (const learner of [u, v])
    assert.equal(
      (await awards(learner)).filter((a) => a.source_id.startsWith('wk:'))
        .length,
      1,
    );
});

test('AC5: the same passes in two zones across a month boundary award once', async () => {
  const u = await user();
  // November in UTC, December in Kiritimati.
  for (const t of ['22:00', '22:30', '23:00'])
    await row(u, 'assignment_pass', `2026-11-30T${t}:00Z`);
  const at = new Date('2026-11-30T23:30:00Z');
  assert.equal(find(await run(u, 'UTC', at), 'mo').award, 'awarded');
  assert.equal(
    find(await run(u, 'Pacific/Kiritimati', at), 'mo').award,
    'none',
  );
  assert.deepEqual(
    (await awards(u))
      .map((a) => periodOf(a.source_id))
      .filter((p) => p.startsWith('mo:')),
    ['mo:2026-11-01'],
  );
});

test('AC5: one local period is awarded once in any zone', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await run(u, 'UTC'), 'wk').award, 'awarded');
  // Cairo's week 12-05 has another UTC window but is the same period.
  assert.equal(find(await run(u, 'Africa/Cairo'), 'wk').award, 'duplicate');
  assert.equal((await awards(u)).length, 1);
});

test('AC5: after a zone change, new passes still earn the next period', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-11T20:00:00Z');
  assert.equal(find(await run(u, 'UTC'), 'wk').award, 'awarded');
  // Kiritimati week 12-12 starts 12-11T10Z: the 12-11 pass is already used.
  const at = new Date('2026-12-13T12:00:00Z');
  assert.equal(
    find(await status(u, 'Pacific/Kiritimati', at), 'wk').progress,
    0,
  );
  await row(u, 'assignment_pass', '2026-12-12T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-13T10:00:00Z');
  assert.equal(
    find(await run(u, 'Pacific/Kiritimati', at), 'wk').award,
    'awarded',
  );
  assert.deepEqual(
    (await awards(u))
      .map((a) => periodOf(a.source_id))
      .filter((p) => p.startsWith('wk:')),
    ['wk:2026-12-05', 'wk:2026-12-12'],
  );
});

test('AC5: a later seed version for an awarded period does not award it again', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  const retroactive = [
    ...seeds,
    { ...seeds[0], version: 4, xp: 80, effectiveFrom: '2026-12-05' },
  ] as const;
  assert.equal(
    find(await run(u, 'UTC', now, retroactive), 'wk').award,
    'duplicate',
  );
  assert.equal((await awards(u)).length, 1);
});

test('AC3: one event awarded under two reward versions counts once', async () => {
  const u = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z', 20, 'same', 1);
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z', 20, 'same', 2);
  assert.equal(find(await status(u), 'wk').progress, 1);
  assert.equal(find(await run(u), 'wk').award, 'none');
});

test('B028 evidence: submitted-only work yields 0 progress and no award', async () => {
  const u = await user();
  const item = (
    await q<{ id: string }>(
      `insert into public.content_items
       (stage_version_id, content_version_id, item_key, kind, position, title_en)
       values ($1, $2, $3, 'assignment', $4, $3) returning id`,
      [stageId, versionId, `challenge-${++seq}`, seq],
    )
  ).rows[0]!.id;
  for (let i = 0; i < 3; i++) {
    const submission = (
      await q<{ id: string }>(
        `insert into public.assignment_submissions
         (user_id, content_version_id, content_item_id, stage_version_id, status,
          evidence_source, verification_status, github_url, created_at)
         values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified',
          'https://github.com/owner/repo', '2026-12-06T10:00:00Z') returning id`,
        [u, versionId, item, stageId],
      )
    ).rows[0]!.id;
    // A pending manual review, not yet finalized.
    if (i === 0)
      await q(
        `select manual_review_private.open_review($1, 'project_submission')`,
        [submission],
      );
  }
  const result = await run(u);
  assert.equal(find(result, 'wk').progress, 0);
  assert.equal(find(result, 'wk').award, 'none');
  assert.equal(find(result, 'mo').award, 'none');
  assert.deepEqual(await awards(u), []);
});

test('AC6: statusFor is read-only and one learner never sees another', async () => {
  const a = await user();
  const b = await user();
  await row(a, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(a, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await status(a), 'wk').completed, true);
  assert.deepEqual(await awards(a), []);
  const other = find(await status(b), 'wk');
  assert.equal(other.progress, 0);
  assert.equal(other.completed, false);
});
