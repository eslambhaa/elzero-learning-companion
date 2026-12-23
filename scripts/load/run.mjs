// `pnpm load:local` (#40 40d): a load baseline for OUR API on the LOCAL stack.
// Never in CI and never against a hosted service: the target must be
// 127.0.0.1 or localhost, or the script stops before sending anything.
//
// Before: `supabase start`, `pnpm local:migrate`, `pnpm local:api-role`,
// `pnpm local:seed`, the API running (`pnpm dev:local`, or the built API),
// and the journeys' seed (`node e2e/seed/seed-e2e.mjs`, which publishes the
// inventory and creates the load-01..load-50 learners).
//
// For each route and each concurrency (10, 25, 50 seeded learners, one
// connection each) it runs LOAD_SECONDS (default 60) and records p50, p95,
// p99, requests per second and the error rate (5xx and connection errors;
// a 429 from a write limit is counted apart, as the limit working). Then a
// burst of writes from one learner must get 429, never 500. Results are
// printed as a Markdown table for docs/load-baseline.md and saved as JSON
// under load-results/ (git-ignored).
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import autocannon from 'autocannon';
import { fail, localStack, readEnvFile, root, signIn } from '../local/lib.mjs';

const apiUrl = process.env.LOAD_API_URL || 'http://127.0.0.1:3001';
const host = new URL(apiUrl).hostname;
if (host !== '127.0.0.1' && host !== 'localhost')
  fail(`LOAD_API_URL must be local (got ${host}); load runs locally only.`);
const seconds = Number(process.env.LOAD_SECONDS ?? 60);
const levels = (process.env.LOAD_LEVELS ?? '10,25,50')
  .split(',')
  .map(Number)
  .filter((n) => n > 0);
if (!Number.isFinite(seconds) || seconds <= 0) fail('LOAD_SECONDS must be > 0');

const stack = localStack();
const creds = readEnvFile(join(root, '.env.local.e2e'));
const most = Math.max(...levels);
const tokens = [];
for (let i = 1; i <= most; i += 1) {
  const n = String(i).padStart(2, '0');
  const email = creds[`LOAD_${n}_EMAIL`];
  const password = creds[`LOAD_${n}_PASSWORD`];
  if (!email || !password)
    fail(`no load-${n} learner; run node e2e/seed/seed-e2e.mjs first.`);
  tokens.push((await signIn(stack, email, password)).accessToken);
}

const health = await fetch(`${apiUrl}/health`).catch(() => null);
if (!health?.ok) fail(`the API at ${apiUrl} is not answering /health`);

// HTML lessons rotate so writes touch many rows, all idempotent completions.
const lessons = Array.from(
  { length: 30 },
  (_, i) => `html.lesson-${String(i + 1).padStart(2, '0')}`,
);
const routes = [
  { name: 'GET /health', method: 'GET', path: () => '/health', auth: false },
  {
    name: 'GET /v1/tracks/front-end (roadmap)',
    method: 'GET',
    path: () => '/v1/tracks/front-end',
  },
  {
    name: 'GET /v1/lessons/:key',
    method: 'GET',
    path: (c) => `/v1/lessons/${lessons[c.n++ % lessons.length]}`,
  },
  {
    name: 'PUT /v1/lessons/:key/progress',
    method: 'PUT',
    path: (c) => `/v1/lessons/${lessons[c.n++ % lessons.length]}/progress`,
    body: JSON.stringify({ status: 'completed' }),
  },
  { name: 'GET /v1/progress', method: 'GET', path: () => '/v1/progress' },
];

const percentile = (sorted, p) =>
  sorted.length === 0
    ? null
    : sorted[
        Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
      ];

async function run(route, connections, duration) {
  let next = 0;
  const times = [];
  const statuses = {};
  const instance = autocannon({
    url: apiUrl,
    connections,
    duration,
    // Each connection is one learner, for the whole run.
    initialContext: {},
    requests: [
      {
        method: route.method,
        setupRequest(request, context) {
          if (context.token === undefined) {
            context.token = tokens[next++ % connections];
            context.n = 0;
          }
          return {
            ...request,
            path: route.path(context),
            headers: {
              ...(route.auth === false
                ? {}
                : { authorization: `Bearer ${context.token}` }),
              ...(route.body
                ? {
                    'content-type': 'application/json',
                    'idempotency-key': randomUUID(),
                  }
                : {}),
            },
            ...(route.body ? { body: route.body } : {}),
          };
        },
      },
    ],
  });
  instance.on('response', (_client, status, _bytes, ms) => {
    times.push(ms);
    statuses[status] = (statuses[status] ?? 0) + 1;
  });
  const result = await instance;
  times.sort((a, b) => a - b);
  const total = times.length + result.errors;
  const server = Object.entries(statuses)
    .filter(([code]) => Number(code) >= 500)
    .reduce((sum, [, count]) => sum + count, 0);
  return {
    route: route.name,
    connections,
    seconds: duration,
    requests: times.length,
    rps: Math.round(times.length / duration),
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    p99: percentile(times, 99),
    statuses,
    connectionErrors: result.errors,
    timeouts: result.timeouts,
    limited: statuses[429] ?? 0,
    errorRate: total === 0 ? 0 : (server + result.errors) / total,
  };
}

const rows = [];
for (const route of routes)
  for (const connections of levels) {
    console.error(`${route.name} at ${connections} learners for ${seconds} s…`);
    rows.push(await run(route, connections, seconds));
  }

// Burst: one learner sends 60 completions at once. The write limit
// (30 a minute) must answer 429, and nothing may answer 500.
const burst = await Promise.all(
  Array.from({ length: 60 }, (_, i) =>
    fetch(`${apiUrl}/v1/lessons/${lessons[i % lessons.length]}/progress`, {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${tokens[0]}`,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({ status: 'completed' }),
    }).then((res) => res.status),
  ),
);
const burstCounts = burst.reduce(
  (counts, status) => ({ ...counts, [status]: (counts[status] ?? 0) + 1 }),
  {},
);

const ms = (value) => (value === null ? 'n/a' : `${Math.round(value)} ms`);
const table = [
  '| Route | Learners | Requests | Req/s | p50 | p95 | p99 | 429 | Error rate |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.route} | ${r.connections} | ${r.requests} | ${r.rps} | ${ms(r.p50)} | ${ms(r.p95)} | ${ms(r.p99)} | ${r.limited} | ${(r.errorRate * 100).toFixed(2)} % |`,
  ),
].join('\n');
const recordedAt = new Date().toISOString();
console.log(`\nLocal load baseline, ${recordedAt}, ${seconds} s per row\n`);
console.log(table);
console.log(
  `\nWrite burst (60 at once, one learner): ${JSON.stringify(burstCounts)}`,
);

mkdirSync(join(root, 'load-results'), { recursive: true });
const file = join(
  root,
  'load-results',
  `${recordedAt.replace(/[:.]/g, '-')}.json`,
);
writeFileSync(
  file,
  `${JSON.stringify({ recordedAt, apiUrl, seconds, rows, burst: burstCounts }, null, 2)}\n`,
);
console.log(`Saved ${file}`);

const burstServerErrors = burst.filter((status) => status >= 500).length;
if (burstServerErrors > 0 || !burst.includes(429))
  fail(
    `the write burst got ${burstServerErrors} server errors and ${burstCounts[429] ?? 0} 429s; the limit must answer 429, never 500.`,
  );
if (rows.some((r) => r.errorRate > 0))
  fail('some rows had server or connection errors; see the table above.');
