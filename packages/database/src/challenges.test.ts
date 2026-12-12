import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChallengeSeed } from '@elzero/shared';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { createChallengeStore } from './challenges.js';
import { createXpStore, reverseXp } from './xp.js';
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
  return (
    await q<{ id: string }>(
      `insert into public.xp_ledger (user_id, entry_kind, event_kind, source_id, award_version, xp, created_at)
     values ($1, 'award', $2, $3, $4, $5, $6) returning id`,
      [u, kind, source, version, xp, createdAt],
    )
  ).rows[0]!.id;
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

// #130: taking back a challenge award when its evidence is reversed.
// Expected store contract, for the implementer:
//   .reconcileAfterReversal(learnerId, evidenceLedgerId) ->
//     { result: 'reconciled'|'not_found'|'not_evidence'|'not_reversed',
//       challenges: [{ key, periodStart, sourceId, progress, target, outcome: 'kept'|'reversed'|'skipped' }] }
//   .reverseVerifiedEvent(learnerId, ledgerId, reason, reviewerId) ->
//     { reversal: 'reversed'|'already_reversed'|'not_found', challenges: [...same] }
//   A challenge reversal is xp_private.reverse(learner, award id,
//   'challenge evidence reversed: <evidence id>', <reviewer of the evidence reversal>).
type Ledger = {
  id: string;
  entry_kind: string;
  event_kind: string;
  source_id: string;
  award_version: number;
  xp: number;
  reverses_id: string | null;
  reason: string | null;
  reviewer_id: string | null;
};
const weekOnly = [seeds[0]] as const;
const store = (list: readonly ChallengeSeed[] = seeds) =>
  createChallengeStore(database.db, list);
const reconcile = (
  u: string,
  evidenceId: string,
  list: readonly ChallengeSeed[] = seeds,
) => asApi(() => store(list).reconcileAfterReversal(u, evidenceId));
const reverseEvent = (
  u: string,
  ledgerId: string,
  reason: string,
  reviewer: string,
  list: readonly ChallengeSeed[] = seeds,
) =>
  asApi(() => store(list).reverseVerifiedEvent(u, ledgerId, reason, reviewer));
// Reverses a ledger row directly, like a manual correction would.
const reverseRow = (u: string, id: string, reviewer: string) =>
  q(`select xp_private.reverse($1, $2, 'grading mistake', $3)`, [
    u,
    id,
    reviewer,
  ]);
// Reverses the evidence, then reconciles its challenges.
const takeBack = async (
  u: string,
  id: string,
  reviewer: string,
  list: readonly ChallengeSeed[] = seeds,
) => {
  await reverseRow(u, id, reviewer);
  return reconcile(u, id, list);
};
const ledger = async (u: string) =>
  (
    await q<Ledger>(
      `select id, entry_kind, event_kind, source_id, award_version, xp, reverses_id, reason, reviewer_id
       from public.xp_ledger where user_id = $1 order by created_at, id`,
      [u],
    )
  ).rows;
const challengeAwards = async (u: string) =>
  (await ledger(u)).filter(
    (r) => r.event_kind === 'challenge_verified' && r.entry_kind === 'award',
  );
const challengeReversals = async (u: string) =>
  (await ledger(u)).filter(
    (r) => r.event_kind === 'challenge_verified' && r.entry_kind === 'reversal',
  );
const balance = async (u: string) =>
  Number(
    (
      await q<{ b: string }>(
        `select coalesce(sum(xp), 0)::text as b from public.xp_ledger where user_id = $1`,
        [u],
      )
    ).rows[0]!.b,
  );
const entry = <T extends { sourceId: string }>(list: T[], sourceId: string) => {
  const hit = list.find((c) => c.sourceId === sourceId);
  assert.ok(hit, sourceId);
  return hit;
};
const wkSource =
  'wk:2026-12-05:2026-12-05T00:00:00.000Z/2026-12-12T00:00:00.000Z';
const reasonFor = (evidenceId: string) =>
  `challenge evidence reversed: ${evidenceId}`;
// Records the transaction configs and every bound parameter sent through
// tx.execute, like the AC5 lock test.
function spyOn(db: typeof database.db) {
  const configs: unknown[] = [];
  const params: unknown[] = [];
  const dialect = new PgDialect();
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
  return { spy, configs, params };
}

test('#130 AC3: a reversed pass below target takes the weekly award back with a ledger reversal', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  const [award] = await challengeAwards(u);
  assert.ok(award);
  assert.equal(award.source_id, wkSource);
  await reverseRow(u, p1, reviewer);
  const before = await balance(u);
  assert.equal(before, 20 + 20 - 20 + 40);
  const result = await reconcile(u, p1);
  assert.equal(result.result, 'reconciled');
  const wk = entry(result.challenges, wkSource);
  assert.equal(wk.key, 'wk');
  assert.equal(wk.periodStart, '2026-12-05');
  assert.equal(wk.progress, 1);
  assert.equal(wk.target, 2);
  assert.equal(wk.outcome, 'reversed');
  const reversals = await challengeReversals(u);
  assert.equal(reversals.length, 1);
  assert.equal(reversals[0]!.reverses_id, award.id);
  assert.equal(reversals[0]!.xp, -40);
  assert.equal(reversals[0]!.source_id, wkSource);
  assert.equal(reversals[0]!.award_version, 3);
  assert.equal(reversals[0]!.reviewer_id, reviewer);
  assert.equal(reversals[0]!.reason, reasonFor(p1));
  // The award row itself is never changed or deleted.
  assert.deepEqual(await challengeAwards(u), [award]);
  assert.equal(await balance(u), before - 40);
  const rewards = await asApi(() => createXpStore(database.db).rewardsFor(u));
  assert.equal(rewards.balance, 20);
});

test('#130 AC4: progress still at target keeps the award', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-08T10:00:00Z');
  assert.equal(find(await run(u, 'UTC', now, weekOnly), 'wk').award, 'awarded');
  const before = await balance(u);
  const result = await takeBack(u, p1, reviewer, weekOnly);
  assert.equal(result.result, 'reconciled');
  const wk = entry(result.challenges, wkSource);
  assert.equal(wk.progress, 2);
  assert.equal(wk.target, 2);
  assert.equal(wk.outcome, 'kept');
  assert.deepEqual(await challengeReversals(u), []);
  assert.equal(await balance(u), before - 20);
});

test('#130 AC5: weekly and monthly awards are each recounted against their own target', async () => {
  // Three passes this week: the week keeps 2 of 2, the month drops to 2 of 3.
  const u = await user();
  const reviewer = await user();
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const p3 = await row(u, 'assignment_pass', '2026-12-08T10:00:00Z');
  const first = await run(u);
  assert.equal(find(first, 'wk').award, 'awarded');
  assert.equal(find(first, 'mo').award, 'awarded');
  const moSource = (await challengeAwards(u)).find((a) =>
    a.source_id.startsWith('mo:'),
  )!.source_id;
  const result = await takeBack(u, p3, reviewer);
  assert.equal(entry(result.challenges, wkSource).outcome, 'kept');
  const mo = entry(result.challenges, moSource);
  assert.equal(mo.key, 'mo');
  assert.equal(mo.periodStart, '2026-12-01');
  assert.equal(mo.progress, 2);
  assert.equal(mo.target, 3);
  assert.equal(mo.outcome, 'reversed');
  assert.deepEqual(
    (await challengeReversals(u)).map((r) => r.source_id),
    [moSource],
  );

  // One pass counted by both: both fall below target, two reversals.
  const v = await user();
  await row(v, 'assignment_pass', '2026-12-02T10:00:00Z'); // previous week, December
  const q1 = await row(v, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(v, 'assignment_pass', '2026-12-07T10:00:00Z');
  const both = await run(v);
  assert.equal(find(both, 'wk').award, 'awarded');
  assert.equal(find(both, 'mo').award, 'awarded');
  const vAwards = await challengeAwards(v);
  const before = await balance(v);
  const taken = await takeBack(v, q1, reviewer);
  assert.equal(taken.result, 'reconciled');
  assert.equal(entry(taken.challenges, wkSource).outcome, 'reversed');
  const vMo = vAwards.find((a) => a.source_id.startsWith('mo:'))!;
  assert.equal(entry(taken.challenges, vMo.source_id).outcome, 'reversed');
  const reversals = await challengeReversals(v);
  assert.equal(reversals.length, 2);
  assert.deepEqual(
    reversals.map((r) => r.reverses_id).sort(),
    vAwards.map((a) => a.id).sort(),
  );
  for (const r of reversals) assert.equal(r.reason, reasonFor(q1));
  assert.equal(await balance(v), before - 20 - 40 - 90);
});

test('#130 AC6: reconciling twice and reversing twice leave one reversal per award', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(u);
  const first = await takeBack(u, p1, reviewer);
  assert.equal(entry(first.challenges, wkSource).outcome, 'reversed');
  const after = await balance(u);
  const rows = (await ledger(u)).length;
  const second = await reconcile(u, p1);
  assert.equal(second.result, 'reconciled');
  assert.ok(second.challenges.every((c) => c.outcome !== 'reversed'));
  assert.equal((await ledger(u)).length, rows);
  assert.equal((await challengeReversals(u)).length, 1);
  assert.equal(await balance(u), after);

  const v = await user();
  const q1 = await row(v, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(v, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(v);
  const once = await reverseEvent(v, q1, 'grading mistake', reviewer);
  assert.equal(once.reversal, 'reversed');
  assert.equal(entry(once.challenges, wkSource).outcome, 'reversed');
  const vBalance = await balance(v);
  const vRows = (await ledger(v)).length;
  const twice = await reverseEvent(v, q1, 'grading mistake', reviewer);
  assert.equal(twice.reversal, 'already_reversed');
  assert.ok(twice.challenges.every((c) => c.outcome !== 'reversed'));
  assert.equal((await ledger(v)).length, vRows);
  assert.equal((await challengeReversals(v)).length, 1);
  assert.equal((await ledger(v)).filter((r) => r.reverses_id === q1).length, 1);
  assert.equal(await balance(v), vBalance);
});

test('#130 AC7: not_found, not_evidence and not_reversed write nothing', async () => {
  assert.equal(typeof store().reconcileAfterReversal, 'function');
  const a = await user();
  const b = await user();
  const reviewer = await user();
  const live = await row(a, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(a, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(a);
  const award = (await challengeAwards(a))[0]!;
  const bPass = await row(b, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(b, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(b);
  await reverseRow(b, bPass, reviewer);
  const aRows = await ledger(a);
  const bRows = await ledger(b);
  const cases = [
    [randomUUID(), 'not_found'],
    [bPass, 'not_found'], // another learner's reversed pass
    [award.id, 'not_evidence'],
    [live, 'not_reversed'],
  ] as const;
  for (const [id, expected] of cases) {
    const result = await reconcile(a, id);
    assert.equal(result.result, expected, id);
    assert.deepEqual(result.challenges, [], id);
  }
  assert.deepEqual(await ledger(a), aRows);
  assert.deepEqual(await ledger(b), bRows);
  // A reversal row is not evidence either.
  const reversalId = bRows.find((r) => r.reverses_id === bPass)!.id;
  assert.equal((await reconcile(b, reversalId)).result, 'not_evidence');
  assert.deepEqual(await ledger(b), bRows);
  await assert.rejects(reconcile('nope', live));
  await assert.rejects(reconcile(a, 'nope'));
});

test('#130 AC8: a reversed pass outside an award window leaves that award alone', async () => {
  const u = await user();
  const reviewer = await user();
  const previous = await row(u, 'assignment_pass', '2026-12-02T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const first = await run(u);
  assert.equal(find(first, 'wk').award, 'awarded');
  assert.equal(find(first, 'mo').award, 'awarded');
  const result = await takeBack(u, previous, reviewer);
  assert.equal(result.result, 'reconciled');
  assert.equal(
    result.challenges.find((c) => c.key === 'wk'),
    undefined,
  );
  // The month did count the pass and drops to 2 of 3.
  assert.equal(
    result.challenges.find((c) => c.key === 'mo')?.outcome,
    'reversed',
  );
  assert.deepEqual(
    (await challengeReversals(u)).map((r) => r.source_id.slice(0, 3)),
    ['mo:'],
  );
});

test('#130 AC9: a taken-back period can be earned again under #2, then #3', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  await takeBack(u, p1, reviewer);
  // One live pass left: not enough, and never a duplicate.
  const short = find(await run(u), 'wk');
  assert.equal(short.progress, 1);
  assert.equal(short.award, 'none');
  const p3 = await row(u, 'assignment_pass', '2026-12-08T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  assert.deepEqual(
    (await challengeAwards(u)).map((a) => [a.source_id, a.award_version, a.xp]),
    [
      [wkSource, 3, 40],
      [`${wkSource}#2`, 3, 40],
    ],
  );
  const again = await takeBack(u, p3, reviewer);
  assert.equal(entry(again.challenges, `${wkSource}#2`).outcome, 'reversed');
  assert.equal(find(await run(u), 'wk').award, 'none');
  await row(u, 'assignment_pass', '2026-12-09T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  assert.deepEqual(
    (await challengeAwards(u)).map((a) => a.source_id),
    [wkSource, `${wkSource}#2`, `${wkSource}#3`],
  );
  assert.equal((await challengeReversals(u)).length, 2);
  assert.equal(await balance(u), 20 * 2 + 40);
});

test('#130 AC10: after a re-award the period is live once in any zone', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(u);
  await takeBack(u, p1, reviewer);
  await row(u, 'assignment_pass', '2026-12-08T10:00:00Z');
  assert.equal(find(await run(u), 'wk').award, 'awarded');
  const rows = await ledger(u);
  assert.equal(find(await run(u), 'wk').award, 'duplicate');
  // Cairo's week 12-05 is the same local period.
  assert.equal(find(await run(u, 'Africa/Cairo'), 'wk').award, 'duplicate');
  assert.deepEqual(await ledger(u), rows);
});

test('#130 AC11: a reversed award no longer claims its window in another zone', async () => {
  const u = await user();
  const reviewer = await user();
  // Inside both Etc/GMT+12 week 12-05 [12-05T12Z, 12-12T12Z) and Kiritimati
  // week 12-12 [12-11T10Z, 12-18T10Z).
  await row(u, 'assignment_pass', '2026-12-11T11:00:00Z');
  await row(u, 'assignment_pass', '2026-12-11T12:00:00Z');
  const at = new Date('2026-12-11T11:30:00Z');
  assert.equal(
    find(await run(u, 'Etc/GMT+12', at, weekOnly), 'wk').award,
    'awarded',
  );
  assert.equal(
    find(await status(u, 'Pacific/Kiritimati', at), 'wk').progress,
    0,
  );
  const [award] = await challengeAwards(u);
  await reverseRow(u, award!.id, reviewer);
  assert.equal(
    find(await status(u, 'Pacific/Kiritimati', at), 'wk').progress,
    2,
  );
  assert.equal(
    find(await run(u, 'Pacific/Kiritimati', at, weekOnly), 'wk').award,
    'awarded',
  );
  assert.deepEqual(
    (await challengeAwards(u)).map((a) => periodOf(a.source_id)),
    ['wk:2026-12-05', 'wk:2026-12-12'],
  );
});

test('#130 AC12: the recount of a later award excludes earlier overlapping windows, not the reverse', async () => {
  const u = await user();
  const reviewer = await user();
  // A: Etc/GMT+12 week 12-05 [12-05T12Z, 12-12T12Z).
  // B: Kiritimati week 12-12 [12-11T10Z, 12-18T10Z), awarded after A.
  await row(u, 'assignment_pass', '2026-12-06T09:00:00Z'); // A only
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z'); // A only
  await row(u, 'assignment_pass', '2026-12-11T11:00:00Z'); // both windows
  const p3 = await row(u, 'assignment_pass', '2026-12-13T10:00:00Z'); // B only
  await row(u, 'assignment_pass', '2026-12-13T11:00:00Z'); // B only
  const atA = new Date('2026-12-11T11:30:00Z');
  const atB = new Date('2026-12-13T12:00:00Z');
  const a = find(await run(u, 'Etc/GMT+12', atA, weekOnly), 'wk');
  assert.equal(a.award, 'awarded');
  assert.equal(a.progress, 3);
  const b = find(await run(u, 'Pacific/Kiritimati', atB, weekOnly), 'wk');
  assert.equal(b.award, 'awarded');
  assert.equal(b.progress, 2); // the shared pass belongs to A
  const [awardA, awardB] = await challengeAwards(u);
  assert.ok(awardA!.source_id.startsWith('wk:2026-12-05:'));
  assert.ok(awardB!.source_id.startsWith('wk:2026-12-12:'));

  // A's recount keeps the shared pass although B's window overlaps it.
  const first = await takeBack(u, p1, reviewer, weekOnly);
  const keptA = entry(first.challenges, awardA!.source_id);
  assert.equal(keptA.progress, 2);
  assert.equal(keptA.outcome, 'kept');
  assert.equal(
    first.challenges.find((c) => c.sourceId === awardB!.source_id),
    undefined,
  );
  assert.deepEqual(await challengeReversals(u), []);

  // B's recount leaves out A's window, so B drops to 1 of 2.
  const second = await takeBack(u, p3, reviewer, weekOnly);
  const lostB = entry(second.challenges, awardB!.source_id);
  assert.equal(lostB.progress, 1);
  assert.equal(lostB.outcome, 'reversed');
  assert.equal(
    second.challenges.find((c) => c.sourceId === awardA!.source_id),
    undefined,
  );
  assert.deepEqual(
    (await challengeReversals(u)).map((r) => r.reverses_id),
    [awardB!.id],
  );
});

test('#130 AC13: reverseVerifiedEvent reverses the evidence and its challenge award in one call', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(u);
  const award = (await challengeAwards(u))[0]!;
  const result = await reverseEvent(u, p1, 'grading mistake', reviewer);
  assert.equal(result.reversal, 'reversed');
  assert.equal(entry(result.challenges, wkSource).outcome, 'reversed');
  const rows = await ledger(u);
  const evidence = rows.filter((r) => r.reverses_id === p1);
  assert.equal(evidence.length, 1);
  assert.equal(evidence[0]!.xp, -20);
  assert.equal(evidence[0]!.reason, 'grading mistake');
  assert.equal(evidence[0]!.reviewer_id, reviewer);
  const challenge = rows.filter((r) => r.reverses_id === award.id);
  assert.equal(challenge.length, 1);
  assert.equal(challenge[0]!.xp, -40);
  assert.equal(challenge[0]!.reason, reasonFor(p1));
  assert.equal(challenge[0]!.reviewer_id, reviewer);
  assert.equal(await balance(u), 20);
});

test('#130 AC13: reverseVerifiedEvent rejects bad input and non-evidence rows without writing', async () => {
  assert.equal(typeof store().reverseVerifiedEvent, 'function');
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  const p2 = await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(u);
  const award = (await challengeAwards(u))[0]!;
  await reverseRow(u, p2, reviewer);
  const reversal = (await ledger(u)).find((r) => r.reverses_id === p2)!;
  const rows = await ledger(u);
  const calls: Array<[string, string, string, string, string]> = [
    ['bad learner id', 'nope', p1, 'r', reviewer],
    ['bad ledger id', u, 'nope', 'r', reviewer],
    ['bad reviewer id', u, p1, 'r', 'nope'],
    ['empty reason', u, p1, '', reviewer],
    ['whitespace reason', u, p1, ' \t\n ', reviewer],
    ['NUL in reason', u, p1, 'grading\u0000mistake', reviewer],
    ['long reason', u, p1, 'x'.repeat(1001), reviewer],
    ['challenge award', u, award.id, 'r', reviewer],
    ['reversal row', u, reversal.id, 'r', reviewer],
  ];
  for (const [name, learner, id, reason, by] of calls) {
    await assert.rejects(
      reverseEvent(learner, id, reason, by),
      (error: unknown) => !(error instanceof TypeError),
      name,
    );
    assert.deepEqual(await ledger(u), rows, name);
  }
  // 1000 characters is still a valid reason.
  const ok = await reverseEvent(u, p1, 'y'.repeat(1000), reviewer);
  assert.equal(ok.reversal, 'reversed');
});

test("#130 AC13: reverseVerifiedEvent returns not_found for an unknown id or another learner's row, writing nothing", async () => {
  const a = await user();
  const b = await user();
  const reviewer = await user();
  await row(a, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(a, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(a);
  const bPass = await row(b, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(b, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(b);
  const aRows = await ledger(a);
  const bRows = await ledger(b);
  for (const id of [randomUUID(), bPass]) {
    const result = await reverseEvent(a, id, 'grading mistake', reviewer);
    assert.deepEqual(result, { reversal: 'not_found', challenges: [] }, id);
    assert.deepEqual(await ledger(a), aRows, id);
    assert.deepEqual(await ledger(b), bRows, id);
  }
});

test('#130 AC13: repair path: evidence reversed directly, then reverseVerifiedEvent still takes back the challenge award', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(u);
  const award = (await challengeAwards(u))[0]!;
  // Reversed through the xp module alone: no reconcile, the award stays live.
  await asApi(() => reverseXp(database.db, u, p1, 'grading mistake', reviewer));
  assert.equal((await challengeReversals(u)).length, 0);
  const result = await reverseEvent(u, p1, 'grading mistake', reviewer);
  assert.equal(result.reversal, 'already_reversed');
  assert.equal(entry(result.challenges, wkSource).outcome, 'reversed');
  const rows = await ledger(u);
  assert.equal(rows.filter((r) => r.reverses_id === p1).length, 1);
  const challenge = rows.filter((r) => r.reverses_id === award.id);
  assert.equal(challenge.length, 1);
  assert.equal(challenge[0]!.reason, reasonFor(p1));
  assert.equal(challenge[0]!.reviewer_id, reviewer);
  assert.equal(await balance(u), 20);
});

test('#130 AC14: both methods are read committed and lock on the lowercased learner id first', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  const p2 = await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  await run(u);
  await reverseRow(u, p1, reviewer);
  const locks = [`challenge_award:${u}:mo`, `challenge_award:${u}:wk`];
  const lockParams = (params: unknown[]) =>
    params.filter(
      (p) => typeof p === 'string' && p.startsWith('challenge_award:'),
    );

  const one = spyOn(database.db);
  const reconciled = await asApi(() =>
    createChallengeStore(one.spy, seeds).reconcileAfterReversal(
      u.toUpperCase(),
      p1,
    ),
  );
  assert.equal(reconciled.result, 'reconciled');
  assert.equal(entry(reconciled.challenges, wkSource).outcome, 'reversed');
  assert.deepEqual(one.configs, [{ isolationLevel: 'read committed' }]);
  assert.deepEqual(lockParams(one.params), locks);
  assert.deepEqual(one.params.slice(0, 2), locks);

  const two = spyOn(database.db);
  const reversed = await asApi(() =>
    createChallengeStore(two.spy, seeds).reverseVerifiedEvent(
      u.toUpperCase(),
      p2,
      'grading mistake',
      reviewer,
    ),
  );
  assert.equal(reversed.reversal, 'reversed');
  assert.deepEqual(two.configs, [{ isolationLevel: 'read committed' }]);
  assert.deepEqual(lockParams(two.params), locks);
  assert.deepEqual(two.params.slice(0, 2), locks);
  // The rows belong to the lowercased learner.
  assert.equal((await ledger(u)).filter((r) => r.reverses_id === p2).length, 1);
});

test('#130 AC15: awards without a readable window or a seed are skipped, never reversed', async () => {
  const u = await user();
  const reviewer = await user();
  const p1 = await row(u, 'assignment_pass', '2026-12-06T10:00:00Z');
  await row(u, 'assignment_pass', '2026-12-07T10:00:00Z');
  const odd = [
    ['wk:junk', 3],
    ['mo:2026-12-01', 1], // no window
    [wkSource, 9], // no seed for wk version 9
  ] as const;
  for (const [source, version] of odd)
    await row(
      u,
      'challenge_verified',
      '2026-12-08T00:00:00Z',
      40,
      source,
      version,
    );
  const before = await balance(u);
  const result = await takeBack(u, p1, reviewer);
  assert.equal(result.result, 'reconciled');
  for (const [source] of odd)
    assert.equal(entry(result.challenges, source).outcome, 'skipped', source);
  assert.deepEqual(await challengeReversals(u), []);
  assert.equal(await balance(u), before - 20);
});
