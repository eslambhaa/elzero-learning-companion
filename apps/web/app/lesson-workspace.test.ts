import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// #81a source and stylesheet checks (AC 5, 7, 13-15, 17, 19-20, 23).
// Contract: .abdy/jobs/81/tests.md.

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const view = () => read('./learn/[lesson]/lesson-view.tsx');

// A small stylesheet reader: top-level rules and the rules inside @media
// blocks, in source order. It is enough for this file's own CSS.
type Rule = { media: string | null; selectors: string[]; decls: string[][] };
function parseCss(source: string): Rule[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: Rule[] = [];
  const walk = (text: string, media: string | null) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const prelude = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === '{') depth += 1;
        else if (text[j] === '}') depth -= 1;
        j += 1;
      }
      const body = text.slice(open + 1, j - 1);
      if (prelude.startsWith('@media')) {
        const query = prelude.slice(6).trim();
        walk(body, media ? `${media} and ${query}` : query);
      } else if (!prelude.startsWith('@')) {
        rules.push({
          media,
          selectors: prelude
            .split(',')
            .map((selector) =>
              selector.trim().replace(/\s+/g, ' ').replace(/"/g, "'"),
            ),
          decls: body
            .split(';')
            .map((decl) => decl.trim())
            .filter(Boolean)
            .map((decl) => {
              const colon = decl.indexOf(':');
              return [
                decl.slice(0, colon).trim(),
                decl
                  .slice(colon + 1)
                  .trim()
                  .replace(/\s+/g, ' '),
              ];
            }),
        });
      }
      i = j;
    }
  };
  walk(css, null);
  return rules;
}
const px = (value: string) => {
  const match = value.match(/^([\d.]+)(px|rem|em)$/);
  assert.ok(match, `unreadable length ${value}`);
  return Number(match[1]) * (match[2] === 'px' ? 1 : 16);
};
// Whether a media query applies on a screen of the given width with default
// user preferences (no reduced motion, light scheme).
const applies = (media: string | null, width: number) => {
  if (!media) return true;
  const features = [...media.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]!);
  const types = media.replace(/\([^)]*\)/g, ' ').replace(/\band\b/g, ' ');
  if (/\b(print|not|only)\b/.test(types)) return false;
  return features.every((feature) => {
    const [name, value] = feature.split(':').map((part) => part.trim());
    if (name === 'min-width') return width >= px(value!);
    if (name === 'max-width') return width <= px(value!);
    return false;
  });
};
const css = read('./styles.css');
const rules = parseCss(css);
/** The cascaded value of `prop` for exactly `selector` at a viewport width. */
const value = (selector: string, prop: string, width: number) => {
  let found: string | undefined;
  for (const rule of rules)
    if (rule.selectors.includes(selector) && applies(rule.media, width))
      for (const [name, val] of rule.decls) if (name === prop) found = val;
  return found;
};
const lessonRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.lesson-|data-focus-mode/.test(selector)),
);

test('AC23 and AC24: the page looks up the group on the server and adds no API call', () => {
  const page = read('./learn/[lesson]/page.tsx');
  assert.match(
    page,
    /import\s*\{[^}]*\blessonGroup\b[^}]*\}\s*from\s*'\.\.\/\.\.\/roadmap\/stage-catalog'/,
  );
  assert.match(page, /\blessonGroup\(/);
  assert.match(page, /\bgroup=\{/);
  const api = [
    ...page.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[./]*api-client'/g),
  ]
    .flatMap((match) => match[1]!.split(',').map((name) => name.trim()))
    .filter(Boolean)
    .sort();
  assert.deepEqual(api, ['getLesson', 'getLessonNote']);
  assert.doesNotMatch(page, /\bfetch\(|getRoadmap/);
  assert.doesNotMatch(page, /^\s*['"]use client['"]/);
});

test('AC26 and AC24 (rewrites the 81a AC7 test): the actions are notes plus markLessonComplete, and the view has no fetch code', () => {
  const source = read('./learn/[lesson]/actions.ts');
  const exported = [
    ...source.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+(\w+)/g),
  ]
    .map((match) => match[1]!)
    .sort();
  assert.deepEqual(exported, ['markLessonComplete', 'reloadNote', 'saveNote']);
  assert.doesNotMatch(source, /export\s*\{/);
  for (const path of [
    './learn/[lesson]/lesson-view.tsx',
    './learn/[lesson]/lesson-notes.tsx',
  ]) {
    const code = read(path);
    assert.doesNotMatch(
      code,
      /\/v1\/|\/progress\b|\bfetch\(|sendBeacon|XMLHttpRequest|markLessonComplete|recordLessonCompletion/,
      path,
    );
    // Types only from the API client: the view never calls it.
    for (const match of code.matchAll(
      /import\s+(type\s+)?[^;]*?from\s*'[./]*api-client'/g,
    ))
      assert.ok(match[1], `${path} imports api-client at run time`);
  }
  // Player events only change what is shown.
  const code = view();
  assert.match(code, /cuePlaylist\(/);
  assert.match(code, /onError/);
  assert.match(code, /\bplayerView\(/);
});

test('AC5: the current row scrolls into view without smooth scrolling', () => {
  const code = view();
  assert.match(code, /scrollIntoView\(\s*\{[^}]*block:\s*'nearest'/);
  assert.doesNotMatch(code, /behavior:\s*'smooth'/);
});

test('AC5 (round 2): the scroll runs only when the shown list overflows, so the page does not jump', () => {
  const code = view();
  // The list has its own ref, and the effect checks it overflows and is shown
  // before it calls scrollIntoView.
  assert.match(code, /<ol\s+ref=\{list\}/);
  const effect = code.slice(
    code.indexOf('React.useEffect', code.indexOf('function Outline')),
  );
  const scroll = effect.indexOf('scrollIntoView(');
  assert.ok(scroll > 0);
  const guard = effect.slice(0, scroll);
  assert.match(guard, /scrollHeight\s*>\s*\w+\.clientHeight/);
  assert.match(guard, /getClientRects\(\)\.length\s*===\s*0/);
});

test('AC8 and AC13: offline fallback copy, focus labels and cleanup are in the view in both languages', () => {
  const code = view();
  for (const copy of [
    'Focus mode',
    'وضع التركيز',
    'Exit focus mode',
    'إنهاء وضع التركيز',
    'No official link is available for this lesson yet',
    'لا يوجد رابط رسمي لهذا الدرس بعد',
  ])
    assert.ok(code.includes(copy), copy);
  // When offline the fallback says the connection is lost.
  assert.match(code, /'[^'\n]*\bconnection\b[^'\n]*'/i);
  assert.match(code, /'[^'\n]*الاتصال[^'\n]*'/);
  assert.match(code, /removeAttribute\(\s*'data-focus-mode'\s*\)/);
  assert.match(code, /'Escape'/);
  assert.match(code, /\bBackIcon\b/);
  assert.match(code, /\bForwardIcon\b/);
  assert.match(code, /from\s*'\.\.\/\.\.\/roadmap\/roadmap-icons'/);
  assert.match(code, /\bcountLabel\(/);
  assert.doesNotMatch(code, /[✕✖✓○▶ⓘ⚙⛶]/u);
  assert.doesNotMatch(code, /Focus Mode|Exit Focus Mode/);
});

test('AC8 (round 3): the offline line in the fallback is chosen by whether the lesson has a video', () => {
  const code = view();
  assert.match(
    code,
    /\{offline && <p>\{offlineLine\(locale, video !== null\)\}<\/p>\}/,
  );
  assert.doesNotMatch(code, /<p>\{t\.offline\}<\/p>/);
});

test('AC17: the loading state keeps its status inside the lesson layout', () => {
  const loading = read('./learn/[lesson]/loading.tsx');
  assert.match(loading, /role="status"/);
  assert.match(loading, /lesson-page/);
  assert.match(loading, /lesson-header/);
  assert.ok(loading.includes('جارٍ تحميل الدرس…'));
  assert.ok(loading.includes('Loading lesson…'));
  // Placeholder blocks, if any, are hidden from screen readers.
  if (/lesson-placeholder|lesson-skeleton/.test(loading))
    assert.match(loading, /aria-hidden="true"/);
});

test('AC19 and Q3: the two player-stage tokens are the only new colours, the same in light and dark', () => {
  const dark = css.indexOf("html[data-theme='dark'] {");
  assert.ok(dark > 0);
  const root = css.indexOf(':root {');
  assert.ok(root >= 0);
  const light = css.slice(root, css.indexOf('}', root));
  const darkBlock = css.slice(dark, css.indexOf('}', dark));
  for (const block of [light, darkBlock]) {
    assert.ok(block.includes('--player-stage: #111318;'));
    assert.ok(block.includes('--on-player-stage: #ffffff;'));
  }
  assert.equal(
    value('.lesson-player', 'background', 1440) ??
      value('.lesson-player', 'background-color', 1440),
    'var(--player-stage)',
  );
  assert.equal(
    value('.lesson-player', 'color', 1440),
    'var(--on-player-stage)',
  );
});

test('AC19 (round 2): the player card has a hairline edge so it shows on the dark page', () => {
  assert.equal(
    value('.lesson-player', 'border', 1440),
    '1px solid color-mix(in srgb, var(--on-player-stage) 14%, transparent)',
  );
});

test('AC19: lesson CSS takes colours only from tokens', () => {
  assert.ok(lessonRules.length > 20, 'lesson rules found');
  for (const rule of lessonRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop} }`;
      const v =
        prop === 'box-shadow'
          ? val!.replace(/rgb\(0 0 0 \/ [\d.]+\)/g, '')
          : val!;
      assert.doesNotMatch(
        v,
        /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklch)\(/,
        where,
      );
      if (/color|background|border|outline|fill|stroke/.test(prop))
        assert.doesNotMatch(
          v,
          /\b(white|black|red|gray|grey|blue|green)\b/,
          where,
        );
    }
});

test('AC19: lesson CSS uses logical properties and shape-scale radii only', () => {
  for (const rule of lessonRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.doesNotMatch(
        prop!,
        /^(?:(?:margin|padding|border|inset|scroll-margin|scroll-padding)-(?:left|right|top|bottom)\b|(?:left|right|top|bottom)$|(?:min-|max-)?(?:width|height)$|border-(?:top|bottom)-(?:left|right)-radius$)/,
        where,
      );
      if (/^(text-align|float|clear)$/.test(prop!))
        assert.doesNotMatch(val!, /\b(left|right)\b/, where);
      if (prop === 'border-radius')
        for (const part of val!.split(/[\s/]+/))
          assert.ok(
            ['0', '8px', '12px', '16px', '28px', '9999px'].includes(part),
            where,
          );
    }
});

test('AC14: the visual order always matches the DOM order', () => {
  for (const rule of lessonRules)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      assert.notEqual(prop, 'order', where);
      assert.notEqual(prop, 'grid-area', where);
      assert.notEqual(prop, 'grid-row', where);
      if (prop === 'grid-column') assert.equal(val, '1 / -1', where);
      if (prop === 'flex-direction')
        assert.doesNotMatch(val!, /reverse/, where);
    }
});

test('AC14: three columns from 1121px, outline above main and notes down to 921px, one column below', () => {
  assert.equal(
    value('.lesson-grid', 'grid-template-columns', 1440),
    'minmax(0, 17rem) minmax(0, 1fr) minmax(0, 20rem)',
  );
  assert.equal(
    value('.lesson-grid', 'grid-template-columns', 1121),
    'minmax(0, 17rem) minmax(0, 1fr) minmax(0, 20rem)',
  );
  assert.equal(
    value('.lesson-grid', 'grid-template-columns', 1000),
    'minmax(0, 1fr) minmax(0, 18.75rem)',
  );
  assert.equal(value('.lesson-outline', 'grid-column', 1000), '1 / -1');
  for (const width of [920, 600, 320])
    assert.equal(
      value('.lesson-grid', 'grid-template-columns', width),
      'minmax(0, 1fr)',
      `${width}px`,
    );
});

test('AC15: the disclosure shows only up to 1120px; from 1121px the list is always shown and the title is plain', () => {
  for (const width of [1121, 1440]) {
    assert.equal(value('.lesson-outline-toggle', 'display', width), 'none');
    const list = value('.lesson-outline-list[hidden]', 'display', width);
    assert.ok(list && list !== 'none', `list shown at ${width}px`);
    const heading = value('.lesson-outline-heading', 'display', width);
    assert.notEqual(heading, 'none');
  }
  for (const width of [1120, 920, 320]) {
    const toggle = value('.lesson-outline-toggle', 'display', width);
    assert.ok(toggle && toggle !== 'none', `toggle shown at ${width}px`);
    assert.equal(value('.lesson-outline-heading', 'display', width), 'none');
    const list = value('.lesson-outline-list[hidden]', 'display', width);
    assert.ok(!list || list === 'none', `collapsed list hidden at ${width}px`);
  }
  // The full-course list scrolls inside the card.
  assert.equal(value('.lesson-outline-list', 'overflow-y', 1440), 'auto');
  assert.match(
    value('.lesson-outline-list', 'max-block-size', 1440) ?? '',
    /\d+(\.\d+)?vh/,
  );
});

test('AC13: focus mode hides the shell and outline and keeps main and notes', () => {
  for (const selector of [
    'html[data-focus-mode] .academy-topbar',
    'html[data-focus-mode] .academy-sidebar',
    'html[data-focus-mode] .drawer-backdrop',
    'html[data-focus-mode] .lesson-outline',
    'html[data-focus-mode] .mascot-launcher',
  ])
    assert.equal(value(selector, 'display', 1440), 'none', selector);
  assert.equal(
    value('html[data-focus-mode] .lesson-grid', 'grid-template-columns', 1440),
    'minmax(0, 1fr) minmax(0, 20rem)',
  );
  assert.equal(
    value('html[data-focus-mode] .lesson-grid', 'grid-template-columns', 1000),
    'minmax(0, 1fr) minmax(0, 20rem)',
  );
  assert.equal(
    value('html[data-focus-mode] .lesson-grid', 'grid-template-columns', 600),
    'minmax(0, 1fr)',
  );
  assert.notEqual(
    value('html[data-focus-mode] .lesson-header', 'display', 1440),
    'none',
  );
});

test('AC6 and AC22: the player card is rounded, clipped and elevated; titles wrap', () => {
  assert.equal(value('.lesson-player', 'border-radius', 1440), '28px');
  assert.equal(value('.lesson-player', 'overflow', 1440), 'hidden');
  assert.ok(value('.lesson-player', 'box-shadow', 1440), 'elevation');
  assert.equal(
    value('.lesson-player-frame', 'aspect-ratio', 1440)?.replace(/\s/g, ''),
    '16/9',
  );
  for (const selector of ['.lesson-title', '.lesson-outline-row'])
    assert.equal(value(selector, 'overflow-wrap', 320), 'anywhere', selector);
  for (const selector of [
    '.lesson-outline',
    '.lesson-actions',
    '.lesson-notes',
  ])
    assert.equal(value(selector, 'border-radius', 1440), '16px', selector);
});

test('AC3 and AC20: rows, pills, Previous/Next and the disclosure are at least 44px tall on narrow screens', () => {
  for (const selector of [
    '.lesson-outline-row',
    '.lesson-button',
    '.lesson-outline-toggle',
  ]) {
    const size = value(selector, 'min-block-size', 600);
    assert.ok(size, `${selector} has min-block-size`);
    assert.ok(px(size) >= 44, `${selector} ${size}`);
  }
  const row = value('.lesson-outline-row', 'min-block-size', 1440);
  assert.ok(row && px(row) >= 44, 'rows stay 44px at desktop');
});

test('AC20: no lesson rule removes the focus ring', () => {
  for (const rule of lessonRules)
    for (const [prop, val] of rule.decls)
      if (prop === 'outline' || prop === 'outline-style')
        assert.doesNotMatch(val!, /^(none|0)$/, rule.selectors.join(', '));
});

test('AC13: lesson transitions stop under reduced motion', () => {
  const moving = lessonRules.filter(
    (rule) =>
      !rule.media?.includes('prefers-reduced-motion') &&
      rule.decls.some(
        ([prop, val]) =>
          /^(transition|animation)/.test(prop!) && val !== 'none',
      ),
  );
  if (moving.length === 0) return;
  const reduced = lessonRules.filter((rule) =>
    rule.media?.includes('prefers-reduced-motion: reduce'),
  );
  for (const rule of moving)
    for (const selector of rule.selectors)
      assert.ok(
        reduced.some((entry) => entry.selectors.includes(selector)),
        `${selector} keeps moving under reduced motion`,
      );
});

const fill = (selector: string) =>
  value(selector, 'background', 1440) ??
  value(selector, 'background-color', 1440);

test('AC12: the notes status chip takes a soft tone per state', () => {
  const chip = (status: string) =>
    fill(`.lesson-notes-status[data-status='${status}']`);
  assert.equal(chip('saved'), 'var(--success-soft)');
  assert.equal(chip('offline'), 'var(--warning-soft)');
  assert.equal(chip('unsaved'), 'var(--warning-soft)');
  assert.equal(chip('failed'), 'var(--danger-soft)');
  assert.equal(chip('conflict'), 'var(--danger-soft)');
});

test('AC10: Next is tonal and the current outline row uses the accent tokens', () => {
  assert.equal(fill('.lesson-neighbour-next'), 'var(--secondary-container)');
  assert.equal(
    value('.lesson-neighbour-next', 'color', 1440),
    'var(--on-secondary-container)',
  );
  const current = rules.filter((rule) =>
    rule.selectors.some((selector) =>
      /^\.lesson-outline-row(\[aria-current='page'\]|\.is-current)$/.test(
        selector,
      ),
    ),
  );
  const decls = new Map(
    current.flatMap((rule) => rule.decls) as [string, string][],
  );
  assert.equal(
    decls.get('background') ?? decls.get('background-color'),
    'var(--accent-soft)',
  );
  assert.match(
    decls.get('border-color') ?? decls.get('border') ?? '',
    /var\(--accent\)/,
  );
  assert.equal(
    value('.lesson-outline-row', 'background', 1440) ??
      value('.lesson-outline-row', 'background-color', 1440),
    'var(--surface-container-low)',
  );
});

// --- #81b Part B: wiring, source and stylesheet checks ------------------------
// Spec: .abdy/jobs/81b/spec.md (Part B); contract in .abdy/jobs/81b/tests-b.md.

/** The body of the top-level declaration that starts at `marker`. */
const declaration = (code: string, marker: string) => {
  const start = code.indexOf(marker);
  assert.ok(start >= 0, `no ${marker}`);
  const end = code.indexOf('\n}\n', start);
  return code.slice(start, end < 0 ? code.length : end + 2);
};

test('AC14: the page passes markLessonComplete in the actions prop and calls no API itself', () => {
  const page = read('./learn/[lesson]/page.tsx');
  assert.match(
    page,
    /import\s*\{[^}]*\bmarkLessonComplete\b[^}]*\}\s*from\s*'\.\/actions'/,
  );
  const prop = page.match(/actions=\{\{([^}]*)\}\}/)?.[1] ?? '';
  const entries = prop
    .split(',')
    .map((entry) => entry.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .sort();
  assert.deepEqual(entries, [
    'complete: markLessonComplete',
    'reload: reloadNote',
    'save: saveNote',
  ]);
  assert.doesNotMatch(page, /\bfetch\(|recordLessonCompletion/);
});

test('AC24: only the completion press calls the action; player events never do', () => {
  const code = view();
  // The action is called only inside the completion controller.
  const controller = declaration(code, 'function createCompletion');
  const outside = code.replace(controller, '');
  assert.match(controller, /\bcomplete\(/, 'the controller calls complete');
  assert.doesNotMatch(outside, /\bcomplete\(/, 'complete( outside the press');
  // press() is reached only from the button's click handler: the nearest
  // enclosing declaration or JSX attribute is an on… handler.
  const presses = [...outside.matchAll(/\.press\(/g)];
  assert.ok(presses.length > 0, 'the workspace presses the controller');
  for (const match of presses) {
    const before = outside.slice(0, match.index!);
    const owners = [
      ...before.matchAll(/(?:const|let|function)\s+(\w+)|\b(\w+)=\{/g),
    ];
    const owner = owners.at(-1);
    const name = owner?.[1] ?? owner?.[2] ?? '';
    assert.match(name, /^on[A-Z]\w*$/, `press() inside ${name || 'nothing'}`);
  }
  // Player code and the online/offline listeners know nothing of it.
  const embed = declaration(code, 'function YouTubeEmbed');
  assert.doesNotMatch(embed, /complete|press|Completion/i);
  const onFailure = code.slice(
    code.indexOf('const onFailure'),
    code.indexOf(');', code.indexOf('const onFailure')),
  );
  assert.doesNotMatch(onFailure, /complete|press/i);
  const network = code.slice(
    code.indexOf("addEventListener('offline'") - 200,
    code.indexOf("removeEventListener('online'"),
  );
  assert.doesNotMatch(network, /complete|press/i);
});

test('AC13: the server action validates its input, sends no user id and revalidates the lesson path', () => {
  const source = read('./learn/[lesson]/actions.ts');
  assert.match(source, /^\s*['"]use server['"]/);
  assert.match(source, /\bcontentKeySchema\b/);
  assert.match(source, /\bidempotencyKeySchema\b/);
  assert.match(
    source,
    /import\s*\{[^}]*\brecordLessonCompletion\b[^}]*\}\s*from\s*'\.\.\/\.\.\/api-client'/,
  );
  assert.match(
    source,
    /revalidatePath\(\s*['`]\/learn\/['`]?\s*(\+\s*)?(\$\{\s*)?encodeURIComponent\(/,
  );
  assert.doesNotMatch(source, /userId|user_id|getSignedInUserId/);
});

// AC 15, 17, 18, 25: the stylesheet

const completeRules = rules.filter((rule) =>
  rule.selectors.some((selector) => /\.lesson-complete\b/.test(selector)),
);

test('AC15: the completion button is 40px tall on desktop and at least 44px at 920px and below', () => {
  const size = (width: number) =>
    value('.lesson-complete', 'min-block-size', width) ??
    value('.lesson-button', 'min-block-size', width);
  assert.equal(size(1440), '40px');
  assert.equal(size(1121), '40px');
  for (const width of [920, 600, 320]) {
    const found = size(width);
    assert.ok(found && px(found) >= 44, `${width}px: ${found}`);
  }
});

test('AC25: the done state takes the accent container tone, not success green', () => {
  const done = completeRules.filter((rule) =>
    rule.selectors.some((selector) =>
      /\.lesson-complete\[data-status='done'\]$/.test(selector),
    ),
  );
  assert.ok(done.length > 0, ".lesson-complete[data-status='done'] rule");
  const decls = new Map(
    done.flatMap((rule) => rule.decls) as [string, string][],
  );
  assert.equal(
    decls.get('background') ?? decls.get('background-color'),
    'var(--accent-soft)',
  );
  assert.match(decls.get('color') ?? '', /^var\(--[\w-]+\)$/);
  assert.notEqual(decls.get('color'), 'var(--accent-soft)');
  for (const rule of completeRules)
    for (const [prop, val] of rule.decls)
      assert.doesNotMatch(
        val!,
        /--success/,
        `${rule.selectors.join(', ')} { ${prop} }`,
      );
  // The done tone is not undone by the disabled look of other pills.
  for (const rule of rules)
    if (rule.selectors.some((selector) => /aria-disabled/.test(selector)))
      assert.ok(
        !rule.selectors.some((selector) =>
          /^\.lesson-button\[aria-disabled='true'\]$/.test(selector),
        ),
        'a generic aria-disabled pill rule would override the done tone',
      );
});

test('AC18: the error message uses the danger container tone', () => {
  const message = rules.filter((rule) =>
    rule.selectors.some((selector) =>
      /^\.lesson-complete-message\b/.test(selector),
    ),
  );
  assert.ok(message.length > 0, '.lesson-complete-message rule');
  const tones = message.flatMap((rule) =>
    rule.decls
      .filter(([prop]) => prop === 'background' || prop === 'background-color')
      .map(([, val]) => val),
  );
  assert.ok(tones.includes('var(--danger-soft)'), tones.join(', '));
});

test('AC18 (round 2): the error status region is never display: none, and empty it cancels the card gap', () => {
  const message = rules.filter((rule) =>
    rule.selectors.some((selector) =>
      /\.lesson-complete-message(?![\w-])/.test(selector),
    ),
  );
  assert.ok(message.length > 0, '.lesson-complete-message rules');
  for (const rule of message)
    for (const [prop, val] of rule.decls) {
      const where = `${rule.selectors.join(', ')} { ${prop}: ${val} }`;
      if (prop === 'display') assert.notEqual(val, 'none', where);
      if (prop === 'visibility') assert.notEqual(val, 'hidden', where);
      if (prop === 'content-visibility') assert.notEqual(val, 'hidden', where);
    }
  // Out of the layout only by a negative margin equal to the card's gap, as
  // the other status regions do.
  for (const width of [1440, 920, 320]) {
    const gap = value('.lesson-actions', 'gap', width);
    assert.ok(gap, `${width}px: .lesson-actions gap`);
    assert.equal(
      value('.lesson-complete-message:empty', 'margin-block-start', width),
      `-${gap}`,
      `${width}px`,
    );
  }
});

test('AC17: no spinner: completion rules never animate', () => {
  assert.ok(completeRules.length > 0, 'completion rules found');
  for (const rule of completeRules)
    for (const [prop, val] of rule.decls)
      if (/^animation/.test(prop!))
        assert.equal(val, 'none', rule.selectors.join(', '));
});

test('AC25: the 3px focus ring shows on the button in every state', () => {
  assert.equal(
    value('button:focus-visible', 'outline', 1440),
    '3px solid var(--focus)',
  );
  for (const rule of completeRules)
    for (const [prop, val] of rule.decls)
      if (/^outline(-color|-style|-width)?$/.test(prop!))
        assert.match(val!, /var\(--focus\)/, rule.selectors.join(', '));
});

// AC 12 and 13: the API client and the server action, with fetch stubbed.

// The API client reads the bearer from the Supabase session; a fixed session
// stands in for it, as in placement-view.test.ts. revalidatePath needs a Next
// request store, so its calls are recorded instead.
const sessionValue = 'session-value-81b';
const session: { value: string | null } = { value: sessionValue };
const requireHere = createRequire(import.meta.url);
const supabaseServer = fileURLToPath(
  new URL('./supabase-server.ts', import.meta.url),
);
requireHere.cache[supabaseServer] = {
  id: supabaseServer,
  filename: supabaseServer,
  loaded: true,
  exports: {
    createSupabaseServerClient: async () => ({
      auth: {
        getSession: async () => ({
          data: {
            session: session.value ? { access_token: session.value } : null,
          },
        }),
        getUser: async () => ({ data: { user: null }, error: null }),
      },
    }),
    getSignedIn: async () => session.value !== null,
    getSignedInUserId: async () => (session.value ? 'user-a' : null),
  },
} as never;
const revalidated: string[] = [];
const nextCache = requireHere.resolve('next/cache');
requireHere.cache[nextCache] = {
  id: nextCache,
  filename: nextCache,
  loaded: true,
  exports: {
    revalidatePath: (path: string) => {
      revalidated.push(path);
    },
    revalidateTag: () => undefined,
    unstable_noStore: () => undefined,
  },
} as never;

type Mod = Record<string, unknown>;
// Read lazily, so each test fails alone until the export exists.
async function exported<T>(path: string, name: string): Promise<T> {
  const mod = (await import(path)) as Mod;
  assert.equal(typeof mod[name], 'function', `${path} exports ${name}`);
  return mod[name] as T;
}
type Call = { url: string; init: RequestInit };
const realFetch = globalThis.fetch;
async function withFetch<T>(
  respond: (call: Call) => Response,
  run: () => Promise<T>,
): Promise<{ result: T; calls: Call[]; logs: string[] }> {
  const calls: Call[] = [];
  const logs: string[] = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
  const saved = methods.map((name) => console[name]);
  for (const name of methods)
    console[name] = (...args: unknown[]) => {
      logs.push(args.map((arg) => String(arg)).join(' '));
    };
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  process.env.NEXT_PUBLIC_API_URL = 'http://api.test';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.test';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'publishable-test';
  try {
    return { result: await run(), calls, logs };
  } finally {
    globalThis.fetch = realFetch;
    methods.forEach((name, i) => (console[name] = saved[i]!));
    session.value = sessionValue;
  }
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) =>
  json(status, { code, message: code, requestId: 'req-1' });
const progressBody = (lessonKey = 'html.lesson-02') => ({
  lessonKey,
  progress: {
    status: 'completed',
    evidenceSource: 'self_report',
    verificationStatus: 'unverified',
    completedAt: '2026-12-22T12:00:00.000Z',
  },
  stageAccess: { state: 'unknown' },
});
const ATTEMPT = '6f1c2b8e-0a4d-4c55-9a3e-2f0b7d9c1e11';
type Record81 = (key: string, idempotencyKey: string) => Promise<unknown>;
const headerOf = (init: RequestInit, name: string) =>
  new Headers(init.headers).get(name);

test('AC12: recordLessonCompletion PUTs {"status":"completed"} with the key, the bearer and no-store', async () => {
  const record = await exported<Record81>(
    './api-client',
    'recordLessonCompletion',
  );
  const body = progressBody();
  const { result, calls, logs } = await withFetch(
    () => json(200, body),
    () => record('html.lesson-02', ATTEMPT),
  );
  assert.deepEqual(result, { ok: true, data: body });
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls as [Call];
  assert.equal(url, 'http://api.test/v1/lessons/html.lesson-02/progress');
  assert.equal(init.method, 'PUT');
  assert.equal(init.body, '{"status":"completed"}');
  assert.equal(headerOf(init, 'idempotency-key'), ATTEMPT);
  assert.equal(headerOf(init, 'authorization'), `Bearer ${sessionValue}`);
  assert.match(headerOf(init, 'content-type') ?? '', /^application\/json/);
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal, 'a timeout signal');
  // The token stays out of the result and the logs.
  assert.ok(!JSON.stringify(result).includes(sessionValue));
  assert.ok(!logs.join('\n').includes(sessionValue), 'token logged');
  // The key is encoded into the path.
  const { calls: encoded } = await withFetch(
    () => json(200, progressBody()),
    () => record('a/b c', ATTEMPT),
  );
  assert.equal(
    encoded[0]!.url,
    'http://api.test/v1/lessons/a%2Fb%20c/progress',
  );
});

test('AC12: recordLessonCompletion maps every status, a timeout, a network error and a bad body', async () => {
  const record = await exported<Record81>(
    './api-client',
    'recordLessonCompletion',
  );
  const cases: [string, () => Response, string][] = [
    ['400', () => problem(400, 'invalid_request'), 'invalid'],
    ['401', () => problem(401, 'unauthenticated'), 'unauthenticated'],
    ['403', () => problem(403, 'stage_locked'), 'locked'],
    ['403 no body', () => new Response(null, { status: 403 }), 'locked'],
    ['404', () => problem(404, 'lesson_not_found'), 'notFound'],
    ['409', () => problem(409, 'idempotency_key_reused'), 'conflict'],
    ['429', () => problem(429, 'rate_limited'), 'rateLimited'],
    ['503', () => problem(503, 'service_unavailable'), 'unavailable'],
    ['500', () => problem(500, 'internal_error'), 'failed'],
    [
      'timeout',
      () => {
        throw new DOMException('The operation timed out.', 'TimeoutError');
      },
      'unavailable',
    ],
    [
      'network',
      () => {
        throw new TypeError('fetch failed');
      },
      'unavailable',
    ],
    ['not json', () => new Response('<html>', { status: 200 }), 'failed'],
    [
      'verified claim',
      () =>
        json(200, {
          ...progressBody(),
          progress: {
            ...progressBody().progress,
            verificationStatus: 'verified',
          },
        }),
      'failed',
    ],
    [
      'extra field',
      () => json(200, { ...progressBody(), userId: 'someone' }),
      'failed',
    ],
    [
      'lessonId instead of lessonKey',
      () => {
        const { lessonKey, ...rest } = progressBody();
        return json(200, { ...rest, lessonId: lessonKey });
      },
      'failed',
    ],
  ];
  for (const [name, respond, error] of cases) {
    const { result, logs } = await withFetch(respond, () =>
      record('html.lesson-02', ATTEMPT),
    );
    assert.deepEqual(result, { ok: false, error }, name);
    assert.ok(!JSON.stringify(result).includes(sessionValue), name);
    assert.ok(!logs.join('\n').includes(sessionValue), `${name}: token logged`);
  }
});

test('AC12: no session or no API URL answers without a request; the read uses the 3 s timeout', async () => {
  const record = await exported<Record81>(
    './api-client',
    'recordLessonCompletion',
  );
  const respond = () => json(200, progressBody());
  const { result: noToken, calls: none } = await withFetch(
    respond,
    async () => {
      session.value = null;
      return record('html.lesson-02', ATTEMPT);
    },
  );
  assert.deepEqual(noToken, { ok: false, error: 'unauthenticated' });
  assert.equal(none.length, 0);
  const { result: noBase, calls: noCalls } = await withFetch(
    respond,
    async () => {
      delete process.env.NEXT_PUBLIC_API_URL;
      return record('html.lesson-02', ATTEMPT);
    },
  );
  assert.deepEqual(noBase, { ok: false, error: 'unavailable' });
  assert.equal(noCalls.length, 0);
  const client = read('./api-client.ts');
  const fn = declaration(
    client,
    'export async function recordLessonCompletion',
  );
  assert.match(fn, /AbortSignal\.timeout\(timeoutMs\)/);
  assert.match(fn, /lessonProgressResponseSchema/);
});

type Mark = (
  lessonKey: unknown,
  attempt: unknown,
  account?: unknown,
  instance?: unknown,
) => Promise<unknown>;
// The lesson's instance as the read gave it (#187 item 3, job 187c).
const INSTANCE = '0123456789abcdef0123456789abcdef';
// Loaded lazily, after the supabase-server mock above (#187).
const markOfUserA = async () =>
  (await exported<(userId: string) => string>('./account-mark', 'accountMark'))(
    'user-a',
  );

test('AC13: markLessonComplete records the lesson, returns completedAt and revalidates the lesson page', async () => {
  const mark = await exported<Mark>(
    './learn/[lesson]/actions',
    'markLessonComplete',
  );
  const account = await markOfUserA();
  revalidated.length = 0;
  const { result, calls } = await withFetch(
    () => json(200, progressBody()),
    () => mark('html.lesson-02', ATTEMPT, account, INSTANCE),
  );
  assert.deepEqual(result, {
    ok: true,
    completedAt: '2026-12-22T12:00:00.000Z',
  });
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0]!.url,
    'http://api.test/v1/lessons/html.lesson-02/progress',
  );
  assert.equal(headerOf(calls[0]!.init, 'idempotency-key'), ATTEMPT);
  // Only the status and the lesson's instance are sent: the API takes the
  // user from the token (187c).
  assert.equal(
    calls[0]!.init.body,
    `{"status":"completed","instance":"${INSTANCE}"}`,
  );
  assert.deepEqual(revalidated, ['/learn/html.lesson-02']);
});

test('AC13: markLessonComplete refuses a bad key or attempt without a request', async () => {
  const mark = await exported<Mark>(
    './learn/[lesson]/actions',
    'markLessonComplete',
  );
  revalidated.length = 0;
  const bad: [unknown, unknown][] = [
    ['Bad Key', ATTEMPT],
    ['', ATTEMPT],
    [undefined, ATTEMPT],
    [42, ATTEMPT],
    ['html.lesson-02', 'short'],
    ['html.lesson-02', 'has spaces in it'],
    ['html.lesson-02', 'x'.repeat(129)],
    ['html.lesson-02', undefined],
    ['html.lesson-02', 12345678],
  ];
  for (const [key, attempt] of bad) {
    const { result, calls } = await withFetch(
      () => json(200, progressBody()),
      () => mark(key, attempt),
    );
    assert.deepEqual(
      result,
      { ok: false, error: 'invalid' },
      `${String(key)} ${String(attempt)}`,
    );
    assert.equal(calls.length, 0, `${String(key)}: no request`);
  }
  assert.deepEqual(revalidated, [], 'nothing revalidated');
});

test('AC13: markLessonComplete passes errors through and revalidates nothing on failure', async () => {
  const mark = await exported<Mark>(
    './learn/[lesson]/actions',
    'markLessonComplete',
  );
  const account = await markOfUserA();
  revalidated.length = 0;
  for (const [status, error] of [
    [401, 'unauthenticated'],
    [403, 'locked'],
    [404, 'notFound'],
    [409, 'conflict'],
    [429, 'rateLimited'],
    [503, 'unavailable'],
  ] as const) {
    const { result } = await withFetch(
      () => problem(status, 'code'),
      () => mark('html.lesson-02', ATTEMPT, account),
    );
    assert.deepEqual(result, { ok: false, error }, String(status));
  }
  const { result: offline } = await withFetch(
    () => {
      throw new TypeError('fetch failed');
    },
    () => mark('html.lesson-02', ATTEMPT, account),
  );
  assert.deepEqual(offline, { ok: false, error: 'unavailable' });
  assert.deepEqual(revalidated, []);
});
