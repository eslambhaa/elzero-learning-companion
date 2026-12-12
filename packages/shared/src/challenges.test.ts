import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  challengeAwardSource,
  challengeEventKinds,
  challengePeriod,
  challengeSeedSchema,
  challengeSeeds,
  challengeVersionFor,
  checkChallengeSeeds,
  parseChallengeAwardSource,
} from './index.js';

// B028 AC1-AC3 (pure parts). Expected contract, for the implementer:
//   challengeSeeds: { key, kind: 'weekly'|'monthly', version, xp, target, effectiveFrom: 'YYYY-MM-DD' }[]
//   challengePeriod(kind, timeZone, now: Date) -> { start: 'YYYY-MM-DD' (local date), startMs, endMs }
//   challengeVersionFor(key, periodStart: 'YYYY-MM-DD', seeds = challengeSeeds) -> seed | null
//   challengeEventKinds: the ledger kinds that count as verified events
const at = (iso: string) => new Date(iso);
const week = (tz: string, iso: string) =>
  challengePeriod('weekly', tz, at(iso));
const month = (tz: string, iso: string) =>
  challengePeriod('monthly', tz, at(iso));

test('AC1: shipped seeds validate, keys are unique, both kinds exist', () => {
  for (const seed of challengeSeeds)
    assert.doesNotThrow(() => challengeSeedSchema.parse(seed));
  const keys = challengeSeeds.map((s) => `${s.key}@${s.version}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(challengeSeeds.some((s) => s.kind === 'weekly'));
  assert.ok(challengeSeeds.some((s) => s.kind === 'monthly'));
});

test('AC1: the seed schema rejects bad kind, version, xp, target and date', () => {
  const ok = {
    key: 'w',
    kind: 'weekly',
    version: 1,
    xp: 10,
    target: 3,
    effectiveFrom: '2026-01-01',
  };
  assert.doesNotThrow(() => challengeSeedSchema.parse(ok));
  for (const bad of [
    { kind: 'daily' },
    { version: 0 },
    { xp: -1 },
    { xp: 1.5 },
    { target: 0 },
    { effectiveFrom: '01/01/2026' },
    { key: '' },
  ])
    assert.throws(
      () => challengeSeedSchema.parse({ ...ok, ...bad }),
      Error,
      JSON.stringify(bad),
    );
});

test('AC1: the version in effect at the period start is used', () => {
  const seeds = [
    {
      key: 'k',
      kind: 'weekly',
      version: 1,
      xp: 10,
      target: 2,
      effectiveFrom: '2026-01-01',
    },
    {
      key: 'k',
      kind: 'weekly',
      version: 2,
      xp: 20,
      target: 3,
      effectiveFrom: '2026-12-01',
    },
  ] as const;
  // A week that started before the new version stays on v1 even if "now" is later.
  assert.equal(challengeVersionFor('k', '2026-11-28', seeds)?.version, 1);
  assert.equal(challengeVersionFor('k', '2026-12-01', seeds)?.version, 2);
  assert.equal(challengeVersionFor('k', '2026-12-05', seeds)?.version, 2);
  assert.equal(challengeVersionFor('k', '2025-12-31', seeds), null);
  assert.equal(challengeVersionFor('missing', '2026-12-05', seeds), null);
});

test('AC2: weekly period starts Saturday 00:00 in UTC', () => {
  const sat = week('UTC', '2026-12-05T00:00:00Z'); // 2026-12-05 is a Saturday
  assert.equal(sat.start, '2026-12-05');
  assert.equal(sat.startMs, Date.parse('2026-12-05T00:00:00Z'));
  assert.equal(sat.endMs, Date.parse('2026-12-12T00:00:00Z'));
  // Friday 23:59:59.999 is still the previous week.
  assert.equal(week('UTC', '2026-12-04T23:59:59.999Z').start, '2026-11-28');
  // Sunday to Friday stay in the same week.
  assert.equal(week('UTC', '2026-12-08T10:00:00Z').start, '2026-12-05');
  assert.equal(week('UTC', '2026-12-11T23:59:59Z').start, '2026-12-05');
  assert.equal(week('UTC', '2026-12-12T00:00:00Z').start, '2026-12-12');
});

test('AC2: the same instant lands in different weeks across timezones', () => {
  // Cairo is UTC+2 in December: Saturday 00:00 there is Friday 22:00Z.
  const cairoStart = week('Africa/Cairo', '2026-12-04T22:00:00Z');
  assert.equal(cairoStart.start, '2026-12-05');
  assert.equal(cairoStart.startMs, Date.parse('2026-12-04T22:00:00Z'));
  assert.equal(
    week('Africa/Cairo', '2026-12-04T21:59:59Z').start,
    '2026-11-28',
  );
  assert.equal(week('UTC', '2026-12-04T22:00:00Z').start, '2026-11-28');
  // Kiritimati UTC+14 is already Saturday while UTC is Friday 10:00.
  assert.equal(
    week('Pacific/Kiritimati', '2026-12-04T10:00:00Z').start,
    '2026-12-05',
  );
  assert.equal(
    week('Pacific/Kiritimati', '2026-12-04T09:59:59Z').start,
    '2026-11-28',
  );
  // Etc/GMT+12 is UTC-12: Saturday starts at 12:00Z.
  assert.equal(week('Etc/GMT+12', '2026-12-05T11:59:59Z').start, '2026-11-28');
  assert.equal(week('Etc/GMT+12', '2026-12-05T12:00:00Z').start, '2026-12-05');
});

test('AC2: a week crossing a DST change is 7 local days, not 168 hours', () => {
  // New York leaves DST on Sunday 2026-11-01; the week of Sat 2026-10-31 is 169h.
  const w = week('America/New_York', '2026-11-03T12:00:00Z');
  assert.equal(w.start, '2026-10-31');
  assert.equal(w.startMs, Date.parse('2026-10-31T04:00:00Z'));
  assert.equal(w.endMs, Date.parse('2026-11-07T05:00:00Z'));
});

test('AC2: monthly period is the calendar month in the learner timezone', () => {
  const dec = month('UTC', '2026-12-15T12:00:00Z');
  assert.equal(dec.start, '2026-12-01');
  assert.equal(dec.startMs, Date.parse('2026-12-01T00:00:00Z'));
  assert.equal(dec.endMs, Date.parse('2027-01-01T00:00:00Z'));
  // Last and first instants of a month.
  assert.equal(month('UTC', '2026-12-31T23:59:59.999Z').start, '2026-12-01');
  assert.equal(month('UTC', '2027-01-01T00:00:00Z').start, '2027-01-01');
  // Cairo: 22:00Z on Dec 31 is already January 1 locally.
  const jan = month('Africa/Cairo', '2026-12-31T22:00:00Z');
  assert.equal(jan.start, '2027-01-01');
  assert.equal(jan.startMs, Date.parse('2026-12-31T22:00:00Z'));
  assert.equal(
    month('Africa/Cairo', '2026-12-31T21:59:59Z').start,
    '2026-12-01',
  );
  // UTC-12 is still in the previous month at 2027-01-01T00:00Z.
  assert.equal(month('Etc/GMT+12', '2027-01-01T00:00:00Z').start, '2026-12-01');
});

test('AC2: month lengths and leap February', () => {
  assert.equal(
    month('UTC', '2028-02-29T23:00:00Z').endMs,
    Date.parse('2028-03-01T00:00:00Z'),
  );
  assert.equal(
    month('UTC', '2027-02-28T23:00:00Z').endMs,
    Date.parse('2027-03-01T00:00:00Z'),
  );
  assert.equal(month('UTC', '2026-04-30T23:00:00Z').start, '2026-04-01');
});

test('AC2: a missing or invalid timezone falls back to UTC like streak', () => {
  assert.equal(week('Not/AZone', '2026-12-04T22:00:00Z').start, '2026-11-28');
  assert.equal(
    challengePeriod(
      'weekly',
      null as unknown as string,
      at('2026-12-05T00:00:00Z'),
    ).start,
    '2026-12-05',
  );
});

test('AC3: only human-verified pass kinds count as challenge events', () => {
  assert.deepEqual([...challengeEventKinds].sort(), [
    'assignment_pass',
    'placement_pass',
    'project_accepted',
  ]);
});

test('AC1: seed lists with ambiguous versions are rejected', () => {
  const v1 = {
    key: 'k',
    kind: 'weekly',
    version: 1,
    xp: 10,
    target: 2,
    effectiveFrom: '2026-01-01',
  } as const;
  assert.doesNotThrow(() => checkChallengeSeeds(challengeSeeds));
  assert.doesNotThrow(() =>
    checkChallengeSeeds([
      v1,
      { ...v1, version: 2, effectiveFrom: '2026-06-01' },
    ]),
  );
  for (const [name, next] of [
    [
      'kind change',
      { kind: 'monthly', version: 3, effectiveFrom: '2026-06-01' },
    ],
    ['same date', { version: 3, effectiveFrom: '2026-01-01' }],
    ['same version', { version: 2, effectiveFrom: '2026-06-01' }],
    ['version going down', { version: 1, effectiveFrom: '2026-06-01' }],
  ] as const)
    assert.throws(
      () =>
        checkChallengeSeeds([
          { ...v1, version: 2 },
          { ...v1, ...next },
        ]),
      Error,
      name,
    );
});

test('AC5: an award source holds the key, the local period start and the UTC window', () => {
  const period = challengePeriod(
    'weekly',
    'Africa/Cairo',
    at('2026-12-09T12:00:00Z'),
  );
  const source = challengeAwardSource('wk', period);
  assert.equal(
    source,
    'wk:2026-12-05:2026-12-04T22:00:00.000Z/2026-12-11T22:00:00.000Z',
  );
  assert.ok(source.length <= 200);
  assert.deepEqual(parseChallengeAwardSource('wk', source), {
    periodStart: '2026-12-05',
    window: { startMs: period.startMs, endMs: period.endMs },
    attempt: 1,
  });
  assert.deepEqual(parseChallengeAwardSource('wk', 'wk:2026-12-05'), {
    periodStart: '2026-12-05',
    window: null,
    attempt: 1,
  });
  assert.equal(parseChallengeAwardSource('w', source), null);
  assert.equal(parseChallengeAwardSource('wk', 'wk:junk'), null);
  // Keys hold no ':' so one key's prefix never matches another's ids.
  assert.equal(parseChallengeAwardSource('wk', 'wk_x:2026-12-05'), null);
});

// #130 AC1-AC2. Expected contract, for the implementer:
//   challengeAwardSource(key, period, attempt = 1): attempt >= 2 appends `#<attempt>`; a non-integer or < 1 attempt throws
//   parseChallengeAwardSource(key, sourceId) -> { periodStart, window, attempt } (attempt 1 without a suffix) | null
const utcWeek = challengePeriod('weekly', 'UTC', at('2026-12-09T12:00:00Z'));
const base = 'wk:2026-12-05:2026-12-05T00:00:00.000Z/2026-12-12T00:00:00.000Z';

test('#130 AC1: a re-award source adds an attempt suffix from attempt 2', () => {
  assert.equal(challengeAwardSource('wk', utcWeek), base);
  assert.equal(challengeAwardSource('wk', utcWeek, 1), base);
  assert.equal(challengeAwardSource('wk', utcWeek, 2), `${base}#2`);
  assert.equal(challengeAwardSource('wk', utcWeek, 3), `${base}#3`);
  assert.equal(challengeAwardSource('wk', utcWeek, 12), `${base}#12`);
  for (const attempt of [0, 1.5, -1, Number.NaN])
    assert.throws(
      () => challengeAwardSource('wk', utcWeek, attempt),
      Error,
      String(attempt),
    );
});

test('#130 AC2: the parser reads an attempt suffix after a window only', () => {
  const window = { startMs: utcWeek.startMs, endMs: utcWeek.endMs };
  assert.deepEqual(parseChallengeAwardSource('wk', base), {
    periodStart: '2026-12-05',
    window,
    attempt: 1,
  });
  assert.deepEqual(parseChallengeAwardSource('wk', `${base}#2`), {
    periodStart: '2026-12-05',
    window,
    attempt: 2,
  });
  assert.deepEqual(parseChallengeAwardSource('wk', `${base}#10`), {
    periodStart: '2026-12-05',
    window,
    attempt: 10,
  });
  // The suffix round-trips through challengeAwardSource.
  assert.equal(
    parseChallengeAwardSource('wk', challengeAwardSource('wk', utcWeek, 7))
      ?.attempt,
    7,
  );
  for (const bad of [
    `${base}#1`,
    `${base}#01`,
    `${base}#0`,
    `${base}#x`,
    `${base}#`,
    `${base}#-2`,
    `${base}#2.5`,
    `${base}#2#3`,
    `${base}#2x`,
    `${base} #2`,
    `${base}x`,
    'wk:2026-12-05#2',
    'wk:2026-12-05:#2',
  ])
    assert.equal(parseChallengeAwardSource('wk', bad), null, bad);
});
