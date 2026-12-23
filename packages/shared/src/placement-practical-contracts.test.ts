import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #117 Part 117a (spec .abdy/jobs/117/spec2.md §4.2): the placement practical
// part is reviewed by people. The learner sends one plain-text answer per
// practical question; a reviewer ticks each rubric criterion as met or not.
type Schema = {
  safeParse(value: unknown): { success: boolean };
  parse(value: unknown): unknown;
};
const schema = (name: string) => {
  const found = (shared as Record<string, unknown>)[name];
  assert.ok(found, `${name} is exported from @elzero/shared`);
  return found as Schema;
};
const ok = (name: string, value: unknown) =>
  assert.equal(schema(name).safeParse(value).success, true, name);
const bad = (name: string, value: unknown, why: string) =>
  assert.equal(schema(name).safeParse(value).success, false, why);

const attemptId = '6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a';
const at = '2026-06-10T22:30:00.000Z';

test('#117 submit: one text answer per question key, 1 to 20 000 characters, at most 10, keys unique, strict', () => {
  const name = 'placementPracticalSubmitSchema';
  ok(name, { answers: [{ questionKey: 'seed-library-reminder', text: 'x' }] });
  ok(name, {
    answers: [{ questionKey: 'q-one', text: 'a'.repeat(20000) }],
  });
  bad(name, { answers: [] }, 'no answer');
  bad(name, { answers: [{ questionKey: 'q-one', text: '' }] }, 'empty answer');
  bad(
    name,
    { answers: [{ questionKey: 'q-one', text: 'a'.repeat(20001) }] },
    '20 001 characters',
  );
  bad(
    name,
    {
      answers: [
        { questionKey: 'q-one', text: 'a' },
        { questionKey: 'q-one', text: 'b' },
      ],
    },
    'duplicate key',
  );
  bad(
    name,
    {
      answers: Array.from({ length: 11 }, (_, i) => ({
        questionKey: `q-${i}`,
        text: 'a',
      })),
    },
    'more than 10',
  );
  bad(
    name,
    { answers: [{ questionKey: 'Not A Key', text: 'a' }] },
    'question key format',
  );
  bad(
    name,
    { answers: [{ questionKey: 'q-one', text: 'a', extra: 1 }] },
    'strict answer',
  );
  bad(
    name,
    { answers: [{ questionKey: 'q-one', text: 'a' }], userId: attemptId },
    'strict body',
  );
  bad(
    name,
    { answers: [{ questionKey: 'q-one', answer: 'a' }] },
    'the field is text',
  );
});

test('#117 learner view: prompts only, submitted flag, review state without "claimed", feedback nullable', () => {
  const name = 'placementPracticalResponseSchema';
  const base = {
    questions: [{ questionKey: 'q-one', prompt: 'Write a form.' }],
    submitted: false,
    review: null,
  };
  ok(name, base);
  ok(name, {
    ...base,
    submitted: true,
    review: {
      state: 'review_needed',
      dueAt: at,
      finalizedAt: null,
      feedback: null,
    },
  });
  ok(name, {
    ...base,
    submitted: true,
    review: {
      state: 'finalized',
      dueAt: at,
      finalizedAt: at,
      feedback: 'Good',
    },
  });
  bad(
    name,
    {
      ...base,
      submitted: true,
      review: {
        state: 'claimed',
        dueAt: at,
        finalizedAt: null,
        feedback: null,
      },
    },
    'the learner never sees that someone holds the review',
  );
  bad(
    name,
    {
      ...base,
      questions: [{ questionKey: 'q-one', prompt: 'p', rubric: [] }],
    },
    'no rubric for learners',
  );
  bad(
    name,
    {
      ...base,
      review: {
        state: 'finalized',
        dueAt: at,
        finalizedAt: at,
        feedback: null,
        reviewerId: attemptId,
      },
    },
    'no reviewer id',
  );
  bad(name, { ...base, criteria: {} }, 'strict');
});

test('#117 reviewer queue: attempt, stage, state, dates and claimedByMe only', () => {
  const name = 'placementReviewQueueSchema';
  const row = {
    attemptId,
    stageKey: 'html',
    state: 'review_needed',
    dueAt: at,
    createdAt: at,
    claimedByMe: false,
  };
  ok(name, { reviews: [] });
  ok(name, { reviews: [row, { ...row, state: 'claimed', claimedByMe: true }] });
  bad(name, { reviews: [{ ...row, state: 'finalized' }] }, 'finalized rows');
  bad(name, { reviews: [{ ...row, userId: attemptId }] }, 'no user id');
  bad(name, { reviews: [{ ...row, alias: 'a' }] }, 'no alias');
});

test('#117 reviewer detail: prompt, rubric { key, observation } and the answer per question', () => {
  const name = 'placementReviewDetailSchema';
  const detail = {
    attemptId,
    stageKey: 'html',
    dueAt: at,
    questions: [
      {
        questionKey: 'q-one',
        prompt: 'Write a form.',
        rubric: [{ key: 'main-contains-form', observation: 'A main element.' }],
        answer: '<main><form></form></main>',
      },
    ],
  };
  ok(name, detail);
  bad(name, { ...detail, userId: attemptId }, 'no user id');
  bad(
    name,
    {
      ...detail,
      questions: [{ ...detail.questions[0], expectedAnswer: 'x' }],
    },
    'strict question',
  );
});

test('#117 finalize body: criteria per question and criterion as booleans, feedback up to 10 000 or null, strict', () => {
  const name = 'placementReviewFinalizeSchema';
  ok(name, {
    criteria: { 'q-one': { 'main-contains-form': true, 'label-for': false } },
    feedback: 'Well done.',
  });
  ok(name, { criteria: { 'q-one': { a: true } }, feedback: null });
  ok(name, { criteria: { 'q-one': { a: true } }, feedback: 'a'.repeat(10000) });
  bad(
    name,
    { criteria: { 'q-one': { a: true } }, feedback: 'a'.repeat(10001) },
    'feedback too long',
  );
  bad(name, { criteria: { 'q-one': { a: 1 } }, feedback: null }, 'boolean');
  bad(name, { criteria: { 'q-one': { a: true } } }, 'feedback is required');
  bad(
    name,
    { criteria: { 'q-one': { a: true } }, feedback: null, score: 100 },
    'strict',
  );
  bad(name, { criteria: { 'Bad Key': { a: true } }, feedback: null }, 'key');
});

test('#117 round 3: answer text and feedback refuse NUL and unpaired surrogates (PostgreSQL text and jsonb cannot hold them)', () => {
  const submit = 'placementPracticalSubmitSchema';
  const finalize = 'placementReviewFinalizeSchema';
  const criteria = { 'q-one': { a: true } };
  // A valid surrogate pair (an emoji) and other control characters still pass.
  ok(submit, {
    answers: [{ questionKey: 'q-one', text: 'ok \u{1F600} \t\n' }],
  });
  ok(finalize, { criteria, feedback: 'ok \u{1F600}' });
  for (const [text, why] of [
    ['a\u0000b', 'NUL'],
    ['a\uD800', 'lone high surrogate at the end'],
    ['\uD800b', 'lone high surrogate before a letter'],
    ['a\uDC00', 'lone low surrogate'],
    ['\uDC00\uD800', 'reversed pair'],
  ] as const) {
    bad(submit, { answers: [{ questionKey: 'q-one', text }] }, `answer ${why}`);
    bad(finalize, { criteria, feedback: text }, `feedback ${why}`);
  }
});

test('#117 small responses: submit, claim/release state and finalize verdict', () => {
  ok('placementPracticalSubmitResponseSchema', { submitted: true });
  bad(
    'placementPracticalSubmitResponseSchema',
    { submitted: true, attemptId },
    'strict',
  );
  ok('placementReviewStateResponseSchema', { state: 'claimed' });
  ok('placementReviewStateResponseSchema', { state: 'review_needed' });
  bad('placementReviewStateResponseSchema', { state: 'finalized' }, 'state');
  ok('placementReviewVerdictResponseSchema', { verdict: 'pass' });
  ok('placementReviewVerdictResponseSchema', { verdict: 'fail' });
  bad(
    'placementReviewVerdictResponseSchema',
    { verdict: 'pass', userId: attemptId },
    'no user id',
  );
  assert.equal(
    (shared as Record<string, unknown>).PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH,
    20000,
  );
});
