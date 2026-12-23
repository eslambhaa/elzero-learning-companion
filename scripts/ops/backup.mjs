// Encrypted database backup (#42 42b). The owner runs it on their own Mac:
//
//   ELZERO_BACKUP_DATABASE_URL='<owner connection string>' \
//     node scripts/ops/backup.mjs --out ~/elzero-backups
//
// The connection string comes from the environment only: it is never taken
// on the command line, never written to a file and never printed (errors
// are redacted). pg_dump gets it as PG* variables. pg_dump's output goes
// straight into openssl (or age, if installed and asked for), which asks for
// the passphrase itself, so the plain dump never touches the disk and the
// script never sees the passphrase. The folder holds the encrypted dump and
// a manifest (its sha256, the method, the schemas and the row counts; no
// host, user or password). See docs/backup-restore.md.
import { createHash } from 'node:crypto';
import {
  chmodSync,
  createReadStream,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BACKUP_URL_ENV,
  DUMP_FILE,
  MANIFEST_FILE,
  MANIFEST_FORMAT,
  OpsError,
  appSchemasFrom,
  assertOutsideRepo,
  backupName,
  chooseEncryption,
  connectionFromEnv,
  guardUncaught,
  encryptCommand,
  onCleanup,
  hasCommand,
  parseBackupArgs,
  parseRowCounts,
  pgDumpArgs,
  pipe,
  psql,
  redact,
  rowCountSql,
  run,
  schemaListSql,
} from './lib.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function sha256(file) {
  return new Promise((done, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('error', reject)
      .on('end', () => done(hash.digest('hex')));
  });
}

let secrets = [];
// A folder whose backup did not finish is removed: on a failure, an uncaught
// error, Ctrl-C, SIGTERM, SIGHUP and the process's exit.
let unfinished = null;
const cleanup = () => {
  if (unfinished) rmSync(unfinished, { recursive: true, force: true });
  unfinished = null;
};
guardUncaught('backup', cleanup);
onCleanup(cleanup);
try {
  const args = parseBackupArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'usage: node scripts/ops/backup.mjs [--out <folder>] [--encryption openssl|age] [--passphrase-env NAME]\n' +
        `Reads the connection string from ${BACKUP_URL_ENV}. Default folder: ~/elzero-backups.`,
    );
    process.exit(0);
  }
  const connection = connectionFromEnv(process.env, BACKUP_URL_ENV);
  secrets = connection.secrets;
  const env = connection.pgEnv;
  const method = chooseEncryption(args.encryption, {
    ageInstalled: args.encryption === 'age' ? await hasCommand('age') : false,
  });
  for (const tool of ['pg_dump', 'psql', method])
    if (!(await hasCommand(tool)))
      throw new OpsError(
        `${tool} is not installed (see docs/backup-restore.md).`,
      );

  const parent = resolve(args.out ?? join(homedir(), 'elzero-backups'));
  const folder = join(parent, backupName(new Date()));
  assertOutsideRepo(folder, repoRoot);
  if (existsSync(folder))
    throw new OpsError('the backup folder already exists.');
  const file = join(folder, DUMP_FILE);

  console.log('1/4 Reading the schema list and the row counts...');
  const schemas = appSchemasFrom(
    (await psql(schemaListSql, { env, secrets }))
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const rowCounts = parseRowCounts(
    await psql(rowCountSql(schemas), { env, secrets }),
  );
  const { stdout: version } = await run('pg_dump', ['--version'], {
    input: '',
  });
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  unfinished = folder;

  console.log(
    `2/4 Dumping and encrypting with ${method}${args.passphraseEnv ? '' : ' (it asks for the passphrase)'}...`,
  );
  await pipe(
    { cmd: 'pg_dump', args: pgDumpArgs() },
    encryptCommand(method, file, args.passphraseEnv),
    { env, secrets },
  );
  chmodSync(file, 0o600);

  console.log('3/4 Writing the manifest...');
  const manifest = {
    format: MANIFEST_FORMAT,
    createdAt: new Date().toISOString(),
    encryption: method,
    file: DUMP_FILE,
    sha256: await sha256(file),
    pgDump: version.trim(),
    host: connection.local ? 'local' : 'remote',
    schemas,
    rowCounts,
  };
  writeFileSync(
    join(folder, MANIFEST_FILE),
    `${JSON.stringify(manifest, null, 2)}\n`,
    {
      mode: 0o600,
    },
  );

  unfinished = null;
  const tables = Object.keys(rowCounts).length;
  console.log(
    `4/4 Done: ${folder}\n    ${schemas.length} schemas, ${tables} tables counted. Keep the folder and the passphrase apart; without the passphrase the backup cannot be read.`,
  );
} catch (error) {
  const message =
    error instanceof OpsError ? error.message : 'unexpected failure';
  console.error(`backup failed: ${redact(message, secrets)}`);
  cleanup();
  process.exitCode = 1;
}
