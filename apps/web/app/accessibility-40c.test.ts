import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// #40 40c: the product fixes for what the browser accessibility checks found
// (e2e/a11y). The browser run proves the effect; these keep the fixes in
// place where no browser runs.
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const header40c =
  '/* Accessibility checks, part 40c of issue 40 (WCAG 2.2 AA and the phone';

test('40c: the stylesheet ends with the 40c section, logical properties and tokens only', () => {
  const styles = read('./styles.css');
  const at = styles.lastIndexOf('\n/*');
  const section = styles.slice(at + 1);
  assert.ok(section.startsWith(header40c), 'the 40c section is last');
  assert.equal(styles.split(header40c).length - 1, 1, 'once');
  const rules = section.slice(section.indexOf('*/') + 2).trim();
  assert.equal(
    rules,
    [
      '.skip {\n  z-index: 50;\n}',
      '.roadmap-notice p {\n  color: var(--on-secondary-container);\n}',
      '@media (max-width: 420px) {',
      '  .search-trigger {\n    inline-size: 44px;\n    block-size: 44px;\n  }',
      '  .academy-topbar .ui-icon-button {\n    inline-size: 44px;\n    block-size: 44px;\n  }',
      '}',
      ".ui-switch::after {\n  content: '';\n  position: absolute;\n  inset-block: -10px;\n  inset-inline: -4px;\n}",
      '@media (max-width: 920px) {\n  html {\n    scroll-padding-block-start: 66px;\n  }\n}',
    ].join('\n'),
  );
  assert.doesNotMatch(
    rules,
    /(^|[\s;{])(width|height|left|right|top|bottom)\s*:/,
    'no physical properties',
  );
  assert.ok(styles.endsWith('}\n'));
});

test('40c: the skip link is above every bar that can cover it', () => {
  const styles = read('./styles.css');
  const levels = [...styles.matchAll(/z-index: (\d+);/g)].map((m) =>
    Number(m[1]),
  );
  const skip = /\n\.skip \{\n {2}z-index: (\d+);\n\}/.exec(styles);
  assert.ok(skip, 'the 40c skip rule');
  assert.equal(Number(skip[1]), Math.max(...levels));
});

test('40c: each language button is named starting with the text it shows (WCAG 2.5.3)', () => {
  const shell = read('./shell.tsx');
  assert.match(
    shell,
    /const languageName = \(mark: string\) =>\s*`\$\{mark\}\$\{otherLocale === 'ar' \? '، ' : ', '\}\$\{s\.language\}`;/,
  );
  assert.match(shell, /const languageMark = locale === 'ar' \? 'EN' : 'ع';/);
  assert.match(
    shell,
    /const publicLanguageMark = locale === 'ar' \? 'EN' : 'عربي';/,
  );
  // The signed-in toggle and the public button: the name, then the mark.
  assert.match(
    shell,
    /label=\{languageName\(languageMark\)\}[\s\S]*?>\s*\{languageMark\}\s*<\/IconButton>/,
  );
  assert.match(
    shell,
    /aria-label=\{languageName\(publicLanguageMark\)\}\s*lang=\{otherLocale\}[\s\S]*?>\s*\{publicLanguageMark\}\s*<\/button>/,
  );
  assert.doesNotMatch(shell, /aria-label=\{t\.language\}/);
});

test('40c: the lesson and assignment pages have a title in the learner language (WCAG 2.4.2)', () => {
  for (const [path, title] of [
    ['./learn/[lesson]/layout.tsx', 'title[locale]'],
    ['./assignments/[id]/layout.tsx', 'assignmentText[locale].title'],
  ] as const) {
    const layout = read(path);
    assert.match(layout, /export async function generateMetadata\(\)/, path);
    assert.ok(
      layout.includes(`\${${title}} | Elzero Learning Companion`),
      `${path}: the title`,
    );
    assert.match(layout, /return children;/, `${path}: renders the page only`);
    assert.doesNotMatch(layout, /\bfetch\(|api-client/, `${path}: no request`);
  }
  assert.match(
    read('./learn/[lesson]/layout.tsx'),
    /en: 'Lesson', ar: 'الدرس'/,
  );
});
