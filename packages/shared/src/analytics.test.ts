import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

const uuidShapedStage = [
  '6f1c2a4e',
  '8b0d',
  '4c3e',
  '9a1f',
  '2b3c4d5e6f70',
].join('-');

// #39 (39a) event catalog, config and contracts in
// packages/shared/src/analytics.ts, exported from the package index (spec
// "Event catalog, version 1", "Privacy safeguards", "API", AC5, AC11, AC12).
// Read through the namespace so a missing export fails each test on its own.
// Contract (beyond the spec):
// - analyticsEventSchema = { version: 1, events, allowedSources }.
//   An event is { name, table, column, dimension: 'none' | 'stage', usedBy }
//   where table is 'schema.table' and usedBy lists 'activation',
//   'retention' and/or 'stages'. allowedSources lists every 'schema.name'
//   (table or function) an analytics_private function body may reference.
// - analyticsForbiddenSources is a string list; an entry is a bare name
//   ('lesson_notes'), 'table.column' ('assignment_submissions.github_url')
//   or 'schema.table' ('auth.users').
// - analyticsConfig = { version, minCell, inactiveDays, defaultWeeks,
//   maxWeeks, retentionOffsets, activationHours }.
// - analyticsQuerySchema parses the Fastify query object (strings) into
//   { weeks } with weeks defaulting to 12.
// - analyticsResponseSchema is strict at every level. A count cell is
//   { value, suppressed }: value is 0, 5 or more, or null with suppressed
//   true. A pending cell is null. A rate is a number from 0 to 1, or null.
//   Response:
//     { eventSchemaVersion, generatedAt, minCell, inactiveDays,
//       activation: { total: Funnel, cohorts: (Funnel & { weekStart })[] },
//       retention: { cohorts: { weekStart, size,
//         weeks: { offset, retained, rate }[] }[] },
//       version: { label } | null,
//       stages: { key, titleAr, titleEn, reached, finished, inProgress,
//         dropped, dropoutRate }[],
//       excludedOtherVersion }
//   Funnel = { signedUp, onboardingCompleted, anyLearningAction,
//     activated (null while pending), activationRate }.
//   weekStart is a UTC Monday as 'YYYY-MM-DD'.
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
};
type Event = {
  name: string;
  table: string;
  column: string;
  dimension: string;
  usedBy: string[];
};
type Catalog = { version: number; events: Event[]; allowedSources: string[] };
const api = shared as unknown as Record<string, unknown>;
const value = <T>(name: string) => {
  assert.ok(name in api, `${name} is exported`);
  return api[name] as T;
};
const schema = (name: string) => {
  const found = api[name] as Schema | undefined;
  assert.ok(found && typeof found.safeParse === 'function', `${name} schema`);
  return found;
};
const ok = (name: string, input: unknown) => {
  const result = schema(name).safeParse(input);
  assert.equal(
    result.success,
    true,
    `${name} accepts ${JSON.stringify(input)}`,
  );
  return result.data;
};
const bad = (name: string, input: unknown, why = JSON.stringify(input)) =>
  assert.equal(schema(name).safeParse(input).success, false, `${name}: ${why}`);
const clone = <T>(input: T): T => JSON.parse(JSON.stringify(input)) as T;

// The spec's catalog table, in order.
const specEvents: Event[] = [
  {
    name: 'account_created',
    table: 'public.profiles',
    column: 'created_at',
    dimension: 'none',
    usedBy: ['activation', 'retention'],
  },
  {
    name: 'onboarding_completed',
    table: 'public.user_preferences',
    column: 'onboarding_completed_at',
    dimension: 'none',
    usedBy: ['activation'],
  },
  {
    name: 'lesson_completed',
    table: 'public.lesson_progress',
    column: 'completed_at',
    dimension: 'stage',
    usedBy: ['activation', 'retention', 'stages'],
  },
  {
    name: 'assignment_submitted',
    table: 'public.assignment_submissions',
    column: 'created_at',
    dimension: 'stage',
    usedBy: ['activation', 'retention', 'stages'],
  },
  {
    name: 'placement_started',
    table: 'public.placement_attempts',
    column: 'created_at',
    dimension: 'none',
    usedBy: ['retention'],
  },
  {
    name: 'placement_submitted',
    table: 'public.placement_attempts',
    column: 'submitted_at',
    dimension: 'none',
    usedBy: ['retention'],
  },
  {
    name: 'study_session_started',
    table: 'public.study_sessions',
    column: 'started_at',
    dimension: 'none',
    usedBy: ['retention'],
  },
  {
    name: 'stage_finished_outcome',
    table: 'public.stage_progress',
    column: 'outcome',
    dimension: 'stage',
    usedBy: ['stages'],
  },
];
// Every forbidden source the spec lists, by the identifier a test can find.
const specForbidden = [
  'lesson_notes',
  'lesson_note_revisions',
  'attempt_answers',
  'github_url',
  'theory_score',
  'practical_score',
  'printed_name',
  'payload',
  'public_aliases',
  'reports',
  'details',
  'audit_events',
  'reason',
  'auth.users',
  'segments',
  'time_zone',
];
const listed = (entries: string[], id: string) =>
  entries.some((entry) => entry === id || entry.endsWith(`.${id}`));

const cell = (n: number) => ({ value: n, suppressed: false });
const hidden = { value: null, suppressed: true };
const funnel = {
  signedUp: cell(25),
  onboardingCompleted: cell(20),
  anyLearningAction: cell(15),
  activated: cell(10),
  activationRate: 0.4,
};
const sample = {
  eventSchemaVersion: 1,
  generatedAt: '2026-06-10T12:00:00.000Z',
  minCell: 5,
  inactiveDays: 14,
  activation: {
    total: funnel,
    cohorts: [
      { weekStart: '2026-05-04', ...funnel },
      {
        weekStart: '2026-06-01',
        signedUp: cell(10),
        onboardingCompleted: cell(5),
        anyLearningAction: cell(5),
        activated: null,
        activationRate: null,
      },
      {
        weekStart: '2026-04-06',
        signedUp: hidden,
        onboardingCompleted: hidden,
        anyLearningAction: hidden,
        activated: hidden,
        activationRate: null,
      },
    ],
  },
  retention: {
    cohorts: [
      {
        weekStart: '2026-03-30',
        size: cell(40),
        weeks: [
          { offset: 1, retained: cell(5), rate: 0.125 },
          { offset: 2, retained: cell(5), rate: 0.125 },
          { offset: 4, retained: cell(25), rate: 0.625 },
          { offset: 8, retained: cell(0), rate: null },
        ],
      },
      {
        weekStart: '2026-06-01',
        size: cell(5),
        weeks: [1, 2, 4, 8].map((offset) => ({
          offset,
          retained: null,
          rate: null,
        })),
      },
    ],
  },
  version: { label: 'v2' },
  stages: [
    {
      key: 'html',
      titleAr: null,
      titleEn: 'HTML',
      reached: cell(30),
      finished: cell(10),
      inProgress: cell(15),
      dropped: cell(5),
      dropoutRate: 0.1667,
    },
    {
      key: 'javascript',
      titleAr: 'جافاسكريبت',
      titleEn: 'JavaScript',
      reached: hidden,
      finished: hidden,
      inProgress: hidden,
      dropped: hidden,
      dropoutRate: null,
    },
  ],
  excludedOtherVersion: cell(5),
};
const R = 'analyticsResponseSchema';
const Q = 'analyticsQuerySchema';

// --- Catalog (AC5) ------------------------------------------------------------------

test('AC5: analyticsEventSchema is version 1 with the spec events, sources and dimensions, in order', () => {
  const catalog = value<Catalog>('analyticsEventSchema');
  assert.equal(catalog.version, 1);
  assert.deepEqual(
    catalog.events.map((e) => e.name),
    specEvents.map((e) => e.name),
  );
  for (const expected of specEvents) {
    const event = catalog.events.find((e) => e.name === expected.name);
    assert.ok(event, expected.name);
    assert.equal(event.table, expected.table, `${expected.name} table`);
    assert.equal(event.column, expected.column, `${expected.name} column`);
    assert.equal(event.dimension, expected.dimension, `${expected.name} dim`);
    assert.deepEqual(
      [...event.usedBy].sort(),
      [...expected.usedBy].sort(),
      `${expected.name} usedBy`,
    );
  }
});

test('AC5: the source allow-list holds every event table, the staff tables and the admin check, and nothing forbidden', () => {
  const catalog = value<Catalog>('analyticsEventSchema');
  const forbidden = value<string[]>('analyticsForbiddenSources');
  const allowed = catalog.allowedSources;
  assert.ok(Array.isArray(allowed) && allowed.length > 0, 'allowedSources');
  for (const source of allowed)
    assert.match(source, /^[a-z_]+\.[a-z_]+$/, `${source} is schema.name`);
  for (const event of catalog.events)
    assert.ok(allowed.includes(event.table), `${event.table} allowed`);
  for (const staff of [
    'admin_private.role_grants',
    'content_admin.grants',
    'manual_review_private.reviewers',
    'admin_private.check_admin',
  ])
    assert.ok(allowed.includes(staff), `${staff} allowed`);
  // A two-part entry whose first part is a schema names a table; one whose
  // first part is a table names a column, which is never a source.
  const isSchema = (name: string) =>
    ['public', 'auth', 'content_admin', 'progress_read'].includes(name) ||
    name.endsWith('_private');
  for (const source of allowed) {
    const name = source.split('.')[1];
    for (const entry of forbidden) {
      const parts = entry.split('.');
      assert.notEqual(source, entry, `${source} is forbidden`);
      if (parts.length === 1 || isSchema(parts[0]))
        assert.notEqual(name, parts.at(-1), `${source} matches ${entry}`);
    }
  }
  assert.ok(!allowed.includes('auth.users'), 'auth.users not allowed');
});

test('AC5: analyticsForbiddenSources lists every forbidden source of the spec', () => {
  const forbidden = value<string[]>('analyticsForbiddenSources');
  assert.ok(Array.isArray(forbidden));
  for (const entry of forbidden)
    assert.match(entry, /^[a-z_]+(\.[a-z_]+)?$/, `${entry} shape`);
  for (const id of specForbidden)
    assert.ok(listed(forbidden, id), `${id} is forbidden`);
  // No event may be derived from a forbidden column.
  const catalog = value<Catalog>('analyticsEventSchema');
  for (const event of catalog.events) {
    const table = event.table.split('.')[1];
    for (const entry of forbidden) {
      assert.notEqual(entry, table, `${event.name} reads a forbidden table`);
      assert.notEqual(
        entry,
        `${table}.${event.column}`,
        `${event.name} reads a forbidden column`,
      );
    }
  }
});

test('analyticsConfig holds the 39a defaults (recommended answers to Q2-Q5)', () => {
  assert.deepEqual(value('analyticsConfig'), {
    version: 1,
    minCell: 5,
    inactiveDays: 14,
    defaultWeeks: 12,
    maxWeeks: 26,
    retentionOffsets: [1, 2, 4, 8],
    activationHours: 168,
  });
});

// --- Query (AC12) -----------------------------------------------------------------

test('AC12: the query takes only weeks, an integer from 1 to 26, defaulting to 12', () => {
  assert.deepEqual(ok(Q, {}), { weeks: 12 });
  assert.deepEqual(ok(Q, { weeks: '1' }), { weeks: 1 });
  assert.deepEqual(ok(Q, { weeks: '26' }), { weeks: 26 });
  for (const [input, why] of [
    [{ weeks: '0' }, 'zero'],
    [{ weeks: '27' }, 'over 26'],
    [{ weeks: '1.5' }, 'fraction'],
    [{ weeks: 'abc' }, 'not a number'],
    [{ weeks: '' }, 'empty'],
    [{ weeks: '-3' }, 'negative'],
    [{ weeks: '1e1' }, 'exponent'],
    [{ weeks: ['3', '4'] }, 'repeated key'],
    [{ weeks: '3', asOf: '2026-01-01T00:00:00Z' }, 'client time'],
    [{ asOf: '2026-01-01T00:00:00Z' }, 'client time alone'],
    [{ weeks: '3', userId: '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70' }, 'user'],
    [{ minCell: '1' }, 'min cell'],
  ] as const)
    bad(Q, input, why);
});

// --- Response (AC9, AC11) ---------------------------------------------------------

test('AC11: the response schema accepts the documented shape', () => {
  assert.deepEqual(ok(R, sample), sample);
  ok(R, { ...clone(sample), version: null, stages: [] });
  ok(R, {
    ...clone(sample),
    activation: { total: funnel, cohorts: [] },
    retention: { cohorts: [] },
  });
});

test('AC11: the response schema is strict at every level', () => {
  const extra: [string, (s: typeof sample) => void][] = [
    ['top level', (s) => Object.assign(s, { userId: 'x' })],
    ['activation', (s) => Object.assign(s.activation, { learners: [] })],
    ['activation total', (s) => Object.assign(s.activation.total, { ids: 1 })],
    [
      'activation cohort',
      (s) => Object.assign(s.activation.cohorts[0], { timeZone: 'UTC' }),
    ],
    ['cell', (s) => Object.assign(s.activation.total.signedUp, { raw: 3 })],
    ['retention', (s) => Object.assign(s.retention, { asOf: 'x' })],
    [
      'retention cohort',
      (s) => Object.assign(s.retention.cohorts[0], { userIds: [] }),
    ],
    [
      'retention week',
      (s) => Object.assign(s.retention.cohorts[0].weeks[0], { at: 'x' }),
    ],
    ['version', (s) => Object.assign(s.version, { id: 'x' })],
    ['stage', (s) => Object.assign(s.stages[0], { stageVersionId: 'x' })],
    ['excluded', (s) => Object.assign(s.excludedOtherVersion, { ids: [] })],
  ];
  for (const [why, mutate] of extra) {
    const input = clone(sample);
    mutate(input);
    bad(R, input, `extra key in ${why}`);
  }
  for (const key of Object.keys(sample)) {
    const input = clone(sample) as Record<string, unknown>;
    delete input[key];
    bad(R, input, `missing ${key}`);
  }
});

test('AC9: a count cell is 0, 5 or more, or suppressed null; a rate is from 0 to 1 or null', () => {
  const withCell = (c: unknown) => {
    const input = clone(sample) as unknown as {
      activation: { total: Record<string, unknown> };
    };
    input.activation.total.signedUp = c;
    return input;
  };
  for (const c of [cell(0), cell(5), cell(1234), hidden]) ok(R, withCell(c));
  for (const [c, why] of [
    [cell(1), 'one'],
    [cell(4), 'four'],
    [{ value: 5, suppressed: true }, 'suppressed with a value'],
    [{ value: null, suppressed: false }, 'null not suppressed'],
    [cell(-1), 'negative'],
    [cell(5.5), 'fraction'],
    [{ value: 5 }, 'no suppressed flag'],
    [5, 'bare number'],
    [null, 'pending signedUp'],
  ] as const)
    bad(R, withCell(c), `cell ${why}`);
  for (const rate of [0, 1, 0.5, null]) {
    const input = clone(sample);
    input.activation.total.activationRate = rate as number;
    ok(R, input);
  }
  for (const rate of [-0.1, 1.5, '0.5']) {
    const input = clone(sample) as unknown as {
      stages: Record<string, unknown>[];
    };
    input.stages[0].dropoutRate = rate;
    bad(R, input, `rate ${rate}`);
  }
});

test('AC11: no timestamp finer than a cohort week date, and no ids or free text', () => {
  const variants: [string, (s: typeof sample) => void][] = [
    [
      'datetime week start',
      (s) => {
        s.activation.cohorts[0].weekStart = '2026-05-04T00:00:00.000Z';
      },
    ],
    [
      'uuid week start',
      (s) => {
        s.retention.cohorts[0].weekStart =
          '6f1c2a4e-8b0d-4c3e-9a1f-2b3c4d5e6f70';
      },
    ],
    [
      'bad generatedAt',
      (s) => {
        s.generatedAt = 'yesterday';
      },
    ],
    [
      'event schema version 2',
      (s) => {
        s.eventSchemaVersion = 2;
      },
    ],
    [
      'min cell 4',
      (s) => {
        s.minCell = 4;
      },
    ],
    [
      'stage key as a uuid',
      (s) => {
        s.stages[0].key = uuidShapedStage;
      },
    ],
    [
      'stage key out of shape',
      (s) => {
        s.stages[0].key = 'HTML Basics';
      },
    ],
    [
      'retention offset 3',
      (s) => {
        s.retention.cohorts[0].weeks[0].offset = 3;
      },
    ],
  ];
  for (const [why, mutate] of variants) {
    const input = clone(sample);
    mutate(input);
    bad(R, input, why);
  }
});
