// Uptime check (#42 42c), run by .github/workflows/uptime.yml. Plain Node,
// no dependency.
//
//   UPTIME_API_URL=https://<api> [UPTIME_WEB_URL=https://<web>] node scripts/ops/uptime-check.mjs
//
// Checks the API's GET /health and GET /health/db (each must answer 200
// with {"status":"ok"}) and, when UPTIME_WEB_URL is set, the web app's home
// page (200). Output and the report name each check by path only, never a
// host: the repository is public, and so are its Actions logs and issues.
// Redirects are not followed. Exit code 0 when every check passes, 1 when
// one fails, 2 when the configuration is wrong. With UPTIME_REPORT_FILE it
// writes a Markdown report there; with GITHUB_OUTPUT it adds
// failed=true|false. UPTIME_TIMEOUT_MS (default 90000, enough for a Render
// free service to wake) limits each request.
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEFAULT_TIMEOUT_MS = 90_000;
const local = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

class ConfigError extends Error {}

// The variable as a URL: https, or http on this machine only; no
// credentials, query or fragment. Errors name the variable only.
export function checkUrl(name, value, required) {
  if (!value) {
    if (required) throw new ConfigError(`${name} is not set`);
    return null;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${name} is not a URL`);
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && local.has(url.hostname))
  )
    throw new ConfigError(`${name} must be an https:// URL`);
  if (url.username || url.password)
    throw new ConfigError(`${name} must not hold a user or password`);
  if (url.search || url.hash)
    throw new ConfigError(`${name} must not hold a query or fragment`);
  return url;
}

const seconds = (ms) => `${ms / 1000} s`;

async function probe(base, path, timeoutMs, expectJson) {
  const url = new URL(
    path,
    base.href.endsWith('/') ? base.href : `${base.href}/`,
  );
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: expectJson ? 'application/json' : 'text/html' },
    });
    const text = await res.text().catch(() => '');
    if (res.status !== 200) return `failed (HTTP ${res.status})`;
    if (expectJson) {
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        // not JSON
      }
      if (body?.status !== 'ok')
        return `failed (HTTP ${res.status}, unexpected answer)`;
    }
    return `ok (HTTP ${res.status})`;
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError')
      return `failed (no answer within ${seconds(timeoutMs)})`;
    return 'failed (network error)';
  }
}

function report(lines, failed, env) {
  const run =
    env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `\n\nRun: ${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : '';
  const when = new Date().toISOString();
  return failed
    ? `## Uptime check failed\n\n${when}\n\n${lines.map((l) => `- ${l}`).join('\n')}${run}\n\nWhat each failure means: docs/monitoring.md.\n`
    : `## Uptime check passed\n\n${when}\n\n${lines.map((l) => `- ${l}`).join('\n')}${run}\n`;
}

export async function runChecks(env) {
  let api;
  let web;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  try {
    api = checkUrl('UPTIME_API_URL', env.UPTIME_API_URL, true);
    web = checkUrl('UPTIME_WEB_URL', env.UPTIME_WEB_URL, false);
    if (env.UPTIME_TIMEOUT_MS) {
      timeoutMs = Number(env.UPTIME_TIMEOUT_MS);
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000)
        throw new ConfigError('UPTIME_TIMEOUT_MS must be 1 to 300000');
    }
  } catch (error) {
    const line = `Configuration: ${error instanceof ConfigError ? error.message : 'invalid'}`;
    return { exitCode: 2, lines: [line], report: report([line], true, env) };
  }
  const lines = [];
  // /health first: it wakes a sleeping API before the database probe.
  lines.push(`API /health: ${await probe(api, 'health', timeoutMs, true)}`);
  lines.push(
    `API /health/db: ${await probe(api, 'health/db', timeoutMs, true)}`,
  );
  if (web) lines.push(`Web /: ${await probe(web, '', timeoutMs, false)}`);
  const failed = lines.some((l) => l.includes(': failed'));
  return {
    exitCode: failed ? 1 : 0,
    lines,
    report: report(lines, failed, env),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const result = await runChecks(process.env);
  for (const line of result.lines) console.log(line);
  if (process.env.UPTIME_REPORT_FILE)
    writeFileSync(process.env.UPTIME_REPORT_FILE, result.report);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `failed=${result.exitCode !== 0}\n`,
    );
  process.exitCode = result.exitCode;
}
