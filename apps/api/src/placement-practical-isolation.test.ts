// #117 Part 117a (spec .abdy/jobs/117/spec2.md AC16): the practical routes act
// only for the verified token's user. A userId in the query or body is never
// used, another learner's attempt is the same 404 as an unknown one, and no
// reviewer response names the learner.
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
} from 'jose';
import * as databaseModule from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { createApp, type AppOptions } from './app.js';

const issuer = 'https://project-ref.supabase.co/auth/v1';
const kid = 'test-key';
let privateKey: CryptoKey;
let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: 'ES256' };
  database = await createTestDatabase();
  await database.client.exec(`
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope) values
      ('pi-html', 1, '{"inventory":{"trackKey":"front-end","courseKey":"html"},"skills":[{"key":"s"}]}');
    insert into placement_private.question_revisions
      (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric) values
      ('pi-theory', 1, 'theory', '{s}', 'Theory?', 'main', null),
      ('pi-practical', 1, 'practical', '{s}', 'Build it.', null, '[{"key":"a","observation":"A."}]');
    insert into placement_private.assessment_questions
      (assessment_key, assessment_revision, position, question_key, question_revision) values
      ('pi-html', 1, 1, 'pi-theory', 1), ('pi-html', 1, 2, 'pi-practical', 1);
    update placement_private.assessment_revisions set review_state = 'reviewed';
  `);
  const create = (databaseModule as Record<string, unknown>)
    .createPlacementPracticalStore as ((db: unknown) => unknown) | undefined;
  assert.ok(create, 'createPlacementPracticalStore is exported');
  app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    placementPractical: create(database.db),
    logStream: { write: () => undefined },
  } as AppOptions);
});
after(async () => {
  await app.close();
  await database.close();
});

const sign = (sub: string) =>
  new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
async function call(
  method: 'GET' | 'POST',
  sub: string,
  url: string,
  payload?: object,
) {
  return app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await sign(sub)}` },
    ...(payload && { payload }),
  });
}
async function user(reviewer = false) {
  const id = randomUUID();
  await database.client.query('insert into auth.users (id) values ($1)', [id]);
  if (reviewer)
    await database.client.query(
      'select manual_review_private.set_reviewer($1, true)',
      [id],
    );
  return id;
}
async function attempt(learner: string) {
  const { rows } = await database.client.query<{ id: string }>(
    `insert into public.placement_attempts
      (user_id, assessment_key, assessment_revision, config_version)
     values ($1, 'pi-html', 1, 1) returning id`,
    [learner],
  );
  await database.client.query(
    'update public.placement_attempts set theory_score = 90, submitted_at = now() where id = $1',
    [rows[0].id],
  );
  return rows[0].id;
}

test("AC16: a userId in the query never reads or writes another learner's practical part", async () => {
  const owner = await user();
  const intruder = await user();
  const id = await attempt(owner);
  const url = `/v1/placement/attempts/${id}/practical?userId=${owner}`;
  const read = await call('GET', intruder, url);
  assert.equal(read.statusCode, 404);
  const unknown = await call(
    'GET',
    intruder,
    `/v1/placement/attempts/${randomUUID()}/practical`,
  );
  assert.equal(
    read.body.replace(/"requestId":"[^"]+"/, ''),
    unknown.body.replace(/"requestId":"[^"]+"/, ''),
    'same 404 as unknown',
  );
  const write = await call('POST', intruder, url, {
    answers: [{ questionKey: 'pi-practical', text: 'not mine' }],
  });
  assert.equal(write.statusCode, 404);
  const { rows } = await database.client.query<{ n: number }>(
    'select count(*)::int n from public.placement_practical_answers where attempt_id = $1',
    [id],
  );
  assert.equal(rows[0].n, 0);
  const extra = await call(
    'POST',
    owner,
    `/v1/placement/attempts/${id}/practical`,
    {
      answers: [{ questionKey: 'pi-practical', text: 'mine' }],
      userId: intruder,
    },
  );
  assert.equal(extra.statusCode, 400, 'unknown body keys are refused');
});

test('AC16: reviewer responses never name the learner; the learner response never names the reviewer', async () => {
  const owner = await user();
  const actor = await user(true);
  const id = await attempt(owner);
  assert.equal(
    (
      await call('POST', owner, `/v1/placement/attempts/${id}/practical`, {
        answers: [{ questionKey: 'pi-practical', text: 'mine' }],
      })
    ).statusCode,
    201,
  );
  const bodies = [
    (await call('GET', actor, '/v1/placement-reviews')).body,
    (await call('POST', actor, `/v1/placement-reviews/${id}/claim`)).body,
    (await call('GET', actor, `/v1/placement-reviews/${id}`)).body,
    (
      await call('POST', actor, `/v1/placement-reviews/${id}/finalize`, {
        criteria: { 'pi-practical': { a: true } },
        feedback: 'Fine.',
      })
    ).body,
  ];
  for (const text of bodies) {
    assert.ok(
      !text.includes(owner),
      `reviewer body leaks the learner: ${text}`,
    );
    assert.doesNotMatch(text, /userId|user_id|alias/);
  }
  const mine = await call(
    'GET',
    owner,
    `/v1/placement/attempts/${id}/practical`,
  );
  assert.ok(!mine.body.includes(actor), 'learner body leaks the reviewer');
  assert.doesNotMatch(mine.body, /reviewer|criteria|rubric/i);
});
