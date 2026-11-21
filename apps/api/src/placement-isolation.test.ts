import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  contentVersions,
  createPreferenceStore,
  createProfileStore,
  createRoadmapStore,
  stageVersions,
  tracks,
} from '@elzero/database';
import { createTestDatabase } from '@elzero/database/testing';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from './app.js';

test('learner routes keep their contracts and logs free of a populated placement bank', async (t) => {
  const dbFixture = await createTestDatabase();
  t.after(() => dbFixture.close());
  const { db, client, userA } = dbFixture;

  const blueprint = JSON.parse(
    await readFile(
      new URL(
        '../../../content/html-placement.blueprint.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const questions: {
    questionKey: string;
    revision: number;
    kind: string;
    skillKeys: string[];
    prompt: string;
    expectedAnswer: string | null;
    rubric: { key: string; observation: string }[] | null;
  }[] = JSON.parse(
    await readFile(
      new URL(
        '../../../packages/database/test/fixtures/html-placement.questions.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await client.query(
    `
    insert into placement_private.assessment_revisions (assessment_key, revision, skill_scope)
    values ($1, $2, $3)
  `,
    [
      blueprint.assessmentKey,
      blueprint.revision,
      JSON.stringify(blueprint.skillScope),
    ],
  );
  for (const [index, question] of questions.entries()) {
    await client.query(
      `
      insert into placement_private.question_revisions
        (question_key, revision, kind, skill_keys, prompt, expected_answer, rubric)
      values ($1, $2, $3, $4, $5, $6, $7)
    `,
      [
        question.questionKey,
        question.revision,
        question.kind,
        question.skillKeys,
        question.prompt,
        question.expectedAnswer,
        question.rubric && JSON.stringify(question.rubric),
      ],
    );
    await client.query(
      `
      insert into placement_private.assessment_questions
        (assessment_key, assessment_revision, position, question_key, question_revision)
      values ($1, $2, $3, $4, $5)
    `,
      [
        blueprint.assessmentKey,
        blueprint.revision,
        index + 1,
        question.questionKey,
        question.revision,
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
    .values({
      trackId: track.id,
      label: 'test-roadmap',
    })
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
  const token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test' })
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setSubject(userA)
    .setExpirationTime('5m')
    .sign(privateKey);
  const logs: string[] = [];
  const app = createApp({
    auth: { issuer, keys: createLocalJWKSet({ keys: [jwk] }) },
    profiles: createProfileStore(db),
    preferences: createPreferenceStore(db),
    roadmap: createRoadmapStore(db),
    logStream: { write: (line: string) => logs.push(line) },
  });
  t.after(() => app.close());
  await client.exec('set session authorization elzero_api');
  const headers = { authorization: `Bearer ${token}` };
  const get = (url: string) => app.inject({ method: 'GET', url, headers });
  const profile = await get('/v1/me');
  const preferences = await get('/v1/me/preferences');
  const saved = await app.inject({
    method: 'PATCH',
    url: '/v1/me/preferences',
    headers,
    payload: { locale: 'en' },
  });
  const roadmap = await get('/v1/tracks/front-end');

  const responses = [profile, preferences, saved, roadmap];
  for (const response of responses) assert.equal(response.statusCode, 200);
  const profileBody = profile.json();
  assert.deepEqual(Object.keys(profileBody).sort(), ['id', 'profile']);
  assert.equal(profileBody.id, userA);
  assert.deepEqual(Object.keys(profileBody.profile).sort(), [
    'createdAt',
    'updatedAt',
  ]);
  assert.ok(Number.isFinite(Date.parse(profileBody.profile.createdAt)));
  assert.ok(Number.isFinite(Date.parse(profileBody.profile.updatedAt)));
  const emptyPreferences = {
    locale: null,
    theme: null,
    timeZone: null,
    dailyMinutesGoal: null,
    dailyTasksGoal: null,
    onboardingCompletedAt: null,
  };
  assert.deepEqual(preferences.json(), emptyPreferences);
  assert.deepEqual(saved.json(), { ...emptyPreferences, locale: 'en' });
  assert.deepEqual(roadmap.json(), {
    version: { label: 'test-roadmap' },
    stages: [
      {
        key: 'html',
        position: 1,
        titleAr: null,
        titleEn: 'HTML',
        quiz: { state: 'unknown' },
        access: { state: 'unknown' },
      },
    ],
  });

  assert.ok(logs.length);
  const output = [...responses.map((response) => response.body), ...logs].join(
    '\n',
  );
  assert.doesNotMatch(
    output,
    /"(?:(?:question|assessment)(?:Key|Revision|s)?|prompt|skillScope|skillKeys|expectedAnswer|rubric)"\s*:/,
  );
  for (const question of questions) {
    const sentinels = [
      question.questionKey,
      question.prompt,
      question.expectedAnswer,
      ...(question.rubric?.flatMap(({ key, observation }) => [
        key,
        observation,
      ]) ?? []),
    ];
    for (const sentinel of sentinels) {
      if (sentinel !== null) assert.equal(output.includes(sentinel), false);
    }
  }
});
