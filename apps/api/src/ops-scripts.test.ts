import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import {
  createServer,
  type RequestListener,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// #42 42b and 42c: the owner's backup, the local restore drill and the
// uptime check are plain Node scripts in scripts/ops/ (no dependency). These
// tests cover what can run without a database or Docker: the argument
// handling, the connection string kept to the environment (never argv,
// never printed), the refusal of any non-local drill target, the commands
// the scripts would run, the row-count report, and the uptime check against
// servers on 127.0.0.1 only (the CI dry run: no real host is called).
const root = resolve(import.meta.dirname, '../../..');
const ops = join(root, 'scripts/ops');
const read = (name: string) => readFileSync(join(ops, name), 'utf8');

type Connection = {
  host: string;
  port: string;
  database: string;
  user: string;
  local: boolean;
  pgEnv: Record<string, string>;
  secrets: string[];
};
type Command = { cmd: string; args: string[] };
type Lib = {
  BACKUP_URL_ENV: string;
  DRILL_URL_ENV: string;
  OpsError: new (message: string) => Error;
  parseBackupArgs(argv: string[]): {
    out: string | null;
    encryption: 'openssl' | 'age' | null;
    passphraseEnv: string | null;
    help: boolean;
  };
  parseDrillArgs(argv: string[]): {
    backup: string | null;
    resetLocal: boolean;
    passphraseEnv: string | null;
    help: boolean;
  };
  connectionFromEnv(
    env: Record<string, string | undefined>,
    name: string,
  ): Connection;
  isLocalHost(host: string): boolean;
  assertLocalTarget(url: string, label: string): void;
  chooseEncryption(
    requested: 'openssl' | 'age' | null,
    tools: { ageInstalled: boolean },
  ): 'openssl' | 'age';
  encryptCommand(
    method: string,
    file: string,
    passphraseEnv: string | null,
  ): Command;
  decryptCommand(
    method: string,
    file: string,
    passphraseEnv: string | null,
  ): Command;
  pgDumpArgs(): string[];
  SUPABASE_SCHEMAS: readonly string[];
  AUTH_TABLES_RESTORED: readonly string[];
  appSchemasFrom(names: string[]): string[];
  pgRestoreAuthArgs(table: string): string[];
  pgRestoreAppArgs(listFile: string): string[];
  restoreList(toc: string, schemas: string[]): string;
  rowCountSql(schemas: string[]): string;
  parseRowCounts(text: string): Record<string, number>;
  compareCounts(
    expected: Record<string, number>,
    actual: Record<string, number>,
  ): {
    ok: boolean;
    rows: {
      table: string;
      expected: number | null;
      actual: number | null;
      ok: boolean;
    }[];
  };
  redact(text: string, secrets: string[]): string;
  backupName(date: Date): string;
  assertOutsideRepo(dir: string, repoRoot: string): void;
  validateManifest(value: unknown): { ok: true } | { ok: false; error: string };
  childEnv(
    extra?: Record<string, string>,
    base?: Record<string, string | undefined>,
  ): Record<string, string>;
  run(
    cmd: string,
    args: string[],
    options?: { env?: Record<string, string>; input?: string },
  ): Promise<{ stdout: string; stderr: string }>;
  pipe(
    from: Command,
    to: Command,
    options?: { env?: Record<string, string> },
  ): Promise<{ stdout: string; stderr: string }>;
  runToFile(
    cmd: string,
    args: string[],
    file: string,
    options?: { env?: Record<string, string> },
  ): Promise<void>;
  CLEANUP_SIGNALS: Readonly<Record<string, number>>;
};
type Uptime = {
  checkUrl(
    name: string,
    value: string | undefined,
    required: boolean,
  ): URL | null;
  runChecks(
    env: Record<string, string | undefined>,
  ): Promise<{ exitCode: number; lines: string[]; report: string }>;
};

const lib = async () =>
  (await import(pathToFileURL(join(ops, 'lib.mjs')).href)) as Lib;
const uptime = async () =>
  (await import(pathToFileURL(join(ops, 'uptime-check.mjs')).href)) as Uptime;

const ownerUrl =
  'postgresql://postgres.abcdefghij:Sup3r-Secret-Pass@aws-0-eu-central-1.pooler.supabase.com:5432/postgres';

// --- 42b: arguments ----------------------------------------------------------

test('42b: backup arguments: --out, --encryption, --passphrase-env and --help, nothing else', async () => {
  const { parseBackupArgs } = await lib();
  assert.deepEqual(parseBackupArgs([]), {
    out: null,
    encryption: null,
    passphraseEnv: null,
    help: false,
  });
  assert.deepEqual(
    parseBackupArgs([
      '--out',
      '/Users/me/backups',
      '--encryption',
      'age',
      '--passphrase-env',
      'MY_PASS',
    ]),
    {
      out: '/Users/me/backups',
      encryption: 'age',
      passphraseEnv: 'MY_PASS',
      help: false,
    },
  );
  assert.equal(parseBackupArgs(['--help']).help, true);
  for (const bad of [
    ['--url', 'x'],
    ['--out'],
    ['--encryption', 'gpg'],
    ['--passphrase-env', 'lower-case'],
    // childEnv() keeps these from every child, openssl included.
    ['--passphrase-env', 'PGPASSWORD'],
    ['--passphrase-env', 'PGPASSPHRASE'],
    ['--passphrase-env', 'ELZERO_BACKUP_DATABASE_URL'],
    ['--passphrase-env', 'ELZERO_DRILL_DATABASE_URL'],
    ['extra'],
  ])
    assert.throws(
      () => parseBackupArgs(bad),
      /usage|unknown|expects|must/i,
      bad.join(' '),
    );
});

test('42b: a connection string on the command line is refused, and the refusal never repeats it', async () => {
  const { parseBackupArgs, parseDrillArgs } = await lib();
  for (const parse of [parseBackupArgs, parseDrillArgs])
    for (const argv of [
      [ownerUrl],
      ['--out', ownerUrl],
      ['postgres://u:p@localhost/db'],
      ['host=db.example password=x'],
    ]) {
      let message = '';
      try {
        parse(argv);
      } catch (error) {
        message = (error as Error).message;
      }
      assert.match(message, /environment/i, argv.join(' '));
      assert.equal(message.includes('Sup3r-Secret-Pass'), false);
      assert.equal(message.includes('pooler.supabase.com'), false);
    }
});

test('42b: drill arguments: one backup folder, --reset-local, --passphrase-env', async () => {
  const { parseDrillArgs } = await lib();
  assert.deepEqual(parseDrillArgs(['/tmp/elzero-backup-x']), {
    backup: '/tmp/elzero-backup-x',
    resetLocal: false,
    passphraseEnv: null,
    help: false,
  });
  assert.deepEqual(
    parseDrillArgs(['--reset-local', '/tmp/b', '--passphrase-env', 'P']),
    { backup: '/tmp/b', resetLocal: true, passphraseEnv: 'P', help: false },
  );
  assert.equal(parseDrillArgs(['--help']).help, true);
  for (const bad of [[], ['a', 'b'], ['--target', 'x', '/tmp/b'], ['--host']])
    assert.throws(
      () => parseDrillArgs(bad),
      /usage|unknown|expects|one backup/i,
      bad.join(' '),
    );
});

// --- 42b: the connection string stays in the environment --------------------

test('42b: the owner connection string is read from ELZERO_BACKUP_DATABASE_URL and handed to pg_dump as PG* variables', async () => {
  const { connectionFromEnv, BACKUP_URL_ENV } = await lib();
  assert.equal(BACKUP_URL_ENV, 'ELZERO_BACKUP_DATABASE_URL');
  const c = connectionFromEnv({ [BACKUP_URL_ENV]: ownerUrl }, BACKUP_URL_ENV);
  assert.equal(c.host, 'aws-0-eu-central-1.pooler.supabase.com');
  assert.equal(c.port, '5432');
  assert.equal(c.database, 'postgres');
  assert.equal(c.user, 'postgres.abcdefghij');
  assert.equal(c.local, false);
  assert.deepEqual(c.pgEnv, {
    PGHOST: 'aws-0-eu-central-1.pooler.supabase.com',
    PGPORT: '5432',
    PGDATABASE: 'postgres',
    PGUSER: 'postgres.abcdefghij',
    PGPASSWORD: 'Sup3r-Secret-Pass',
    // A remote database is always reached over TLS.
    PGSSLMODE: 'require',
  });
  assert.ok(c.secrets.includes('Sup3r-Secret-Pass'));
  assert.ok(c.secrets.includes(ownerUrl));
  // Percent-encoded passwords are decoded once.
  const encoded = connectionFromEnv(
    { [BACKUP_URL_ENV]: 'postgres://u:p%40ss%2Fw@127.0.0.1:54332/postgres' },
    BACKUP_URL_ENV,
  );
  assert.equal(encoded.pgEnv.PGPASSWORD, 'p@ss/w');
  assert.equal(encoded.local, true);
  assert.equal(encoded.pgEnv.PGSSLMODE, 'disable');
  // sslmode in the URL wins.
  assert.equal(
    connectionFromEnv(
      { [BACKUP_URL_ENV]: `${ownerUrl}?sslmode=verify-full` },
      BACKUP_URL_ENV,
    ).pgEnv.PGSSLMODE,
    'verify-full',
  );
});

test('42b: a missing or unreadable connection string is refused by variable name only', async () => {
  const { connectionFromEnv, BACKUP_URL_ENV } = await lib();
  for (const value of [
    undefined,
    '',
    'not a url Sup3r-Secret-Pass',
    'mysql://u:Sup3r-Secret-Pass@h/db',
    'postgres://u:Sup3r-Secret-Pass@/db',
  ]) {
    let message = '';
    try {
      connectionFromEnv({ [BACKUP_URL_ENV]: value }, BACKUP_URL_ENV);
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, /ELZERO_BACKUP_DATABASE_URL/, String(value));
    assert.equal(message.includes('Sup3r-Secret-Pass'), false, String(value));
  }
});

test('42b: redact removes every secret from a message', async () => {
  const { redact } = await lib();
  assert.equal(
    redact(
      `pg_dump: error: connection to ${ownerUrl} failed (Sup3r-Secret-Pass)`,
      [ownerUrl, 'Sup3r-Secret-Pass'],
    ),
    'pg_dump: error: connection to [redacted] failed ([redacted])',
  );
  assert.equal(redact('nothing here', ['', 'x'.repeat(0)]), 'nothing here');
});

// --- 42b: the drill only ever touches a local database -----------------------

test('42b: the drill target must be this machine: 127.0.0.1, localhost or ::1', async () => {
  const { isLocalHost, assertLocalTarget, connectionFromEnv, DRILL_URL_ENV } =
    await lib();
  assert.equal(DRILL_URL_ENV, 'ELZERO_DRILL_DATABASE_URL');
  for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', 'LOCALHOST'])
    assert.equal(isLocalHost(host), true, host);
  for (const host of [
    'db.abcdefghij.supabase.co',
    'aws-0-eu-central-1.pooler.supabase.com',
    '127.0.0.1.nip.io',
    'localhost.example.com',
    '0.0.0.0',
    '10.0.0.5',
    '192.168.1.10',
    '127.0.0.2',
    '',
  ])
    assert.equal(isLocalHost(host), false, host);
  assert.doesNotThrow(() =>
    assertLocalTarget(
      'postgresql://postgres:postgres@127.0.0.1:54332/postgres',
      'x',
    ),
  );
  for (const url of [
    ownerUrl,
    'postgresql://postgres:pw@db.abcdefghij.supabase.co:5432/postgres',
    'postgresql://postgres:pw@127.0.0.1.nip.io:5432/postgres',
    'not a url',
  ]) {
    let message = '';
    try {
      assertLocalTarget(url, 'the drill target');
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, /local/i, url);
    assert.equal(message.includes('Sup3r-Secret-Pass'), false);
    assert.equal(message.includes('pw@'), false);
  }
  const local = connectionFromEnv(
    {
      [DRILL_URL_ENV]:
        'postgresql://postgres:postgres@localhost:54332/postgres',
    },
    DRILL_URL_ENV,
  );
  assert.equal(local.local, true);
});

test('42b: restore-drill.mjs checks the target is local before it runs anything', () => {
  const drill = read('restore-drill.mjs');
  const body = drill.slice(drill.lastIndexOf('\nimport '));
  const check = body.indexOf('assertLocalTarget(');
  assert.ok(check > 0, 'assertLocalTarget is called');
  for (const call of ['run(', 'pipe(', 'spawnSync(', 'spawn(', 'psql('])
    if (body.includes(call))
      assert.ok(
        body.indexOf(call) > check,
        `${call} only after the local check`,
      );
  assert.match(
    drill,
    /localStack\(\)/,
    'the target comes from supabase status',
  );
  assert.doesNotMatch(
    drill,
    /ELZERO_BACKUP_DATABASE_URL|BACKUP_URL_ENV/,
    'never the owner URL',
  );
});

// --- 42b: what the scripts run ------------------------------------------------

test('42b: encryption: openssl by default, age only when it is installed', async () => {
  const { chooseEncryption } = await lib();
  assert.equal(chooseEncryption(null, { ageInstalled: false }), 'openssl');
  assert.equal(chooseEncryption(null, { ageInstalled: true }), 'openssl');
  assert.equal(chooseEncryption('openssl', { ageInstalled: true }), 'openssl');
  assert.equal(chooseEncryption('age', { ageInstalled: true }), 'age');
  assert.throws(
    () => chooseEncryption('age', { ageInstalled: false }),
    /age is not installed/,
  );
});

test('42b: openssl and age prompt for the passphrase themselves; the script never sees it', async () => {
  const { encryptCommand, decryptCommand } = await lib();
  const enc = encryptCommand('openssl', '/b/database.dump.enc', null);
  assert.equal(enc.cmd, 'openssl');
  assert.deepEqual(enc.args, [
    'enc',
    '-aes-256-cbc',
    '-salt',
    '-pbkdf2',
    '-iter',
    '600000',
    '-out',
    '/b/database.dump.enc',
  ]);
  const dec = decryptCommand('openssl', '/b/database.dump.enc', null);
  assert.deepEqual(dec.args, [
    'enc',
    '-d',
    '-aes-256-cbc',
    '-pbkdf2',
    '-iter',
    '600000',
    '-in',
    '/b/database.dump.enc',
  ]);
  // A non-interactive drill names a variable; openssl reads it, not the script.
  assert.deepEqual(
    encryptCommand('openssl', '/b/x', 'DRILL_PASS').args.slice(-2),
    ['-pass', 'env:DRILL_PASS'],
  );
  assert.deepEqual(encryptCommand('age', '/b/x', null), {
    cmd: 'age',
    args: ['--encrypt', '--passphrase', '--output', '/b/x'],
  });
  assert.deepEqual(decryptCommand('age', '/b/x', null), {
    cmd: 'age',
    args: ['--decrypt', '/b/x'],
  });
  assert.throws(() => encryptCommand('age', '/b/x', 'P'), /age.*prompt/i);
  assert.throws(() => encryptCommand('gpg', '/b/x', null), /unknown/i);
});

test('42b: pg_dump: custom format, no connection string, Supabase internals and auth secrets left out', async () => {
  const { pgDumpArgs, SUPABASE_SCHEMAS } = await lib();
  const args = pgDumpArgs();
  assert.ok(args.includes('--format=custom'));
  assert.ok(args.includes('--no-password'), 'never prompts: PGPASSWORD only');
  assert.equal(
    args.some((a) => /postgres(ql)?:\/\/|password=|^--dbname/i.test(a)),
    false,
  );
  for (const schema of ['storage', 'realtime', 'vault', 'supabase_functions'])
    assert.ok(SUPABASE_SCHEMAS.includes(schema), schema);
  for (const schema of SUPABASE_SCHEMAS)
    assert.ok(args.includes(`--exclude-schema=${schema}`), schema);
  assert.equal(SUPABASE_SCHEMAS.includes('auth'), false, 'auth.users is kept');
  // Sessions, refresh tokens and one-time tokens are never in a backup.
  for (const table of [
    'auth.sessions',
    'auth.refresh_tokens',
    'auth.one_time_tokens',
    'auth.mfa_factors',
    'auth.audit_log_entries',
    'auth.flow_state',
  ])
    assert.ok(args.includes(`--exclude-table-data=${table}`), table);
});

test('42b: pg_restore: auth users, then identities, as data, then the app schemas', async () => {
  const {
    pgRestoreAuthArgs,
    pgRestoreAppArgs,
    AUTH_TABLES_RESTORED,
    appSchemasFrom,
  } = await lib();
  assert.deepEqual([...AUTH_TABLES_RESTORED], ['users', 'identities']);
  // One table per run, users first (identities rows need their users).
  for (const table of AUTH_TABLES_RESTORED)
    assert.deepEqual(pgRestoreAuthArgs(table), [
      '--data-only',
      '--no-password',
      '--schema=auth',
      `--table=${table}`,
    ]);
  assert.throws(() => pgRestoreAuthArgs('sessions'), /not restored/);
  const schemas = appSchemasFrom([
    'public',
    'auth',
    'storage',
    'drizzle',
    'xp_private',
    'pg_toast',
    'pg_catalog',
    'information_schema',
    'extensions',
    'graphql_public',
  ]);
  assert.deepEqual(schemas, ['drizzle', 'public', 'xp_private']);
  assert.deepEqual(pgRestoreAppArgs('/tmp/drill/restore.list'), [
    '--no-password',
    '--exit-on-error',
    '--single-transaction',
    '--use-list=/tmp/drill/restore.list',
  ]);
});

test('42b: the restore list keeps the app schemas, their objects and grants, and nothing of auth or Supabase', async () => {
  const { restoreList } = await lib();
  const toc = [
    ';',
    '; Archive created at 2026-12-23 09:19:51 UTC',
    '6; 2615 16390 SCHEMA - auth postgres',
    '4897; 0 0 ACL - SCHEMA auth postgres',
    '26; 2615 17735 SCHEMA - admin_private postgres',
    '4894; 0 0 ACL - SCHEMA admin_private postgres',
    '4800; 0 0 COMMENT - SCHEMA admin_private postgres',
    '8; 2615 16451 SCHEMA - drizzle postgres',
    '9; 2615 16452 SCHEMA - public postgres',
    '4950; 0 0 ACL - SCHEMA public postgres',
    '2; 3079 16384 EXTENSION - pgcrypto',
    '4700; 0 0 COMMENT - EXTENSION pgcrypto',
    '300; 1255 17800 FUNCTION admin_private apply_role(target uuid, target_role text, enabled boolean) postgres',
    '4920; 0 0 ACL admin_private FUNCTION apply_role(target uuid, target_role text, enabled boolean) postgres',
    '250; 1259 16500 TABLE public profiles postgres',
    '4600; 0 16500 TABLE DATA public profiles postgres',
    '4300; 2606 16600 FK CONSTRAINT public profiles profiles_user_id_fkey postgres',
    '4310; 0 0 DEFAULT ACL public DEFAULT PRIVILEGES FOR TABLES postgres',
    '4320; 0 0 DEFAULT ACL - DEFAULT PRIVILEGES FOR TABLES postgres',
    '260; 1259 16700 TABLE auth users postgres',
    '4610; 0 16700 TABLE DATA auth users postgres',
    '270; 1259 16800 TABLE storage objects supabase_storage_admin',
    '280; 1259 16900 SEQUENCE drizzle __drizzle_migrations_id_seq postgres',
    '4620; 0 0 SEQUENCE SET drizzle __drizzle_migrations_id_seq postgres',
  ].join('\n');
  const kept = restoreList(toc, ['admin_private', 'drizzle', 'public']);
  assert.deepEqual(kept.trim().split('\n'), [
    '26; 2615 17735 SCHEMA - admin_private postgres',
    '4894; 0 0 ACL - SCHEMA admin_private postgres',
    '4800; 0 0 COMMENT - SCHEMA admin_private postgres',
    '8; 2615 16451 SCHEMA - drizzle postgres',
    '4950; 0 0 ACL - SCHEMA public postgres',
    '300; 1255 17800 FUNCTION admin_private apply_role(target uuid, target_role text, enabled boolean) postgres',
    '4920; 0 0 ACL admin_private FUNCTION apply_role(target uuid, target_role text, enabled boolean) postgres',
    '250; 1259 16500 TABLE public profiles postgres',
    '4600; 0 16500 TABLE DATA public profiles postgres',
    '4300; 2606 16600 FK CONSTRAINT public profiles profiles_user_id_fkey postgres',
    '4310; 0 0 DEFAULT ACL public DEFAULT PRIVILEGES FOR TABLES postgres',
    '280; 1259 16900 SEQUENCE drizzle __drizzle_migrations_id_seq postgres',
    '4620; 0 0 SEQUENCE SET drizzle __drizzle_migrations_id_seq postgres',
  ]);
});

test('42b: row counts: one SQL for the app tables and auth users, parsed and compared table by table', async () => {
  const { rowCountSql, parseRowCounts, compareCounts } = await lib();
  const sql = rowCountSql(['public', 'xp_private']);
  assert.match(sql, /'public'/);
  assert.match(sql, /'xp_private'/);
  assert.match(sql, /auth/);
  assert.match(sql, /count\(\*\)/);
  // Schema names are only ever the restorer's own list, but quote anyway.
  assert.throws(
    () => rowCountSql(["public'; drop table x; --"]),
    /schema name/,
  );
  assert.deepEqual(
    parseRowCounts('public.profiles|2\nauth.users|2\n\nxp_private.ledger|0\n'),
    { 'public.profiles': 2, 'auth.users': 2, 'xp_private.ledger': 0 },
  );
  const same = compareCounts(
    { 'public.profiles': 2, 'auth.users': 2 },
    { 'auth.users': 2, 'public.profiles': 2 },
  );
  assert.equal(same.ok, true);
  assert.deepEqual(
    same.rows.map((r) => r.table),
    ['auth.users', 'public.profiles'],
  );
  const off = compareCounts(
    { 'public.profiles': 2, 'public.gone': 1 },
    { 'public.profiles': 1, 'public.new': 0 },
  );
  assert.equal(off.ok, false);
  assert.deepEqual(off.rows, [
    { table: 'public.gone', expected: 1, actual: null, ok: false },
    { table: 'public.new', expected: null, actual: 0, ok: false },
    { table: 'public.profiles', expected: 2, actual: 1, ok: false },
  ]);
});

test('42b: the backup goes to its own dated folder outside the repository', async () => {
  const { backupName, assertOutsideRepo } = await lib();
  assert.equal(
    backupName(new Date('2026-12-23T09:05:07.123Z')),
    'elzero-backup-20261223T090507Z',
  );
  assert.throws(() => assertOutsideRepo(root, root), /outside the repository/);
  assert.throws(
    () => assertOutsideRepo(join(root, 'backups'), root),
    /outside the repository/,
  );
  assert.doesNotThrow(() => assertOutsideRepo(join(tmpdir(), 'b'), root));
  assert.doesNotThrow(() => assertOutsideRepo(`${root}-backups`, root));
});

test('42b: a manifest names the encrypted file, its sha256, the method and the row counts, and nothing secret', async () => {
  const { validateManifest } = await lib();
  const good = {
    format: 'elzero-backup-v1',
    createdAt: '2026-12-23T09:05:07.000Z',
    encryption: 'openssl',
    file: 'database.dump.enc',
    sha256: 'a'.repeat(64),
    pgDump: 'pg_dump (PostgreSQL) 17.2',
    host: 'remote',
    schemas: ['drizzle', 'public'],
    rowCounts: { 'public.profiles': 2 },
  };
  assert.deepEqual(validateManifest(good), { ok: true });
  for (const [change, label] of [
    [{ format: 'v0' }, 'format'],
    [{ file: '../x' }, 'file'],
    [{ sha256: 'abc' }, 'sha256'],
    [{ encryption: 'none' }, 'encryption'],
    [{ host: 'db.example.com' }, 'host'],
    [{ rowCounts: { 'public.x': -1 } }, 'rowCounts'],
    [{ password: 'x' }, 'unknown'],
  ] as const) {
    const result = validateManifest({ ...good, ...change });
    assert.equal(result.ok, false, label);
  }
});

test('42b: the scripts never print, store or pass on the connection string', () => {
  for (const name of ['backup.mjs', 'restore-drill.mjs', 'lib.mjs']) {
    const source = read(name);
    assert.doesNotMatch(
      source,
      /console\.(log|error|info|warn)\([^)]*(?:PGPASSWORD|DATABASE_URL\]|\burl\b|connectionString)/i,
      `${name}: no log of the URL or password`,
    );
    assert.doesNotMatch(
      source,
      /writeFileSync\([^)]*(?:url|PGPASSWORD)/i,
      name,
    );
    assert.doesNotMatch(source, /--dbname/, `${name}: no URL on argv`);
    assert.doesNotMatch(source, /process\.argv[^\n]*DATABASE_URL/, name);
  }
  const backup = read('backup.mjs');
  assert.match(backup, /connectionFromEnv\(process\.env, BACKUP_URL_ENV\)/);
  assert.match(backup, /redact\(/, 'errors are redacted');
  assert.match(backup, /mode: 0o700|0o700/, 'the folder is private');
});

// --- 42b: what a child process inherits -------------------------------------

// Variables a libpq child would honour over the PG* variables the script
// sets (review H1), and the two connection strings.
const hostile = {
  PGSERVICE: 'evil',
  PGSERVICEFILE: '/tmp/evil-pg_service.conf',
  PGHOSTADDR: '203.0.113.9',
  PGSSLMODE: 'allow',
  PGOPTIONS: '-c search_path=evil',
  ELZERO_BACKUP_DATABASE_URL: ownerUrl,
  ELZERO_DRILL_DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1/x',
};
const blocked = (key: string) =>
  /^PG/i.test(key) ||
  key === 'ELZERO_BACKUP_DATABASE_URL' ||
  key === 'ELZERO_DRILL_DATABASE_URL';

test('42b: childEnv drops every PG* variable and both connection strings, then adds the script own PG* values', async () => {
  const { childEnv } = await lib();
  const env = childEnv(
    {
      PGHOST: '127.0.0.1',
      PGDATABASE: 'postgres',
      MIGRATION_DATABASE_URL: 'm',
    },
    { ...hostile, PATH: '/usr/bin', HOME: '/home/me', pgpassfile: 'x' },
  );
  assert.deepEqual(env, {
    PATH: '/usr/bin',
    HOME: '/home/me',
    PGHOST: '127.0.0.1',
    PGDATABASE: 'postgres',
    MIGRATION_DATABASE_URL: 'm',
  });
  // The default base is the real process environment.
  const saved = { ...process.env };
  Object.assign(process.env, hostile);
  try {
    const keys = Object.keys(childEnv());
    for (const key of Object.keys(hostile))
      assert.equal(keys.includes(key), false, key);
    assert.ok(keys.includes('PATH'));
  } finally {
    for (const key of Object.keys(hostile))
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
  }
});

test('42b: run(), pipe() and runToFile() never hand an inherited PG* variable or connection string to the child', async () => {
  const { run, pipe, runToFile } = await lib();
  // The second command of the pipe prints the first one's keys and its own.
  const printBoth = [
    '-e',
    'let a="";process.stdin.on("data",d=>a+=d);process.stdin.on("end",()=>console.log(JSON.stringify([...JSON.parse(a),"|",...Object.keys(process.env)])))',
  ];
  const keysOf = (text: string) => JSON.parse(text.trim()) as string[];
  const check = (keys: string[], label: string) => {
    assert.deepEqual(keys.filter(blocked).sort(), ['PGHOST', 'PGPORT'], label);
  };
  const extra = { PGHOST: '127.0.0.1', PGPORT: '54332' };
  const saved = { ...process.env };
  Object.assign(process.env, hostile);
  const dir = mkdtempSync(join(tmpdir(), 'ops-env-'));
  try {
    const once = [
      '-e',
      'console.log(JSON.stringify(Object.keys(process.env)))',
    ];
    check(
      keysOf(
        (await run(process.execPath, once, { env: extra, input: '' })).stdout,
      ),
      'run',
    );
    const piped = keysOf(
      (
        await pipe(
          { cmd: process.execPath, args: once },
          { cmd: process.execPath, args: printBoth },
          { env: extra },
        )
      ).stdout,
    );
    const split = piped.indexOf('|');
    check(piped.slice(0, split), 'pipe: first command');
    check(piped.slice(split + 1), 'pipe: second command');
    const file = join(dir, 'out.json');
    await runToFile(process.execPath, once, file, { env: extra });
    check(keysOf(readFileSync(file, 'utf8')), 'runToFile');
  } finally {
    for (const key of Object.keys(hostile))
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    rmSync(dir, { recursive: true, force: true });
  }
});

test('42b: a database name must be a plain name, so no connection string can ride in as -d', async () => {
  const { connectionFromEnv, DRILL_URL_ENV } = await lib();
  for (const name of ['postgres', 'elzero_drill', 'my-db', 'Db2'])
    assert.equal(
      connectionFromEnv(
        { [DRILL_URL_ENV]: `postgres://u:p@127.0.0.1:54332/${name}` },
        DRILL_URL_ENV,
      ).database,
      name,
    );
  for (const path of [
    'host%3Devil%20dbname%3Dx',
    'host%3Ddb.example.com',
    'postgres%3A%2F%2Fu%3Apw%40evil%2Fx',
    'service%3Devil',
    'x%20y',
    '-x',
    'a%2Fb',
  ]) {
    let message = '';
    try {
      connectionFromEnv(
        { [DRILL_URL_ENV]: `postgres://u:Sup3r-Secret-Pass@127.0.0.1/${path}` },
        DRILL_URL_ENV,
      );
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, /ELZERO_DRILL_DATABASE_URL/, path);
    assert.match(message, /plain name/, path);
    assert.equal(message.includes('Sup3r-Secret-Pass'), false, path);
    assert.equal(message.includes('evil'), false, path);
  }
});

// --- 42b: the plain dump never outlives the drill ----------------------------

// A drill against a fake toolchain on PATH: psql, openssl and pg_restore are
// shell scripts, the target is 127.0.0.1 (never connected to), and TMPDIR is
// a folder of the test's own, so the drill's elzero-drill-* folder can be
// watched.
function fakeDrill(openssl: string, pgRestore = 'exit 1') {
  const dir = mkdtempSync(join(tmpdir(), 'ops-drill-'));
  const bin = join(dir, 'bin');
  const temp = join(dir, 'tmp');
  const backup = join(dir, 'backup');
  for (const d of [bin, temp, backup]) mkdirSync(d);
  const tool = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  tool('psql', 'env > "$FAKE_LOG/psql.env"\necho 0');
  tool('openssl', openssl);
  tool('pg_restore', pgRestore);
  const dump = Buffer.from('encrypted');
  writeFileSync(join(backup, 'database.dump.enc'), dump);
  writeFileSync(
    join(backup, 'manifest.json'),
    JSON.stringify({
      format: 'elzero-backup-v1',
      createdAt: '2026-12-23T09:05:07.000Z',
      encryption: 'openssl',
      file: 'database.dump.enc',
      sha256: createHash('sha256').update(dump).digest('hex'),
      pgDump: 'pg_dump (PostgreSQL) 17.2',
      host: 'remote',
      schemas: ['public'],
      rowCounts: {},
    }),
  );
  const child = spawn(
    process.execPath,
    [join(ops, 'restore-drill.mjs'), backup],
    {
      cwd: root,
      env: {
        ...process.env,
        ...hostile,
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        TMPDIR: temp,
        FAKE_LOG: dir,
        ELZERO_DRILL_DATABASE_URL:
          'postgresql://postgres:postgres@127.0.0.1:1/postgres',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const exited = new Promise<{ code: number | null; signal: string | null }>(
    (done) => child.on('close', (code, signal) => done({ code, signal })),
  );
  const workFolders = () =>
    readdirSync(temp).filter((n) => n.startsWith('elzero-drill-'));
  return {
    dir,
    child,
    exited,
    workFolders,
    output: () => output,
    dumpWritten: () =>
      workFolders().some((n) => {
        const f = join(temp, n, 'database.dump');
        return existsSync(f) && statSync(f).size > 0;
      }),
    done: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const waitFor = async (ok: () => boolean, label: string) => {
  for (let i = 0; i < 200 && !ok(); i++)
    await new Promise((done) => setTimeout(done, 50));
  assert.ok(ok(), label);
};

test('42b: a drill that ends (here at a failed pg_restore) removes the plain dump', async () => {
  const drill = fakeDrill(
    'echo PLAIN-DUMP',
    // pg_restore sees the plain dump, then fails.
    'for a; do last="$a"; done\n[ -s "$last" ] && echo seen > "$FAKE_LOG/restore.seen"\nexit 1',
  );
  try {
    const { code } = await drill.exited;
    assert.equal(code, 1, drill.output());
    assert.match(drill.output(), /PASS {2}decrypt/);
    assert.match(drill.output(), /FAIL {2}drill/);
    assert.ok(existsSync(join(drill.dir, 'restore.seen')), 'dump was there');
    assert.deepEqual(drill.workFolders(), [], 'the folder is removed');
    // The drill's psql got the script's PG* values and nothing inherited.
    const env = readFileSync(join(drill.dir, 'psql.env'), 'utf8');
    assert.match(env, /^PGHOST=127\.0\.0\.1$/m);
    for (const key of Object.keys(hostile))
      if (key !== 'PGSSLMODE')
        assert.doesNotMatch(env, new RegExp(`^${key}=`, 'm'), key);
    // The script's own value, not the inherited 'allow'.
    assert.match(env, /^PGSSLMODE=disable$/m);
    assert.equal(env.includes('Sup3r-Secret-Pass'), false);
  } finally {
    drill.done();
  }
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  test(`42b: ${signal} during the drill removes the plain dump`, async () => {
    const { CLEANUP_SIGNALS } = await lib();
    // openssl writes the plain dump, then keeps running until killed.
    const drill = fakeDrill(
      'echo PLAIN-DUMP\nwhile [ ! -f "$FAKE_LOG/stop" ]; do sleep 0.05; done',
    );
    try {
      await waitFor(drill.dumpWritten, 'the plain dump was written');
      drill.child.kill(signal);
      const { code } = await drill.exited;
      assert.equal(code, CLEANUP_SIGNALS[signal], drill.output());
      assert.deepEqual(drill.workFolders(), [], 'the folder is removed');
    } finally {
      writeFileSync(join(drill.dir, 'stop'), '');
      await new Promise((done) => setTimeout(done, 200));
      drill.done();
    }
  });

test('42b: the uncaught-error guard runs the cleanup before it exits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ops-guard-'));
  const marker = join(dir, 'cleaned');
  const code = `
    import { guardUncaught } from ${JSON.stringify(pathToFileURL(join(ops, 'lib.mjs')).href)};
    import { writeFileSync } from 'node:fs';
    guardUncaught('drill', () => writeFileSync(${JSON.stringify(marker)}, 'yes'));
    setTimeout(() => { throw new Error('${ownerUrl}'); }, 0);
  `;
  try {
    const result = await new Promise<{ code: number | null; stderr: string }>(
      (done) => {
        const child = spawn(
          process.execPath,
          ['--input-type=module', '-e', code],
          { stdio: ['ignore', 'ignore', 'pipe'] },
        );
        let stderr = '';
        child.stderr.on('data', (d) => (stderr += d));
        child.on('close', (exit) => done({ code: exit, stderr }));
      },
    );
    assert.equal(result.code, 1);
    assert.match(result.stderr, /drill failed: unexpected failure/);
    assert.equal(result.stderr.includes('Sup3r-Secret-Pass'), false);
    assert.equal(readFileSync(marker, 'utf8'), 'yes');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('42b: backup.mjs and restore-drill.mjs clean up on exit, on SIGINT, SIGTERM and SIGHUP, and in the uncaught guard', async () => {
  const { CLEANUP_SIGNALS } = await lib();
  assert.deepEqual(Object.keys(CLEANUP_SIGNALS).sort(), [
    'SIGHUP',
    'SIGINT',
    'SIGTERM',
  ]);
  const source = read('lib.mjs');
  assert.match(source, /process\.on\('exit', cleanup\)/);
  assert.match(source, /process\.on\(signal, \(\) => \{\s*cleanup\(\);/);
  for (const [name, folder] of [
    ['backup.mjs', 'unfinished'],
    ['restore-drill.mjs', 'work'],
  ]) {
    const script = read(name);
    assert.match(
      script,
      new RegExp(
        `const cleanup = \\(\\) => \\{\\s*if \\(${folder}\\) rmSync\\(${folder}, \\{ recursive: true, force: true \\}\\);\\s*${folder} = null;`,
      ),
      name,
    );
    assert.match(script, /guardUncaught\('\w+', cleanup\);/, name);
    assert.match(script, /onCleanup\(cleanup\);/, name);
    assert.doesNotMatch(script, /rmSync\((?!work|unfinished)/, name);
    // Children get their environment from lib.mjs's childEnv() only.
    assert.doesNotMatch(script, /\.\.\.process\.env|spawn\(/, name);
  }
  assert.equal(
    (source.match(/env: childEnv\(env\)/g) ?? []).length,
    3,
    'run, pipe and runToFile',
  );
  assert.doesNotMatch(source, /\.\.\.process\.env/);
});

// --- 42c: the uptime check, against 127.0.0.1 only ---------------------------

async function listen(handler: RequestListener) {
  const server: Server = createServer(handler);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}` };
}
const close = (server: Server) =>
  new Promise<void>((done) => server.close(() => done()));
const json =
  (status: number, body: unknown) => (_req: unknown, res: ServerResponse) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

test('42c: uptime URLs: https, or http on this machine; no credentials, query or fragment', async () => {
  const { checkUrl } = await uptime();
  assert.equal(
    checkUrl('UPTIME_API_URL', 'https://api.example.onrender.com', true)
      ?.origin,
    'https://api.example.onrender.com',
  );
  assert.equal(checkUrl('UPTIME_WEB_URL', undefined, false), null);
  assert.equal(checkUrl('UPTIME_WEB_URL', '', false), null);
  assert.ok(checkUrl('UPTIME_API_URL', 'http://127.0.0.1:3001', true));
  for (const value of [
    undefined,
    '',
    'http://api.example.com',
    'https://user:pw@api.example.com',
    'https://api.example.com/?token=x',
    'https://api.example.com/#x',
    'ftp://api.example.com',
    'not a url',
  ]) {
    let message = '';
    try {
      checkUrl('UPTIME_API_URL', value, true);
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, /UPTIME_API_URL/, String(value));
    assert.equal(message.includes('pw@'), false);
    assert.equal(message.includes('token=x'), false);
  }
});

test('42c: dry run: every check passes against healthy local servers, and nothing names a host', async () => {
  const { runChecks } = await uptime();
  const seen: string[] = [];
  const api = await listen((req, res) => {
    seen.push(String(req.url));
    json(200, { status: 'ok' })(req, res);
  });
  const web = await listen((req, res) => {
    seen.push(`web ${req.url}`);
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html>');
  });
  try {
    const result = await runChecks({
      UPTIME_API_URL: api.url,
      UPTIME_WEB_URL: web.url,
    });
    assert.equal(result.exitCode, 0, result.lines.join('\n'));
    assert.deepEqual(result.lines, [
      'API /health: ok (HTTP 200)',
      'API /health/db: ok (HTTP 200)',
      'Web /: ok (HTTP 200)',
    ]);
    assert.deepEqual(seen, ['/health', '/health/db', 'web /']);
    assert.equal(
      `${result.lines.join('')}${result.report}`.includes('127.0.0.1'),
      false,
    );
  } finally {
    await close(api.server);
    await close(web.server);
  }
});

test('42c: dry run: a 503, a wrong body, a redirect and a timeout each fail, with a report and no host', async () => {
  const { runChecks } = await uptime();
  const api = await listen((req, res) => {
    if (req.url === '/health')
      return json(200, { status: 'starting' })(req, res);
    return json(503, { status: 'unavailable' })(req, res);
  });
  const web = await listen((_req, res) => {
    res.writeHead(302, { location: 'https://elsewhere.example/' });
    res.end();
  });
  try {
    const result = await runChecks({
      UPTIME_API_URL: api.url,
      UPTIME_WEB_URL: web.url,
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_RUN_ID: '42',
    });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.lines, [
      'API /health: failed (HTTP 200, unexpected answer)',
      'API /health/db: failed (HTTP 503)',
      'Web /: failed (HTTP 302)',
    ]);
    assert.match(result.report, /^## Uptime check failed/m);
    assert.match(result.report, /API \/health\/db: failed \(HTTP 503\)/);
    assert.match(
      result.report,
      /https:\/\/github\.com\/owner\/repo\/actions\/runs\/42/,
    );
    assert.equal(result.report.includes('127.0.0.1'), false);
    assert.equal(result.report.includes('elsewhere.example'), false);
  } finally {
    await close(api.server);
    await close(web.server);
  }
  const slow = await listen(() => undefined);
  try {
    const result = await runChecks({
      UPTIME_API_URL: slow.url,
      UPTIME_TIMEOUT_MS: '50',
    });
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.lines, [
      'API /health: failed (no answer within 0.05 s)',
      'API /health/db: failed (no answer within 0.05 s)',
    ]);
  } finally {
    slow.server.closeAllConnections();
    await close(slow.server);
  }
});

test('42c: dry run: a refused connection fails, and a missing variable is a configuration failure', async () => {
  const { runChecks } = await uptime();
  const gone = await listen(() => undefined);
  const url = gone.url;
  await close(gone.server);
  const refused = await runChecks({ UPTIME_API_URL: url });
  assert.equal(refused.exitCode, 1);
  assert.deepEqual(refused.lines, [
    'API /health: failed (network error)',
    'API /health/db: failed (network error)',
  ]);
  const missing = await runChecks({});
  assert.equal(missing.exitCode, 2);
  assert.match(missing.lines.join('\n'), /UPTIME_API_URL is not set/);
  assert.match(missing.report, /UPTIME_API_URL is not set/);
});

test('42c: the CLI writes the report file and failed=true|false to GITHUB_OUTPUT, and exits 0 or 1', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'uptime-'));
  const api = await listen(json(200, { status: 'ok' }));
  const run = (env: Record<string, string>) =>
    new Promise<{ code: number; stdout: string }>((done) => {
      execFile(
        process.execPath,
        [join(ops, 'uptime-check.mjs')],
        { env: { PATH: process.env.PATH ?? '', ...env } },
        (error, stdout) =>
          done({ code: error ? Number(error.code ?? 1) : 0, stdout }),
      );
    });
  try {
    const output = join(dir, 'out');
    writeFileSync(output, '');
    const okRun = await run({
      UPTIME_API_URL: api.url,
      UPTIME_REPORT_FILE: join(dir, 'report.md'),
      GITHUB_OUTPUT: output,
    });
    assert.equal(okRun.code, 0, okRun.stdout);
    assert.match(readFileSync(output, 'utf8'), /^failed=false$/m);
    assert.match(
      readFileSync(join(dir, 'report.md'), 'utf8'),
      /Uptime check passed/,
    );
    assert.equal(okRun.stdout.includes('127.0.0.1'), false);
    writeFileSync(output, '');
    const badRun = await run({
      UPTIME_API_URL: 'http://api.example.com',
      UPTIME_REPORT_FILE: join(dir, 'report.md'),
      GITHUB_OUTPUT: output,
    });
    assert.equal(badRun.code, 2);
    assert.match(readFileSync(output, 'utf8'), /^failed=true$/m);
  } finally {
    await close(api.server);
    rmSync(dir, { recursive: true, force: true });
  }
});
