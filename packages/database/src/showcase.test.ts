import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTestDatabase } from './testing.js';

// #124 Part A (spec .abdy/jobs/124/spec.md A7-A9, D1-D9 and A29): the
// showcase and moderation functions of 0039 on the fixture database, called
// as elzero_api, as the API does through the store.
type Fixture = Awaited<ReturnType<typeof createTestDatabase>>;
type Row = Record<string, unknown>;
let fixture: Fixture;
const content = {
  version: '',
  stage: '',
  items: {} as Record<string, string>,
};
const q = (text: string, params: unknown[] = []) =>
  fixture.client.query<Row>(text, params);

before(async () => {
  fixture = await createTestDatabase();
  const id = async (text: string, params: unknown[]) =>
    String((await q(text, params)).rows[0].id);
  const track = await id(
    "insert into public.tracks (key) values ('front-end') returning id",
    [],
  );
  content.version = await id(
    "insert into public.content_versions (track_id, label) values ($1, 'v1') returning id",
    [track],
  );
  content.stage = await id(
    `insert into public.stage_versions (content_version_id, stage_key, position, title_en, title_ar)
      values ($1, 'projects', 1, 'Projects', 'المشاريع') returning id`,
    [content.version],
  );
  const items: [string, string, string | null][] = [
    ['project.portfolio', 'project', 'معرض أعمال'],
    ['project.landing', 'project', null],
    ['task.form', 'assignment', 'نموذج'],
  ];
  for (const [index, [key, kind, ar]] of items.entries())
    content.items[key] = await id(
      `insert into public.content_items
        (stage_version_id, content_version_id, item_key, kind, position, title_en, title_ar)
        values ($1, $2, $3, $4, $5, $3, $6) returning id`,
      [content.stage, content.version, key, kind, index + 1, ar],
    );
  await q(
    "update public.content_versions set status = 'published' where id = $1",
    [content.version],
  );
});
after(() => fixture?.close());

let aliasCount = 0;
const nextAlias = (prefix = 'member') =>
  `${prefix}_${String(++aliasCount).padStart(3, '0')}`;
async function newUser() {
  const id = randomUUID();
  await q('insert into auth.users (id) values ($1)', [id]);
  return id;
}
async function member(alias = nextAlias()) {
  const id = await newUser();
  await q('insert into public.community_consent (user_id) values ($1)', [id]);
  await q(
    'insert into public.public_aliases (user_id, alias) values ($1, $2)',
    [id, alias],
  );
  return { id, alias };
}
const block = (blocker: string, blocked: string) =>
  q(
    'insert into public.member_blocks (blocker_id, blocked_id) values ($1, $2)',
    [blocker, blocked],
  );
const withdraw = (user: string) =>
  q(
    'update public.community_consent set withdrawn_at = now() where user_id = $1',
    [user],
  );
const grantRole = (user: string, role: 'moderator' | 'admin') =>
  q('insert into admin_private.role_grants (user_id, role) values ($1, $2)', [
    user,
    role,
  ]);

async function submit(user: string, key: string, url: string) {
  const { rows } = await q(
    `insert into public.assignment_submissions
      (user_id, content_version_id, content_item_id, stage_version_id, status,
       evidence_source, verification_status, github_url)
      values ($1, $2, $3, $4, 'submitted', 'github_url', 'unverified', $5) returning id`,
    [user, content.version, content.items[key], content.stage, url],
  );
  return String(rows[0].id);
}
async function review(
  user: string,
  submission: string,
  verdict: 'pass' | 'fail' | null,
  {
    reason = 'project_submission',
    original = null,
    finalizedAt = new Date().toISOString(),
  }: { reason?: string; original?: string | null; finalizedAt?: string } = {},
) {
  const finalized = verdict !== null;
  const { rows } = await q(
    `insert into public.manual_reviews
      (user_id, submission_id, reason, state, due_at, finalized_at, rubric_version_id,
       config_version, scores, total, verdict, original_review_id, claimed_at)
      values ($1, $2, $3, $4, now(), $5,
        (select id from public.review_rubric_versions where version = 1),
        $6, $7::jsonb, $8, $9, $10, now())
      returning id`,
    [
      user,
      submission,
      reason,
      finalized ? 'finalized' : 'audit',
      finalized ? finalizedAt : null,
      finalized ? 1 : null,
      '{}',
      finalized ? (verdict === 'pass' ? 80 : 40) : null,
      verdict,
      original,
    ],
  );
  return String(rows[0].id);
}
let repo = 0;
async function passed(
  user: string,
  key = 'project.portfolio',
  finalizedAt?: string,
) {
  const submission = await submit(
    user,
    key,
    `https://github.com/learner/repo-${++repo}`,
  );
  await review(user, submission, 'pass', { finalizedAt });
  return submission;
}

async function api<T extends Row = Row>(text: string, params: unknown[]) {
  return fixture.client.transaction(async (tx) => {
    await tx.exec('set local role elzero_api');
    return (await tx.query<T>(text, params)).rows;
  });
}
const publish = async (actor: string, submission: string) =>
  String(
    (
      await api('select community_private.showcase_publish($1, $2) id', [
        actor,
        submission,
      ])
    )[0].id,
  );
const unpublish = (actor: string, entry: string) =>
  api('select community_private.showcase_unpublish($1, $2)', [actor, entry]);
const list = (actor: string, size = 50, offset = 0) =>
  api('select * from community_private.showcase_list($1, $2, $3)', [
    actor,
    size,
    offset,
  ]);
const mine = (actor: string) =>
  api('select * from community_private.showcase_mine($1)', [actor]);
const report = (
  actor: string,
  entry: string,
  reason = 'spam',
  details: string | null = null,
) =>
  api('select community_private.report_showcase_entry($1, $2, $3, $4)', [
    actor,
    entry,
    reason,
    details,
  ]);
const queue = (actor: string, size = 50, offset = 0) =>
  api('select * from community_private.moderation_queue($1, $2, $3)', [
    actor,
    size,
    offset,
  ]);
const moderate = async (
  actor: string,
  reportId: string,
  action: string,
  reason = 'Checked by a moderator',
) =>
  String(
    (
      await api('select community_private.moderate($1, $2, $3, $4) state', [
        actor,
        reportId,
        action,
        reason,
      ])
    )[0].state,
  );
const holds = (actor: string) =>
  api('select * from community_private.moderation_holds($1)', [actor]);
const entryRow = async (id: string) =>
  (
    await q('select * from community_private.showcase_entries where id = $1', [
      id,
    ])
  ).rows[0];
const reportsAbout = async (entry: string) =>
  (
    await q(
      "select * from public.reports where target_kind = 'showcase_entry' and target_ref = $1",
      [entry],
    )
  ).rows;
const logRows = async (target: string) =>
  (
    await q(
      'select action, moderator_id::text m, report_id::text r, entry_id::text e, reason from community_private.moderation_actions where target_user_id = $1 order by id',
      [target],
    )
  ).rows;

// --- A7, A8: eligibility and publishing -----------------------------------------------------

test('#124 A7 A29: a finalized pass of a project review, or of its appeal, is eligible; anything else is showcase_not_eligible', async () => {
  const learner = await member();
  const other = await member();
  assert.match(
    await publish(learner.id, await passed(learner.id)),
    /^[0-9a-f-]{36}$/,
  );
  const failed = await submit(
    learner.id,
    'project.landing',
    'https://github.com/learner/fail',
  );
  await review(learner.id, failed, 'fail');
  await assert.rejects(
    publish(learner.id, failed),
    /showcase_not_eligible/,
    'a fail',
  );
  const pending = await submit(
    learner.id,
    'project.landing',
    'https://github.com/learner/pending',
  );
  await review(learner.id, pending, null);
  await assert.rejects(
    publish(learner.id, pending),
    /showcase_not_eligible/,
    'not finalized',
  );
  const task = await submit(
    learner.id,
    'task.form',
    'https://github.com/learner/task',
  );
  await review(learner.id, task, 'pass');
  await assert.rejects(
    publish(learner.id, task),
    /showcase_not_eligible/,
    'not a project',
  );
  const theirs = await passed(other.id, 'project.landing');
  await assert.rejects(
    publish(learner.id, theirs),
    /showcase_not_eligible/,
    "another learner's",
  );
  await assert.rejects(
    publish(learner.id, randomUUID()),
    /showcase_not_eligible/,
    'unknown',
  );
  // Appeal: the original failed, the appeal passed.
  const appealed = await submit(
    learner.id,
    'project.landing',
    'https://github.com/learner/appeal',
  );
  const original = await review(learner.id, appealed, 'fail');
  await review(learner.id, appealed, 'pass', { reason: 'appeal', original });
  assert.match(
    await publish(learner.id, appealed),
    /^[0-9a-f-]{36}$/,
    'appeal pass',
  );
});

test('#124 A8 A29 D2: publishing another passed submission of the same item replaces the submission; hidden and removed refuse', async () => {
  const learner = await member();
  const first = await passed(learner.id);
  const id = await publish(learner.id, first);
  const second = await passed(learner.id);
  const again = await publish(learner.id, second);
  assert.equal(again, id, 'the same entry');
  const rows = await q(
    'select submission_id::text s from community_private.showcase_entries where user_id = $1',
    [learner.id],
  );
  assert.deepEqual(
    rows.rows.map((r) => r.s),
    [second],
    'one entry with the new submission',
  );
  await q(
    "update community_private.showcase_entries set state = 'hidden', hidden_at = now() where id = $1",
    [id],
  );
  await assert.rejects(publish(learner.id, first), /showcase_hidden/);
  await q('delete from community_private.showcase_entries where id = $1', [id]);
  await q(
    'insert into community_private.showcase_removals (user_id, content_item_id) values ($1, $2)',
    [learner.id, content.items['project.portfolio']],
  );
  await assert.rejects(publish(learner.id, first), /showcase_removed/);
  await assert.rejects(
    publish(await newUser(), first),
    /community_not_joined|showcase_not_eligible/,
    'a non-member',
  );
});

test('#124 A8 A29 D4: unpublish deletes the own entry in any state, and an unknown or foreign id is a silent no-op', async () => {
  const learner = await member();
  const other = await member();
  const visible = await publish(learner.id, await passed(learner.id));
  await unpublish(learner.id, visible);
  assert.equal(await entryRow(visible), undefined, 'visible deleted');
  const hidden = await publish(
    learner.id,
    await passed(learner.id, 'project.landing'),
  );
  await q(
    "update community_private.showcase_entries set state = 'hidden', hidden_at = now() where id = $1",
    [hidden],
  );
  await unpublish(learner.id, hidden);
  assert.equal(await entryRow(hidden), undefined, 'hidden deleted');
  const theirs = await publish(other.id, await passed(other.id));
  await unpublish(learner.id, theirs);
  assert.ok(await entryRow(theirs), "another learner's entry stays");
  await unpublish(learner.id, randomUUID());
});

// --- A8: visibility ------------------------------------------------------------------------

test('#124 A8 A29 D3: the list shows visible entries of active members with no block either way, plus own, newest first', async () => {
  const viewer = await member();
  const shown = await member();
  const blockedByViewer = await member();
  const blocksViewer = await member();
  const withdrawn = await member();
  const suspended = await member();
  const hiddenOwner = await member();
  const outsider = await newUser();
  const at = (minutes: number) =>
    new Date(Date.UTC(2026, 11, 22, 10, minutes)).toISOString();
  const entries: Record<string, string> = {};
  for (const [name, user] of [
    ['viewer', viewer.id],
    ['shown', shown.id],
    ['blockedByViewer', blockedByViewer.id],
    ['blocksViewer', blocksViewer.id],
    ['withdrawn', withdrawn.id],
    ['suspended', suspended.id],
    ['hidden', hiddenOwner.id],
  ] as const)
    entries[name] = await publish(user, await passed(user));
  const outsiderSubmission = await passed(outsider);
  await q(
    `insert into community_private.showcase_entries (user_id, content_item_id, submission_id)
      values ($1, $2, $3)`,
    [outsider, content.items['project.portfolio'], outsiderSubmission],
  );
  for (const [name, minutes] of Object.entries({ viewer: 1, shown: 2 }))
    await q(
      'update community_private.showcase_entries set published_at = $2 where id = $1',
      [entries[name], at(minutes)],
    );
  await block(viewer.id, blockedByViewer.id);
  await block(blocksViewer.id, viewer.id);
  await withdraw(withdrawn.id);
  await q('insert into community_private.suspensions (user_id) values ($1)', [
    suspended.id,
  ]);
  await q(
    "update community_private.showcase_entries set state = 'hidden', hidden_at = now() where id = $1",
    [entries.hidden],
  );
  const seen = await list(viewer.id);
  const ids = seen.map((r) => String(r.entry_id));
  for (const name of [
    'blockedByViewer',
    'blocksViewer',
    'withdrawn',
    'suspended',
    'hidden',
  ])
    assert.equal(ids.includes(entries[name]), false, `${name} is not shown`);
  assert.ok(ids.includes(entries.viewer), 'own entry');
  assert.ok(ids.includes(entries.shown), 'a member entry');
  const ordered = seen.map((r) => new Date(String(r.published_at)).getTime());
  assert.deepEqual(
    ordered,
    [...ordered].sort((a, b) => b - a),
    'newest first',
  );
  const own = seen.find((r) => r.entry_id === entries.viewer);
  assert.equal(own?.mine, true);
  assert.equal(seen.find((r) => r.entry_id === entries.shown)?.mine, false);
  assert.equal(
    seen.find((r) => r.entry_id === entries.shown)?.alias,
    shown.alias,
  );
  assert.equal(
    seen.find((r) => r.entry_id === entries.shown)?.title_en,
    'project.portfolio',
  );
  assert.equal(
    seen.find((r) => r.entry_id === entries.shown)?.title_ar,
    'معرض أعمال',
  );
  assert.match(
    String(seen.find((r) => r.entry_id === entries.shown)?.url),
    /^https:\/\/github\.com\//,
  );
  for (const row of seen) assert.equal('user_id' in row, false);
  // The other side of the block sees nothing of the viewer either.
  for (const user of [blockedByViewer.id, blocksViewer.id]) {
    const theirs = (await list(user)).map((r) => String(r.entry_id));
    assert.equal(theirs.includes(entries.viewer), false, 'blocked both ways');
  }
  await assert.rejects(
    list(outsider),
    /community_not_joined/,
    'a non-member cannot list',
  );
  await assert.rejects(
    list(viewer.id, 51),
    /community_invalid/,
    'page size 51',
  );
  await assert.rejects(
    list(viewer.id, 10, -1),
    /community_invalid/,
    'negative offset',
  );
  const page = await list(viewer.id, 1, 1);
  assert.equal(page.length, 1, 'paged');
  assert.equal(page[0].entry_id, seen[1].entry_id, 'stable order');
});

test('#124 A8 A29: showcase_mine lists each passed project once, the latest pass without an entry, the entry submission with one, and the removal flag', async () => {
  const learner = await member();
  const older = await passed(
    learner.id,
    'project.portfolio',
    '2026-12-01T10:00:00Z',
  );
  const newer = await passed(
    learner.id,
    'project.portfolio',
    '2026-12-05T10:00:00Z',
  );
  const landing = await passed(learner.id, 'project.landing');
  const task = await submit(
    learner.id,
    'task.form',
    'https://github.com/learner/x-task',
  );
  await review(learner.id, task, 'pass');
  let rows = await mine(learner.id);
  assert.equal(rows.length, 2, 'projects only, once each');
  const portfolio = rows.find((r) => r.title_en === 'project.portfolio');
  assert.equal(portfolio?.submission_id, newer, 'latest pass');
  assert.equal(portfolio?.entry_id, null);
  const entry = await publish(learner.id, older);
  rows = await mine(learner.id);
  const published = rows.find((r) => r.title_en === 'project.portfolio');
  assert.equal(published?.submission_id, older, "the entry's submission");
  assert.equal(published?.entry_id, entry);
  assert.equal(published?.entry_state, 'visible');
  assert.equal(published?.removed, false);
  await q(
    'insert into community_private.showcase_removals (user_id, content_item_id) values ($1, $2)',
    [learner.id, content.items['project.landing']],
  );
  rows = await mine(learner.id);
  assert.equal(rows.find((r) => r.submission_id === landing)?.removed, true);
  for (const row of rows) assert.equal('user_id' in row, false);
});

// --- A8: reports ----------------------------------------------------------------------

test('#124 A8 A29: report_showcase_entry stores one open report about a visible entry of another member', async () => {
  const reporter = await member();
  const owner = await member();
  const blocker = await member();
  const entry = await publish(owner.id, await passed(owner.id));
  const own = await publish(reporter.id, await passed(reporter.id));
  await assert.rejects(
    report(reporter.id, own),
    /showcase_entry_not_found/,
    'own entry',
  );
  await assert.rejects(
    report(reporter.id, randomUUID()),
    /showcase_entry_not_found/,
    'unknown',
  );
  await assert.rejects(
    report(reporter.id, entry, 'rude'),
    /community_invalid/,
    'bad reason',
  );
  await assert.rejects(
    report(reporter.id, entry, 'spam', 'bad\u200bdetails'),
    /community_invalid/,
    'bad details',
  );
  await report(reporter.id, entry, 'spam', 'Links to a scam');
  await report(reporter.id, entry, 'other', 'Again');
  const rows = await reportsAbout(entry);
  assert.equal(rows.length, 1, 'deduped');
  assert.equal(rows[0].reporter_id, reporter.id);
  assert.equal(rows[0].reported_user_id, owner.id);
  assert.equal(rows[0].reported_alias, owner.alias);
  assert.equal(rows[0].reason, 'spam');
  assert.equal(rows[0].details, 'Links to a scam');
  assert.equal(rows[0].state, 'open');
  const blocked = await publish(blocker.id, await passed(blocker.id));
  await block(blocker.id, reporter.id);
  await assert.rejects(
    report(reporter.id, blocked),
    /showcase_entry_not_found/,
    'blocked',
  );
  const hiddenEntry = await publish(
    owner.id,
    await passed(owner.id, 'project.landing'),
  );
  await q(
    "update community_private.showcase_entries set state = 'hidden', hidden_at = now() where id = $1",
    [hiddenEntry],
  );
  await assert.rejects(
    report(reporter.id, hiddenEntry),
    /showcase_entry_not_found/,
    'hidden',
  );
});

// --- A9: moderation -----------------------------------------------------------------------

async function reportedEntry() {
  const reporter = await member();
  const owner = await member();
  const entry = await publish(owner.id, await passed(owner.id));
  await report(reporter.id, entry, 'spam', 'Looks like spam');
  const [row] = await reportsAbout(entry);
  return { reporter, owner, entry, report: String(row.id) };
}
async function moderatorUser() {
  const user = await member();
  await grantRole(user.id, 'moderator');
  return user;
}

test('#124 A9 A29 D5: the queue and every action need the moderator role; an admin alone is forbidden', async () => {
  const { entry, report: reportId } = await reportedEntry();
  const plain = await member();
  const admin = await member();
  await grantRole(admin.id, 'admin');
  for (const actor of [plain.id, admin.id]) {
    await assert.rejects(queue(actor), /moderation_forbidden/);
    await assert.rejects(holds(actor), /moderation_forbidden/);
    await assert.rejects(
      moderate(actor, reportId, 'hide'),
      /moderation_forbidden/,
    );
    await assert.rejects(
      api('select community_private.restore_entry($1, $2, $3)', [
        actor,
        entry,
        'A reason',
      ]),
      /moderation_forbidden/,
    );
    await assert.rejects(
      api('select community_private.lift_suspension($1, $2, $3)', [
        actor,
        'nobody_here',
        'A reason',
      ]),
      /moderation_forbidden/,
    );
  }
  assert.equal((await entryRow(entry))?.state, 'visible', 'nothing changed');
});

test('#124 A9 A29 D7: the queue lists open reports oldest first with entry, counts and suspension, and never a reporter', async () => {
  const mod = await moderatorUser();
  const first = await reportedEntry();
  const second = await reportedEntry();
  await q(
    "update public.reports set created_at = now() - interval '2 days' where id = $1",
    [first.report],
  );
  // A member report about the same owner as the first.
  await q(
    `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason, details)
      values ($1, $2, $3, 'harassment', 'Rude messages')`,
    [(await member()).id, first.owner.id, first.owner.alias],
  );
  await q('update public.public_aliases set alias = $2 where user_id = $1', [
    first.owner.id,
    'renamed_' + String(aliasCount),
  ]);
  const rows = await queue(mod.id);
  const ours = rows.filter(
    (r) =>
      [first.report, second.report].includes(String(r.report_id)) ||
      r.reported_alias === first.owner.alias,
  );
  const times = rows.map((r) => new Date(String(r.created_at)).getTime());
  assert.deepEqual(
    times,
    [...times].sort((a, b) => a - b),
    'oldest first',
  );
  const a = ours.find((r) => r.report_id === first.report);
  assert.ok(a, 'the first report');
  assert.equal(a.target_kind, 'showcase_entry');
  assert.equal(a.report_reason, 'spam');
  assert.equal(a.report_details, 'Looks like spam');
  assert.equal(a.reported_alias, first.owner.alias);
  assert.notEqual(a.current_alias, first.owner.alias, 'the alias now');
  assert.equal(a.entry_id, first.entry);
  assert.equal(a.entry_title_en, 'project.portfolio');
  assert.match(String(a.entry_url), /^https:\/\/github\.com\//);
  assert.equal(a.entry_state, 'visible');
  assert.equal(Number(a.open_reports), 2, 'two open reports name this member');
  assert.equal(a.member_suspended, false);
  const memberReport = ours.find((r) => r.target_kind === 'member');
  assert.ok(memberReport, 'the member report');
  assert.equal(memberReport.entry_id, null);
  assert.equal(memberReport.entry_state, null);
  const text = JSON.stringify(rows);
  for (const id of [
    first.reporter.id,
    second.reporter.id,
    first.owner.id,
    second.owner.id,
  ])
    assert.equal(text.includes(id), false, 'no user id in the queue');
  await assert.rejects(
    queue(mod.id, 0),
    /community_invalid|moderation_invalid/,
  );
});

test('#124 A9 A29 D6: dismiss, hide, remove and suspend each have their effect, resolve only their report and write one log row', async () => {
  const mod = await moderatorUser();
  // dismiss
  const d = await reportedEntry();
  assert.equal(
    await moderate(mod.id, d.report, 'dismiss', 'Not spam'),
    'dismissed',
  );
  assert.equal((await entryRow(d.entry))?.state, 'visible');
  const [dismissed] = await reportsAbout(d.entry);
  assert.equal(dismissed.state, 'dismissed');
  assert.equal(dismissed.resolved_by, mod.id);
  assert.ok(dismissed.resolved_at);
  assert.deepEqual(
    (await logRows(d.owner.id)).map((r) => [r.action, r.m, r.r, r.reason]),
    [['report.dismiss', mod.id, d.report, 'Not spam']],
  );
  // hide, then a second report on the same entry hides idempotently
  const h = await reportedEntry();
  const second = await member();
  await report(second.id, h.entry, 'inappropriate');
  assert.equal(await moderate(mod.id, h.report, 'hide'), 'actioned');
  const hidden = await entryRow(h.entry);
  assert.equal(hidden?.state, 'hidden');
  assert.ok(hidden?.hidden_at);
  const open = (await reportsAbout(h.entry)).filter((r) => r.state === 'open');
  assert.equal(open.length, 1, 'only the report acted on is resolved');
  assert.equal(await moderate(mod.id, String(open[0].id), 'hide'), 'actioned');
  assert.equal(
    (await logRows(h.owner.id)).filter((r) => r.action === 'entry.hide').length,
    2,
  );
  // remove
  const r = await reportedEntry();
  assert.equal(
    await moderate(mod.id, r.report, 'remove', 'Copied project'),
    'actioned',
  );
  assert.equal(await entryRow(r.entry), undefined, 'entry deleted');
  const removal = await q(
    'select count(*)::int n from community_private.showcase_removals where user_id = $1',
    [r.owner.id],
  );
  assert.equal(removal.rows[0].n, 1);
  assert.deepEqual(
    (await logRows(r.owner.id)).map((x) => [x.action, x.e]),
    [['entry.remove', r.entry]],
  );
  // suspend
  const s = await reportedEntry();
  assert.equal(
    await moderate(mod.id, s.report, 'suspend', 'Repeated abuse'),
    'actioned',
  );
  const suspension = await q(
    'select suspended_by::text by from community_private.suspensions where user_id = $1',
    [s.owner.id],
  );
  assert.deepEqual(suspension.rows, [{ by: mod.id }]);
  assert.deepEqual(
    (await logRows(s.owner.id)).map((x) => x.action),
    ['member.suspend'],
  );
});

test('#124 A9 A29: moderate refuses resolved, self, not applicable, invalid and unknown, and a refusal writes nothing', async () => {
  const mod = await moderatorUser();
  const done = await reportedEntry();
  await moderate(mod.id, done.report, 'dismiss');
  await assert.rejects(
    moderate(mod.id, done.report, 'hide'),
    /moderation_resolved/,
  );
  // A report about the moderator.
  const reporter = await member();
  const own = await publish(mod.id, await passed(mod.id));
  await report(reporter.id, own);
  const [self] = await reportsAbout(own);
  await assert.rejects(
    moderate(mod.id, String(self.id), 'dismiss'),
    /moderation_self/,
  );
  // hide or remove on a member report.
  const target = await member();
  await q(
    `insert into public.reports (reporter_id, reported_user_id, reported_alias, reason)
      values ($1, $2, $3, 'spam')`,
    [reporter.id, target.id, target.alias],
  );
  const memberReport = String(
    (
      await q(
        "select id from public.reports where reported_user_id = $1 and target_kind = 'member'",
        [target.id],
      )
    ).rows[0].id,
  );
  for (const action of ['hide', 'remove'])
    await assert.rejects(
      moderate(mod.id, memberReport, action),
      /moderation_not_applicable/,
      action,
    );
  // the entry is gone.
  const gone = await reportedEntry();
  await unpublish(gone.owner.id, gone.entry);
  await assert.rejects(
    moderate(mod.id, gone.report, 'hide'),
    /moderation_not_applicable/,
  );
  await assert.rejects(
    moderate(mod.id, memberReport, 'ban'),
    /moderation_invalid/,
  );
  await assert.rejects(
    moderate(mod.id, memberReport, 'dismiss', 'ab'),
    /moderation_invalid/,
  );
  await assert.rejects(
    moderate(mod.id, randomUUID(), 'dismiss'),
    /moderation_not_found/,
  );
  const state = await q('select state from public.reports where id = $1', [
    memberReport,
  ]);
  assert.equal(state.rows[0].state, 'open', 'nothing resolved');
  assert.deepEqual(await logRows(target.id), [], 'nothing logged');
});

test('#124 A6 A9 A29 D9: a suspended member leaves the leaderboard, search, relations and the showcase, and their own calls are community_not_joined (except showcase_mine); lift restores all', async () => {
  const mod = await moderatorUser();
  const friend = await member();
  const s = await reportedEntry();
  const [low, high] = [friend.id, s.owner.id].sort();
  await q(
    'insert into public.friendships (user_low, user_high) values ($1, $2)',
    [low, high],
  );
  const visible = async () => ({
    leaderboard: (
      await api(
        'select alias from community_private.leaderboard_for($1, 100, 0)',
        [friend.id],
      )
    ).some((r) => r.alias === s.owner.alias),
    search:
      (
        await api('select alias from community_private.find_member($1, $2)', [
          friend.id,
          s.owner.alias,
        ])
      ).length > 0,
    relations: (
      await api('select alias from community_private.relations($1)', [
        friend.id,
      ])
    ).some((r) => r.alias === s.owner.alias),
    showcase: (await list(friend.id)).some((r) => r.entry_id === s.entry),
  });
  assert.deepEqual(await visible(), {
    leaderboard: true,
    search: true,
    relations: true,
    showcase: true,
  });
  await moderate(mod.id, s.report, 'suspend', 'Repeated abuse');
  assert.deepEqual(await visible(), {
    leaderboard: false,
    search: false,
    relations: false,
    showcase: false,
  });
  const suspended = await api('select community_private.suspended($1) s', [
    s.owner.id,
  ]);
  assert.equal(suspended[0].s, true);
  await assert.rejects(list(s.owner.id), /community_not_joined/);
  assert.deepEqual(
    (await mine(s.owner.id)).map((r) => r.entry_id),
    [s.entry],
    'showcase_mine still answers their own entry',
  );
  await assert.rejects(
    api('select * from community_private.relations($1)', [s.owner.id]),
    /community_not_joined/,
  );
  const memberHolds = (await holds(mod.id)).filter(
    (r) => r.alias === s.owner.alias,
  );
  assert.equal(memberHolds.length, 1, 'listed in holds');
  await assert.rejects(
    api('select community_private.lift_suspension($1, $2, $3)', [
      mod.id,
      'no_such_alias',
      'A reason',
    ]),
    /moderation_not_found/,
  );
  await api('select community_private.lift_suspension($1, $2, $3)', [
    mod.id,
    s.owner.alias,
    'Appeal accepted',
  ]);
  assert.deepEqual(await visible(), {
    leaderboard: true,
    search: true,
    relations: true,
    showcase: true,
  });
  assert.equal(
    (await api('select community_private.suspended($1) s', [s.owner.id]))[0].s,
    false,
  );
  assert.deepEqual(
    (await logRows(s.owner.id)).map((r) => r.action),
    ['member.suspend', 'member.lift'],
  );
});

test('#124 A9 A29: restore_entry brings a hidden entry back and logs entry.restore; holds list hidden entries without ids', async () => {
  const mod = await moderatorUser();
  const h = await reportedEntry();
  await moderate(mod.id, h.report, 'hide');
  const listed = (await holds(mod.id)).find((r) => r.entry_id === h.entry);
  assert.ok(listed, 'hidden entry in holds');
  assert.equal(listed.alias, h.owner.alias);
  for (const row of await holds(mod.id)) assert.equal('user_id' in row, false);
  await assert.rejects(
    api('select community_private.restore_entry($1, $2, $3)', [
      mod.id,
      randomUUID(),
      'A reason',
    ]),
    /moderation_not_found/,
  );
  await api('select community_private.restore_entry($1, $2, $3)', [
    mod.id,
    h.entry,
    'Hidden by mistake',
  ]);
  const row = await entryRow(h.entry);
  assert.equal(row?.state, 'visible');
  assert.equal(row?.hidden_at, null);
  assert.deepEqual(
    (await logRows(h.owner.id)).map((r) => r.action),
    ['entry.hide', 'entry.restore'],
  );
  // A moderator cannot restore their own entry or lift their own suspension.
  const other = await moderatorUser();
  const reporter = await member();
  const own = await publish(other.id, await passed(other.id));
  await report(reporter.id, own);
  await moderate(mod.id, String((await reportsAbout(own))[0].id), 'hide');
  await assert.rejects(
    api('select community_private.restore_entry($1, $2, $3)', [
      other.id,
      own,
      'Mine is fine',
    ]),
    /moderation_self/,
  );
  await q(
    'insert into community_private.suspensions (user_id, suspended_by) values ($1, $2)',
    [other.id, mod.id],
  );
  await assert.rejects(
    api('select community_private.lift_suspension($1, $2, $3)', [
      other.id,
      (
        await q('select alias from public.public_aliases where user_id = $1', [
          other.id,
        ])
      ).rows[0].alias,
      'Lift me',
    ]),
    /moderation_self|moderation_forbidden/,
  );
});

const holdRows = async (user: string) =>
  (
    await q(
      'select content_item_id::text item, entry_id::text entry from community_private.showcase_holds where user_id = $1',
      [user],
    )
  ).rows;
const restore = (actor: string, entry: string, reason = 'Checked again') =>
  api('select community_private.restore_entry($1, $2, $3)', [
    actor,
    entry,
    reason,
  ]);

test('#124 A8 A9 A29 D2 D6: a hide holds the project; unpublishing the hidden entry keeps the hold, republishing is showcase_on_hold until a restore', async () => {
  const mod = await moderatorUser();
  const h = await reportedEntry();
  const submission = String(
    (
      await q(
        'select submission_id::text s from community_private.showcase_entries where id = $1',
        [h.entry],
      )
    ).rows[0].s,
  );
  assert.deepEqual(await holdRows(h.owner.id), [], 'no hold before a hide');
  await moderate(mod.id, h.report, 'hide');
  assert.deepEqual(await holdRows(h.owner.id), [
    { item: content.items['project.portfolio'], entry: h.entry },
  ]);
  await assert.rejects(publish(h.owner.id, submission), /showcase_hidden/);
  await unpublish(h.owner.id, h.entry);
  assert.equal(await entryRow(h.entry), undefined, 'the learner unpublished');
  assert.equal((await holdRows(h.owner.id)).length, 1, 'the hold stays');
  await assert.rejects(
    publish(h.owner.id, submission),
    /showcase_on_hold/,
    'the same submission',
  );
  await assert.rejects(
    publish(h.owner.id, await passed(h.owner.id)),
    /showcase_on_hold/,
    'another passed submission of the same project',
  );
  const other = await publish(
    h.owner.id,
    await passed(h.owner.id, 'project.landing'),
  );
  assert.equal(
    (await entryRow(other))?.state,
    'visible',
    'another project is not held',
  );
  const listed = (await holds(mod.id)).filter((r) => r.entry_id === h.entry);
  assert.deepEqual(
    listed.map((r) => [r.kind, r.alias, r.title_en]),
    [['entry', h.owner.alias, 'project.portfolio']],
    'the hold is listed once, with the gone entry id',
  );
  for (const row of await holds(mod.id)) assert.equal('user_id' in row, false);
  await assert.rejects(
    restore(h.owner.id, h.entry),
    /moderation_forbidden/,
    'the learner cannot clear it',
  );
  await restore(mod.id, h.entry, 'Hidden by mistake');
  assert.deepEqual(await holdRows(h.owner.id), [], 'restore clears the hold');
  assert.equal(await entryRow(h.entry), undefined, 'no entry comes back');
  assert.equal(
    (await holds(mod.id)).some((r) => r.entry_id === h.entry),
    false,
  );
  await assert.rejects(
    restore(mod.id, h.entry),
    /moderation_not_found/,
    'twice',
  );
  assert.deepEqual(
    (await logRows(h.owner.id)).map((r) => [r.action, r.e]),
    [
      ['entry.hide', h.entry],
      ['entry.restore', h.entry],
    ],
  );
  const again = await publish(h.owner.id, submission);
  assert.equal((await entryRow(again))?.state, 'visible', 'shared again');
});

test('#124 A9 A29 D6: restoring a hidden entry that still exists also clears its hold', async () => {
  const mod = await moderatorUser();
  const h = await reportedEntry();
  await moderate(mod.id, h.report, 'hide');
  await restore(mod.id, h.entry);
  assert.equal((await entryRow(h.entry))?.state, 'visible');
  assert.deepEqual(await holdRows(h.owner.id), []);
  const replaced = await publish(h.owner.id, await passed(h.owner.id));
  assert.equal(replaced, h.entry, 'publishing replaces as before');
});

test('#124 A9 A29 D6: remove still bars the project after the learner unpublished the reported entry, or republished it', async () => {
  const mod = await moderatorUser();
  // Unpublished before the moderator acts.
  const gone = await reportedEntry();
  await unpublish(gone.owner.id, gone.entry);
  await assert.rejects(
    moderate(mod.id, gone.report, 'hide'),
    /moderation_not_applicable/,
    'hide needs the entry',
  );
  assert.equal(
    await moderate(mod.id, gone.report, 'remove', 'Copied project'),
    'actioned',
  );
  const removals = async (user: string) =>
    (
      await q(
        'select content_item_id::text item from community_private.showcase_removals where user_id = $1',
        [user],
      )
    ).rows.map((r) => r.item);
  assert.deepEqual(await removals(gone.owner.id), [
    content.items['project.portfolio'],
  ]);
  await assert.rejects(
    publish(gone.owner.id, await passed(gone.owner.id)),
    /showcase_removed/,
  );
  assert.deepEqual(
    (await logRows(gone.owner.id)).map((r) => [r.action, r.e]),
    [['entry.remove', gone.entry]],
  );
  // Unpublished and shared again under a new entry id before the remove.
  const back = await reportedEntry();
  await unpublish(back.owner.id, back.entry);
  const fresh = await publish(back.owner.id, await passed(back.owner.id));
  assert.notEqual(fresh, back.entry);
  await moderate(mod.id, back.report, 'remove', 'Copied project');
  assert.equal(await entryRow(fresh), undefined, 'the new entry goes too');
  assert.deepEqual(await removals(back.owner.id), [
    content.items['project.portfolio'],
  ]);
  // A hidden, then unpublished entry: remove clears the hold.
  const held = await reportedEntry();
  const second = await member();
  await report(second.id, held.entry, 'inappropriate');
  await moderate(mod.id, held.report, 'hide');
  await unpublish(held.owner.id, held.entry);
  const open = (await reportsAbout(held.entry)).find((r) => r.state === 'open');
  assert.ok(open, 'the second report is still open');
  assert.equal(
    (await queue(mod.id)).find((r) => r.report_id === open.id)?.entry_state,
    'gone',
  );
  await moderate(mod.id, String(open.id), 'remove', 'Copied project');
  assert.deepEqual(await holdRows(held.owner.id), [], 'the hold is replaced');
  assert.equal(
    (await holds(mod.id)).some((r) => r.entry_id === held.entry),
    false,
  );
  await assert.rejects(
    publish(held.owner.id, await passed(held.owner.id)),
    /showcase_removed/,
  );
});

test('#124 A8 A29 D4: a suspended learner, or one who left the community, can still unpublish their own entry', async () => {
  const mod = await moderatorUser();
  const s = await reportedEntry();
  await moderate(mod.id, s.report, 'suspend', 'Repeated abuse');
  await unpublish(s.owner.id, s.entry);
  assert.equal(await entryRow(s.entry), undefined, 'suspended: deleted');
  const left = await member();
  const entry = await publish(left.id, await passed(left.id));
  await withdraw(left.id);
  await unpublish(left.id, entry);
  assert.equal(await entryRow(entry), undefined, 'withdrawn: deleted');
  const owner = await member();
  const foreign = await publish(owner.id, await passed(owner.id));
  await unpublish(s.owner.id, foreign);
  assert.ok(await entryRow(foreign), "another learner's entry stays");
});

test('#124 A8 A29 D4: a suspended learner, or one who left the community, lists only their own projects and entries with showcase_mine; a learner who never joined, and a null actor, are refused', async () => {
  const mod = await moderatorUser();
  const s = await reportedEntry();
  const other = await member();
  const otherEntry = await publish(other.id, await passed(other.id));
  const hidden = await reportedEntry();
  await moderate(mod.id, hidden.report, 'hide');
  await moderate(mod.id, s.report, 'suspend', 'Repeated abuse');
  const ownSubmissions = async (user: string) =>
    (
      await q(
        'select id::text id from public.assignment_submissions where user_id = $1',
        [user],
      )
    ).rows.map((r) => String(r.id));

  const suspendedRows = await mine(s.owner.id);
  assert.deepEqual(
    suspendedRows.map((r) => [r.entry_id, r.entry_state]),
    [[s.entry, 'visible']],
    'suspended: their own entry, with its id',
  );
  const suspendedOwn = await ownSubmissions(s.owner.id);
  for (const row of suspendedRows) {
    assert.ok(
      suspendedOwn.includes(String(row.submission_id)),
      'own rows only',
    );
    assert.notEqual(row.entry_id, otherEntry);
    assert.notEqual(row.entry_id, hidden.entry);
    assert.equal('user_id' in row, false);
    assert.equal('alias' in row, false);
  }

  const left = await member();
  const leftEntry = await publish(left.id, await passed(left.id));
  await passed(left.id, 'project.landing');
  await withdraw(left.id);
  const leftRows = await mine(left.id);
  assert.equal(leftRows.length, 2, 'withdrawn: every passed project of theirs');
  assert.deepEqual(
    leftRows.filter((r) => r.entry_id !== null).map((r) => r.entry_id),
    [leftEntry],
    'withdrawn: their own entry only',
  );
  const leftOwn = await ownSubmissions(left.id);
  for (const row of leftRows)
    assert.ok(leftOwn.includes(String(row.submission_id)), 'own rows only');

  await q(
    'insert into community_private.suspensions (user_id, suspended_by) values ($1, $2)',
    [hidden.owner.id, mod.id],
  );
  assert.deepEqual(
    (await mine(hidden.owner.id)).map((r) => [r.entry_id, r.entry_state]),
    [[hidden.entry, 'hidden']],
    'a suspended learner sees their own hidden entry too',
  );

  const stranger = await newUser();
  await passed(stranger);
  await assert.rejects(mine(stranger), /community_not_joined/);
  await assert.rejects(mine(null as unknown as string), /community_invalid/);

  await unpublish(s.owner.id, s.entry);
  assert.deepEqual(
    (await mine(s.owner.id)).map((r) => r.entry_id),
    [null],
    'after unpublishing, the project stays listed without an entry',
  );
});

test('#124 A1-A4 A29: deleting an account cascades its entries, removals, holds and suspensions, and the log rows stay', async () => {
  const mod = await moderatorUser();
  const h = await reportedEntry();
  await moderate(mod.id, h.report, 'suspend', 'Repeated abuse');
  const second = await passed(h.owner.id, 'project.landing');
  await q(
    'insert into community_private.showcase_removals (user_id, content_item_id) values ($1, $2)',
    [h.owner.id, content.items['project.landing']],
  );
  await q(
    'insert into community_private.showcase_holds (user_id, content_item_id, entry_id) values ($1, $2, $3)',
    [h.owner.id, content.items['project.portfolio'], randomUUID()],
  );
  assert.ok(second);
  await q('delete from auth.users where id = $1', [h.owner.id]);
  for (const table of [
    'community_private.showcase_entries',
    'community_private.showcase_removals',
    'community_private.showcase_holds',
    'community_private.suspensions',
  ]) {
    const { rows } = await q(
      `select count(*)::int n from ${table} where user_id = $1`,
      [h.owner.id],
    );
    assert.equal(rows[0].n, 0, table);
  }
  assert.equal((await logRows(h.owner.id)).length, 1, 'the log row stays');
});
