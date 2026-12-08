// LOCAL RLS smoke test (not part of `pnpm test`). Signs in both seeded
// learners and checks, through PostgREST with each learner's own token, that
// neither can read the other's rows, and that the seeded rows of both exist
// (so the check is not vacuous). Exits non-zero on any leak or missing row.
//
// `--force-leak` adds a temporary permissive policy on public.profiles (local
// database only) to prove the check fails; the policy is always dropped.
import {
  authFetch,
  fail,
  learners,
  localStack,
  readEnvFile,
  seedFile,
  signIn,
  sqlClient,
} from './lib.mjs';

// Every table must hold seeded rows of both learners, otherwise a missing
// leak would prove nothing. `ownerCount` tables are also counted through the
// owner connection (their owner policy allows it).
const tables = [
  { name: 'profiles', ownerCount: false },
  { name: 'user_preferences', ownerCount: false },
  { name: 'lesson_progress', ownerCount: true },
  { name: 'assignment_submissions', ownerCount: true },
  { name: 'xp_ledger', ownerCount: true },
];
const forceLeak = process.argv.includes('--force-leak');

const stack = localStack();
const creds = readEnvFile(seedFile);
const session = {};
for (const { label, email } of learners) {
  const pass = creds[`LEARNER_${label}_PASSWORD`];
  if (!pass) fail('no seeded credentials. Run `pnpm local:seed` first.');
  session[label] = await signIn(stack, email, pass);
}

let failures = 0;
function report(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures += 1;
}

// Tokens must be asymmetric (the API rejects HS256).
const header = JSON.parse(
  Buffer.from(session.A.accessToken.split('.')[0], 'base64url').toString(),
);
report(
  header.alg === 'ES256' || header.alg === 'RS256',
  `access token signed with ${header.alg}`,
);

async function check(owner) {
  for (const { name, ownerCount } of tables) {
    if (!ownerCount) continue;
    for (const { label } of learners) {
      // Table names come from the fixed list above, never from input.
      const [row] = await owner.unsafe(
        `select count(*)::int as n from public.${name} where user_id = $1`,
        [session[label].userId],
      );
      report(row.n > 0, `owner sees ${row.n} ${name} rows of ${label}`);
    }
  }
  for (const [me, other] of [
    ['A', 'B'],
    ['B', 'A'],
  ]) {
    const mine = session[me].userId;
    for (const { name } of tables) {
      const res = await authFetch(stack, `/rest/v1/${name}?select=user_id`, {
        bearer: session[me].accessToken,
      });
      if (res.status !== 200) {
        report(
          false,
          `${me} -> ${name}: HTTP ${res.status}, cannot read own rows`,
        );
        continue;
      }
      const rows = Array.isArray(res.body) ? res.body : [];
      const foreign = rows.filter((r) => r.user_id !== mine).length;
      report(foreign === 0, `${me} -> ${name}: ${foreign} rows of ${other}`);
      report(
        rows.some((r) => r.user_id === mine),
        `${me} -> ${name}: own row visible`,
      );
    }
  }
}

// xp_ledger (B027): learners cannot write it, and through its functions a
// repeated award adds nothing and one reversal restores the balance. The
// owner checks run in a transaction that is always rolled back.
async function checkXp(owner) {
  const mine = session.A.userId;
  for (const [method, query] of [
    ['POST', ''],
    ['PATCH', `?user_id=eq.${mine}`],
    ['DELETE', `?user_id=eq.${mine}`],
  ]) {
    const res = await authFetch(stack, `/rest/v1/xp_ledger${query}`, {
      method,
      bearer: session.A.accessToken,
      body:
        method === 'DELETE'
          ? undefined
          : JSON.stringify({ user_id: mine, xp: 1000 }),
    });
    report(res.status >= 400, `A ${method} xp_ledger: HTTP ${res.status}`);
  }
  const rollback = new Error('rollback');
  await owner
    .begin(async (tx) => {
      const sum = async () =>
        Number(
          (
            await tx`select coalesce(sum(xp), 0)::int as n from public.xp_ledger
              where user_id = ${mine}`
          )[0].n,
        );
      const start = await sum();
      const award = () =>
        tx`select xp_private.award(${mine}, 'project_accepted', 'smoke-xp', 1, 60) as r`;
      report((await award())[0].r === 'awarded', 'first award is awarded');
      report((await award())[0].r === 'duplicate', 'repeated award is a no-op');
      const [{ id }] = await tx`select id from public.xp_ledger
        where user_id = ${mine} and source_id = 'smoke-xp' and entry_kind = 'award'`;
      const reverse = () =>
        tx`select xp_private.reverse(${mine}, ${id}, 'smoke', ${session.B.userId}) as r`;
      report((await reverse())[0].r === 'reversed', 'award is reversed');
      report(
        (await reverse())[0].r === 'already_reversed',
        'second reversal is refused',
      );
      report((await sum()) === start, 'reversal restores the balance');
      throw rollback;
    })
    .catch((error) => {
      if (error !== rollback) throw error;
    });
}

const policy = 'zz_local_smoke_force_leak';
const owner = sqlClient(stack.dbUrl);
try {
  if (forceLeak) {
    // Drop first so a policy left by an interrupted run cannot break this one.
    await owner.unsafe(`drop policy if exists ${policy} on public.profiles`);
    await owner.unsafe(
      `create policy ${policy} on public.profiles for select to authenticated using (true)`,
    );
    console.log('forced leak: temporary permissive policy on public.profiles');
  }
  await check(owner);
  await checkXp(owner);
} finally {
  if (forceLeak) {
    await owner.unsafe(`drop policy if exists ${policy} on public.profiles`);
  }
  await owner.end();
}

if (failures > 0) {
  console.error(`${failures} check(s) failed.`);
  process.exit(1);
}
console.log('RLS smoke passed: no cross-learner reads.');
