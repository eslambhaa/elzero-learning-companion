import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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

test('AC7: watching sends nothing: the actions stay note-only and the view has no progress or fetch code', () => {
  const source = read('./learn/[lesson]/actions.ts');
  const exported = [
    ...source.matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+(\w+)/g),
  ]
    .map((match) => match[1]!)
    .sort();
  assert.deepEqual(exported, ['reloadNote', 'saveNote']);
  assert.doesNotMatch(source, /export\s*\{/);
  for (const path of [
    './learn/[lesson]/lesson-view.tsx',
    './learn/[lesson]/lesson-notes.tsx',
  ]) {
    const code = read(path);
    assert.doesNotMatch(
      code,
      /\/progress|saveLessonProgress|lessonProgress|\bfetch\(|sendBeacon|XMLHttpRequest/,
      path,
    );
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
