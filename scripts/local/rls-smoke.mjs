// LOCAL RLS smoke test (not part of `pnpm test`). Signs in both seeded
// learners and checks, through PostgREST with each learner's own token, that
// neither can read the other's rows, and that the seeded rows of both exist
// (so the check is not vacuous). Exits non-zero on any leak or missing row.
//
// It also checks the certificates table (#36, 36a): learners cannot write it,
// and two concurrent issues on two real API-role connections leave one row
// with one code. That case needs a reachable 100% Full Track on the local
// published Front-End version; learner A's missing completions are added for
// the check and removed afterwards, with the certificate.
//
// Admin roles (#37, 37a): two concurrent grants of one role to one target on
// two real API-role connections give one `changed`, one `unchanged` and one
// audit row. Learner B is made admin for the check through the owner SQL and
// the grants are revoked afterwards; the audit rows stay (append-only).
//
// Grading queue (#37, 37b): two reviewers starting the same needs_review check
// job on two real API-role connections give one claimed review and one
// `review_conflict`. The job belongs to a temporary account with a copy of
// learner A's seeded submission; both learners are made reviewers for the
// check. Deleting the temporary account removes its submission, job and
// review; reviewer grants made here are revoked (their audit rows stay).
//
// Admin actions (#37, 37c): two concurrent XP reversals of one award, and two
// concurrent certificate revocations, on two real API-role connections give
// one `reversed` (or `revoked`), one `unchanged`, one compensating ledger row
// and one audit row each. The award and the certificate belong to a temporary
// account; learner B is made admin for the check through the owner SQL and
// revoked afterwards. Deleting the temporary account removes its ledger rows
// and certificate; the audit rows stay (append-only).
//
// Notifications (#38, 38a): through PostgREST a learner cannot write any of
// the three tables (switches and consent events change only through the
// API), and reads of the three tables return no row of the other learner or
// of a temporary account. The owner seeds one preference row and one notice
// per learner and the temporary account's rows, and removes them after.
//
// Analytics (#39, 39a): only elzero_api uses analytics_private and executes
// its three public functions; no client role executes a helper. Through
// PostgREST a learner cannot call them, and on a real API-role connection a
// learner actor gets admin_forbidden and a min_cell below 5 analytics_invalid.
// Learner B is made admin for the check through the owner SQL and revoked
// afterwards; the result holds no user id. Nothing is written by the reads.
//
// Code drafts (#126): through PostgREST a learner cannot write the drafts
// table (drafts change only through the API's save_draft) or call
// save_draft, and reads return only their own rows. The owner seeds one
// draft per learner and one for a temporary account, and removes them after.
//
// Certificate share links (#128, 36c): through PostgREST a learner cannot
// write certificate_public_links or call set_share, reads only their own
// row, and anon reads nothing. On two real API-role connections two
// concurrent enables leave one row with one code, and an enable racing an
// owner revocation ends consistent (refused with no link, or a link that
// view_shared shows as revoked). Fixture certificates and links are removed
// after; the temporary accounts cascade.
//
// `--force-leak` adds a temporary permissive policy on public.profiles (local
// database only) to prove the check fails; the policy is always dropped.
import { randomBytes } from 'node:crypto';
import {
  apiRoleUrl,
  authFetch,
  dbFile,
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

// A fresh canonical certificate code (Crockford base32 of 20 random bytes);
// 15 bytes give a share code (#128).
function freshCode(byteCount = 20) {
  const alphabet = '0123456789abcdefghjkmnpqrstvwxyz';
  let bits = 0;
  let buffer = 0;
  let out = '';
  for (const byte of randomBytes(byteCount)) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += alphabet[(buffer >> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  return out;
}

// certificates (#36, 36a): no learner write through PostgREST, own-row reads
// only, and one row for two concurrent issues on two API-role connections.
async function checkCertificates(owner) {
  const mine = session.A.userId;
  for (const [method, query] of [
    ['POST', ''],
    ['PATCH', `?user_id=eq.${mine}`],
    ['DELETE', `?user_id=eq.${mine}`],
  ]) {
    const res = await authFetch(stack, `/rest/v1/certificates${query}`, {
      method,
      bearer: session.A.accessToken,
      body:
        method === 'DELETE'
          ? undefined
          : JSON.stringify({ user_id: mine, printed_name: 'Self Issued' }),
    });
    report(res.status >= 400, `A ${method} certificates: HTTP ${res.status}`);
  }
  for (const [me, other] of [
    ['A', 'B'],
    ['B', 'A'],
  ]) {
    const res = await authFetch(stack, '/rest/v1/certificates?select=user_id', {
      bearer: session[me].accessToken,
    });
    const rows = Array.isArray(res.body) ? res.body : [];
    const foreign = rows.filter((r) => r.user_id !== session[me].userId);
    report(
      res.status === 200 && foreign.length === 0,
      `${me} -> certificates: HTTP ${res.status}, ${foreign.length} rows of ${other}`,
    );
  }

  const [{ s: structure }] =
    await owner`select progress_read.version_structure() as s`;
  const stages = structure?.stages ?? [];
  const required = stages.reduce(
    (n, st) =>
      n +
      Number(st.lessons) +
      Number(st.assignments) +
      (st.quiz === 'available' ? 1 : 0),
    0,
  );
  if (
    !structure ||
    required === 0 ||
    stages.some((st) => st.quiz === 'available')
  ) {
    report(
      false,
      'certificate concurrency: no published Front-End version where 100% is reachable (import one without available quizzes)',
    );
    return;
  }
  const [held] =
    await owner`select 1 from public.certificates where user_id = ${mine}`;
  if (held) {
    report(
      false,
      'certificate concurrency: learner A already has a certificate',
    );
    return;
  }
  const versionId = structure.versionId;
  const apiPass =
    process.env.ELZERO_API_DB_PASSWORD ||
    readEnvFile(dbFile).ELZERO_API_DB_PASSWORD;
  if (!apiPass) fail('no API role password. Run `pnpm local:api-role` first.');
  const first = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  const second = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  let lessons = [];
  let submissions = [];
  try {
    lessons = await owner`insert into public.lesson_progress (user_id,
        content_version_id, content_item_id, stage_version_id, evidence_source,
        verification_status)
      select ${mine}, i.content_version_id, i.id, i.stage_version_id,
        'self_report', 'unverified'
      from public.content_items i
      where i.content_version_id = ${versionId} and i.kind = 'lesson'
        and not exists (select 1 from public.lesson_progress p
          where p.user_id = ${mine} and p.content_item_id = i.id
            and p.content_version_id = i.content_version_id)
      returning content_item_id`;
    submissions =
      await owner`insert into public.assignment_submissions (user_id,
        content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
      select ${mine}, i.content_version_id, i.id, i.stage_version_id,
        'submitted', 'github_url', 'unverified',
        'https://github.com/example/local-smoke'
      from public.content_items i
      where i.content_version_id = ${versionId} and i.kind = 'assignment'
        and not exists (select 1 from public.assignment_submissions a
          where a.user_id = ${mine} and a.content_item_id = i.id
            and a.content_version_id = i.content_version_id)
      returning id`;
    const issue = (sql, name) =>
      sql`select verification_code, printed_name, created
        from certificates_private.issue(${mine}, ${freshCode()}, ${name})`;
    const [[one], [two]] = await Promise.all([
      issue(first, 'Smoke First'),
      issue(second, 'Smoke Second'),
    ]);
    report(
      [one.created, two.created].sort().join() === 'false,true',
      'concurrent certificate issues: exactly one created',
    );
    report(
      one.verification_code === two.verification_code &&
        one.printed_name === two.printed_name,
      'concurrent certificate issues: both callers get the same certificate',
    );
    const [{ n }] =
      await owner`select count(*)::int as n from public.certificates where user_id = ${mine}`;
    report(n === 1, `concurrent certificate issues: ${n} row(s) for A`);
  } finally {
    await owner`delete from public.certificates where user_id = ${mine}`;
    for (const { content_item_id: item } of lessons)
      await owner`delete from public.lesson_progress
        where user_id = ${mine} and content_item_id = ${item}
          and content_version_id = ${versionId}`;
    for (const { id } of submissions)
      await owner`delete from public.assignment_submissions where id = ${id}`;
    await first.end();
    await second.end();
  }
}

// admin roles (#37, 37a): two concurrent grants of `moderator` to learner A by
// admin B on two API-role connections serialise into one change and one audit
// row. Grants made here are revoked; audit rows are append-only and stay.
async function checkAdminRoles(owner) {
  const target = session.A.userId;
  const actor = session.B.userId;
  const held = async (user, role) => {
    const [{ r }] = await owner`select admin_private.roles_of(${user}) as r`;
    return r[role] === true;
  };
  if (await held(target, 'moderator')) {
    report(false, 'admin role concurrency: learner A is already a moderator');
    return;
  }
  const apiPass =
    process.env.ELZERO_API_DB_PASSWORD ||
    readEnvFile(dbFile).ELZERO_API_DB_PASSWORD;
  if (!apiPass) fail('no API role password. Run `pnpm local:api-role` first.');
  const madeAdmin = !(await held(actor, 'admin'));
  if (madeAdmin)
    await owner`select admin_private.operator_set_role(${actor}, 'admin', true, 'Local smoke')`;
  const first = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  const second = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  try {
    const [{ t0 }] = await owner`select clock_timestamp() as t0`;
    const grant = (sql) =>
      sql`select outcome from admin_private.set_role(${actor}, ${target},
        'moderator', true, 'Local smoke concurrency')`;
    const [[one], [two]] = await Promise.all([grant(first), grant(second)]);
    report(
      [one.outcome, two.outcome].sort().join() === 'changed,unchanged',
      'concurrent role grants: one changed, one unchanged',
    );
    const [{ n }] = await owner`select count(*)::int as n
      from admin_private.audit_events
      where target_user_id = ${target} and role = 'moderator'
        and action = 'role.grant' and occurred_at >= ${t0}`;
    report(n === 1, `concurrent role grants: ${n} audit row(s)`);
  } finally {
    await owner`select admin_private.operator_set_role(${target}, 'moderator', false, 'Local smoke cleanup')`;
    if (madeAdmin)
      await owner`select admin_private.operator_set_role(${actor}, 'admin', false, 'Local smoke cleanup')`;
    await first.end();
    await second.end();
  }
}

// grading queue (#37, 37b): learners A and B start one needs_review job of a
// temporary account at the same time; one claims it, the other gets
// review_conflict. Needs an approved review rubric (claim_review pins one).
async function checkReviewQueue(owner) {
  const [rubric] = await owner`select 1 from public.review_rubric_versions
    where status = 'approved' limit 1`;
  if (!rubric) {
    report(
      false,
      'review queue concurrency: no approved review rubric (approve one first)',
    );
    return;
  }
  const [seeded] = await owner`select content_version_id, content_item_id,
      stage_version_id from public.assignment_submissions
    where user_id = ${session.A.userId} limit 1`;
  if (!seeded) {
    report(false, 'review queue concurrency: learner A has no submission');
    return;
  }
  const apiPass =
    process.env.ELZERO_API_DB_PASSWORD ||
    readEnvFile(dbFile).ELZERO_API_DB_PASSWORD;
  if (!apiPass) fail('no API role password. Run `pnpm local:api-role` first.');
  const reviewers = [session.A.userId, session.B.userId];
  const granted = [];
  const [{ id: learner }] =
    await owner`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  const first = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  const second = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  try {
    for (const user of reviewers) {
      const [{ r }] = await owner`select admin_private.roles_of(${user}) as r`;
      if (r.reviewer === true) continue;
      await owner`select admin_private.operator_set_role(${user}, 'reviewer', true, 'Local smoke')`;
      granted.push(user);
    }
    const [{ id: submission }] =
      await owner`insert into public.assignment_submissions (user_id,
        content_version_id, content_item_id, stage_version_id, status,
        evidence_source, verification_status, github_url)
      values (${learner}, ${seeded.content_version_id},
        ${seeded.content_item_id}, ${seeded.stage_version_id}, 'submitted',
        'github_url', 'unverified', 'https://github.com/example/local-smoke')
      returning id`;
    const [{ id: job }] =
      await owner`insert into public.assignment_check_jobs (user_id,
        submission_id, content_item_id, state)
      values (${learner}, ${submission}, ${seeded.content_item_id},
        'needs_review')
      returning id`;
    const start = (sql, actor) =>
      sql`select manual_review_private.start_check_review(${actor}, ${job}) as r`.then(
        () => 'claimed',
        (error) =>
          String(error?.message ?? '').startsWith('review_conflict')
            ? 'review_conflict'
            : `error: ${error?.message}`,
      );
    const outcomes = await Promise.all([
      start(first, reviewers[0]),
      start(second, reviewers[1]),
    ]);
    report(
      outcomes.sort().join() === 'claimed,review_conflict',
      `concurrent check review starts: ${outcomes.join(', ')}`,
    );
    const [{ n }] = await owner`select count(*)::int as n
      from public.manual_reviews
      where submission_id = ${submission} and reason = 'check_failed'
        and reviewer_id is not null`;
    report(n === 1, `concurrent check review starts: ${n} claimed review(s)`);
  } finally {
    await owner`delete from auth.users where id = ${learner}`;
    for (const user of granted)
      await owner`select admin_private.operator_set_role(${user}, 'reviewer', false, 'Local smoke cleanup')`;
    await first.end();
    await second.end();
  }
}

// admin actions (#37, 37c): admin B reverses one award and revokes one
// certificate of a temporary account twice at the same time, on two API-role
// connections; each pair serialises into one change and one audit row.
async function checkAdminActions(owner) {
  const actor = session.B.userId;
  const [version] = await owner`select id from public.content_versions limit 1`;
  if (!version) {
    report(false, 'admin action concurrency: no content version');
    return;
  }
  const apiPass =
    process.env.ELZERO_API_DB_PASSWORD ||
    readEnvFile(dbFile).ELZERO_API_DB_PASSWORD;
  if (!apiPass) fail('no API role password. Run `pnpm local:api-role` first.');
  const [{ r }] = await owner`select admin_private.roles_of(${actor}) as r`;
  const madeAdmin = r.admin !== true;
  if (madeAdmin)
    await owner`select admin_private.operator_set_role(${actor}, 'admin', true, 'Local smoke')`;
  const [{ id: learner }] =
    await owner`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  const first = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  const second = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  try {
    const [{ id: award }] =
      await owner`insert into public.xp_ledger (user_id, entry_kind, event_kind,
        source_id, award_version, xp)
      values (${learner}, 'award', 'assignment_pass', 'local-smoke', 1, 20)
      returning id`;
    await owner`insert into public.certificates (user_id, content_version_id,
        verification_code, printed_name)
      values (${learner}, ${version.id}, ${freshCode()}, 'Local Smoke')`;
    const reverse = (sql) =>
      sql`select outcome from admin_private.reverse_xp(${actor}, ${learner},
        ${award}, 'Local smoke concurrency')`;
    const [[one], [two]] = await Promise.all([reverse(first), reverse(second)]);
    report(
      [one.outcome, two.outcome].sort().join() === 'reversed,unchanged',
      `concurrent XP reversals: ${one.outcome}, ${two.outcome}`,
    );
    const [{ n: rows }] = await owner`select count(*)::int as n
      from public.xp_ledger where reverses_id = ${award}`;
    report(rows === 1, `concurrent XP reversals: ${rows} reversal row(s)`);
    const [{ n: reversals }] = await owner`select count(*)::int as n
      from admin_private.audit_events
      where target_user_id = ${learner} and action = 'xp.reverse'`;
    report(
      reversals === 1,
      `concurrent XP reversals: ${reversals} audit row(s)`,
    );
    const revoke = (sql) =>
      sql`select outcome from admin_private.revoke_certificate(${actor},
        ${learner}, 'Local smoke concurrency')`;
    const [[three], [four]] = await Promise.all([
      revoke(first),
      revoke(second),
    ]);
    report(
      [three.outcome, four.outcome].sort().join() === 'revoked,unchanged',
      `concurrent certificate revocations: ${three.outcome}, ${four.outcome}`,
    );
    const [{ n: revocations }] = await owner`select count(*)::int as n
      from admin_private.audit_events
      where target_user_id = ${learner} and action = 'certificate.revoke'`;
    report(
      revocations === 1,
      `concurrent certificate revocations: ${revocations} audit row(s)`,
    );
  } finally {
    await owner`delete from auth.users where id = ${learner}`;
    if (madeAdmin)
      await owner`select admin_private.operator_set_role(${actor}, 'admin', false, 'Local smoke cleanup')`;
    await first.end();
    await second.end();
  }
}

// notifications (#38, 38a): every learner write to the three tables is
// refused (switches and consent events change only through the API), and
// own-row reads only, checked against seeded rows so a leaking policy shows.
async function checkNotifications(owner) {
  const mine = session.A.userId;
  for (const [method, table, query, body] of [
    [
      'POST',
      'notifications',
      '',
      {
        user_id: mine,
        kind: 'milestone.badge',
        dedup_key: 'local-smoke',
        payload: {},
        status: 'visible',
      },
    ],
    ['PATCH', 'notifications', `?user_id=eq.${mine}`, { status: 'read' }],
    ['DELETE', 'notifications', `?user_id=eq.${mine}`],
    [
      'POST',
      'notification_consent_events',
      '',
      { user_id: mine, kind: 'reminders', granted: true, policy_version: 1 },
    ],
    [
      'PATCH',
      'notification_consent_events',
      `?user_id=eq.${mine}`,
      { granted: true },
    ],
    ['DELETE', 'notification_consent_events', `?user_id=eq.${mine}`],
    [
      'POST',
      'notification_preferences',
      '',
      { user_id: mine, reminders: true },
    ],
    [
      'PATCH',
      'notification_preferences',
      `?user_id=eq.${mine}`,
      { milestones: true },
    ],
    ['DELETE', 'notification_preferences', `?user_id=eq.${mine}`],
  ]) {
    const res = await authFetch(stack, `/rest/v1/${table}${query}`, {
      method,
      bearer: session.A.accessToken,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    report(res.status >= 400, `A ${method} ${table}: HTTP ${res.status}`);
  }
  // One preference row and one notice per learner (removed afterwards), and
  // a row in all three tables for a temporary account (removed by the
  // cascade, since consent rows cannot be deleted otherwise).
  const [{ id: temp }] =
    await owner`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  const seededPrefs = [];
  const seededNotes = [];
  try {
    await owner`insert into public.notification_preferences (user_id) values (${temp})`;
    await owner`insert into public.notification_consent_events (user_id, kind, granted, policy_version)
      values (${temp}, 'reminders', true, 1)`;
    await owner`insert into public.notifications (user_id, kind, dedup_key, status)
      values (${temp}, 'reminder.daily_goal', 'local-smoke', 'visible')`;
    for (const { label } of learners) {
      const id = session[label].userId;
      const prefs =
        await owner`insert into public.notification_preferences (user_id)
        values (${id}) on conflict (user_id) do nothing returning user_id`;
      if (prefs.length > 0) seededPrefs.push(id);
      const notes =
        await owner`insert into public.notifications (user_id, kind, dedup_key, status)
        values (${id}, 'reminder.daily_goal', 'local-smoke', 'visible')
        on conflict (user_id, kind, dedup_key) do nothing returning id`;
      if (notes.length > 0) seededNotes.push(notes[0].id);
    }
    for (const table of [
      'notification_preferences',
      'notification_consent_events',
      'notifications',
    ])
      for (const [me, other] of [
        ['A', 'B'],
        ['B', 'A'],
      ]) {
        const res = await authFetch(stack, `/rest/v1/${table}?select=user_id`, {
          bearer: session[me].accessToken,
        });
        const rows = Array.isArray(res.body) ? res.body : [];
        const own = rows.filter((r) => r.user_id === session[me].userId);
        const foreign = rows.length - own.length;
        const ownSeen =
          table === 'notification_consent_events' || own.length > 0;
        report(
          res.status === 200 && foreign === 0 && ownSeen,
          `${me} -> ${table}: HTTP ${res.status}, ${own.length} own, ${foreign} rows of ${other} or another account`,
        );
      }
  } finally {
    for (const id of seededNotes)
      await owner`delete from public.notifications where id = ${id}`;
    for (const id of seededPrefs)
      await owner`delete from public.notification_preferences where user_id = ${id}`;
    await owner`delete from auth.users where id = ${temp}`;
  }
}

// code drafts (#126): every learner write is refused, save_draft cannot be
// called through PostgREST, and reads return own rows only, checked against
// seeded rows so a leaking policy shows.
async function checkCodeDrafts(owner) {
  const mine = session.A.userId;
  const assignment = 'local-smoke.code-draft';
  for (const [method, query, body] of [
    [
      'POST',
      '',
      {
        user_id: mine,
        assignment_key: assignment,
        html: '<p>x</p>',
        css: '',
        version: 1,
      },
    ],
    ['PATCH', `?user_id=eq.${mine}`, { html: '<p>y</p>' }],
    ['DELETE', `?user_id=eq.${mine}`],
  ]) {
    const res = await authFetch(stack, `/rest/v1/code_drafts${query}`, {
      method,
      bearer: session.A.accessToken,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    report(res.status >= 400, `A ${method} code_drafts: HTTP ${res.status}`);
  }
  const rpc = await authFetch(stack, '/rest/v1/rpc/save_draft', {
    method: 'POST',
    bearer: session.A.accessToken,
    headers: { 'Content-Profile': 'code_drafts_private' },
    body: JSON.stringify({
      actor: mine,
      assignment_key: assignment,
      html: '<p>x</p>',
      css: '',
      base_version: 0,
    }),
  });
  report(
    rpc.status >= 400,
    `A rpc code_drafts_private.save_draft: ${rpc.status}`,
  );
  // One draft per learner (removed afterwards) and one for a temporary
  // account (removed by the cascade).
  const [{ id: temp }] =
    await owner`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  const seeded = [];
  try {
    await owner`insert into public.code_drafts (user_id, assignment_key, html, css, version)
      values (${temp}, ${assignment}, '<p>temp</p>', '', 1)`;
    for (const { label } of learners) {
      const id = session[label].userId;
      const rows =
        await owner`insert into public.code_drafts (user_id, assignment_key, html, css, version)
        values (${id}, ${assignment}, ${`<p>${label}</p>`}, '', 1)
        on conflict (user_id, assignment_key) do nothing returning user_id`;
      if (rows.length > 0) seeded.push(id);
    }
    for (const [me, other] of [
      ['A', 'B'],
      ['B', 'A'],
    ]) {
      const res = await authFetch(
        stack,
        '/rest/v1/code_drafts?select=user_id,assignment_key',
        { bearer: session[me].accessToken },
      );
      const rows = Array.isArray(res.body) ? res.body : [];
      const own = rows.filter((r) => r.user_id === session[me].userId);
      const foreign = rows.length - own.length;
      report(
        res.status === 200 && foreign === 0 && own.length > 0,
        `${me} -> code_drafts: HTTP ${res.status}, ${own.length} own, ${foreign} rows of ${other} or another account`,
      );
    }
  } finally {
    for (const id of seeded)
      await owner`delete from public.code_drafts where user_id = ${id} and assignment_key = ${assignment}`;
    await owner`delete from auth.users where id = ${temp}`;
  }
}

// analytics (#39, 39a): grants, a PostgREST call refused, the admin check,
// the min_cell floor and no user id in the aggregates.
async function checkAnalytics(owner) {
  const exposed = ['activation', 'retention', 'stage_funnel'];
  const rows = await owner`select r.role, p.proname as name,
      has_function_privilege(r.role, p.oid, 'EXECUTE') as can_execute
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join (values ('anon'), ('authenticated'), ('service_role'),
      ('elzero_api')) as r(role)
    where n.nspname = 'analytics_private'`;
  report(rows.length > 0, `analytics functions found: ${rows.length / 4}`);
  for (const row of rows) {
    const expected = row.role === 'elzero_api' && exposed.includes(row.name);
    report(
      row.can_execute === expected,
      `${row.role} execute analytics_private.${row.name}: ${row.can_execute}`,
    );
  }
  const schema = await owner`select r.role,
      has_schema_privilege(r.role, 'analytics_private', 'USAGE') as can_use
    from (values ('anon'), ('authenticated'), ('service_role'),
      ('elzero_api')) as r(role)`;
  for (const row of schema)
    report(
      row.can_use === (row.role === 'elzero_api'),
      `${row.role} usage on analytics_private: ${row.can_use}`,
    );
  const rpc = await authFetch(stack, '/rest/v1/rpc/activation', {
    method: 'POST',
    bearer: session.A.accessToken,
    headers: { 'Content-Profile': 'analytics_private' },
    body: JSON.stringify({
      actor: session.A.userId,
      as_of: new Date().toISOString(),
      weeks: 12,
      min_cell: 5,
    }),
  });
  report(
    rpc.status >= 400,
    `A rpc analytics_private.activation: ${rpc.status}`,
  );

  const apiPass =
    process.env.ELZERO_API_DB_PASSWORD ||
    readEnvFile(dbFile).ELZERO_API_DB_PASSWORD;
  if (!apiPass) fail('no API role password. Run `pnpm local:api-role` first.');
  const actor = session.B.userId;
  const [{ r }] = await owner`select admin_private.roles_of(${actor}) as r`;
  const madeAdmin = r.admin !== true;
  if (madeAdmin)
    await owner`select admin_private.operator_set_role(${actor}, 'admin', true, 'Local smoke')`;
  const api = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  const refused = async (run) => {
    try {
      await run();
      return 'none';
    } catch (error) {
      return String(error?.message ?? error);
    }
  };
  try {
    for (const name of exposed) {
      const third = name === 'stage_funnel' ? 14 : 12;
      const learner = await refused(() =>
        api.unsafe(
          `select analytics_private.${name}($1::uuid, now(), $2::integer, 5)`,
          [session.A.userId, third],
        ),
      );
      report(
        learner.includes('admin_forbidden'),
        `learner A calls ${name}: ${learner}`,
      );
      const low = await refused(() =>
        api.unsafe(
          `select analytics_private.${name}($1::uuid, now(), $2::integer, 4)`,
          [actor, third],
        ),
      );
      report(
        low.includes('analytics_invalid'),
        `admin B calls ${name} with min_cell 4: ${low}`,
      );
      // Function names come from the fixed list above, never from input.
      const [row] = await api.unsafe(
        `select analytics_private.${name}($1::uuid, now(), $2::integer, 5)::text as result`,
        [actor, third],
      );
      const text = String(row?.result ?? '');
      report(
        !text.includes(session.A.userId) && !text.includes(actor),
        `admin B calls ${name}: no user id in the result`,
      );
    }
  } finally {
    if (madeAdmin)
      await owner`select admin_private.operator_set_role(${actor}, 'admin', false, 'Local smoke cleanup')`;
    await api.end();
  }
}

// certificate share links (#128, 36c): no learner write or set_share call
// through PostgREST, own-row reads only, nothing for anon, and two
// API-role connections racing on one learner's link.
async function checkCertificateShareLinks(owner) {
  const mine = session.A.userId;
  for (const [method, query, body] of [
    ['POST', '', { user_id: mine, share_code: freshCode(15) }],
    ['PATCH', `?user_id=eq.${mine}`, { share_code: freshCode(15) }],
    ['DELETE', `?user_id=eq.${mine}`],
  ]) {
    const res = await authFetch(
      stack,
      `/rest/v1/certificate_public_links${query}`,
      {
        method,
        bearer: session.A.accessToken,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    report(
      res.status >= 400,
      `A ${method} certificate_public_links: HTTP ${res.status}`,
    );
  }
  const rpc = await authFetch(stack, '/rest/v1/rpc/set_share', {
    method: 'POST',
    bearer: session.A.accessToken,
    headers: { 'Content-Profile': 'certificates_private' },
    body: JSON.stringify({ actor: mine, enabled: true, code: freshCode(15) }),
  });
  report(
    rpc.status >= 400,
    `A rpc certificates_private.set_share: ${rpc.status}`,
  );

  const [version] = await owner`select id from public.content_versions limit 1`;
  if (!version) {
    report(false, 'certificate share links: no content version');
    return;
  }
  const apiPass =
    process.env.ELZERO_API_DB_PASSWORD ||
    readEnvFile(dbFile).ELZERO_API_DB_PASSWORD;
  if (!apiPass) fail('no API role password. Run `pnpm local:api-role` first.');
  // A fixture certificate (when the learner has none) and a link per
  // learner, removed afterwards; two temporary accounts for the races.
  const madeCertificates = [];
  const madeLinks = [];
  const temps = [];
  const first = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  const second = sqlClient(apiRoleUrl(stack.dbUrl, apiPass));
  try {
    for (const { label } of learners) {
      const id = session[label].userId;
      const made = await owner`insert into public.certificates (user_id,
          content_version_id, verification_code, printed_name)
        values (${id}, ${version.id}, ${freshCode()}, 'Local Smoke')
        on conflict (user_id) do nothing returning user_id`;
      if (made.length > 0) madeCertificates.push(id);
      const linked = await owner`insert into public.certificate_public_links
          (certificate_id, user_id, share_code)
        select c.id, c.user_id, ${freshCode(15)} from public.certificates c
        where c.user_id = ${id}
        on conflict (certificate_id) do nothing returning user_id`;
      if (linked.length > 0) madeLinks.push(id);
    }
    for (const [me, other] of [
      ['A', 'B'],
      ['B', 'A'],
    ]) {
      const res = await authFetch(
        stack,
        '/rest/v1/certificate_public_links?select=user_id,share_code',
        { bearer: session[me].accessToken },
      );
      const rows = Array.isArray(res.body) ? res.body : [];
      const own = rows.filter((r) => r.user_id === session[me].userId);
      const foreign = rows.length - own.length;
      report(
        res.status === 200 && foreign === 0 && own.length === 1,
        `${me} -> certificate_public_links: HTTP ${res.status}, ${own.length} own, ${foreign} rows of ${other}`,
      );
    }
    const anon = await authFetch(
      stack,
      '/rest/v1/certificate_public_links?select=user_id',
    );
    const anonRows = Array.isArray(anon.body) ? anon.body.length : 0;
    report(
      anon.status >= 400 || anonRows === 0,
      `anon -> certificate_public_links: HTTP ${anon.status}, ${anonRows} rows`,
    );

    // Two concurrent enables for one learner: one row, one code.
    const newLearner = async () => {
      const [{ id }] =
        await owner`insert into auth.users (id) values (gen_random_uuid()) returning id`;
      temps.push(id);
      const code = freshCode();
      await owner`insert into public.certificates (user_id, content_version_id,
          verification_code, printed_name)
        values (${id}, ${version.id}, ${code}, 'Local Smoke')`;
      return { id, code };
    };
    const twice = await newLearner();
    const enable = (sql, user) =>
      sql`select share_code from certificates_private.set_share(${user},
        true, ${freshCode(15)})`;
    const [[one], [two]] = await Promise.all([
      enable(first, twice.id),
      enable(second, twice.id),
    ]);
    const [{ n }] = await owner`select count(*)::int as n
      from public.certificate_public_links where user_id = ${twice.id}`;
    report(
      n === 1 && one.share_code === two.share_code,
      `concurrent share enables: ${n} row(s), same code ${one.share_code === two.share_code}`,
    );

    // An enable racing an owner revocation: refused with no link, or a link
    // that shows as revoked.
    const raced = await newLearner();
    const [enabled, revoked] = await Promise.allSettled([
      enable(first, raced.id),
      owner`select admin_private.operator_revoke_certificate(${raced.code},
        'Local smoke share race') as r`,
    ]);
    report(revoked.status === 'fulfilled', 'share race: the revocation ran');
    const [{ n: links }] = await owner`select count(*)::int as n
      from public.certificate_public_links where user_id = ${raced.id}`;
    if (enabled.status === 'rejected') {
      const refused = String(enabled.reason?.message ?? enabled.reason);
      report(
        refused.includes('certificates_revoked') && links === 0,
        `share race: enable refused as revoked, ${links} link(s)`,
      );
    } else {
      const [shown] = await first`select status
        from certificates_private.view_shared(${enabled.value[0].share_code})`;
      report(
        links === 1 && shown?.status === 'revoked',
        `share race: link kept and shown as ${shown?.status}`,
      );
    }
  } finally {
    for (const id of madeLinks)
      await owner`delete from public.certificate_public_links where user_id = ${id}`;
    for (const id of madeCertificates)
      await owner`delete from public.certificates where user_id = ${id}`;
    for (const id of temps)
      await owner`delete from auth.users where id = ${id}`;
    await first.end();
    await second.end();
  }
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
  await checkCertificates(owner);
  await checkAdminRoles(owner);
  await checkReviewQueue(owner);
  await checkAdminActions(owner);
  await checkNotifications(owner);
  await checkCodeDrafts(owner);
  await checkCertificateShareLinks(owner);
  await checkAnalytics(owner);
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
