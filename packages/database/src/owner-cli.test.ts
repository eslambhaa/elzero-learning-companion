import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionErrorMessage } from './cli-errors.js';

// The owner CLIs take a URL that holds the owner password. Whatever goes
// wrong, the password must not reach stdout or stderr.
const fakePassword = 'FAKE-PW-1/x#y';
const packageDir = fileURLToPath(new URL('..', import.meta.url));

function runCli(script: string, env: Record<string, string>) {
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', `src/${script}`],
      { cwd: packageDir, env: { ...process.env, ...env } },
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
    child.on('close', (code) => resolve({ code, output }));
  });
}

const malformed = `postgresql://postgres.fake:${fakePassword}@127.0.0.1:5432/postgres`;
const refused = `postgresql://postgres.fake:${encodeURIComponent(fakePassword)}@127.0.0.1:1/postgres`;

for (const [script, variable] of [
  ['verify-staging-cli.ts', 'VERIFY_DATABASE_URL'],
  ['migrate.ts', 'MIGRATION_DATABASE_URL'],
] as const) {
  test(`${script} hides the password of a malformed URL`, async () => {
    const { code, output } = await runCli(script, { [variable]: malformed });
    assert.equal(code, 1);
    assert.match(
      output,
      new RegExp(`${variable} is not a valid connection URL`),
    );
    assert.ok(!output.includes('FAKE-PW'), output);
  });

  test(`${script} hides the password when the connection is refused`, async () => {
    const { code, output } = await runCli(script, { [variable]: refused });
    assert.equal(code, 1);
    assert.match(output, /ECONNREFUSED/);
    assert.ok(!output.includes('FAKE-PW'), output);
  });
}

test('an error message that repeats the URL is scrubbed', () => {
  const message = connectionErrorMessage(
    new Error(`could not connect to ${refused} or postgres://u:other@h/db`),
    'VERIFY_DATABASE_URL',
    refused,
  );
  assert.ok(!message.includes('FAKE-PW'), message);
  assert.ok(!message.includes('other'), message);
  assert.ok(!message.includes(':1/postgres'), message);
});
