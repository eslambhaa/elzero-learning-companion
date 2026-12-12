import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from './index.js';

// #36 (36a) AC10, AC12, AC23: shared certificate contracts in
// packages/shared/src/certificates.ts, exported from the package index.
// Contract: verificationCodeAlphabet (string), normalizeVerificationCode
// (input) -> canonical | null, formatVerificationCode(canonical) -> display,
// printedNameSchema, certificateIssueSchema, certificateViewSchema,
// certificateMeResponseSchema, certificateVerifyResponseSchema and the
// CERTIFICATE_UNOFFICIAL_AR / _EN sentences. Read through the namespace so a
// missing export fails each test on its own.
type Schema = {
  safeParse(value: unknown): { success: boolean; data?: unknown };
  parse(value: unknown): unknown;
};
const api = shared as unknown as Record<string, unknown>;
const fn = <T>(name: string) => {
  const value = api[name];
  assert.equal(typeof value, 'function', `${name} is exported`);
  return value as T;
};
const schema = (name: string) => {
  const value = api[name] as Schema | undefined;
  assert.ok(value && typeof value.safeParse === 'function', `${name} schema`);
  return value;
};
const normalize = (input: string) =>
  fn<(input: string) => string | null>('normalizeVerificationCode')(input);

// A canonical code: the whole Crockford alphabet, exactly 32 characters.
const sample = '0123456789abcdefghjkmnpqrstvwxyz';
const display = '0123-4567-89AB-CDEF-GHJK-MNPQ-RSTV-WXYZ';
const canonical = /^[0-9a-hjkmnp-tv-z]{32}$/;

// --- AC10: verification code format ---------------------------------------

test('AC10: the alphabet is lower-case Crockford base32 without i l o u', () => {
  assert.equal(api.verificationCodeAlphabet, sample);
  assert.equal(sample.length, 32);
  assert.match(sample, canonical);
});

test('AC10: normalizeVerificationCode keeps a canonical code', () => {
  assert.equal(normalize(sample), sample);
});

test('AC10: normalizeVerificationCode accepts the display form, upper case and spaces', () => {
  assert.equal(normalize(display), sample);
  assert.equal(normalize(sample.toUpperCase()), sample);
  assert.equal(normalize(`  ${display}  `), sample);
  assert.equal(normalize(display.replaceAll('-', ' ')), sample);
  assert.equal(normalize(display.toLowerCase()), sample);
});

test('AC10: normalizeVerificationCode maps i and l to 1 and o to 0', () => {
  assert.equal(normalize(`O1${sample.slice(2)}`), sample);
  assert.equal(normalize(`o${'i'}${sample.slice(2)}`), sample);
  assert.equal(normalize(`0l${sample.slice(2)}`), sample);
  assert.equal(normalize(`0I${sample.slice(2)}`), sample);
  assert.equal(normalize(`0L${sample.slice(2)}`), sample);
});

test('AC10: normalizeVerificationCode rejects other lengths, u and other characters', () => {
  for (const bad of [
    '',
    sample.slice(1),
    `${sample}0`,
    `u${sample.slice(1)}`,
    `U${sample.slice(1)}`,
    `_${sample.slice(1)}`,
    `${sample.slice(0, 16)}/${sample.slice(17)}`,
    `${sample.slice(0, 31)}é`,
    'not a code',
  ])
    assert.equal(normalize(bad), null, JSON.stringify(bad));
});

test('AC10: input longer than 64 characters is rejected before any processing', () => {
  assert.equal(normalize(`${' '.repeat(32)}${sample}`), sample); // 64
  assert.equal(normalize(`${' '.repeat(33)}${sample}`), null); // 65
  assert.equal(normalize(`${'-'.repeat(40)}${sample}`), null);
  assert.equal(normalize('0'.repeat(10_000)), null);
});

test('AC10: formatVerificationCode gives 8 upper-case groups of 4', () => {
  const format = fn<(code: string) => string>('formatVerificationCode');
  assert.equal(format(sample), display);
  assert.equal(format(sample).length, 39);
  assert.equal(normalize(format(sample)), sample);
});

// --- AC12: printed name -----------------------------------------------------

test('AC12: printedNameSchema accepts Arabic, English and mixed names', () => {
  const names = schema('printedNameSchema');
  for (const ok of [
    'Eslam Bahaa',
    'إسلام بهاء',
    'مُحَمَّد علي',
    'Eslam إسلام',
    "Sara O'Neil",
    'Anne-Marie O’Brien',
    'A. Smith',
    'Al',
    'José Díaz',
    'a'.repeat(80),
    'ب'.repeat(80),
  ])
    assert.equal(names.safeParse(ok).success, true, ok);
});

test('AC12: printedNameSchema trims, collapses whitespace and NFC-normalises', () => {
  const names = schema('printedNameSchema');
  assert.equal(names.parse('  Eslam   Bahaa  '), 'Eslam Bahaa');
  assert.equal(names.parse('Eslam\t\nBahaa'), 'Eslam Bahaa');
  assert.equal(names.parse('José Diaz'), 'José Diaz');
  assert.equal(names.parse(`  ${'a'.repeat(80)}  `), 'a'.repeat(80));
});

test('AC12: printedNameSchema rejects bad lengths, digits, symbols, emoji and invisible characters', () => {
  const names = schema('printedNameSchema');
  for (const bad of [
    '',
    'A',
    '   ',
    'a'.repeat(81),
    'ب'.repeat(81),
    'Eslam 2',
    'Eslam٢',
    'eslam@example',
    'http://eslam',
    'Eslam/Bahaa',
    'Eslam: Bahaa',
    'Eslam 😀',
    '\u202eEslam',
    'Es\u200blam',
    'Es\u200dlam',
    'Eslam\u2066x',
    'Es\u00adlam',
    'Eslam\u0007',
    'Eslam\u0000',
    '-Eslam',
    '.Eslam',
    "A'",
    'A.',
    'B-',
    '#hash',
    'Eslam_Bahaa',
  ])
    assert.equal(names.safeParse(bad).success, false, JSON.stringify(bad));
});

test('AC12: printedNameSchema rejects invisible letters, enclosing marks and stacked marks', () => {
  const names = schema('printedNameSchema');
  for (const bad of [
    '\u3164\u3164',
    'Es\u115flam',
    'Es\u1160lam',
    'Es\u034flam',
    'Eslam\u20dd',
    'Eslam\u20e3',
    `Ex${'\u0301'.repeat(5)}slam`,
    `Ex${'\u0301\u0308'.repeat(4)}slam`,
    `E${'\u0301'.repeat(70)}slam`,
    `\u0936${'\u093c\u094b\u0902'.repeat(2)}\u0930\u093e`,
  ])
    assert.equal(names.safeParse(bad).success, false, JSON.stringify(bad));
  // Two marks on one letter (shadda with a vowel) still pass.
  assert.equal(
    names.safeParse('\u0645\u064f\u062d\u064e\u0645\u0651\u064e\u062f').success,
    true,
  );
  // Real names with three marks on one letter pass: Hindi (nukta, vowel
  // sign, anusvara) and Hebrew with niqqud (shin dot, dagesh, qamats).
  for (const good of [
    '\u091c\u093c\u094b\u0902 \u0938\u093f\u0902\u0939',
    '\u05e9\u05bc\u05c1\u05b8\u05dc\u05d5\u05b9\u05dd',
    `Ex${'\u0301'.repeat(4)}slam`,
  ])
    assert.equal(names.safeParse(good).success, true, JSON.stringify(good));
});

test('AC12: certificateIssueSchema is strict with one printedName', () => {
  const issue = schema('certificateIssueSchema');
  assert.deepEqual(issue.parse({ printedName: '  Eslam  Bahaa ' }), {
    printedName: 'Eslam Bahaa',
  });
  assert.equal(issue.safeParse({}).success, false);
  assert.equal(issue.safeParse({ printedName: 'A' }).success, false);
  assert.equal(
    issue.safeParse({ printedName: 'Eslam Bahaa', userId: 'x' }).success,
    false,
  );
  assert.equal(
    issue.safeParse({ printedName: 'Eslam Bahaa', verificationCode: sample })
      .success,
    false,
  );
});

// --- Response contracts -----------------------------------------------------

const view = {
  verificationCode: sample,
  printedName: 'Eslam Bahaa',
  status: 'active',
  issuedAt: '2026-12-10T09:30:00.000Z',
  revokedAt: null,
};

test('certificateViewSchema is strict and allows only active or revoked', () => {
  const s = schema('certificateViewSchema');
  assert.equal(s.safeParse(view).success, true);
  assert.equal(
    s.safeParse({
      ...view,
      status: 'revoked',
      revokedAt: '2026-12-11T09:30:00.000Z',
    }).success,
    true,
  );
  assert.equal(s.safeParse({ ...view, status: 'expired' }).success, false);
  assert.equal(s.safeParse({ ...view, id: 'x' }).success, false);
  assert.equal(s.safeParse({ ...view, userId: 'x' }).success, false);
  assert.equal(s.safeParse({ ...view, issuedAt: 'yesterday' }).success, false);
  assert.equal(
    s.safeParse({ ...view, verificationCode: display }).success,
    false,
  );
});

test('certificateMeResponseSchema: locked, eligible and issued states', () => {
  const s = schema('certificateMeResponseSchema');
  for (const ok of [
    { state: 'locked', fullTrackPercent: 66.66666666666667 },
    { state: 'locked', fullTrackPercent: null },
    { state: 'eligible', suggestedName: null },
    { state: 'eligible', suggestedName: 'Eslam Bahaa' },
    { state: 'issued', certificate: view },
  ])
    assert.equal(s.safeParse(ok).success, true, JSON.stringify(ok));
  assert.deepEqual(s.parse({ state: 'locked', fullTrackPercent: 99.5 }), {
    state: 'locked',
    fullTrackPercent: 99.5,
  });
  for (const bad of [
    { state: 'done' },
    { state: 'issued', certificate: { ...view, userId: 'x' } },
    { state: 'issued' },
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
});

test('certificateVerifyResponseSchema allows exactly the public fields', () => {
  const s = schema('certificateVerifyResponseSchema');
  const active = {
    status: 'active',
    printedName: 'Eslam Bahaa',
    issuedAt: '2026-12-10T09:30:00.000Z',
  };
  const revoked = { status: 'revoked', revokedAt: '2026-12-11T09:30:00.000Z' };
  assert.equal(s.safeParse(active).success, true);
  assert.equal(s.safeParse(revoked).success, true);
  for (const bad of [
    { ...active, verificationCode: sample },
    { ...active, revokedAt: null },
    { ...active, userId: 'x' },
    { ...revoked, printedName: 'Eslam Bahaa' },
    { ...revoked, issuedAt: active.issuedAt },
    { status: 'active', printedName: 'Eslam Bahaa' },
    { status: 'unknown' },
  ])
    assert.equal(s.safeParse(bad).success, false, JSON.stringify(bad));
});

// --- AC23: the unofficial sentence ------------------------------------------

test('AC23: the exact PRD §22.3 unofficial sentences are exported', () => {
  assert.equal(
    api.CERTIFICATE_UNOFFICIAL_EN,
    'Unofficial completion certificate, not issued by Elzero Web School.',
  );
  assert.equal(
    api.CERTIFICATE_UNOFFICIAL_AR,
    'شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو',
  );
});
