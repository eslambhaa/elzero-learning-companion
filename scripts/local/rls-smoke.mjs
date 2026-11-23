// LOCAL RLS smoke test (not part of `pnpm test`). Signs in both seeded
// learners and checks, through PostgREST with each learner's own token, that
// neither can read the other's rows. Exits non-zero on any leak.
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

const tables = [
  { name: 'profiles', ownRowRequired: true },
  { name: 'user_preferences', ownRowRequired: true },
  { name: 'lesson_progress', ownRowRequired: false },
  { name: 'assignment_submissions', ownRowRequired: false },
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

async function check() {
  for (const [me, other] of [
    ['A', 'B'],
    ['B', 'A'],
  ]) {
    const mine = session[me].userId;
    for (const { name, ownRowRequired } of tables) {
      const res = await authFetch(stack, `/rest/v1/${name}?select=user_id`, {
        bearer: session[me].accessToken,
      });
      if (res.status !== 200) {
        // Denied outright (no grant): nothing can leak.
        report(
          !ownRowRequired,
          `${me} -> ${name}: HTTP ${res.status} (no client access)`,
        );
        continue;
      }
      const rows = Array.isArray(res.body) ? res.body : [];
      const foreign = rows.filter((r) => r.user_id !== mine).length;
      report(foreign === 0, `${me} -> ${name}: ${foreign} rows of ${other}`);
      if (ownRowRequired) {
        report(
          rows.some((r) => r.user_id === mine),
          `${me} -> ${name}: own row visible`,
        );
      }
    }
  }
}

const policy = 'zz_local_smoke_force_leak';
const owner = forceLeak ? sqlClient(stack.dbUrl) : null;
try {
  if (owner) {
    await owner.unsafe(
      `create policy ${policy} on public.profiles for select to authenticated using (true)`,
    );
    console.log('forced leak: temporary permissive policy on public.profiles');
  }
  await check();
} finally {
  if (owner) {
    await owner.unsafe(`drop policy if exists ${policy} on public.profiles`);
    await owner.end();
  }
}

if (failures > 0) {
  console.error(`${failures} check(s) failed.`);
  process.exit(1);
}
console.log('RLS smoke passed: no cross-learner reads.');
