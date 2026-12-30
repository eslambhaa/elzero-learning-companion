import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';

// #112 112c: static guards over the tracked product sources (items 2, 7,
// 10 and 23; item 3 is packages/database/src/rls-catalog.test.ts). Product
// code is every tracked .ts/.tsx/.js/.mjs file under apps/ and packages/
// except tests, the test pins and build output.
const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const tracked = execFileSync('git', ['ls-files', 'apps', 'packages'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean)
  .filter((path) => existsSync(new URL(path, root)));
const product = tracked.filter(
  (path) =>
    /\.(ts|tsx|js|mjs)$/.test(path) &&
    !/\.test\.tsx?$/.test(path) &&
    !path.endsWith('/test-pins.ts') &&
    !path.endsWith('/testing.ts') &&
    !/\/(dist|\.next)\//.test(path),
);
// The vendored React and DOM runtimes are generated strings that only ever
// run inside the sandboxed check iframe's worker (#125 125b, #41), or, for the
// placement projects, inside the project's own sandboxed frame; they are not
// product markup.
const vendored = [
  'apps/web/app/sandbox/react-runtime.generated.ts',
  'apps/web/app/sandbox/project-react-runtime.generated.ts',
  'apps/web/app/sandbox/dom-runtime.generated.ts',
];
// Text about, or for, that worker's own page, never this one: its
// document.write stand-in (a string), the exercises that teach
// document.write, and their reference solutions (test fixtures, not
// shipped). Exact file and pattern, nothing wider.
const workerText = new Set([
  'apps/web/app/js-page.ts: insertAdjacentHTML',
  'apps/web/test-fixtures/js-assignment-solutions.ts: innerHTML =',
  'apps/web/test-fixtures/js-assignment-solutions.ts: document.write',
  'packages/shared/src/js-assignments.ts: document.write',
]);
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

test('112c: the scan sees the product sources', () => {
  assert.ok(product.length > 300, `${product.length} files`);
  for (const path of vendored)
    assert.ok(product.includes(path), `${path} is tracked`);
  assert.ok(product.some((path) => path.startsWith('apps/web/app/')));
  assert.ok(product.some((path) => path.startsWith('packages/database/src/')));
});

test('112c item 7: no product file injects HTML or evaluates strings', () => {
  const banned = [
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
    ['innerHTML =', /\.(inner|outer)HTML\s*\+?=/],
    ['insertAdjacentHTML', /insertAdjacentHTML\s*\(/],
    ['document.write', /document\.write(ln)?\s*\(/],
    ['eval(', /(^|[^.\w$])eval\s*\(/m],
    ['new Function(', /new\s+Function\s*\(/],
    ['string timer', /set(Timeout|Interval)\s*\(\s*['"`]/],
  ] as const;
  const found: string[] = [];
  for (const path of product) {
    if (vendored.includes(path)) continue;
    const source = code(path);
    for (const [name, pattern] of banned)
      if (pattern.test(source)) found.push(`${path}: ${name}`);
  }
  assert.deepEqual(
    found.filter((line) => !workerText.has(line)),
    [],
  );
  // The page setup is one string: outside it js-page.ts touches no document.
  const [before, after] = read('apps/web/app/js-page.ts').split(
    /String\.raw`[\s\S]*?`/,
  );
  assert.doesNotMatch(`${before}${after}`, /insertAdjacentHTML|\bdocument\b\./);
});

test('112c item 10: sql.raw appears only in migrations and the two constant timeouts', () => {
  const allowed = new Set([
    'sql.raw(`set local statement_timeout = ${SHARE_DB_TIMEOUT_MS}`),',
    'sql.raw(`set local lock_timeout = ${SHARE_DB_TIMEOUT_MS}`),',
  ]);
  const found: string[] = [];
  for (const path of product)
    read(path)
      .split('\n')
      .forEach((line, i) => {
        if (!/\bsql\.raw\s*\(/.test(line)) return;
        if (
          path === 'packages/database/src/certificates.ts' &&
          allowed.has(line.trim())
        )
          return;
        found.push(`${path}:${i + 1}: ${line.trim()}`);
      });
  assert.deepEqual(found, []);
  // The allowed lines interpolate a numeric constant, never input.
  const certificates = read('packages/database/src/certificates.ts');
  assert.match(certificates, /const SHARE_DB_TIMEOUT_MS = \d+;/);
  for (const line of allowed) assert.ok(certificates.includes(line), line);
  // No other raw-SQL escape hatch either. The owner's read-only staging
  // check runs its constant catalog statements (verify-staging.ts) with
  // the values passed as parameters; that one call is allowed.
  const staging = 'packages/database/src/verify-staging-cli.ts';
  assert.match(
    read(staging),
    /sql\.begin\('read only'[\s\S]*tx\.unsafe\(text, params as /,
  );
  for (const path of product)
    if (path !== staging)
      assert.doesNotMatch(
        code(path),
        /\.unsafe\s*\(|sql\.identifier\s*\(\s*[a-z]/i,
        path,
      );
});

const publicEnv = [
  'NEXT_PUBLIC_API_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
];
const serverOnlyEnv = [
  'DATABASE_URL',
  'MIGRATION_DATABASE_URL',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_JWT_SECRET',
  'SERVICE_ROLE',
];
const webProduct = product.filter((path) => path.startsWith('apps/web/'));

test('112c item 2: the web reads only the three publishable variables and NODE_ENV', () => {
  const names = new Set<string>();
  for (const path of webProduct)
    for (const match of code(path).matchAll(
      /process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*['"`]([^'"`]+)['"`]\s*\]|\b)/g,
    )) {
      const name = match[1] ?? match[2];
      assert.ok(name, `${path}: process.env is read by name only`);
      names.add(name);
    }
  assert.deepEqual([...names].sort(), [...publicEnv, 'NODE_ENV'].sort());
  // Every NEXT_PUBLIC_ name anywhere in the web (copy, config, docs in
  // code) is one of the three.
  for (const path of webProduct)
    for (const [name] of read(path).matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g))
      assert.ok(publicEnv.includes(name), `${path}: ${name}`);
});

test("112c item 2: no 'use client' file reads process.env or names a server-only secret", () => {
  const clients = webProduct.filter((path) =>
    /^\s*['"]use client['"]/.test(read(path)),
  );
  assert.ok(clients.length > 10, `${clients.length} client files`);
  for (const path of clients) {
    const source = code(path);
    const reads = [...source.matchAll(/process\.env\.([A-Z_]+)/g)].map(
      (match) => match[1],
    );
    for (const name of reads)
      assert.ok(publicEnv.includes(name ?? ''), `${path}: ${name}`);
    for (const name of serverOnlyEnv)
      assert.ok(!source.includes(name), `${path}: ${name}`);
  }
});

// The built client bundle, when a build is present (the gate tests before
// it builds, so this runs on a second pass or after `pnpm build`).
const staticDir = new URL('apps/web/.next/static/', root);
test(
  '112c item 2: the built client bundle names no server-only variable',
  { skip: !existsSync(staticDir) && 'no apps/web/.next/static build' },
  () => {
    const files: URL[] = [];
    const walk = (dir: URL) => {
      for (const name of readdirSync(dir)) {
        const url = new URL(name, dir);
        if (statSync(url).isDirectory()) walk(new URL(`${name}/`, dir));
        else if (name.endsWith('.js')) files.push(url);
      }
    };
    walk(staticDir);
    assert.ok(files.length > 0);
    for (const url of files) {
      const text = readFileSync(url, 'utf8');
      for (const name of serverOnlyEnv)
        assert.ok(!text.includes(name), `${url.pathname}: ${name}`);
      for (const [name] of text.matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g))
        assert.ok(publicEnv.includes(name), `${url.pathname}: ${name}`);
      assert.doesNotMatch(text, /sb_secret_[A-Za-z0-9]/, url.pathname);
    }
  },
);

test('112c item 23: apps/web/public holds only images and fonts, and its SVGs carry no script or remote reference', () => {
  const files = tracked.filter((path) => path.startsWith('apps/web/public/'));
  assert.ok(files.length > 0);
  for (const path of files) {
    assert.match(
      path,
      /\.(svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf)$/i,
      path,
    );
    if (!path.endsWith('.svg')) continue;
    const svg = read(path);
    assert.doesNotMatch(svg, /<script\b|<foreignObject\b/i, path);
    assert.doesNotMatch(svg, /\son[a-z]+\s*=/i, `${path}: event handler`);
    assert.doesNotMatch(
      svg,
      /(href|src)\s*=\s*["']\s*(https?:|\/\/|javascript:|data:)/i,
      path,
    );
  }
});

test('112c item 23: no env file, key, source map or local Supabase secret is tracked anywhere', () => {
  const all = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  const exposed = all.filter((path) => {
    const name = path.split('/').at(-1) ?? '';
    if (/^\.env(\..+)?$/.test(name)) return !name.endsWith('.example');
    return (
      /\.(pem|key|p12|pfx|map)$/i.test(name) ||
      /^(signing_keys|service-account|credentials)\.json$/i.test(name) ||
      /^id_(rsa|ed25519)$/.test(name) ||
      /^supabase\/\.(temp|branches)\//.test(path)
    );
  });
  assert.deepEqual(exposed, []);
  // The examples hold names, never values that look like keys.
  for (const path of all.filter((p) => p.endsWith('.env.example')))
    assert.doesNotMatch(
      read(path),
      /eyJ[A-Za-z0-9_-]{20,}|sb_secret_|sb_publishable_[A-Za-z0-9]{10,}|postgres(ql)?:\/\/[^\s:@]+:[^\s@]+@(?!localhost|127\.0\.0\.1)/,
      path,
    );
});
