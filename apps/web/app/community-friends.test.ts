import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { communityText } from './community/community-text';

// #34 (34a) AC18-AC20: the Friends card on /community. Contract: CommunityView
// takes a `friends` prop with the GET /v1/community/friends body, or null when
// that fetch failed; the existing props are unchanged. Interactive facts
// (dialogs, focus) are read from the source, as in code-editor.test.ts.
// The view is loaded lazily so the text and source checks run on their own.
type Props = Parameters<
  typeof import('./community/community-view').CommunityView
>[0];
const router = {
  back: () => undefined,
  forward: () => undefined,
  refresh: () => undefined,
  push: () => undefined,
  replace: () => undefined,
  prefetch: () => undefined,
};
// Any action name the view uses resolves to a no-op.
const actions = new Proxy({} as Props['actions'], {
  get: (_target, name) => (name === 'then' ? undefined : async () => null),
});
const full = {
  friends: [
    {
      alias: 'pal_one',
      full_track_pct: 66.7,
      since: '2026-12-01T10:00:00.000Z',
    },
  ],
  incoming: [
    {
      request_id: '11111111-1111-4111-8111-111111111111',
      alias: 'asker_one',
      full_track_pct: 55,
      sent_at: '2026-12-02T10:00:00.000Z',
    },
  ],
  outgoing: [
    {
      request_id: '22222222-2222-4222-8222-222222222222',
      alias: 'waiting_one',
      full_track_pct: 80,
      sent_at: '2026-12-03T10:00:00.000Z',
    },
  ],
  blocked: [{ alias: 'muted_one', blocked_at: '2026-12-04T10:00:00.000Z' }],
};
const empty = { friends: [], incoming: [], outgoing: [], blocked: [] };

// Test harness only: the .tsx files run as CommonJS under tsx with classic
// JSX, so provide React globally and resolve @elzero/ui (exports has only an
// "import" condition) to its built entry.
(globalThis as { React?: unknown }).React = React;
const ui = fileURLToPath(
  new URL('../node_modules/@elzero/ui/dist/index.js', import.meta.url),
);
const loader = Module as unknown as {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
};
const resolve = loader._resolveFilename;
loader._resolveFilename = function (request, ...rest) {
  return request === '@elzero/ui' ? ui : resolve.call(this, request, ...rest);
};

async function render(
  friends: unknown,
  { locale = 'en', joined = true } = {} as {
    locale?: 'en' | 'ar';
    joined?: boolean;
  },
) {
  const props = {
    locale,
    status: joined
      ? { joined: true, alias: 'me_member' }
      : { joined: false, invitation_eligible: true as const },
    rows: [{ rank: 1, alias: 'top_one', full_track_pct: 90 }],
    actions,
    friends,
  } as unknown as Props;
  const { CommunityView } = await import('./community/community-view');
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(CommunityView, props),
    ),
  );
}

const source = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const communitySources = () =>
  readdirSync(new URL('./community/', import.meta.url))
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => source(`./community/${f}`))
    .join('\n');

// --- AC18: the card and its states ----------------------------------------

test('AC18: a member sees the Friends card with search, requests, friends and blocked sections', async () => {
  const html = await render(full);
  const heading = html.match(/<h2 id="([^"]+)"[^>]*>Friends<\/h2>/);
  assert.ok(heading, 'Friends heading');
  assert.ok(
    html.includes(`aria-labelledby="${heading[1]}"`),
    'card is labelled',
  );
  for (const section of ['Find a member', 'Requests', 'Blocked'])
    assert.ok(html.includes(section), section);
  // Search form: alias input is LTR, 20 max, with the exact-pseudonym hint.
  assert.match(
    html,
    /<input[^>]*dir="ltr"[^>]*maxlength="20"|<input[^>]*maxlength="20"[^>]*dir="ltr"/i,
  );
  assert.match(html, /exact pseudonym/i);
  assert.match(html, />Search</);
  // Every alias is isolated LTR.
  for (const alias of ['pal_one', 'asker_one', 'waiting_one', 'muted_one'])
    assert.ok(html.includes(`<bdi dir="ltr">${alias}</bdi>`), alias);
  // Actions by row.
  for (const label of [
    'Accept',
    'Decline',
    'Cancel',
    'Remove',
    'Block',
    'Report',
    'Unblock',
  ])
    assert.ok(html.includes(label), label);
  assert.ok(html.includes('66.7%'), 'friend percent');
  // Blocked list is a collapsed <details>.
  assert.match(
    html,
    /<details(?![^>]*\bopen\b)[^>]*>[\s\S]*muted_one[\s\S]*<\/details>/,
  );
  // The leaderboard stays.
  assert.ok(html.includes('top_one'));
});

test('AC18: the section order is find, requests, friends, blocked', async () => {
  const html = await render(full);
  const at = (s: string) => html.indexOf(s);
  assert.ok(at('Find a member') >= 0);
  assert.ok(at('Find a member') < at('asker_one'));
  assert.ok(at('asker_one') < at('pal_one'));
  assert.ok(at('pal_one') < at('muted_one'));
});

test('AC18: empty states', async () => {
  const html = await render(empty);
  for (const text of [
    'No pending requests.',
    'No friends yet. Find a member by pseudonym.',
    'You have not blocked anyone.',
  ])
    assert.ok(html.includes(text), text);
});

test('AC18: a failed friends fetch shows a warning banner inside the Friends card only', async () => {
  const html = await render(null);
  assert.ok(html.includes('Find a member') || html.includes('Friends'));
  assert.equal((html.match(/ui-banner ui-tone-warning/g) ?? []).length, 1);
  assert.ok(html.includes('top_one'), 'leaderboard still renders');
  const ok = await render(full);
  assert.equal(ok.includes('ui-tone-warning'), false);
});

test('AC18: non-members do not see the Friends card', async () => {
  const html = await render(undefined, { joined: false });
  for (const text of ['Find a member', 'No pending requests.', 'Blocked'])
    assert.equal(html.includes(text), false, text);
  // An invited learner who has not joined still sees the leaderboard (B033).
  assert.ok(html.includes('top_one'), 'leaderboard for an invited learner');
  // Same props as a member: the card shows.
  assert.ok((await render(empty)).includes('Find a member'));
});

test('AC18/AC20: Arabic renders the card in Arabic with Arabic-EG digits and LTR aliases', async () => {
  const html = await render(full, { locale: 'ar' });
  assert.equal(html.includes('Find a member'), false);
  assert.ok(html.includes('<bdi dir="ltr">pal_one</bdi>'));
  assert.ok(
    html.includes(
      new Intl.NumberFormat('ar-EG', {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format(0.667),
    ),
  );
  const ar = await render(empty, { locale: 'ar' });
  for (const text of ['No pending requests.', 'You have not blocked anyone.'])
    assert.equal(ar.includes(text), false, text);
});

// --- Text ------------------------------------------------------------------

const keysOf = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object'
    ? Object.entries(value).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];
const valuesOf = (value: unknown): string[] =>
  value && typeof value === 'object'
    ? Object.values(value).flatMap(valuesOf)
    : typeof value === 'string'
      ? [value]
      : [];

test('AC18/AC19: English strings from the spec are in community-text', async () => {
  const en = valuesOf(communityText.en);
  for (const text of [
    'No member with this exact pseudonym.',
    'No pending requests.',
    'No friends yet. Find a member by pseudonym.',
    'You have not blocked anyone.',
    'They will not see you and you will not see them in the community. Any friendship or request between you ends.',
    'Report sent. Moderators will review it. The member is not told who reported them.',
  ])
    assert.ok(en.includes(text), text);
});

test('AC18: new error keys exist in both languages; Arabic has every English key', async () => {
  for (const locale of ['en', 'ar'] as const)
    for (const key of [
      'member_not_found',
      'invalid_target',
      'already_friends',
      'incoming_request_exists',
      'request_limit',
      'request_not_found',
      'rate_limited',
    ])
      assert.ok(communityText[locale].errors[key], `${locale} ${key}`);
  assert.deepEqual(
    keysOf(communityText.ar).sort(),
    keysOf(communityText.en).sort(),
  );
  const en = valuesOf(communityText.en);
  for (const value of valuesOf(communityText.ar))
    assert.ok(
      /[؀-ۿ]/.test(value) || !en.includes(value) || /^[\d%\s]*$/.test(value),
      `untranslated Arabic: ${value}`,
    );
});

// --- AC19: dialogs (source facts; live keyboard check by Hana) ---------------

test('AC19: block, remove and report use the shared ModalDialog with labelled controls', () => {
  const src = communitySources();
  // ModalDialog is a native modal <dialog>: Esc closes it (onCancel) and
  // focus returns to the opener; the live keyboard check is Hana's.
  assert.match(src, /import \{[^}]*\bModalDialog\b[^}]*\} from '@elzero\/ui'/);
  assert.match(src, /<ModalDialog[\s\S]*?closeLabel=\{t\.close\}/);
  for (const title of ['t.blockTitle', 't.removeTitle', 't.reportTitle'])
    assert.ok(src.includes(title), title);
  assert.doesNotMatch(src, /<dialog|showModal\(\)/, 'no bespoke dialog');
  assert.match(src, /<fieldset/);
  assert.match(src, /<legend/);
  assert.equal((src.match(/type="radio"/g) ?? []).length >= 1, true);
  assert.match(src, /<textarea/);
  assert.match(src, /maxLength=\{detailsMax\}/);
  assert.match(src, /const detailsMax = 500;/);
  assert.match(src, /aria-busy/);
  assert.match(src, /danger/);
  for (const reason of [
    'harassment',
    'spam',
    'inappropriate',
    'impersonation',
    'other',
  ])
    assert.ok(src.includes(`'${reason}'`), reason);
});

test('AC19: every friend action clears the last outcome before it runs', () => {
  // So two equal outcomes in a row (two accepts) still move focus to the
  // message and are announced.
  const card = source('./community/friends-card.tsx');
  const act = card.slice(card.indexOf('const act = ('));
  assert.match(
    act.slice(0, act.indexOf('start(')),
    /onOutcome\(null, null, false\);\s*$/,
  );
});

test('AC19: the search live region holds text only, not the result row', async () => {
  const card = source('./community/friends-card.tsx');
  const live = card.match(/<p role="status"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(live, 'status paragraph');
  assert.doesNotMatch(live[1], /<ul|row\(|button/);
});

test('AC19: a search typed with capitals is kept under the stored alias, so actions on the result update it', async () => {
  // The result's buttons pass result.alias (stored, lowercase) to act, which
  // updates the row only when that equals the searched alias. A phone
  // keyboard types "Zed" for "zed".
  await render(full); // installs the @elzero/ui resolver first
  const { searchedAlias } = await import('./community/friends-card');
  const zed = { alias: 'zed', full_track_pct: 10, relation: 'none' } as const;
  assert.equal(searchedAlias('Zed', zed), 'zed');
  assert.equal(searchedAlias('ZED_two', null), 'zed_two');
  const card = source('./community/friends-card.tsx');
  assert.match(card, /setSearched\(searchedAlias\(alias, outcome\.member\)\)/);
  assert.match(card, /if \(alias === searched\)/);
  // The alias fields do not capitalise or autocorrect.
  for (const html of [
    await render(full),
    await render(null, { joined: false }),
  ]) {
    const field = html.match(/<input[^>]*id="[^"]*-alias"[^>]*>/);
    assert.ok(field, 'alias input');
    assert.match(field[0], /autoCapitalize="none"/i);
    assert.match(field[0], /autoCorrect="off"/i);
    assert.match(field[0], /spellCheck="false"/i);
  }
});

// --- Wiring ----------------------------------------------------------------

test('api-client has one function per friends route; the page passes friends to the view', () => {
  const client = source('./api-client.ts');
  for (const path of [
    '/v1/community/members',
    '/v1/community/friends',
    '/v1/community/friend-requests',
    '/v1/community/blocks',
    '/v1/community/reports',
    // #123 Part B.
    '/v1/community/challenges',
  ])
    assert.ok(client.includes(path), path);
  for (const method of ["'POST'", "'DELETE'"])
    assert.ok(client.includes(method));
  const page = source('./community/page.tsx');
  assert.match(page, /friends=\{/);
  assert.match(page, /Promise\.all/);
});

// --- AC20: CSS ---------------------------------------------------------------

test('AC20: friends CSS uses M3 variables and logical properties only', () => {
  const css = source('./styles.css');
  const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
    ([, selector]) => /friend/.test(selector),
  );
  assert.ok(blocks.length > 0, 'friends rules exist');
  for (const [, selector, body] of blocks) {
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i, `hex in ${selector}`);
    assert.doesNotMatch(
      body,
      /(^|[\s;])(margin|padding|border)-(left|right)\s*:|(^|[\s;])(left|right)\s*:|text-align\s*:\s*(left|right)/,
      `physical property in ${selector}`,
    );
  }
});
