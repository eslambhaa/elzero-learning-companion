import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

const readJson = async (path: string) =>
  JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));

async function setup(t: { after: (fn: () => unknown) => void }) {
  const dbFixture = await createTestDatabase();
  t.after(() => dbFixture.close());
  const { db, client, userA, userB } = dbFixture;
  const blueprint = await readJson(
    '../../../content/html-placement.blueprint.json',
  );
  const questions: {
    questionKey: string;
    revision: number;
    kind: string;
    skillKeys: string[];
    prompt: string;
    expectedAnswer: string | null;
    rubric: unknown;
  }[] = await readJson(
    '../../../packages/database/test/fixtures/html-placement.questions.json',
  );
  await client.query(
    `insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
     values ($1, $2, $3)`,
    [
      blueprint.assessmentKey,
      blueprint.revision,
      JSON.stringify(blueprint.skillScope),
    ],
  );
  for (const [index, q] of questions.entries()) {
    await client.query(
      `insert into placement_private.question_revisions
        (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        q.questionKey,
        q.revision,
        q.kind,
        q.skillKeys,
        q.prompt,
        q.expectedAnswer,
        q.rubric && JSON.stringify(q.rubric),
      ],
    );
    await client.query(
      `insert into placement_private.assessment_questions
        (assessment_key, assessment_revision, position, question_key, question_revision)
       values ($1, $2, $3, $4, $5)`,
      [
        blueprint.assessmentKey,
        blueprint.revision,
        index + 1,
        q.questionKey,
        q.revision,
      ],
    );
  }
  await client.query(
    "update placement_private.assessment_revisions set review_state = 'reviewed'",
  );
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

  const issuer = 'https://example.supabase.co/auth/v1';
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
  const logs: string[] = [];
  const app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    profiles: createProfileStore(db),
    preferences: createPreferenceStore(db),
    roadmap: createRoadmapStore(db),
    placement: createPlacementAttemptStore(db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  t.after(() => app.close());
  await client.exec('set session authorization elzero_api');
  // Direct table reads and writes run as the migration owner, then the
  // session returns to the API role. The API role has no table access.
  const ownerQuery = async <T>(text: string, params: unknown[]) => {
    await client.exec('set session authorization postgres');
    try {
      return await client.query<T>(text, params);
    } finally {
      await client.exec('set session authorization elzero_api');
    }
  };
  const headersA = { authorization: `Bearer ${await sign(userA)}` };
  const headersB = { authorization: `Bearer ${await sign(userB)}` };
  const theory = questions.find((q) => q.kind === 'theory')!;
  const practical = questions.find((q) => q.kind === 'practical')!;
  return {
    app,
    client,
    ownerQuery,
    logs,
    headersA,
    headersB,
    theory,
    practical,
    blueprint,
    userA,
  };
}

const start = (s: Awaited<ReturnType<typeof setup>>, headers = s.headersA) =>
  s.app.inject({ method: 'POST', url: '/v1/placement/html/attempts', headers });

test('AC1/AC6: start creates an attempt pinned to the revision and config version', async (t) => {
  const s = await setup(t);
  const res = await start(s);
  assert.equal(res.statusCode, 201);
  const { id } = res.json();
  assert.ok(id);
  const { rows } = await s.ownerQuery<Record<string, unknown>>(
    'select * from public.placement_attempts where id = $1',
    [id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, s.userA);
  assert.equal(rows[0].assessment_key, s.blueprint.assessmentKey);
  assert.equal(rows[0].assessment_revision, s.blueprint.revision);
  assert.ok(
    rows[0].config_version !== null && rows[0].config_version !== undefined,
  );

  const unknownStage = await s.app.inject({
    method: 'POST',
    url: '/v1/placement/nope/attempts',
    headers: s.headersA,
  });
  assert.equal(unknownStage.statusCode, 404);
});

test('AC2: questions return theory prompts only, never answers or rubric', async (t) => {
  const s = await setup(t);
  const { id } = (await start(s)).json();
  const res = await s.app.inject({
    method: 'GET',
    url: `/v1/placement/attempts/${id}/questions`,
    headers: s.headersA,
  });
  assert.equal(res.statusCode, 200);
  const { questions } = res.json();
  assert.equal(questions.length, 1);
  assert.equal(questions[0].prompt, s.theory.prompt);
  const output = [res.body, ...s.logs].join('\n');
  assert.doesNotMatch(
    output,
    /expectedAnswer|expected_answer|rubric|skillScope|skillKeys/,
  );
  assert.ok(!output.includes(s.theory.expectedAnswer!));
  assert.ok(!output.includes(s.practical.prompt));
});

test('AC3/AC4/AC7: submit scores server-side, freezes, result has no pass/fail', async (t) => {
  const s = await setup(t);
  const { id } = (await start(s)).json();
  const url = `/v1/placement/attempts/${id}/submit`;
  const submit = (payload: object) =>
    s.app.inject({ method: 'POST', url, headers: s.headersA, payload });

  const unknown = await submit({
    answers: [{ questionKey: 'nope', answer: 'x' }],
  });
  assert.equal(unknown.statusCode, 400);
  const dup = await submit({
    answers: [
      { questionKey: s.theory.questionKey, answer: 'a' },
      { questionKey: s.theory.questionKey, answer: 'b' },
    ],
  });
  assert.equal(dup.statusCode, 400);

  const ok = await submit({
    answers: [
      { questionKey: s.theory.questionKey, answer: s.theory.expectedAnswer },
    ],
  });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().theoryScore, 100);

  const again = await submit({
    answers: [{ questionKey: s.theory.questionKey, answer: 'wrong' }],
  });
  assert.equal(again.statusCode, 409);

  const frozen = await s.ownerQuery<{ theory_score: number }>(
    'select theory_score from public.placement_attempts where id = $1',
    [id],
  );
  assert.equal(Number(frozen.rows[0].theory_score), 100);
  await assert.rejects(
    s.ownerQuery(
      'update public.placement_attempts set theory_score = 0 where id = $1',
      [id],
    ),
  );

  const result = await s.app.inject({
    method: 'GET',
    url: `/v1/placement/attempts/${id}/result`,
    headers: s.headersA,
  });
  assert.equal(result.statusCode, 200);
  const body = result.json();
  assert.equal(body.theoryScore, 100);
  assert.ok(body.configVersion !== undefined);
  assert.equal(body.assessmentRevision, s.blueprint.revision);
  // No verified practical score yet, so no verdict (B026).
  assert.equal(body.practicalScore, null);
  assert.equal(body.overallScore, null);
  assert.equal(body.verdict, null);
  assert.equal(body.retryEligibleAt, null);
  for (const key of ['passed', 'pass', 'overall', 'result'])
    assert.ok(!(key in body), key);
});

test('a theory answer with NUL or an unpaired surrogate is 400 invalid_request; the attempt stays open', async (t) => {
  // PostgreSQL text and jsonb cannot hold NUL, and an unpaired UTF-16
  // surrogate cannot survive UTF-8: invalid input, never a store failure.
  const s = await setup(t);
  const { id } = (await start(s)).json();
  const url = `/v1/placement/attempts/${id}/submit`;
  const submit = (answer: string) =>
    s.app.inject({
      method: 'POST',
      url,
      headers: s.headersA,
      payload: { answers: [{ questionKey: s.theory.questionKey, answer }] },
    });
  for (const answer of ['h\u00002', 'h2\uD800', '\uDC00h2']) {
    const res = await submit(answer);
    assert.equal(res.statusCode, 400, `${JSON.stringify(answer)}: ${res.body}`);
    assert.equal(res.json().code, 'invalid_request');
    assert.deepEqual(res.json().details, [
      { path: 'body.answers.0.answer', code: 'custom' },
    ]);
  }
  const frozen = await s.ownerQuery<{ submitted_at: string | null }>(
    'select submitted_at from public.placement_attempts where id = $1',
    [id],
  );
  assert.equal(frozen.rows[0].submitted_at, null, 'nothing is recorded');
  const ok = await submit(s.theory.expectedAnswer!);
  assert.equal(ok.statusCode, 200, 'the attempt still takes a valid answer');
});

test('AC3: a wrong theory answer scores 0', async (t) => {
  const s = await setup(t);
  const { id } = (await start(s)).json();
  const res = await s.app.inject({
    method: 'POST',
    url: `/v1/placement/attempts/${id}/submit`,
    headers: s.headersA,
    payload: {
      answers: [{ questionKey: s.theory.questionKey, answer: 'span' }],
    },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().theoryScore, 0);
});

test('AC5: other users get 404 and unauthenticated gets 401', async (t) => {
  const s = await setup(t);
  const { id } = (await start(s)).json();
  const calls = [
    ['GET', `/v1/placement/attempts/${id}/questions`],
    ['GET', `/v1/placement/attempts/${id}/result`],
    ['POST', `/v1/placement/attempts/${id}/submit`],
  ] as const;
  for (const [method, url] of calls) {
    const res = await s.app.inject({
      method,
      url,
      headers: s.headersB,
      ...(method === 'POST'
        ? {
            payload: {
              answers: [{ questionKey: s.theory.questionKey, answer: 'x' }],
            },
          }
        : {}),
    });
    assert.ok([403, 404].includes(res.statusCode), `${method} ${url}`);
    assert.ok(!res.body.includes(s.theory.prompt));
    const anon = await s.app.inject({ method, url });
    assert.equal(anon.statusCode, 401);
  }
  const anonStart = await s.app.inject({
    method: 'POST',
    url: '/v1/placement/html/attempts',
  });
  assert.equal(anonStart.statusCode, 401);
  // The owner's attempt is still open after the rejected cross-user submit.
  const status = await s.ownerQuery<{ theory_score: unknown }>(
    'select theory_score from public.placement_attempts where id = $1',
    [id],
  );
  assert.equal(status.rows[0].theory_score, null);
});
