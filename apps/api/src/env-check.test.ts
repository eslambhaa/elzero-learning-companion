import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  isProduction,
  logLevel,
  productionEnvProblems,
  startupEnvError,
} from './env-check.js';

// #112 112b (items 11 and 20): in production the API refuses to start
// without its required variables, naming them and never printing a value;
// elsewhere it keeps starting (and answers 503) as before. Debug logging
// never runs in production.
const marker = ['DB', 'PASSWORD', 'SENTINEL', '6c4b'].join('-');
const databaseSentinel = `postgres://elzero_api.ref:${marker}@pooler.example:5432/postgres`;
const complete = {
  NODE_ENV: 'production',
  DATABASE_URL: databaseSentinel,
  SUPABASE_URL: 'https://project-ref.supabase.co',
  HOST: '0.0.0.0',
};

test('112b B5: production is NODE_ENV=production or a Render instance', () => {
  assert.equal(isProduction({ NODE_ENV: 'production' }), true);
  assert.equal(isProduction({ RENDER: 'true' }), true);
  assert.equal(isProduction({}), false);
  assert.equal(isProduction({ NODE_ENV: 'development' }), false);
  assert.equal(isProduction({ NODE_ENV: 'test', RENDER: 'false' }), false);
});

test('112b B5: missing or invalid required variables are named, values never printed', () => {
  assert.deepEqual(productionEnvProblems(complete), []);
  assert.equal(startupEnvError(complete), null);
  assert.deepEqual(productionEnvProblems({ NODE_ENV: 'production' }), [
    'DATABASE_URL',
    'SUPABASE_URL',
    'HOST',
  ]);
  assert.deepEqual(
    productionEnvProblems({ ...complete, HOST: '  ', DATABASE_URL: '' }),
    ['DATABASE_URL', 'HOST'],
  );
  // A Supabase URL the API would not trust (plain http off localhost,
  // not a URL) counts as missing: protected routes would all answer 401.
  for (const SUPABASE_URL of ['http://project-ref.supabase.co', 'not a url'])
    assert.deepEqual(
      productionEnvProblems({ ...complete, SUPABASE_URL }),
      ['SUPABASE_URL'],
      SUPABASE_URL,
    );
  const message = startupEnvError({
    ...complete,
    SUPABASE_URL: 'http://SUPABASE-SENTINEL.example',
    HOST: '',
  });
  assert.ok(message);
  assert.match(message, /SUPABASE_URL/);
  assert.match(message, /HOST/);
  assert.doesNotMatch(message, /DATABASE_URL/);
  for (const value of ['DB-PASSWORD-SENTINEL', 'SUPABASE-SENTINEL', '0.0.0.0'])
    assert.ok(!message.includes(value), `no value: ${value}`);
  // Not production: nothing is required, as before (503 without a database).
  assert.deepEqual(productionEnvProblems({}), []);
  assert.equal(startupEnvError({}), null);
});

test('112b B6: the log level defaults to info and is never debug or trace in production', () => {
  assert.equal(logLevel({}), 'info');
  assert.equal(logLevel({ LOG_LEVEL: 'debug' }), 'debug');
  assert.equal(logLevel({ LOG_LEVEL: 'warn' }), 'warn');
  assert.equal(logLevel({ LOG_LEVEL: 'loud' }), 'info');
  for (const LOG_LEVEL of ['debug', 'trace'])
    for (const env of [{ NODE_ENV: 'production' }, { RENDER: 'true' }])
      assert.equal(logLevel({ ...env, LOG_LEVEL }), 'info', LOG_LEVEL);
  assert.equal(
    logLevel({ NODE_ENV: 'production', LOG_LEVEL: 'error' }),
    'error',
  );
});

test('112b B7: the entry refuses to start in production without its variables, naming only the names', () => {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', new URL('./index.ts', import.meta.url).pathname],
    {
      cwd: new URL('..', import.meta.url).pathname,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        DATABASE_URL: databaseSentinel,
        PORT: '0',
      },
      encoding: 'utf8',
      timeout: 30000,
    },
  );
  assert.equal(result.error, undefined, String(result.error));
  assert.notEqual(result.status, 0, 'exits with an error');
  assert.notEqual(result.status, null, 'exited by itself, not by the timeout');
  const output = `${result.stdout}\n${result.stderr}`;
  assert.match(output, /SUPABASE_URL/);
  assert.match(output, /HOST/);
  assert.ok(!output.includes('DB-PASSWORD-SENTINEL'), 'no value printed');
  assert.doesNotMatch(output, /Server listening/);
});
