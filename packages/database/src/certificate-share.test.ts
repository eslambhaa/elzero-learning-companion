import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import * as databasePackage from './index.js';
import { createTestDatabase } from './testing.js';
import { migrationsFolder } from './migrations.js';

// #128 (36c) AC5-AC11: certificates_private.set_share and view_shared
// (migration 0033), called by elzero_api, and the store additions in
// packages/database/src/certificates.ts. Spec: .abdy/jobs/128/spec.md §3-§4.
// Contract: createCertificateStore(db) gains
//   setShare(userId, enabled, code | null) -> { shareCode, sharedAt } | null
//   viewShared(code) -> { status: 'active', printedName, issuedAt }
//                     | { status: 'revoked', revokedAt } | null
// and get(userId) returns `share: { shareCode, sharedAt } | null`. Known
// failures throw an error whose `code` is 'invalid' | 'not_found' |
// 'revoked' | 'code_conflict' (CertificateError). The store is read through
// the namespace so its absence fails each test on its own.
type Share = { shareCode: string; sharedAt: Date | string };
type Store = {
  get(userId: string): Promise<Record<string, unknown> | null>;
  find(userId: string): Promise<Record<string, unknown> | null>;
  setShare(
    userId: string,
    enabled: boolean,
    code: string | null,
  ): Promise<Share | null>;
  viewShared(code: string): Promise<Record<string, unknown> | null>;
  verify(code: string): Promise<Record<string, unknown> | null>;
};

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let version = '';
const q = (text: string, params: unknown[] = []) =>
  database.client.query<Record<string, unknown>>(text, params);
// The API connects as elzero_api; fixtures are written as postgres.
async function api<T>(fn: () => Promise<T>) {
  await database.client.exec('set session authorization elzero_api');
  try {
    return await fn();
  } finally {
    await database.client.exec('set session authorization postgres');
  }
}
function store(): Store {
  const create = (databasePackage as Record<string, unknown>)
    .createCertificateStore;
  assert.equal(typeof create, 'function', 'createCertificateStore exported');
  const made = (create as (db: unknown) => Store)(database.db);
  for (const name of ['setShare', 'viewShared'] as const)
    assert.equal(typeof made[name], 'function', `store.${name}`);
  return made;
}
const sqlSet = (actor: unknown, enabled: unknown, code: unknown) =>
  api(
    async () =>
      (
        await q('select * from certificates_private.set_share($1, $2, $3)', [
          actor,
          enabled,
          code,
        ])
      ).rows,
  );
const sqlView = (code: unknown) =>
  api(
    async () =>
      (await q('select * from certificates_private.view_shared($1)', [code]))
        .rows,
  );
const sqlVerify = (code: unknown) =>
  api(
    async () =>
      (await q('select * from certificates_private.verify($1)', [code])).rows,
  );
const links = async (user?: string) =>
  (
    await q(
      user
        ? 'select certificate_id, user_id, share_code from public.certificate_public_links where user_id = $1'
        : 'select certificate_id, user_id, share_code from public.certificate_public_links',
      user ? [user] : [],
    )
  ).rows;
const messageOf = (error: unknown) =>
  `${(error as Error).message} ${((error as Error).cause as Error | undefined)?.message ?? ''}`;
const raises = (pattern: RegExp) => (error: unknown) =>
  pattern.test(messageOf(error));
const time = (value: unknown) => new Date(value as string).getTime();

// Sample codes. Share codes: 24 canonical characters; verification codes: 32.
const shareA = '0123456789abcdefghjkmnpq';
const shareB = 'rstvwxyz0123456789abcdef';
const shareC = 'zyxwvtsrqpnmkjhgfedcba98';
const shareD = 'ghjkmnpqrstvwxyz01234567';
const shareE = '89abcdefghjkmnpqrstvwxyz';
let codes = 0;
// A fresh 32-character verification code per certificate.
const nextVerification = () =>
  `${'0123456789abcdefghjkmnpqrstvwxyz'.slice(0, 28)}${(codes++)
    .toString(32)
    .padStart(4, '0')
    .replace(/[ilou]/g, (c) => ({ i: 'w', l: 'x', o: 'y', u: 'z' })[c] ?? c)}`;

async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
// A learner with an issued certificate, written as the owner.
async function learner(name = 'Eslam Bahaa') {
  const user = await newUser();
  const code = nextVerification();
  const id = (
    await q(
      `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
        values ($1, $2, $3, $4) returning id`,
      [user, version, code, name],
    )
  ).rows[0].id as string;
  return { user, id, code };
}
const revoke = (user: string) =>
  q(
    `update public.certificates set status = 'revoked', revoked_at = now()
      where user_id = $1`,
    [user],
  );

before(async () => {
  database = await createTestDatabase();
  const track = (
    await q("insert into public.tracks (key) values ('front-end') returning id")
  ).rows[0].id;
  version = (
    await q(
      "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
      [track],
    )
  ).rows[0].id as string;
});
after(() => database.close());

// --- AC5: on, on again, off, off again ---------------------------------------

test('AC5: set_share(actor, true, code) inserts one row with that code, the certificate id and the user id', async () => {
  const { user, id } = await learner();
  const before = Date.now();
  const rows = await sqlSet(user, true, shareA);
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['share_code', 'shared_at']);
  assert.equal(rows[0].share_code, shareA);
  assert.ok(Math.abs(time(rows[0].shared_at) - before) < 60_000);
  assert.deepEqual(await links(user), [
    { certificate_id: id, user_id: user, share_code: shareA },
  ]);
});

test('AC5: turning on again with another code returns the first row unchanged; off deletes it; off again is a no-op', async () => {
  const { user } = await learner();
  const first = await sqlSet(user, true, shareB);
  const again = await sqlSet(user, true, shareC);
  assert.equal(again.length, 1);
  assert.equal(again[0].share_code, shareB, 'the first code');
  assert.equal(time(again[0].shared_at), time(first[0].shared_at));
  assert.equal((await links(user)).length, 1);
  assert.equal(
    (
      await q(
        'select 1 from public.certificate_public_links where share_code = $1',
        [shareC],
      )
    ).rows.length,
    0,
  );
  // Round 5 (owner): turning off names the link the page showed.
  assert.deepEqual(await sqlSet(user, false, shareB), [], 'off returns 0 rows');
  assert.deepEqual(await links(user), []);
  assert.deepEqual(await sqlSet(user, false, shareB), [], 'off again');
  // Round 5 (owner): when enabled is false, the code is the expected current
  // link, required and canonical, so a bad one is refused.
  await assert.rejects(
    sqlSet(user, false, 'not a code'),
    raises(/certificates_invalid/),
  );
  assert.deepEqual(await links(user), []);
});

// --- AC6: off then on makes a new code -----------------------------------------

test('AC6: off then on returns a new code and the old code then gives 0 rows from view_shared', async () => {
  const { user } = await learner('Learner Alpha');
  await sqlSet(user, true, shareD);
  assert.equal((await sqlView(shareD)).length, 1);
  await sqlSet(user, false, shareD);
  const renewed = await sqlSet(user, true, shareE);
  assert.equal(renewed[0].share_code, shareE);
  assert.notEqual(renewed[0].share_code, shareD);
  assert.deepEqual(await sqlView(shareD), [], 'the old link never comes back');
  assert.equal((await sqlView(shareE)).length, 1);
  await sqlSet(user, false, shareE);
});

// --- AC7: refusals ---------------------------------------------------------------

test('AC7: set_share with no certificate raises certificates_not_found', async () => {
  const user = await newUser();
  for (const enabled of [true, false])
    await assert.rejects(
      sqlSet(user, enabled, shareA),
      raises(/certificates_not_found/),
      String(enabled),
    );
  await assert.rejects(
    sqlSet(randomUUID(), true, shareA),
    raises(/certificates_not_found/),
  );
});

test('AC7: turning on a revoked certificate with no link raises certificates_revoked and writes nothing', async () => {
  const { user } = await learner();
  await revoke(user);
  await assert.rejects(
    sqlSet(user, true, shareA.replace('0', 'z')),
    raises(/certificates_revoked/),
  );
  assert.deepEqual(await links(user), []);
});

test('AC7: for a revoked certificate with a link, turning on returns the link and turning off deletes it', async () => {
  const { user } = await learner();
  await sqlSet(user, true, shareC);
  await revoke(user);
  const again = await sqlSet(user, true, shareD);
  assert.equal(again.length, 1);
  assert.equal(again[0].share_code, shareC, 'the existing link');
  assert.deepEqual(await sqlSet(user, false, shareC), []);
  assert.deepEqual(await links(user), []);
  await assert.rejects(
    sqlSet(user, true, shareD),
    raises(/certificates_revoked/),
    'no new link once off',
  );
});

test('AC7: a null actor or enabled, or a bad code when enabling, raises certificates_invalid', async () => {
  const { user } = await learner();
  for (const [actor, enabled, code] of [
    [null, true, shareA],
    [null, false, null],
    [null, false, shareA],
    [user, null, shareA],
    // Round 5 (owner): turning off needs the canonical expected code.
    [user, false, null],
    [user, false, ''],
    [user, false, shareA.toUpperCase()],
    [user, false, '0123456789abcdefghjkmnpqrstvwxyz'],
    [user, true, null],
    [user, true, shareA.toUpperCase()],
    [user, true, shareA.slice(1)],
    [user, true, `${shareA}0`],
    [user, true, `u${shareA.slice(1)}`],
    [user, true, '0123456789abcdefghjkmnpqrstvwxyz'],
    [user, true, ''],
  ] as const)
    await assert.rejects(
      sqlSet(actor, enabled, code),
      raises(/certificates_invalid/),
      `${actor} ${enabled} ${code}`,
    );
  assert.deepEqual(await links(user), []);
});

test('AC7: a share code another learner holds raises certificates_code_conflict and writes nothing', async () => {
  const holder = await learner();
  const other = await learner();
  await sqlSet(holder.user, true, shareA.replace('1', 'y'));
  await assert.rejects(
    sqlSet(other.user, true, shareA.replace('1', 'y')),
    raises(/certificates_code_conflict/),
  );
  assert.deepEqual(await links(other.user), []);
  await sqlSet(holder.user, false, shareA.replace('1', 'y'));
});

// --- AC8: concurrency (single connection here; two connections in rls-smoke) ---

test('AC8: two concurrent enables for one learner leave one row and return the same code', async () => {
  const { user } = await learner();
  const results = await api(() =>
    Promise.all([
      store().setShare(user, true, shareB.replace('r', 'p')),
      store().setShare(user, true, shareC.replace('z', 'p')),
    ]),
  );
  assert.ok(results[0] && results[1]);
  assert.equal(results[0].shareCode, results[1].shareCode);
  assert.equal((await links(user)).length, 1);
});

test('AC8: an enable and a revocation end consistent in either order', async () => {
  // Revoked first: no link and a revoked refusal.
  const first = await learner();
  await revoke(first.user);
  await assert.rejects(
    api(() => store().setShare(first.user, true, shareD.replace('g', 'p'))),
    { code: 'revoked' },
  );
  assert.deepEqual(await links(first.user), []);
  // Enabled first: the link stays and shows the revoked shape.
  const second = await learner();
  const share = await api(() =>
    store().setShare(second.user, true, shareE.replace('8', 'p')),
  );
  assert.ok(share);
  await revoke(second.user);
  const rows = await sqlView(share.shareCode);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'revoked');
});

// --- AC9: view_shared ------------------------------------------------------------

test('AC9: view_shared shows status, name and issue date for an active certificate, with null revoked_at', async () => {
  const { user } = await learner('إسلام بهاء');
  await sqlSet(user, true, 'mnpqrstvwxyz0123456789ab');
  const rows = await sqlView('mnpqrstvwxyz0123456789ab');
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    'issued_at',
    'printed_name',
    'revoked_at',
    'status',
  ]);
  assert.equal(rows[0].status, 'active');
  assert.equal(rows[0].printed_name, 'إسلام بهاء');
  assert.ok(rows[0].issued_at);
  assert.equal(rows[0].revoked_at, null);
});

test('AC9: view_shared withholds name and issue date once revoked and gives the revocation date', async () => {
  const { user } = await learner('Learner Bravo');
  await sqlSet(user, true, 'npqrstvwxyz0123456789abc');
  await revoke(user);
  const rows = await sqlView('npqrstvwxyz0123456789abc');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'revoked');
  assert.equal(rows[0].printed_name, null);
  assert.equal(rows[0].issued_at, null);
  assert.ok(rows[0].revoked_at);
});

test('AC9: unknown, turned off, verification-length and non-canonical codes give 0 rows; a share code given to verify gives 0 rows', async () => {
  const { user, code } = await learner();
  await sqlSet(user, true, 'pqrstvwxyz0123456789abcd');
  for (const bad of [
    'qrstvwxyz0123456789abcde',
    'PQRSTVWXYZ0123456789ABCD',
    ' pqrstvwxyz0123456789abcd',
    'pqrstvwxyz0123456789abc',
    'pqrstvwxyz0123456789abcd0',
    code,
    '',
    null,
    "pqrstvwxyz0123456789abcd'; delete from public.certificate_public_links; --",
  ])
    assert.deepEqual(await sqlView(bad), [], JSON.stringify(bad));
  assert.deepEqual(
    await sqlVerify('pqrstvwxyz0123456789abcd'),
    [],
    'a share code is not a verification code',
  );
  assert.equal((await sqlVerify(code)).length, 1, 'verify by code still works');
  await sqlSet(user, false, 'pqrstvwxyz0123456789abcd');
  assert.deepEqual(await sqlView('pqrstvwxyz0123456789abcd'), [], 'turned off');
  assert.equal((await sqlVerify(code)).length, 1, 'verify works when off');
});

// --- AC10: account deletion -------------------------------------------------------

test('AC10: deleting the learner deletes the link and its code then gives 0 rows', async () => {
  const { user } = await learner();
  await sqlSet(user, true, 'qrstvwxyz0123456789abcde');
  assert.equal((await sqlView('qrstvwxyz0123456789abcde')).length, 1);
  await q('delete from auth.users where id = $1', [user]);
  assert.deepEqual(await links(user), []);
  assert.deepEqual(await sqlView('qrstvwxyz0123456789abcde'), []);
});

// --- AC11: the store -----------------------------------------------------------------

test('AC11: get returns share null when off and { shareCode, sharedAt } when on', async () => {
  const { user, code } = await learner();
  const off = await api(() => store().get(user));
  assert.ok(off);
  assert.equal(off.verificationCode, code);
  assert.ok('share' in off, 'get returns a share field');
  assert.equal(off.share, null);
  const set = await api(() =>
    store().setShare(user, true, 'rstvwxyz0123456789abcdef'),
  );
  assert.ok(set);
  assert.deepEqual(Object.keys(set).sort(), ['shareCode', 'sharedAt']);
  assert.equal(set.shareCode, 'rstvwxyz0123456789abcdef');
  assert.ok(set.sharedAt instanceof Date, 'sharedAt is a Date');
  const on = await api(() => store().get(user));
  const share = on?.share as Share | null;
  assert.ok(share);
  assert.deepEqual(Object.keys(share).sort(), ['shareCode', 'sharedAt']);
  assert.equal(share.shareCode, 'rstvwxyz0123456789abcdef');
  assert.ok(share.sharedAt instanceof Date);
  assert.equal(time(share.sharedAt), time(set.sharedAt));
  // The record carries no ids.
  assert.deepEqual(Object.keys(on ?? {}).sort(), [
    'issuedAt',
    'printedName',
    'revokedAt',
    'share',
    'status',
    'verificationCode',
  ]);
  assert.equal(
    await api(() => store().setShare(user, false, 'rstvwxyz0123456789abcdef')),
    null,
    'off resolves to null',
  );
  assert.equal((await api(() => store().get(user)))?.share, null);
  assert.equal(await api(() => store().get(randomUUID())), null);
});

test("AC11: get reads the link with the learner's own RLS context, never another learner's", async () => {
  const a = await learner();
  const b = await learner();
  await sqlSet(a.user, true, 'stvwxyz0123456789abcdefg');
  assert.equal(
    ((await api(() => store().get(a.user)))?.share as Share).shareCode,
    'stvwxyz0123456789abcdefg',
  );
  assert.equal((await api(() => store().get(b.user)))?.share, null);
  // The share read goes through RLS in the same transaction as the certificate.
  const src = (await import('node:fs')).readFileSync(
    new URL('./certificates.ts', import.meta.url),
    'utf8',
  );
  assert.match(src, /certificates_private\.set_share\(/);
  assert.match(src, /certificates_private\.view_shared\(/);
  assert.match(src, /shareCodePattern/);
});

test('AC11: setShare maps not_found, revoked, invalid and code_conflict', async () => {
  const none = await newUser();
  await assert.rejects(
    api(() => store().setShare(none, true, 'tvwxyz0123456789abcdefgh')),
    { code: 'not_found' },
  );
  await assert.rejects(
    api(() => store().setShare(none, false, 'tvwxyz0123456789abcdefgh')),
    {
      code: 'not_found',
    },
  );
  const revoked = await learner();
  await revoke(revoked.user);
  await assert.rejects(
    api(() => store().setShare(revoked.user, true, 'tvwxyz0123456789abcdefgh')),
    { code: 'revoked' },
  );
  const holder = await learner();
  const other = await learner();
  await api(() =>
    store().setShare(holder.user, true, 'vwxyz0123456789abcdefghj'),
  );
  await assert.rejects(
    api(() => store().setShare(other.user, true, 'vwxyz0123456789abcdefghj')),
    { code: 'code_conflict' },
  );
  for (const bad of [
    null,
    'VWXYZ0123456789ABCDEFGHJ',
    'not-a-code',
    '0123456789abcdefghjkmnpqrstvwxyz',
  ])
    for (const enabled of [true, false])
      await assert.rejects(
        api(() => store().setShare(other.user, enabled, bad)),
        { code: 'invalid' },
        `${enabled} ${String(bad)}`,
      );
  assert.deepEqual(await links(other.user), []);
});

test('AC11: a bad user id throws; a non-canonical code makes no SQL call', async () => {
  await assert.rejects(
    api(() => store().setShare('not-a-uuid', true, 'wxyz0123456789abcdefghjk')),
  );
  await assert.rejects(api(() => store().setShare('not-a-uuid', false, null)));
  // A store over a database handle that fails every query: nothing is run.
  const create = (databasePackage as Record<string, unknown>)
    .createCertificateStore as (db: unknown) => Store;
  let queries = 0;
  const counting = new Proxy(database.db as object, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        queries++;
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  const counted = create(counting);
  for (const bad of [
    'WXYZ0123456789ABCDEFGHJK',
    ' wxyz0123456789abcdefghjk',
    'wxyz0123456789abcdefghj',
    '0123456789abcdefghjkmnpqrstvwxyz',
    '',
    'x'.repeat(10_000),
  ])
    assert.equal(await counted.viewShared(bad), null, bad);
  await assert.rejects(counted.setShare(randomUUID(), true, 'nope'), {
    code: 'invalid',
  });
  // Round 5: turning off checks the expected code before any SQL too.
  for (const bad of [null, 'nope', 'WXYZ0123456789ABCDEFGHJK'])
    await assert.rejects(counted.setShare(randomUUID(), false, bad), {
      code: 'invalid',
    });
  assert.equal(queries, 0, 'no SQL for a non-canonical code');
});

test('AC11: viewShared returns the verify shapes', async () => {
  const active = await learner('Learner Charlie');
  await sqlSet(active.user, true, 'xyz0123456789abcdefghjkm');
  const shown = await api(() => store().viewShared('xyz0123456789abcdefghjkm'));
  assert.ok(shown);
  assert.deepEqual(Object.keys(shown).sort(), [
    'issuedAt',
    'printedName',
    'status',
  ]);
  assert.equal(shown.status, 'active');
  assert.equal(shown.printedName, 'Learner Charlie');
  assert.ok(shown.issuedAt instanceof Date);
  await revoke(active.user);
  const revoked = await api(() =>
    store().viewShared('xyz0123456789abcdefghjkm'),
  );
  assert.ok(revoked);
  assert.deepEqual(Object.keys(revoked).sort(), ['revokedAt', 'status']);
  assert.equal(revoked.status, 'revoked');
  assert.ok(revoked.revokedAt instanceof Date);
  assert.equal(
    await api(() => store().viewShared('yz0123456789abcdefghjkmn')),
    null,
  );
});

test('AC11: store errors carry no user id or database detail', async () => {
  const user = await newUser();
  const error = await api(() =>
    store().setShare(user, true, 'z0123456789abcdefghjkmnp'),
  ).catch((e: unknown) => e as Error);
  assert.ok(error instanceof Error);
  assert.equal((error as Error & { code?: string }).code, 'not_found');
  assert.equal(error.message.includes(user), false);
  assert.equal(String(error.stack).includes(user), false);
  assert.equal(error.message.includes('z0123456789abcdefghjkmnp'), false);
});

test('AC11 (round 2): with execute revoked from elzero_api (the §3.5 stop), setShare and viewShared fail as unavailable; verify still works', async () => {
  const learnerRow = await learner('Learner Delta');
  const on = 'p0q1r2s3t4v5w6x7y8z9abcd';
  await sqlSet(learnerRow.user, true, on);
  const functions =
    'certificates_private.set_share(uuid, boolean, text), certificates_private.view_shared(text)';
  await q(`revoke execute on function ${functions} from elzero_api`);
  try {
    for (const enabled of [true, false])
      await assert.rejects(
        api(() =>
          store().setShare(
            learnerRow.user,
            enabled,
            enabled ? 'k0m1n2p3q4r5s6t7v8w9x0yz' : on,
          ),
        ),
        { code: 'unavailable' },
        String(enabled),
      );
    const error = await api(() => store().viewShared(on)).catch(
      (e: unknown) => e as Error,
    );
    assert.ok(error instanceof Error);
    assert.equal((error as Error & { code?: string }).code, 'unavailable');
    assert.equal(error.message.includes(on), false, 'no code in message');
    const verified = await api(() => store().verify(learnerRow.code));
    assert.equal(verified?.status, 'active', 'verification by code untouched');
  } finally {
    await q(`grant execute on function ${functions} to elzero_api`);
  }
  assert.equal(
    (await api(() => store().viewShared(on)))?.status,
    'active',
    'granting again turns sharing back on',
  );
});

// --- Round 5 (owner): turning off retires only the link the page showed --------

test('round 5: off with the stored code deletes the link; off with another canonical code raises certificates_share_changed and changes nothing', async () => {
  const { user } = await learner();
  const shown = 'b0c1d2e3f4g5h6j7k8m9n0pq';
  const newer = 'c1d2e3f4g5h6j7k8m9n0pqrs';
  await sqlSet(user, true, shown);
  // Another tab turned the link off and on again: a newer link is stored.
  await sqlSet(user, false, shown);
  await sqlSet(user, true, newer);
  // The page still shows the first link: turning off is refused.
  await assert.rejects(
    sqlSet(user, false, shown),
    raises(/certificates_share_changed/),
  );
  assert.equal((await links(user))[0]?.share_code, newer, 'link kept');
  assert.equal((await sqlView(newer)).length, 1, 'still public');
  // The store reports it as share_changed, with no code in the message.
  const error = await api(() => store().setShare(user, false, shown)).catch(
    (e: unknown) => e as Error,
  );
  assert.ok(error instanceof Error);
  assert.equal((error as Error & { code?: string }).code, 'share_changed');
  assert.equal(error.message.includes(shown), false);
  assert.equal(error.message.includes(newer), false);
  assert.equal((await links(user)).length, 1);
  // The link the page shows now is retired.
  assert.equal(await api(() => store().setShare(user, false, newer)), null);
  assert.deepEqual(await links(user), []);
  assert.deepEqual(await sqlView(newer), []);
});

test('round 5: off with no link stays a no-op success whatever canonical code is named; no certificate is still not_found', async () => {
  const { user } = await learner();
  assert.deepEqual(await sqlSet(user, false, shareA), []);
  assert.equal(
    await api(() => store().setShare(user, false, shareB)),
    null,
    'no link: null, not share_changed',
  );
  assert.deepEqual(await links(user), []);
  const none = await newUser();
  await assert.rejects(
    sqlSet(none, false, shareA),
    raises(/certificates_not_found/),
  );
});

test('round 5: a revoked certificate with a link can still be turned off, only with the shown code', async () => {
  const { user } = await learner();
  const shown = 'd2e3f4g5h6j7k8m9n0pqrstv';
  await sqlSet(user, true, shown);
  await revoke(user);
  await assert.rejects(
    sqlSet(user, false, shareC),
    raises(/certificates_share_changed/),
  );
  assert.equal((await links(user)).length, 1);
  assert.deepEqual(await sqlSet(user, false, shown), []);
  assert.deepEqual(await links(user), []);
});

const readMigration = () =>
  readFileSync(`${migrationsFolder}/0033_certificate_public_links.sql`, 'utf8');

test('round 5: the migration documents the expected code for turning off', () => {
  const src = readMigration();
  assert.match(src, /certificates_share_changed/);
  assert.match(
    src,
    /set_share\(actor uuid, enabled boolean, code text\)/,
    'the signature is unchanged',
  );
});

// --- Round 5 (owner): issuing does not depend on certificate_public_links ---------

test('round 5: find reads only the certificate (no share field) and returns null without one', async () => {
  const { user, code } = await learner('Learner Echo');
  await sqlSet(user, true, 'e3f4g5h6j7k8m9n0pqrstvwx');
  const found = await api(() => store().find(user));
  assert.ok(found);
  assert.deepEqual(Object.keys(found).sort(), [
    'issuedAt',
    'printedName',
    'revokedAt',
    'status',
    'verificationCode',
  ]);
  assert.equal(found.verificationCode, code);
  assert.equal(found.printedName, 'Learner Echo');
  assert.equal(found.status, 'active');
  assert.ok(found.issuedAt instanceof Date);
  assert.equal(found.revokedAt, null);
  assert.equal(await api(() => store().find(randomUUID())), null);
  await assert.rejects(api(() => store().find('not-a-uuid')));
  await sqlSet(user, false, 'e3f4g5h6j7k8m9n0pqrstvwx');
});

test('round 5: before 0033 exists, find still reads the certificate while get fails', async () => {
  // A separate database without certificate_public_links, as in the deploy
  // window before the owner applies 0033.
  const early = await createTestDatabase();
  try {
    const run = (text: string, params: unknown[] = []) =>
      early.client.query<Record<string, unknown>>(text, params);
    const track = (
      await run(
        "insert into public.tracks (key) values ('front-end') returning id",
      )
    ).rows[0].id;
    const content = (
      await run(
        "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
        [track],
      )
    ).rows[0].id;
    const user = randomUUID();
    await run('insert into auth.users (id) values ($1)', [user]);
    await run(
      `insert into public.certificates (user_id, content_version_id, verification_code, printed_name)
        values ($1, $2, $3, 'Learner Foxtrot')`,
      [user, content, nextVerification()],
    );
    await run('drop table public.certificate_public_links cascade');
    const create = (databasePackage as Record<string, unknown>)
      .createCertificateStore as (db: unknown) => Store;
    const earlyStore = create(early.db);
    await early.client.exec('set session authorization elzero_api');
    try {
      const found = await earlyStore.find(user);
      assert.equal(found?.printedName, 'Learner Foxtrot');
      await assert.rejects(earlyStore.get(user), 'get reads the link table');
    } finally {
      await early.client.exec('set session authorization postgres');
    }
  } finally {
    await early.close();
  }
});

// --- #176 AC10, AC15: setShare is bounded by local timeouts; no schema change ---
// Spec: .abdy/jobs/176/spec.md (case 3). setShare runs set_share inside a
// transaction that first sets `set local statement_timeout` and `set local
// lock_timeout` to a named constant below the web timeout (3000 ms); a
// cancelled call (SQLSTATE 57014 or 55P03) rolls back and is
// CertificateError 'timeout'. The fixtures below are test-only triggers on
// certificate_public_links, written as the owner and dropped after: one
// records the timeouts in force while set_share writes, one raises the
// SQLSTATE a timeout raises. set_share and view_shared are not changed.

const webTimeoutMs = 3000;
/** A Postgres duration setting ('0', '2s', '1500ms', '1min') in ms. */
function settingMs(value: unknown): number {
  const m = /^(\d+)\s*(ms|s|min)?$/.exec(String(value).trim());
  assert.ok(m, `a duration: ${String(value)}`);
  const n = Number(m[1]);
  return m[2] === 'min' ? n * 60_000 : m[2] === 's' ? n * 1000 : n;
}
const show = async (name: string) =>
  (await q(`select current_setting('${name}') as value`)).rows[0]!.value;
/** Runs `fn` with a trigger on certificate_public_links, then drops it. */
async function withLinkTrigger<T>(body: string, fn: () => Promise<T>) {
  await q(`create table if not exists public.share_timeout_probe (
      op text, statement_timeout text, lock_timeout text)`);
  await q('truncate public.share_timeout_probe');
  await q(`create or replace function public.share_timeout_fixture()
      returns trigger language plpgsql security definer set search_path = ''
      as $$ begin ${body} return null; end $$`);
  await q(`create trigger share_timeout_fixture
      after insert or delete on public.certificate_public_links
      for each row execute function public.share_timeout_fixture()`);
  try {
    return await fn();
  } finally {
    await q(
      'drop trigger share_timeout_fixture on public.certificate_public_links',
    );
    await q('drop function public.share_timeout_fixture()');
  }
}

test('#176 AC10: setShare sets local statement and lock timeouts below the web timeout while set_share writes, and they do not leak', async () => {
  const row = await learner('Learner Echo');
  const code = 'a1b2c3d4e5f6g7h8j9k0mnpq';
  const before = {
    statement: await show('statement_timeout'),
    lock: await show('lock_timeout'),
  };
  const probes = await withLinkTrigger(
    `insert into public.share_timeout_probe values (tg_op,
       current_setting('statement_timeout'), current_setting('lock_timeout'));`,
    async () => {
      await api(() => store().setShare(row.user, true, code));
      await api(() => store().setShare(row.user, false, code));
      return (await q('select * from public.share_timeout_probe')).rows;
    },
  );
  assert.deepEqual(
    probes.map((p) => p.op),
    ['INSERT', 'DELETE'],
    'both writes seen',
  );
  for (const probe of probes) {
    for (const name of ['statement_timeout', 'lock_timeout'] as const) {
      const ms = settingMs(probe[name]);
      assert.ok(ms > 0, `${String(probe.op)}: ${name} is set`);
      assert.ok(
        ms < webTimeoutMs,
        `${String(probe.op)}: ${name} below the web timeout`,
      );
    }
  }
  // `set local` inside the transaction: nothing stays on the connection.
  assert.equal(await show('statement_timeout'), before.statement);
  assert.equal(await show('lock_timeout'), before.lock);
});

for (const [sqlstate, name] of [
  ['57014', 'query_canceled'],
  ['55P03', 'lock_not_available'],
] as const)
  test(`#176 AC10: a set_share cancelled with SQLSTATE ${sqlstate} rolls back and is CertificateError 'timeout'`, async () => {
    const row = await learner('Learner Foxtrot');
    const kept = 'b2c3d4e5f6g7h8j9k0mnpqr1';
    const fresh = 'c3d4e5f6g7h8j9k0mnpqr1s2';
    await withLinkTrigger(
      `raise exception 'cancelled by the fixture' using errcode = '${name}';`,
      async () => {
        // Enabling: the inserted row is rolled back.
        const on = await api(() =>
          store().setShare(row.user, true, fresh),
        ).catch((e: unknown) => e as Error);
        assert.ok(on instanceof Error, 'enable rejects');
        assert.equal((on as Error & { code?: string }).code, 'timeout');
        assert.ok(
          on instanceof databasePackage.CertificateError,
          'a CertificateError',
        );
        assert.equal(on.message.includes(row.user), false, 'no user id');
        assert.equal(on.message.includes(fresh), false, 'no code');
        assert.deepEqual(await links(row.user), [], 'nothing inserted');
      },
    );
    // Disabling: the deleted row is rolled back.
    await sqlSet(row.user, true, kept);
    await withLinkTrigger(
      `raise exception 'cancelled by the fixture' using errcode = '${name}';`,
      async () => {
        await assert.rejects(
          api(() => store().setShare(row.user, false, kept)),
          { code: 'timeout' },
        );
        assert.equal(
          (await links(row.user))[0]?.share_code,
          kept,
          'the link is still there',
        );
      },
    );
    // The connection is usable afterwards, with no timeout left on it.
    await api(() => store().setShare(row.user, false, kept));
    assert.deepEqual(await links(row.user), []);
    assert.equal(settingMs(await show('statement_timeout')), 0);
    assert.equal(settingMs(await show('lock_timeout')), 0);
  });

test('#176 AC10: other failures keep their kinds inside the transaction', async () => {
  const none = await newUser();
  await assert.rejects(
    api(() => store().setShare(none, true, 'd4e5f6g7h8j9k0mnpqr1s2t3')),
    { code: 'not_found' },
  );
  const revoked = await learner();
  await revoke(revoked.user);
  await assert.rejects(
    api(() => store().setShare(revoked.user, true, 'd4e5f6g7h8j9k0mnpqr1s2t3')),
    { code: 'revoked' },
  );
});

// sha256 of migration 0033 as on main db0af52 (applied; never edited).
const migration0033Sha256 =
  '9d63e1d5c571fc383e61d0445ce485b03bb94de49c9ad30b59d8e2de36454cae';

test('#176 AC15: no migration changes set_share, view_shared, their grants or the links table; 0033 is unchanged', async () => {
  const { createHash } = await import('node:crypto');
  const { readdirSync } = await import('node:fs');
  const folder = migrationsFolder;
  const file0033 = readFileSync(
    `${folder}/0033_certificate_public_links.sql`,
    'utf8',
  );
  assert.equal(
    createHash('sha256').update(file0033).digest('hex'),
    migration0033Sha256,
    '0033 is not edited',
  );
  const later = readdirSync(folder).filter(
    (name) => /^\d{4}_.*\.sql$/.test(name) && Number(name.slice(0, 4)) > 33,
  );
  for (const name of later)
    assert.doesNotMatch(
      readFileSync(`${folder}/${name}`, 'utf8'),
      /set_share|view_shared|certificate_public_links|certificates_private/i,
      `${name} leaves sharing alone`,
    );
});
