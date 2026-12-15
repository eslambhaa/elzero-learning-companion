import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #128 (36c) AC12, AC13: the shared share-link contracts in
// packages/shared/src/certificates.ts and analytics.ts, exported from the
// package index. Spec: .abdy/jobs/128/spec.md §2 and §5.
// Contract: shareCodePattern (RegExp), normalizeShareCode(input) ->
// canonical | null, certificateShareSchema, certificateShareUpdateSchema,
// certificateShareResponseSchema, and certificateMeResponseSchema with an
// optional `share` on the issued branch. Read through the namespace so a
// missing export fails each test on its own.
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
  parse(value: unknown): unknown;
};
const api = shared as unknown as Record<string, unknown>;
const schema = (name: string) => {
  const value = api[name] as Schema | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const normalize = (input: unknown) => {
  const value = api.normalizeShareCode;
  assert.equal(typeof value, 'function', 'normalizeShareCode is exported');
  return (value as (input: unknown) => string | null)(input);
};

// Sample share codes: 24 characters of the lower-case Crockford alphabet.
const sample = '0123456789abcdefghjkmnpq';
const otherSample = 'rstvwxyz0123456789abcdef';
// A verification code (32 characters) is never a share code.
const verification = '0123456789abcdefghjkmnpqrstvwxyz';
const sharedAt = '2026-12-15T08:00:00.000Z';

// --- AC12: share code format ------------------------------------------------

test('AC12: shareCodePattern is exactly 24 lower-case Crockford characters', () => {
  const pattern = api.shareCodePattern as RegExp | undefined;
  assert.ok(pattern instanceof RegExp, 'shareCodePattern is exported');
  assert.equal(pattern.source, '^[0-9a-hjkmnp-tv-z]{24}$');
  assert.equal(pattern.flags, '');
  for (const ok of [sample, otherSample, 'z'.repeat(24)])
    assert.match(ok, pattern);
  for (const bad of [
    sample.toUpperCase(),
    sample.slice(1),
    `${sample}0`,
    verification,
    `i${sample.slice(1)}`,
    `l${sample.slice(1)}`,
    `o${sample.slice(1)}`,
    `u${sample.slice(1)}`,
  ])
    assert.doesNotMatch(bad, pattern, bad);
  // The verification code pattern does not take a share code either.
  const verify = api.verificationCodePattern as RegExp;
  assert.doesNotMatch(sample, verify);
});

test('AC12: normalizeShareCode keeps a canonical code and accepts upper case and surrounding spaces', () => {
  assert.equal(normalize(sample), sample);
  assert.equal(normalize(sample.toUpperCase()), sample);
  assert.equal(normalize(`  ${sample}\t`), sample);
  assert.equal(normalize(` ${otherSample.toUpperCase()} `), otherSample);
});

test('AC12: normalizeShareCode rejects 23, 25 and 32 characters, i l o u, a dash and non-strings', () => {
  for (const bad of [
    '',
    sample.slice(1),
    `${sample}0`,
    verification,
    `i${sample.slice(1)}`,
    `l${sample.slice(1)}`,
    `o${sample.slice(1)}`,
    `u${sample.slice(1)}`,
    `I${sample.slice(1)}`,
    `${sample.slice(0, 12)}-${sample.slice(12, 23)}`,
    `${sample.slice(0, 12)}-${sample.slice(12)}`,
    `${sample.slice(0, 12)} ${sample.slice(12)}`,
    `${sample.slice(0, 23)}é`,
    'not a share code',
  ])
    assert.equal(normalize(bad), null, JSON.stringify(bad));
  for (const bad of [null, undefined, 24, {}, [sample]])
    assert.equal(normalize(bad), null, String(bad));
});

test('AC12: normalizeShareCode maps no look-alikes (links are copied, not typed)', () => {
  // O -> 0 and I/L -> 1 are verification-code rules only.
  assert.equal(normalize(`O${sample.slice(1)}`), null);
  assert.equal(normalize(`${sample.slice(0, 1)}I${sample.slice(2)}`), null);
  assert.equal(normalize(`${sample.slice(0, 1)}L${sample.slice(2)}`), null);
});

test('AC12: input longer than 64 characters is rejected before any processing', () => {
  assert.equal(normalize(`${' '.repeat(40)}${sample}`), sample); // 64
  assert.equal(normalize(`${' '.repeat(41)}${sample}`), null); // 65
  assert.equal(normalize(`${sample}${' '.repeat(41)}`), null); // 65
  assert.equal(normalize('0'.repeat(10_000)), null);
});

// --- AC13: schemas ----------------------------------------------------------

test('AC13: certificateShareSchema accepts the off and on shapes and nothing else', () => {
  const s = schema('certificateShareSchema');
  const on = { enabled: true, shareCode: sample, sharedAt };
  assert.deepEqual(s.parse({ enabled: false }), { enabled: false });
  assert.deepEqual(s.parse(on), on);
  for (const bad of [
    {},
    { enabled: true },
    { enabled: true, shareCode: sample },
    { enabled: true, sharedAt },
    { ...on, shareCode: sample.toUpperCase() },
    { ...on, shareCode: verification },
    { ...on, shareCode: sample.slice(1) },
    { ...on, sharedAt: 'yesterday' },
    { ...on, userId: 'x' },
    { ...on, verificationCode: verification },
    { enabled: false, shareCode: sample },
    { enabled: false, extra: 1 },
    { enabled: 'false' },
    { enabled: null },
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
});

test('AC13: certificateShareUpdateSchema takes one boolean and refuses extra keys and non-booleans', () => {
  const s = schema('certificateShareUpdateSchema');
  // Round 5 (owner): every update names the certificate the page showed, and
  // turning off also names the link it showed.
  assert.deepEqual(s.parse({ enabled: true, verificationCode: verification }), {
    enabled: true,
    verificationCode: verification,
  });
  assert.deepEqual(
    s.parse({
      enabled: false,
      verificationCode: verification,
      shareCode: sample,
    }),
    { enabled: false, verificationCode: verification, shareCode: sample },
  );
  for (const bad of [
    {},
    { enabled: 'true' },
    { enabled: 1 },
    { enabled: 0 },
    { enabled: null },
    { enabled: true, userId: 'x' },
    { enabled: true, shareCode: sample },
    { enabled: 'true', verificationCode: verification },
    { enabled: 1, verificationCode: verification },
    { enabled: null, verificationCode: verification },
    { enabled: true, verificationCode: verification, userId: 'x' },
    { enabled: true, verificationCode: verification, shareCode: sample },
    'true',
    true,
    null,
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
});

test('AC13 (round 5): certificateShareUpdateSchema requires the shown verification code, and the shown share code when turning off', () => {
  const s = schema('certificateShareUpdateSchema');
  for (const bad of [
    // No certificate named.
    { enabled: true },
    { enabled: false },
    { enabled: false, shareCode: sample },
    // Not a canonical verification code: a share code, the display form,
    // upper case, the wrong length, not a string.
    { enabled: true, verificationCode: sample },
    {
      enabled: true,
      verificationCode: '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ',
    },
    { enabled: true, verificationCode: verification.toUpperCase() },
    { enabled: true, verificationCode: verification.slice(1) },
    { enabled: true, verificationCode: `${verification}0` },
    { enabled: true, verificationCode: 32 },
    { enabled: true, verificationCode: null },
    // Turning off needs the canonical share code the page showed.
    { enabled: false, verificationCode: verification },
    { enabled: false, verificationCode: verification, shareCode: null },
    { enabled: false, verificationCode: verification, shareCode: '' },
    {
      enabled: false,
      verificationCode: verification,
      shareCode: sample.toUpperCase(),
    },
    {
      enabled: false,
      verificationCode: verification,
      shareCode: sample.slice(1),
    },
    {
      enabled: false,
      verificationCode: verification,
      shareCode: verification,
    },
    {
      enabled: false,
      verificationCode: verification,
      shareCode: sample,
      userId: 'x',
    },
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
  // Another canonical pair is fine: the API, not the schema, compares them
  // with the account.
  assert.equal(
    s.safeParse({
      enabled: false,
      verificationCode: verification,
      shareCode: otherSample,
    }).success,
    true,
  );
});

test('AC13: certificateShareResponseSchema wraps one share and is strict', () => {
  const s = schema('certificateShareResponseSchema');
  const on = { enabled: true, shareCode: sample, sharedAt };
  assert.deepEqual(s.parse({ share: on }), { share: on });
  assert.deepEqual(s.parse({ share: { enabled: false } }), {
    share: { enabled: false },
  });
  for (const bad of [
    {},
    { share: null },
    { share: on, userId: 'x' },
    { share: on, certificate: {} },
    { share: { ...on, shareCode: verification } },
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
});

test('AC13: the issued /me body parses with and without share; a bad share is refused', () => {
  const s = schema('certificateMeResponseSchema');
  const certificate = {
    verificationCode: verification,
    printedName: 'Eslam Bahaa',
    status: 'active',
    issuedAt: '2026-12-10T09:30:00.000Z',
    revokedAt: null,
  };
  const on = { enabled: true, shareCode: sample, sharedAt };
  for (const ok of [
    { state: 'issued', certificate },
    { state: 'issued', certificate, share: { enabled: false } },
    { state: 'issued', certificate, share: on },
  ])
    assert.deepEqual(s.parse(ok), ok, JSON.stringify(ok));
  for (const bad of [
    { state: 'issued', certificate, share: { enabled: true } },
    { state: 'issued', certificate, share: { ...on, extra: 1 } },
    { state: 'issued', certificate, share: null },
    // share belongs to the issued branch only.
    { state: 'eligible', suggestedName: null, share: { enabled: false } },
    { state: 'locked', fullTrackPercent: 50, share: { enabled: false } },
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
});

test('AC13: the public share response reuses the verify shapes', () => {
  const s = schema('certificateVerifyResponseSchema');
  assert.equal(
    s.safeParse({
      status: 'active',
      printedName: 'Eslam Bahaa',
      issuedAt: '2026-12-10T09:30:00.000Z',
    }).success,
    true,
  );
  assert.equal(
    s.safeParse({
      status: 'active',
      printedName: 'Eslam Bahaa',
      issuedAt: '2026-12-10T09:30:00.000Z',
      shareCode: sample,
    }).success,
    false,
    'no share code in a public body',
  );
});

test('AC13: analyticsForbiddenSources contains certificate_public_links', () => {
  const sources = api.analyticsForbiddenSources as string[] | undefined;
  assert.ok(Array.isArray(sources), 'analyticsForbiddenSources');
  assert.ok(sources.includes('certificate_public_links'));
  // The 36a entry stays.
  assert.ok(sources.includes('certificates.printed_name'));
});
