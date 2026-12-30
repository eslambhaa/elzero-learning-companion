import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  CERTIFICATE_UNOFFICIAL_AR,
  CERTIFICATE_UNOFFICIAL_EN,
  claimsOfficialStatus,
} from '@elzero/shared';

// #42 42a: no UI copy claims official, endorsed, affiliated or issued-by
// status. The inventory's "rejects official-claim wording" check
// (claimsOfficialStatus in packages/shared) runs here over every string the
// web app can show: each string literal, template part and JSX text of every
// product file under apps/web/app/ (the copy files, the pages and the
// certificate page, document and text included), and the certificate
// sentences in packages/shared. Comments are not copy and are not read.
//
// The app names Elzero's own sources as official ("the official link", "the
// official YouTube player", "Elzero's official test"): that describes
// Elzero's material, not this app, so those exact phrases are accepted and
// listed below. Every other use of the words fails, so a new phrase needs a
// deliberate line here (and in docs/rights-review.md).
const app = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');
const shared = fileURLToPath(
  new URL('../../../packages/shared/src/', import.meta.url),
).replace(/\/$/, '');

// Generated or test-only files: the sandbox React bundle (third-party
// licence text) and the test digest data.
const notCopy = new Set([
  'sandbox/project-react-runtime.generated.ts',
  'sandbox/react-runtime.generated.ts',
  'test-pins.ts',
]);

function productFiles(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory())
      out.push(...productFiles(full, `${rel}${name}/`));
    else if (
      /\.(ts|tsx)$/.test(name) &&
      !/\.test\.tsx?$/.test(name) &&
      !notCopy.has(`${rel}${name}`)
    )
      out.push(`${rel}${name}`);
  }
  return out;
}

/** Every string a source file can put on screen, with its line. */
function copyOf(file: string, source: string) {
  const out: { line: number; text: string }[] = [];
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const visit = (node: ts.Node) => {
    // Module names are not copy.
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    let text: string | null = null;
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    )
      text = node.text;
    else if (ts.isJsxText(node)) text = node.text;
    if (text !== null && text.trim())
      out.push({
        line: sf.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        text,
      });
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

// Wording about Elzero's own material, accepted everywhere.
const accepted: RegExp[] = [
  /\bunofficial\b/gi,
  /\bofficial (?:youtube|links?|source|test|elzero (?:roadmap|test))\b/gi,
  /غير\s+رسمي(?:ة|ًا)?/g,
  /(?:الرابط|الروابط|المصدر|الاختبار|اختبار الزيرو|مشغل YouTube|فيديو الدرس)\s+الرسمي(?:ة)?/g,
  /(?:رابط|اختبار)\s+رسمي(?![\u0621-\u064A])/g,
  /اختبارًا\s+رسميًا/g,
];
// On the admin screens (reviewers and the owner only), "معتمد" means a rubric
// or draft that was approved in the review workflow, never this app.
const acceptedInAdmin: RegExp[] = [/معتمد(?:ة|ه)?/g];

function claimIn(file: string, text: string): boolean {
  let rest = text;
  for (const pattern of [
    ...accepted,
    ...(file.startsWith('admin/') ? acceptedInAdmin : []),
  ])
    rest = rest.replace(pattern, ' ');
  return claimsOfficialStatus(rest);
}

function claimsIn(label: string, file: string, source: string): string[] {
  return copyOf(file, source)
    .filter(({ text }) => claimIn(file, text))
    .map(({ line, text }) => `${label}:${line}: ${text.trim().slice(0, 120)}`);
}

const files = productFiles(app);

test('42a: no UI copy under apps/web/app claims official, endorsed, affiliated or issued-by status', () => {
  assert.ok(files.length > 100, `${files.length} product files`);
  const found = files.flatMap((rel) =>
    claimsIn(rel, rel, readFileSync(`${app}/${rel}`, 'utf8')),
  );
  assert.deepEqual(found, []);
});

test('42a: the scan covers every copy file and the certificate page, document and text', () => {
  for (const rel of [
    'content.ts',
    'page.tsx',
    'page-content.tsx',
    'shell.tsx',
    'waking-copy.ts',
    'certificate/page.tsx',
    'certificate/certificate-view.tsx',
    'certificate/certificate-document.tsx',
    'certificate/certificate-text.ts',
    'certificates/verify/page.tsx',
    'certificates/share/[code]/page.tsx',
    'learn/[lesson]/lesson-view.tsx',
    'roadmap/[stage]/stage-view.tsx',
    'assessments/[id]/assessment-copy.ts',
  ])
    assert.ok(files.includes(rel), rel);
  const copyFiles = files.filter((f) => /(?:copy|text)\.ts$/.test(f));
  assert.ok(copyFiles.length >= 20, `${copyFiles.length} copy files`);
  for (const rel of copyFiles)
    assert.ok(
      copyOf(rel, readFileSync(`${app}/${rel}`, 'utf8')).length > 0,
      `${rel} has copy`,
    );
});

test('42a: the certificate sentences in packages/shared claim nothing and say who did not issue it', () => {
  const found = claimsIn(
    'packages/shared/src/certificates.ts',
    'certificates.ts',
    readFileSync(`${shared}/certificates.ts`, 'utf8'),
  );
  assert.deepEqual(found, []);
  assert.equal(claimIn('certificate/', CERTIFICATE_UNOFFICIAL_EN), false);
  assert.equal(claimIn('certificate/', CERTIFICATE_UNOFFICIAL_AR), false);
  assert.match(CERTIFICATE_UNOFFICIAL_EN, /not issued by Elzero Web School/);
  assert.match(CERTIFICATE_UNOFFICIAL_AR, /وليست صادرة من أكاديمية الزيرو/);
});

test('42a: the independent, not-affiliated line is still on the home page, the footer copy and the community page', () => {
  const home = readFileSync(`${app}/page.tsx`, 'utf8');
  assert.ok(
    home.includes(
      'An independent companion, not affiliated with Elzero Web School.',
    ),
  );
  assert.ok(home.includes('رفيق مستقل غير تابع لأكاديمية الزيرو.'));
  const content = readFileSync(`${app}/content.ts`, 'utf8');
  assert.ok(
    content.includes(
      'An independent learning companion, not affiliated with Elzero Web School.',
    ),
  );
  assert.ok(content.includes('رفيق تعلم مستقل، غير تابع لأكاديمية الزيرو.'));
  const community = readFileSync(`${app}/community/community-text.ts`, 'utf8');
  assert.ok(community.includes('Not affiliated with or issued by'));
});

test('42a: the scan catches a planted claim in a string, a template and JSX text, and ignores comments', () => {
  const planted = [
    "const a = 'The official Elzero Web School platform';",
    'const b = `Endorsed by ${name}`;',
    'const c = <p>Affiliated with Elzero Web School</p>;',
    "const d = 'منصة معتمدة من أكاديمية الزيرو';",
    "const e = 'تطبيق الزيرو الرسمي';",
    "const f = 'Issued by Elzero Web School';",
  ];
  for (const line of planted)
    assert.equal(
      claimsIn('planted.tsx', 'planted.tsx', line).length,
      1,
      `caught: ${line}`,
    );
  // In an admin file "معتمدة" (approved) is accepted, other claims are not.
  assert.equal(
    claimsIn('admin/x.ts', 'admin/x.ts', "const g = 'المسودة المعتمدة';")
      .length,
    0,
  );
  assert.equal(
    claimsIn('admin/x.ts', 'admin/x.ts', "const h = 'Official partner';")
      .length,
    1,
  );
  assert.equal(
    claimsIn(
      'commented.ts',
      'commented.ts',
      "// the official Elzero platform\n/* endorsed */ const i = 'HTML';",
    ).length,
    0,
  );
  assert.equal(
    claimsIn(
      'imported.ts',
      'imported.ts',
      "import { x } from './official';\nconst j = 1;",
    ).length,
    0,
  );
});

test('42a: the accepted phrases are only about Elzero material: links, sources, the YouTube player and its tests', () => {
  for (const text of [
    'Use the official link to read the lesson, then come back.',
    'Official YouTube player',
    "Elzero's official test",
    'Official Elzero roadmap',
    'Platform-written test, unofficial',
    'استخدم الروابط الرسمية لمشاهدة الدرس أو قراءته ثم عد إلى هنا.',
    'لا تنشر أكاديمية الزيرو اختبارًا رسميًا لهذه المرحلة.',
    'منصة مستقلة وغير رسمية',
  ])
    assert.equal(claimIn('learn/', text), false, text);
  for (const text of [
    'Official companion',
    'The official Elzero app',
    'Official certificate',
    'شهادة رسمية',
    'منصة الزيرو الرسمية',
  ])
    assert.equal(claimIn('learn/', text), true, text);
});
