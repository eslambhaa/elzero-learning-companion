import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// #39 (39a) AC17: no third-party analytics or session replay. The build
// fails if apps/web or apps/api depends on a known tracker package, or if
// the web source (apps/web and the packages/ui it renders) loads a script
// from, or calls, a known tracker. Analytics stay first-party aggregates
// (docs/architecture.md "Product analytics").
const root = new URL('../../../', import.meta.url);
const path = (relative: string) => fileURLToPath(new URL(relative, root));

// Package names, matched exactly or as a scope.
const deniedPackages: RegExp[] = [
  /^react-ga4?$/,
  /^ga-4-react$/,
  /^ganalytics$/,
  /^universal-analytics$/,
  /^@analytics\/google-(analytics|tag-manager)$/,
  /^react-gtm-module$/,
  /^@next\/third-parties$/,
  /^posthog-(js|node)$/,
  /^@posthog\//,
  /^(next-)?plausible(-tracker)?$/,
  /^@umami\//,
  /^umami/,
  /^mixpanel(-browser)?$/,
  /^@segment\//,
  /^analytics-node$/,
  /^@amplitude\//,
  /^amplitude-js$/,
  /^@hotjar\//,
  /^react-hotjar$/,
  /^@microsoft\/clarity$/,
  /^clarity-js$/,
  /^@sentry\/replay$/,
  /^@sentry-internal\/replay/,
  /^@fullstory\//,
  /^react-fullstory$/,
  /^logrocket(-react)?$/,
];
// Hosts and calls in source text.
const deniedSource: RegExp[] = [
  /googletagmanager\.com/i,
  /google-analytics\.com/i,
  /\bgtag\s*\(/,
  /\bgtag\/js\b/i,
  /posthog\.com/i,
  /\bposthog\s*\.\s*init\b/i,
  /plausible\.io/i,
  /umami\.is/i,
  /cloud\.umami/i,
  /mixpanel\.com/i,
  /\bmixpanel\s*\.\s*init\b/i,
  /cdn\.segment\.(com|io)/i,
  /api\.segment\.io/i,
  /amplitude\.com/i,
  /hotjar\.(com|io)/i,
  /clarity\.ms/i,
  /browser\.sentry-cdn\.com/i,
  /\breplayIntegration\b/,
  /\bSentry\.Replay\b/,
  /fullstory\.com/i,
  /\bFS\.(identify|event)\b/,
  /logrocket\.(com|io)/i,
  /cdn\.lr-/i,
  /lr-ingest/i,
];
const sourceExtensions = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.html',
  '.json',
  '.css',
]);

function files(dir: string): string[] {
  const result: string[] = [];
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.next', 'dist', '.turbo'].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) result.push(...files(full));
    else if (sourceExtensions.has(extname(name)) && !/\.test\.tsx?$/.test(name))
      result.push(full);
  }
  return result;
}
const dependencies = (manifest: string) => {
  const parsed = JSON.parse(readFileSync(path(manifest), 'utf8')) as Record<
    string,
    Record<string, string> | undefined
  >;
  return [
    'dependencies',
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ].flatMap((field) => Object.keys(parsed[field] ?? {}));
};
const deniedName = (name: string) =>
  deniedPackages.some((pattern) => pattern.test(name));
const deniedText = (text: string) =>
  deniedSource.filter((pattern) => pattern.test(text));
const webSources = () => [
  ...files(path('apps/web/app')),
  ...files(path('apps/web/public')),
  ...files(path('packages/ui/src')),
  path('apps/web/next.config.ts'),
  path('apps/web/middleware.ts'),
];

test('AC17: the deny lists catch each listed service', () => {
  for (const name of [
    'react-ga4',
    '@next/third-parties',
    'posthog-js',
    'next-plausible',
    '@umami/node',
    'mixpanel-browser',
    '@segment/analytics-next',
    '@amplitude/analytics-browser',
    '@hotjar/browser',
    '@microsoft/clarity',
    '@sentry/replay',
    '@fullstory/browser',
    'logrocket',
  ])
    assert.ok(deniedName(name), `${name} is denied`);
  for (const name of ['next', 'react', '@supabase/supabase-js', 'zod'])
    assert.ok(!deniedName(name), `${name} is allowed`);
  for (const text of [
    '<script src="https://www.googletagmanager.com/gtag/js?id=G-1">',
    "gtag('config', 'G-1')",
    'https://www.google-analytics.com/analytics.js',
    "posthog.init('phc_x')",
    'https://plausible.io/js/script.js',
    'https://cloud.umami.is/script.js',
    'https://cdn.mxpnl.com/ mixpanel.init(',
    'https://cdn.segment.com/analytics.js',
    'https://cdn.amplitude.com/libs/x.js',
    'https://static.hotjar.com/c/hotjar-1.js',
    'https://www.clarity.ms/tag/x',
    'Sentry.init({ integrations: [Sentry.replayIntegration()] })',
    'https://edge.fullstory.com/s/fs.js',
    'https://cdn.lr-ingest.com/LogRocket.min.js',
  ])
    assert.ok(deniedText(text).length > 0, `${text} is denied`);
  assert.deepEqual(
    deniedText('https://www.youtube.com/iframe_api'),
    [],
    'the YouTube player is not a tracker',
  );
});

test('AC17: apps/web and apps/api depend on no third-party analytics or session-replay package', () => {
  for (const manifest of ['apps/web/package.json', 'apps/api/package.json']) {
    const names = dependencies(manifest);
    assert.ok(names.length > 0, `${manifest} read`);
    assert.deepEqual(names.filter(deniedName), [], manifest);
  }
});

test('AC17: the web source loads no script from, and calls no, third-party tracker', () => {
  const sources = webSources();
  assert.ok(sources.length > 10, 'web sources found');
  const found: string[] = [];
  for (const file of sources)
    for (const pattern of deniedText(readFileSync(file, 'utf8')))
      found.push(`${file.replace(path(''), '')}: ${pattern}`);
  assert.deepEqual(found, []);
});
