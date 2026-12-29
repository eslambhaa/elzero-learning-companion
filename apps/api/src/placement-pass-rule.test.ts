import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  contentVersions,
  createPlacementAttemptStore,
  createPreferenceStore,
  createProfileStore,
  createRoadmapStore,
  stageVersions,
  tracks,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from './app.js';

const issuer = 'https://example.supabase.co/auth/v1';
const hour = 60;

async function signer() {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256' };
  const sign = (sub: string) =>
    new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'test' })
      .setIssuer(issuer)
      .setAudience('authenticated')
      .setSubject(sub)
      .setExpirationTime('5m')
      .sign(privateKey);
  return { auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) }, sign };
}

async function setup(t: { after: (fn: () => unknown) => void }) {
  const fixture = await createTestDatabase();
  t.after(() => fixture.close());
  const { db, client, userA, userB } = fixture;
  // A revision starts as a draft and needs a question before review (0006).
  await client.exec(`
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ('html-placement', 1,
       '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}');
    insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer)
     values ('pr-q1', 1, 'theory', '{s}', 'Which tag is the main heading?', 'h1');
    insert into placement_private.assessment_questions
      (assessment_key, assessment_revision, position, question_key, question_revision)
     values ('html-placement', 1, 1, 'pr-q1', 1);
    update placement_private.assessment_revisions set review_state = 'reviewed';
  `);
  const [track] = await db
    .insert(tracks)
    .values({ key: 'front-end' })
    .returning();
  const [version] = await db
    .insert(contentVersions)
    .values({ trackId: track.id, label: 'test-roadmap' })
    .returning();
  await db.insert(stageVersions).values({
    contentVersionId: version.id,
    stageKey: 'html',
    position: 1,
    titleEn: 'HTML',
  });
  await client.query(
    "update public.content_versions set status = 'published' where id = $1",
    [version.id],
  );
  const { auth, sign } = await signer();
  const logs: string[] = [];
  const app = createApp({
    auth,
    profiles: createProfileStore(db),
    preferences: createPreferenceStore(db),
    roadmap: createRoadmapStore(db),
    placement: createPlacementAttemptStore(db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  t.after(() => app.close());
  await client.exec('set session authorization elzero_api');
  const owner = async <T>(text: string, params: unknown[] = []) => {
    await client.exec('set session authorization postgres');
    try {
      return await client.query<T>(text, params);
    } finally {
      await client.exec('set session authorization elzero_api');
    }
  };
  const headersA = { authorization: `Bearer ${await sign(userA)}` };
  const headersB = { authorization: `Bearer ${await sign(userB)}` };
  const start = (headers: Record<string, string> = headersA) =>
    app.inject({ method: 'POST', url: '/v1/placement/html/attempts', headers });
  // Records a trusted practical score for an attempt (what the grading job does).
  const record = async (id: string, theory: number, practical: number) => {
    await owner(
      'update public.placement_attempts set theory_score = $2, submitted_at = now() where id = $1',
      [id, theory],
    );
    await client.query(
      "select placement_attempts_private.record_result($1::uuid, $2::numeric, 'grading_job', true)",
      [id, practical],
    );
  };
  // Fake DB clock: moves stored failure times back instead of sleeping.
  const age = async (minutes: number) => {
    await owner('alter table public.placement_results disable trigger user');
    await owner(
      `update public.placement_results
        set failed_at = failed_at - make_interval(mins => $1),
            retry_eligible_at = retry_eligible_at - make_interval(mins => $1)
        where failed_at is not null`,
      [minutes],
    );
    await owner('alter table public.placement_results enable trigger user');
  };
  const failedAt = async () =>
    (
      await owner<{ t: Date }>(
        'select max(failed_at) as t from public.placement_results',
      )
    ).rows[0].t;
  return {
    app,
    client,
    owner,
    logs,
    headersA,
    headersB,
    userA,
    start,
    record,
    age,
    failedAt,
  };
}

const failOnce = async (s: Awaited<ReturnType<typeof setup>>) => {
  const res = await s.start();
  assert.equal(res.statusCode, 201);
  await s.record(res.json().id, 10, 10);
  return res.json().id as string;
};

test('AC3: retry_cooldown at 23h59m with retryEligibleAt, new attempt at 24h; client time is ignored', async (t) => {
  const s = await setup(t);
  await failOnce(s);
  const eligible = new Date(
    (await s.failedAt()).getTime() + 24 * hour * 60_000,
  );

  await s.age(23 * hour + 59 - 0); // 1 minute left on the DB clock
  const early = await s.app.inject({
    method: 'POST',
    url: '/v1/placement/html/attempts',
    headers: {
      ...s.headersA,
      date: 'Fri, 01 Jan 2100 00:00:00 GMT',
      'x-now': '2100-01-01T00:00:00Z',
    },
  });
  assert.equal(early.statusCode, 403);
  assert.equal(early.json().code, 'retry_cooldown');
  const shifted = new Date(eligible.getTime() - (23 * hour + 59) * 60_000);
  assert.equal(
    new Date(early.json().details.retryEligibleAt).getTime(),
    shifted.getTime(),
  );

  await s.age(2);
  const open = await s.start();
  assert.equal(open.statusCode, 201);
});

test('AC4: third failure locks with attempt_locked until 24h after it; then attempts reopen and the count resets', async (t) => {
  const s = await setup(t);
  await failOnce(s);
  await s.age(24 * hour + 1);
  await failOnce(s);
  await s.age(24 * hour + 1);
  await failOnce(s);

  const locked = await s.start();
  assert.equal(locked.statusCode, 403);
  assert.equal(locked.json().code, 'attempt_locked');
  const third = await s.failedAt();
  assert.equal(
    new Date(locked.json().details.retryEligibleAt).getTime(),
    third.getTime() + 24 * hour * 60_000,
  );

  await s.age(23 * hour + 59);
  assert.equal((await s.start()).statusCode, 403);

  await s.age(2);
  await failOnce(s); // reopened: fourth attempt starts
  const next = await s.start();
  assert.equal(next.statusCode, 403);
  assert.equal(next.json().code, 'retry_cooldown'); // count reset: not locked again
});

test('AC6/AC7: result of a recorded attempt exposes verdict, scores, thresholds, retryEligibleAt and no keys; learners cannot write results', async (t) => {
  const s = await setup(t);
  const id = await failOnce(s);
  const res = await s.app.inject({
    method: 'GET',
    url: `/v1/placement/attempts/${id}/result`,
    headers: s.headersA,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.verdict, 'fail');
  assert.equal(body.theoryScore, 10);
  assert.equal(body.practicalScore, 10);
  assert.equal(body.overallScore, 10);
  assert.deepEqual(body.thresholds, { overall: 80, theory: 60, practical: 70 });
  assert.ok(Date.parse(body.retryEligibleAt));
  assert.doesNotMatch(
    res.body,
    /expectedAnswer|expected_answer|rubric|skillScope|skillKeys/,
  );

  for (const method of ['POST', 'PUT', 'PATCH'] as const) {
    const write = await s.app.inject({
      method,
      url: `/v1/placement/attempts/${id}/result`,
      headers: s.headersA,
      payload: { verdict: 'pass', practicalScore: 100, overallScore: 100 },
    });
    assert.ok([404, 405].includes(write.statusCode), method);
  }
  const forged = await s.app.inject({
    method: 'POST',
    url: `/v1/placement/attempts/${id}/submit`,
    headers: s.headersA,
    payload: { answers: [], practicalScore: 100, verdict: 'pass' },
  });
  assert.equal(forged.statusCode, 400);
  const { rows } = await s.owner<{ n: number }>(
    'select count(*) as n from public.placement_unlocks',
  );
  assert.equal(Number(rows[0].n), 0);
});

test('AC6: an attempt without a verified practical score shows no verdict and no unlock', async (t) => {
  const s = await setup(t);
  const { id } = (await s.start()).json();
  const res = await s.app.inject({
    method: 'GET',
    url: `/v1/placement/attempts/${id}/result`,
    headers: s.headersA,
  });
  assert.equal(res.statusCode, 200);
  assert.ok([null, 'pending'].includes(res.json().verdict ?? null));
  assert.equal(res.json().retryEligibleAt ?? null, null);
});

test('AC7: another learner reading the result gets the same 404 as an unknown id', async (t) => {
  const s = await setup(t);
  const id = await failOnce(s);
  const other = await s.app.inject({
    method: 'GET',
    url: `/v1/placement/attempts/${id}/result`,
    headers: s.headersB,
  });
  const unknown = await s.app.inject({
    method: 'GET',
    url: '/v1/placement/attempts/0f8fad5b-d9cb-469f-a165-708677289999/result',
    headers: s.headersB,
  });
  assert.equal(other.statusCode, 404);
  assert.equal(unknown.statusCode, 404);
  assert.equal(other.json().code, unknown.json().code);
  assert.doesNotMatch(other.body, /fail|theoryScore|overallScore/);
});

test('AC3/AC4/AC8: start maps store lock outcomes to 403 with retryEligibleAt', async (t) => {
  const { auth, sign } = await signer();
  const until = new Date('2030-01-02T03:04:05.000Z');
  let outcome: 'retry_cooldown' | 'attempt_locked' = 'retry_cooldown';
  const app = createApp({
    auth,
    placement: {
      start: async () => ({ outcome, retryEligibleAt: until }),
    } as never,
  });
  t.after(() => app.close());
  const headers = {
    authorization: `Bearer ${await sign('0f8fad5b-d9cb-469f-a165-708677289501')}`,
  };
  for (outcome of ['retry_cooldown', 'attempt_locked'] as const) {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/placement/html/attempts',
      headers,
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, outcome);
    assert.equal(res.json().details.retryEligibleAt, until.toISOString());
  }
});

test('AC8: start is rate limited per learner and failures log only the category', async (t) => {
  const { auth, sign } = await signer();
  const logs: string[] = [];
  const app = createApp({
    auth,
    placement: {
      start: async () => {
        throw new Error('secret-detail-xyz');
      },
    } as never,
    logStream: { write: (line: string) => logs.push(line) },
  });
  t.after(() => app.close());
  const a = {
    authorization: `Bearer ${await sign('0f8fad5b-d9cb-469f-a165-708677289501')}`,
  };
  const b = {
    authorization: `Bearer ${await sign('0f8fad5b-d9cb-469f-a165-708677289502')}`,
  };
  const codes: number[] = [];
  for (let i = 0; i < 30; i++)
    codes.push(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/placement/html/attempts',
          headers: a,
        })
      ).statusCode,
    );
  assert.equal(codes[0], 500);
  assert.ok(codes.includes(429));
  const other = await app.inject({
    method: 'POST',
    url: '/v1/placement/html/attempts',
    headers: b,
  });
  assert.equal(other.statusCode, 500); // learner B is not limited by A
  const output = logs.join('\n');
  assert.match(output, /placement_failed/);
  assert.doesNotMatch(output, /secret-detail-xyz/);
});

test('start maps result_pending to 409', async (t) => {
  const { auth, sign } = await signer();
  const app = createApp({
    auth,
    placement: {
      start: async () => ({
        outcome: 'result_pending',
        attemptId: '0f8fad5b-d9cb-469f-a165-708677289502',
      }),
    } as never,
  });
  t.after(() => app.close());
  const res = await app.inject({
    method: 'POST',
    url: '/v1/placement/html/attempts',
    headers: {
      authorization: `Bearer ${await sign('0f8fad5b-d9cb-469f-a165-708677289501')}`,
    },
  });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, 'placement_result_pending');
  assert.deepEqual(res.json().details, {
    attemptId: '0f8fad5b-d9cb-469f-a165-708677289502',
  });
});
