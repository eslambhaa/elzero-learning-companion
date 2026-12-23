// Shared helpers for the backup and the restore drill (#42 42b). Plain Node,
// no dependency. The owner connection string lives in the environment only:
// it is never accepted on the command line, never written to a file and
// never printed; pg_dump, pg_restore and psql get it as PG* variables, and
// every error message passes through redact(). The drill target must be this
// machine (127.0.0.1, localhost or ::1).
import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { relative, resolve, isAbsolute } from 'node:path';

export const BACKUP_URL_ENV = 'ELZERO_BACKUP_DATABASE_URL';
export const DRILL_URL_ENV = 'ELZERO_DRILL_DATABASE_URL';
export const MANIFEST_FORMAT = 'elzero-backup-v1';
export const DUMP_FILE = 'database.dump.enc';
export const MANIFEST_FILE = 'manifest.json';
const PBKDF2_ITERATIONS = '600000';

export class OpsError extends Error {}

// Supabase-managed schemas: never in a backup (the platform owns them).
// `auth` is not here: auth.users and auth.identities are kept, so restored
// rows still belong to their accounts.
export const SUPABASE_SCHEMAS = Object.freeze([
  '_analytics',
  '_realtime',
  'extensions',
  'graphql',
  'graphql_public',
  'net',
  'pgbouncer',
  'pgsodium',
  'pgsodium_masks',
  'realtime',
  'storage',
  'supabase_functions',
  'supabase_migrations',
  'vault',
  'cron',
]);
// Auth tables whose rows are never backed up: sessions, tokens, MFA secrets
// and logs. A restored learner signs in again.
export const AUTH_SECRET_TABLES = Object.freeze([
  'audit_log_entries',
  'flow_state',
  'mfa_amr_claims',
  'mfa_challenges',
  'mfa_factors',
  'one_time_tokens',
  'refresh_tokens',
  'saml_relay_states',
  'sessions',
]);
export const AUTH_TABLES_RESTORED = Object.freeze(['users', 'identities']);

const notApp = new Set([
  ...SUPABASE_SCHEMAS,
  'auth',
  'information_schema',
  'public_extensions',
]);

// A value that looks like a connection string or a libpq keyword string.
const looksLikeConnection =
  /^postgres(?:ql)?:|:\/\/[^/\s]*@|\b(?:password|host|user|dbname)=/i;

function refuseConnection(argv) {
  for (const arg of argv)
    if (looksLikeConnection.test(arg))
      throw new OpsError(
        `a connection string is never accepted on the command line; set it in the environment (${BACKUP_URL_ENV} for a backup) instead.`,
      );
}

function envName(flag, value) {
  if (!value || !/^[A-Z][A-Z0-9_]*$/.test(value))
    throw new OpsError(
      `${flag} expects an environment variable name (A-Z, 0-9, _).`,
    );
  // childEnv() keeps these away from every child, so openssl could not read
  // a passphrase from one of them.
  if (isChildEnvBlocked(value))
    throw new OpsError(
      `${flag} expects a name that is not PG*, ${BACKUP_URL_ENV} or ${DRILL_URL_ENV}.`,
    );
  return value;
}

// Every child process (pg_dump, pg_restore, psql, openssl, age, pnpm,
// supabase) gets this environment: the parent's, minus every PG* variable
// and the two connection-string variables, plus `extra`. An inherited
// PGSERVICE, PGSERVICEFILE, PGHOSTADDR or the like would otherwise override
// the host the script checked, and the owner URL would reach every child.
function isChildEnvBlocked(key) {
  return /^PG/i.test(key) || key === BACKUP_URL_ENV || key === DRILL_URL_ENV;
}

export function childEnv(extra = {}, base = process.env) {
  const env = {};
  for (const [key, value] of Object.entries(base))
    if (!isChildEnvBlocked(key) && value !== undefined) env[key] = value;
  return { ...env, ...extra };
}

// A database name is a plain identifier: libpq expands a `-d` value that
// holds `=` (or a URL) as a whole connection string, so a crafted name could
// point the restore at another server.
const DATABASE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

const backupUsage =
  'usage: node scripts/ops/backup.mjs [--out <folder>] [--encryption openssl|age] [--passphrase-env NAME]';
const drillUsage =
  'usage: node scripts/ops/restore-drill.mjs [--reset-local] [--passphrase-env NAME] <backup folder>';

export function parseBackupArgs(argv) {
  refuseConnection(argv);
  const out = { out: null, encryption: null, passphraseEnv: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--out') {
      const value = argv[++i];
      if (!value || value.startsWith('--'))
        throw new OpsError(`--out expects a folder. ${backupUsage}`);
      out.out = value;
    } else if (arg === '--encryption') {
      const value = argv[++i];
      if (value !== 'openssl' && value !== 'age')
        throw new OpsError(
          `--encryption expects openssl or age. ${backupUsage}`,
        );
      out.encryption = value;
    } else if (arg === '--passphrase-env')
      out.passphraseEnv = envName(arg, argv[++i]);
    else throw new OpsError(`unknown argument. ${backupUsage}`);
  }
  return out;
}

export function parseDrillArgs(argv) {
  refuseConnection(argv);
  const out = {
    backup: null,
    resetLocal: false,
    passphraseEnv: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--reset-local') out.resetLocal = true;
    else if (arg === '--passphrase-env')
      out.passphraseEnv = envName(arg, argv[++i]);
    else if (arg.startsWith('-'))
      throw new OpsError(`unknown argument. ${drillUsage}`);
    else if (out.backup !== null)
      throw new OpsError(`expects one backup folder. ${drillUsage}`);
    else out.backup = arg;
  }
  if (!out.help && out.backup === null)
    throw new OpsError(`expects one backup folder. ${drillUsage}`);
  return out;
}

export function isLocalHost(host) {
  const h = String(host).toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

// The connection string in env[name] as PG* variables. Errors name the
// variable only.
export function connectionFromEnv(env, name) {
  const value = env[name];
  if (!value) throw new OpsError(`${name} is not set.`);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new OpsError(`${name} is not a postgres:// connection string.`);
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:')
    throw new OpsError(`${name} is not a postgres:// connection string.`);
  if (!url.hostname) throw new OpsError(`${name} has no host.`);
  const decode = (part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      throw new OpsError(`${name} has a badly encoded user or password.`);
    }
  };
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const local = isLocalHost(host);
  const user = decode(url.username);
  const password = decode(url.password);
  const database = decode(url.pathname.replace(/^\//, '')) || 'postgres';
  if (!DATABASE_NAME.test(database))
    throw new OpsError(
      `${name} names a database that is not a plain name (A-Z, a-z, 0-9, _ and -).`,
    );
  const port = url.port || '5432';
  const pgEnv = {
    PGHOST: host,
    PGPORT: port,
    PGDATABASE: database,
    PGUSER: user,
    PGPASSWORD: password,
    PGSSLMODE:
      url.searchParams.get('sslmode') || (local ? 'disable' : 'require'),
  };
  return {
    host,
    port,
    database,
    user,
    local,
    pgEnv,
    secrets: [value, password, url.password].filter(Boolean),
  };
}

export function assertLocalTarget(value, label) {
  let host;
  try {
    host = new URL(value).hostname;
  } catch {
    throw new OpsError(
      `${label} is not a connection string; the drill runs on a local database only.`,
    );
  }
  if (!isLocalHost(host))
    throw new OpsError(
      `${label} is not on this machine; the restore drill runs against the local Supabase stack only.`,
    );
}

export function redact(text, secrets) {
  let out = String(text);
  for (const secret of [...secrets]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length))
    out = out.split(secret).join('[redacted]');
  return out;
}

export function chooseEncryption(requested, { ageInstalled }) {
  if (requested === 'age') {
    if (!ageInstalled)
      throw new OpsError(
        'age is not installed; use the default (openssl) or install age first.',
      );
    return 'age';
  }
  return 'openssl';
}

// openssl and age read the passphrase from the terminal themselves, so the
// script never sees it. --passphrase-env NAME (openssl only) lets openssl
// read it from that variable for a drill that runs unattended.
export function encryptCommand(method, file, passphraseEnv) {
  if (method === 'openssl')
    return {
      cmd: 'openssl',
      args: [
        'enc',
        '-aes-256-cbc',
        '-salt',
        '-pbkdf2',
        '-iter',
        PBKDF2_ITERATIONS,
        '-out',
        file,
        ...(passphraseEnv ? ['-pass', `env:${passphraseEnv}`] : []),
      ],
    };
  if (method === 'age') {
    if (passphraseEnv)
      throw new OpsError(
        'age always asks for the passphrase at its own prompt; leave out --passphrase-env.',
      );
    return {
      cmd: 'age',
      args: ['--encrypt', '--passphrase', '--output', file],
    };
  }
  throw new OpsError(`unknown encryption ${method}.`);
}

export function decryptCommand(method, file, passphraseEnv) {
  if (method === 'openssl')
    return {
      cmd: 'openssl',
      args: [
        'enc',
        '-d',
        '-aes-256-cbc',
        '-pbkdf2',
        '-iter',
        PBKDF2_ITERATIONS,
        '-in',
        file,
        ...(passphraseEnv ? ['-pass', `env:${passphraseEnv}`] : []),
      ],
    };
  if (method === 'age') {
    if (passphraseEnv)
      throw new OpsError(
        'age always asks for the passphrase at its own prompt; leave out --passphrase-env.',
      );
    return { cmd: 'age', args: ['--decrypt', file] };
  }
  throw new OpsError(`unknown encryption ${method}.`);
}

// One custom-format archive of the whole database minus the Supabase-managed
// schemas and the auth secrets. The connection comes from PG* variables.
export function pgDumpArgs() {
  return [
    '--format=custom',
    '--no-password',
    ...SUPABASE_SCHEMAS.map((s) => `--exclude-schema=${s}`),
    ...AUTH_SECRET_TABLES.map((t) => `--exclude-table-data=auth.${t}`),
  ];
}

// The app's own schemas among a database's schema names.
export function appSchemasFrom(names) {
  return [...new Set(names)]
    .filter((n) => !notApp.has(n) && !/^pg_/.test(n))
    .sort();
}

// One auth table at a time, users first: the archive holds them in name
// order, and identities rows need their users.
export function pgRestoreAuthArgs(table) {
  if (!AUTH_TABLES_RESTORED.includes(table))
    throw new OpsError(`auth.${table} is not restored.`);
  return ['--data-only', '--no-password', '--schema=auth', `--table=${table}`];
}

// pg_restore --schema leaves out the CREATE SCHEMA and the schema grants,
// so the app part is restored from a filtered table of contents instead
// (restoreList): everything inside the app schemas, plus each app schema
// itself and its grants and comment (public already exists).
export function pgRestoreAppArgs(listFile) {
  return [
    '--no-password',
    '--exit-on-error',
    '--single-transaction',
    `--use-list=${listFile}`,
  ];
}

// A `pg_restore --list` line: "id; oid oid TYPE schema name owner". Types are
// upper case (some are two or three words); schema names are lower case.
const tocLine =
  /^\d+; \d+ \d+ ([A-Z][A-Z ]*?) (-|[a-z_][a-z0-9_]*) (.+) (\S+)$/;

export function restoreList(toc, schemas) {
  const app = new Set(schemas);
  return String(toc)
    .split('\n')
    .filter((line) => {
      const m = line.match(tocLine);
      if (!m) return false;
      const [, type, schema, name] = m;
      if (schema !== '-') return app.has(schema);
      if (type === 'SCHEMA') return app.has(name) && name !== 'public';
      const on = name.match(/^SCHEMA ([a-z_][a-z0-9_]*)$/);
      return (type === 'ACL' || type === 'COMMENT') && !!on && app.has(on[1]);
    })
    .join('\n')
    .concat('\n');
}

const schemaName = /^[a-z_][a-z0-9_]*$/;

// Exact row counts of every table in the given schemas, plus the auth rows
// that are restored. One line per table: schema.table|count.
export function rowCountSql(schemas) {
  for (const s of schemas)
    if (!schemaName.test(s))
      throw new OpsError(`bad schema name in ${JSON.stringify(s)}.`);
  const list = schemas.map((s) => `'${s}'`).join(', ');
  const auth = AUTH_TABLES_RESTORED.map((t) => `'${t}'`).join(', ');
  return `select t.table_schema || '.' || t.table_name || '|' ||
  (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', t.table_schema, t.table_name), false, true, '')))[1]::text
from information_schema.tables t
where t.table_type = 'BASE TABLE'
  and (t.table_schema in (${list || "''"})
    or (t.table_schema = 'auth' and t.table_name in (${auth})))
order by 1;`;
}

export function parseRowCounts(text) {
  const out = {};
  for (const line of String(text).split('\n')) {
    const m = line.trim().match(/^([a-z0-9_]+\.[a-z0-9_]+)\|(\d+)$/i);
    if (m) out[m[1]] = Number(m[2]);
  }
  return out;
}

export function compareCounts(expected, actual) {
  const tables = [
    ...new Set([...Object.keys(expected), ...Object.keys(actual)]),
  ].sort();
  const rows = tables.map((table) => {
    const e = Object.hasOwn(expected, table) ? expected[table] : null;
    const a = Object.hasOwn(actual, table) ? actual[table] : null;
    return { table, expected: e, actual: a, ok: e !== null && e === a };
  });
  return { ok: rows.every((r) => r.ok), rows };
}

export function backupName(date) {
  const stamp = date
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')
    .replace(/[-:]/g, '');
  return `elzero-backup-${stamp}`;
}

// A dump must never land in the working tree, where it could be committed.
export function assertOutsideRepo(dir, repoRoot) {
  const rel = relative(resolve(repoRoot), resolve(dir));
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)))
    throw new OpsError('the backup folder must be outside the repository.');
}

const manifestKeys = [
  'format',
  'createdAt',
  'encryption',
  'file',
  'sha256',
  'pgDump',
  'host',
  'schemas',
  'rowCounts',
];

export function validateManifest(value) {
  const fail = (error) => ({ ok: false, error });
  if (typeof value !== 'object' || value === null) return fail('not an object');
  const keys = Object.keys(value);
  for (const key of keys)
    if (!manifestKeys.includes(key)) return fail(`unknown key ${key}`);
  for (const key of manifestKeys)
    if (!keys.includes(key)) return fail(`missing ${key}`);
  if (value.format !== MANIFEST_FORMAT) return fail('format');
  if (Number.isNaN(Date.parse(value.createdAt))) return fail('createdAt');
  if (value.encryption !== 'openssl' && value.encryption !== 'age')
    return fail('encryption');
  if (value.file !== DUMP_FILE) return fail('file');
  if (!/^[0-9a-f]{64}$/.test(value.sha256)) return fail('sha256');
  if (typeof value.pgDump !== 'string') return fail('pgDump');
  // Where the dump came from, never which host.
  if (value.host !== 'local' && value.host !== 'remote') return fail('host');
  if (
    !Array.isArray(value.schemas) ||
    !value.schemas.every((s) => schemaName.test(s))
  )
    return fail('schemas');
  if (
    typeof value.rowCounts !== 'object' ||
    value.rowCounts === null ||
    !Object.entries(value.rowCounts).every(
      ([k, n]) =>
        /^[a-z0-9_]+\.[a-z0-9_]+$/i.test(k) && Number.isInteger(n) && n >= 0,
    )
  )
    return fail('rowCounts');
  return { ok: true };
}

// --- process helpers (used by the scripts, not by the unit tests) ----------

// Runs a command with the given extra environment; output is collected, not
// shown, unless `inherit` (a prompt or a child script that prints its own
// lines). Rejects with a redacted message.
export function run(
  cmd,
  args,
  { env = {}, secrets = [], inherit = false, input, cwd } = {},
) {
  return new Promise((done, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env: childEnv(env),
      // No input: the terminal (a prompt); '' : nothing; text: piped in.
      stdio: [
        input === undefined ? 'inherit' : input === '' ? 'ignore' : 'pipe',
        inherit ? 'inherit' : 'pipe',
        inherit ? 'inherit' : 'pipe',
      ],
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    if (input) {
      child.stdin.on('error', () => undefined);
      child.stdin.end(input);
    }
    child.on('error', (error) =>
      reject(
        new OpsError(`${cmd} could not start (${error.code ?? 'error'}).`),
      ),
    );
    child.on('close', (code) => {
      if (code === 0) done({ stdout, stderr });
      else
        reject(
          new OpsError(
            `${cmd} failed (exit ${code})${stderr ? `: ${redact(stderr.trim().split('\n').slice(-5).join(' '), secrets)}` : ''}`,
          ),
        );
    });
  });
}

// `from | to`: the first command's output goes straight into the second, so
// a plain dump never touches the disk. The terminal stays attached for the
// encryption prompt.
export function pipe(from, to, { env = {}, secrets = [] } = {}) {
  return new Promise((done, reject) => {
    const opts = { env: childEnv(env) };
    const a = spawn(from.cmd, from.args, {
      ...opts,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const b = spawn(to.cmd, to.args, {
      ...opts,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let aErr = '';
    let bOut = '';
    a.stderr.on('data', (d) => (aErr += d));
    b.stdout.on('data', (d) => (bOut += d));
    b.stdin.on('error', () => undefined);
    a.stdout.pipe(b.stdin);
    const codes = {};
    let failed = false;
    const fail = (message) => {
      if (failed) return;
      failed = true;
      a.kill();
      b.kill();
      reject(new OpsError(redact(message, secrets)));
    };
    a.on('error', (e) =>
      fail(`${from.cmd} could not start (${e.code ?? 'error'}).`),
    );
    b.on('error', (e) =>
      fail(`${to.cmd} could not start (${e.code ?? 'error'}).`),
    );
    const settle = () => {
      if (!('a' in codes) || !('b' in codes) || failed) return;
      if (codes.a !== 0)
        return fail(
          `${from.cmd} failed (exit ${codes.a})${aErr ? `: ${aErr.trim().split('\n').slice(-5).join(' ')}` : ''}`,
        );
      if (codes.b !== 0) return fail(`${to.cmd} failed (exit ${codes.b}).`);
      done({ stdout: bOut, stderr: aErr });
    };
    a.on('close', (code) => {
      codes.a = code;
      settle();
    });
    b.on('close', (code) => {
      codes.b = code;
      settle();
    });
  });
}

// Like run(), with the command's output written to a new owner-only file.
export function runToFile(cmd, args, file, { env = {}, secrets = [] } = {}) {
  return new Promise((done, reject) => {
    const fd = openSync(file, 'wx', 0o600);
    const child = spawn(cmd, args, {
      env: childEnv(env),
      stdio: ['inherit', fd, 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (error) => {
      closeSync(fd);
      reject(
        new OpsError(`${cmd} could not start (${error.code ?? 'error'}).`),
      );
    });
    child.on('close', (code) => {
      closeSync(fd);
      if (code === 0) done();
      else
        reject(
          new OpsError(
            `${cmd} failed (exit ${code})${stderr ? `: ${redact(stderr.trim().split('\n').slice(-5).join(' '), secrets)}` : ''}`,
          ),
        );
    });
  });
}

// openssl has no --version flag.
export async function hasCommand(cmd) {
  try {
    await run(cmd, [cmd === 'openssl' ? 'version' : '--version'], {
      input: '',
    });
    return true;
  } catch {
    return false;
  }
}

// Last resort: an error nobody caught is reported without its text, which
// could hold the connection string. onExit (the script's cleanup) runs
// before the exit.
export function guardUncaught(label, onExit = () => undefined) {
  const handler = () => {
    console.error(`${label} failed: unexpected failure`);
    try {
      onExit();
    } finally {
      process.exit(1);
    }
  };
  process.on('uncaughtException', handler);
  process.on('unhandledRejection', handler);
}

// Ctrl-C, a closed terminal or a kill skip every `finally`, so the cleanup
// also runs on these signals and on the process's exit.
export const CLEANUP_SIGNALS = Object.freeze({
  SIGINT: 130,
  SIGTERM: 143,
  SIGHUP: 129,
});

export function onCleanup(cleanup) {
  process.on('exit', cleanup);
  for (const [signal, code] of Object.entries(CLEANUP_SIGNALS))
    process.on(signal, () => {
      cleanup();
      process.exit(code);
    });
}

export async function psql(sql, { env, secrets }) {
  const { stdout } = await run(
    'psql',
    [
      '--no-psqlrc',
      '--no-password',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--command',
      sql,
    ],
    { env, secrets, input: '' },
  );
  return stdout;
}

export const schemaListSql =
  "select nspname from pg_namespace where nspname !~ '^pg_' order by 1;";
