import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createStudySessionStore } from './index.js';
import { createTestDatabase } from './testing.js';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let clock = new Date('2026-03-10T10:00:00Z').getTime();
const at = (iso: string) => {
  clock = new Date(iso).getTime();
};
const advance = (seconds: number) => {
  clock += seconds * 1000;
};
let store: ReturnType<typeof createStudySessionStore>;

before(async () => {
  database = await createTestDatabase();
  store = createStudySessionStore(database.db, { now: () => new Date(clock) });
});
after(async () => {
  await database.close();
});
async function newUser() {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function seed(
  userId: string,
  start: string,
  end: string,
  state = 'ended',
) {
  const seconds = (Date.parse(end) - Date.parse(start)) / 1000;
  await database.client.query(
    `insert into public.study_sessions
     (user_id, idempotency_key, state, started_at, ended_at, accumulated_seconds)
     values ($1, $2, $3, $4, $5, $6)`,
    [userId, randomUUID(), state, start, end, seconds],
  );
}

test('AC1: start creates a running session with server started_at; replay returns the same one', async () => {
  const user = await newUser();
  at('2026-03-10T10:00:00Z');
  const key = randomUUID();
  const first = await store.start(user, key);
  assert.equal(first.outcome, 'created');
  assert.equal(first.session.state, 'running');
  assert.equal(
    first.session.startedAt.toISOString(),
    '2026-03-10T10:00:00.000Z',
  );
  advance(30);
  const replay = await store.start(user, key);
  assert.equal(replay.outcome, 'replayed');
  assert.equal(replay.session.id, first.session.id);
  const { rows } = await database.client.query(
    'select 1 from public.study_sessions where user_id = $1',
    [user],
  );
  assert.equal(rows.length, 1);
});

test('AC1: a second start with another key while running is a conflict', async () => {
  const user = await newUser();
  await store.start(user, randomUUID());
  const second = await store.start(user, randomUUID());
  assert.equal(second.outcome, 'conflict');
  const { rows } = await database.client.query(
    'select 1 from public.study_sessions where user_id = $1',
    [user],
  );
  assert.equal(rows.length, 1);
});

test('AC1: a new session can start after the previous one ended', async () => {
  const user = await newUser();
  const first = await store.start(user, randomUUID());
  await store.transition(user, first.session.id, 'end');
  const next = await store.start(user, randomUUID());
  assert.equal(next.outcome, 'created');
});

test('AC2: pause, resume and end accumulate seconds from the server clock only', async () => {
  const user = await newUser();
  at('2026-03-10T10:00:00Z');
  const { session } = await store.start(user, randomUUID());
  advance(300);
  const paused = await store.transition(user, session.id, 'pause');
  assert.equal(paused.outcome, 'ok');
  assert.equal(paused.session.state, 'paused');
  assert.equal(paused.session.accumulatedSeconds, 300);
  advance(1000); // paused time does not count
  const resumed = await store.transition(user, session.id, 'resume');
  assert.equal(resumed.session.state, 'running');
  advance(120);
  const ended = await store.transition(user, session.id, 'end');
  assert.equal(ended.session.state, 'ended');
  assert.equal(ended.session.accumulatedSeconds, 420);
  assert.ok(ended.session.endedAt instanceof Date);
});

test('AC2: a non-owner transition is not_found and changes nothing', async () => {
  const owner = await newUser();
  const other = await newUser();
  const { session } = await store.start(owner, randomUUID());
  advance(60);
  const result = await store.transition(other, session.id, 'end');
  assert.equal(result.outcome, 'not_found');
  const { rows } = await database.client.query<{ state: string }>(
    'select state from public.study_sessions where id = $1',
    [session.id],
  );
  assert.equal(rows[0]?.state, 'running');
});

test('AC4: a session left running past 4h is capped at 4h', async () => {
  const user = await newUser();
  at('2026-03-10T08:00:00Z');
  const { session } = await store.start(user, randomUUID());
  advance(10 * 3600);
  const ended = await store.transition(user, session.id, 'end');
  assert.equal(ended.session.accumulatedSeconds, 4 * 3600);
});

test('AC4: auto_pause after hide stops time at hidden + 60s', async () => {
  const user = await newUser();
  at('2026-03-10T08:00:00Z');
  const { session } = await store.start(user, randomUUID());
  advance(300);
  await store.transition(user, session.id, 'hide');
  advance(500);
  const paused = await store.transition(user, session.id, 'auto_pause');
  assert.equal(paused.session.state, 'paused');
  assert.equal(paused.session.accumulatedSeconds, 360);
});

test('AC3: overlapping sessions are counted once in daily minutes', async () => {
  const user = await newUser();
  await seed(user, '2026-03-11T10:00:00Z', '2026-03-11T10:30:00Z');
  await seed(user, '2026-03-11T10:20:00Z', '2026-03-11T10:50:00Z');
  at('2026-03-11T12:00:00Z');
  const today = await store.today(user, { timeZone: 'UTC' });
  assert.equal(today.minutes, 50);
});

test('AC6: the day boundary uses the learner time zone and midnight sessions split', async () => {
  const user = await newUser();
  // Cairo is UTC+2 in January: 21:30Z-22:30Z crosses local midnight 22:00Z.
  await seed(user, '2026-01-15T21:30:00Z', '2026-01-15T22:30:00Z');
  at('2026-01-15T23:00:00Z'); // 01:00 on Jan 16 in Cairo
  const cairo = await store.today(user, { timeZone: 'Africa/Cairo' });
  assert.equal(cairo.date, '2026-01-16');
  assert.equal(cairo.minutes, 30);
  at('2026-01-15T23:00:00Z');
  const utc = await store.today(user, { timeZone: 'UTC' });
  assert.equal(utc.date, '2026-01-15');
  assert.equal(utc.minutes, 60);
});

test('AC6: today reports tasks as a number and never counts passive time', async () => {
  const user = await newUser();
  at('2026-03-12T12:00:00Z');
  const today = await store.today(user, { timeZone: 'UTC' });
  assert.equal(today.minutes, 0);
  assert.equal(typeof today.tasks, 'number');
});

test('AC8: time never grants XP', async () => {
  const { rows } = await database.client.query(
    `select column_name from information_schema.columns
     where table_name = 'study_sessions' and column_name ilike '%xp%'`,
  );
  assert.equal(rows.length, 0);
});
