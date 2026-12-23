// Restore drill (#42 42b): restores a backup made by scripts/ops/backup.mjs
// into the LOCAL Supabase stack, then checks it. Local only: the target is
// the database `supabase status` reports, and the script stops unless that
// is 127.0.0.1, localhost or ::1. It never reads the owner connection string.
//
//   node scripts/ops/restore-drill.mjs --reset-local ~/elzero-backups/elzero-backup-<stamp>
//
// --reset-local runs `supabase db reset` first (it wipes the LOCAL database
// only). Without it the local database must hold no app tables yet.
// Steps: verify the manifest and the file's sha256, decrypt to a private
// temporary file (removed at the end), restore auth.users and
// auth.identities rows, restore the app schemas in one transaction, compare
// every table's row count with the manifest, check the migrations (the
// restored journal against the repository, then `pnpm local:migrate`), let
// elzero_api log in (`pnpm local:api-role`) and run `pnpm test:local-rls`.
// ELZERO_DRILL_DATABASE_URL (local hosts only) may name a plain local
// PostgreSQL instead of the stack; the API role and RLS steps are then
// skipped and the drill is reported as partial. See docs/backup-restore.md.
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localStack, root } from '../local/lib.mjs';
import {
  AUTH_TABLES_RESTORED,
  DRILL_URL_ENV,
  DUMP_FILE,
  MANIFEST_FILE,
  OpsError,
  assertLocalTarget,
  compareCounts,
  connectionFromEnv,
  guardUncaught,
  decryptCommand,
  onCleanup,
  parseDrillArgs,
  parseRowCounts,
  pgRestoreAppArgs,
  pgRestoreAuthArgs,
  psql,
  redact,
  restoreList,
  rowCountSql,
  run,
  runToFile,
  validateManifest,
} from './lib.mjs';

function sha256(file) {
  return new Promise((done, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('error', reject)
      .on('end', () => done(hash.digest('hex')));
  });
}

const journal = () =>
  JSON.parse(
    readFileSync(
      join(root, 'packages/database/migrations/meta/_journal.json'),
      'utf8',
    ),
  ).entries;

const migrationsSql =
  "select count(*) || '|' || coalesce(max(created_at), 0) from drizzle.__drizzle_migrations;";

const results = [];
const record = (step, ok, note = '') => {
  results.push({ step, ok, note });
  console.log(
    `${ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL'}  ${step}${note ? ` (${note})` : ''}`,
  );
};

let secrets = [];
// The private folder that holds the plain dump while the drill runs. It is
// removed on every way out: the end of the run, an uncaught error, Ctrl-C,
// SIGTERM, SIGHUP and the process's exit.
let work = null;
const cleanup = () => {
  if (work) rmSync(work, { recursive: true, force: true });
  work = null;
};
guardUncaught('drill', cleanup);
onCleanup(cleanup);
const started = Date.now();
try {
  const args = parseDrillArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'usage: node scripts/ops/restore-drill.mjs [--reset-local] [--passphrase-env NAME] <backup folder>\n' +
        'Restores into the LOCAL Supabase stack only.',
    );
    process.exit(0);
  }

  // The target: the local stack, or a local database named in the drill
  // variable. Nothing runs before this check.
  const override = process.env[DRILL_URL_ENV];
  const stack = override ? null : localStack();
  const targetUrl = override ?? stack.dbUrl;
  assertLocalTarget(
    targetUrl,
    override ? DRILL_URL_ENV : 'the local stack database',
  );
  const target = connectionFromEnv({ TARGET: targetUrl }, 'TARGET');
  // A local stack's password is the well-known local default, not a secret.
  secrets = target.local ? [] : target.secrets;
  const env = target.pgEnv;
  const sql = (text) => psql(text, { env, secrets });

  // The backup folder.
  const manifestPath = join(args.backup, MANIFEST_FILE);
  const dumpPath = join(args.backup, DUMP_FILE);
  if (!existsSync(manifestPath) || !existsSync(dumpPath))
    throw new OpsError(`the folder needs ${MANIFEST_FILE} and ${DUMP_FILE}.`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const valid = validateManifest(manifest);
  if (!valid.ok)
    throw new OpsError(`the manifest is not valid (${valid.error}).`);
  if ((await sha256(dumpPath)) !== manifest.sha256)
    throw new OpsError('the dump does not match the sha256 in the manifest.');
  record(
    'backup folder and sha256',
    true,
    `${manifest.createdAt}, ${manifest.encryption}`,
  );

  if (args.resetLocal) {
    if (!stack)
      throw new OpsError(
        '--reset-local needs the local Supabase stack (unset the drill variable).',
      );
    await run('supabase', ['db', 'reset', '--local'], {
      cwd: root,
      inherit: true,
      secrets,
    });
    record('supabase db reset (local)', true);
  }

  const schemaList = manifest.schemas.map((s) => `'${s}'`).join(', ');
  const [present] = (
    await sql(
      `select count(*) from information_schema.tables where table_schema in (${schemaList || "''"});`,
    )
  )
    .trim()
    .split('\n');
  if (Number(present) > 0)
    throw new OpsError(
      'the local database already has app tables; run with --reset-local (wipes the LOCAL stack) or `supabase db reset` first.',
    );
  record('the local database has no app tables', true);

  // The API role is a cluster role, so it is not in the dump; the grants in
  // the dump need it. Same definition as migration 0000.
  await sql(`do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'elzero_api') then
    create role elzero_api nologin noinherit nobypassrls;
  end if;
end $$;
grant authenticated to elzero_api;`);
  record('the elzero_api role exists', true);

  work = mkdtempSync(join(tmpdir(), 'elzero-drill-'));
  const plain = join(work, 'database.dump');
  const decrypt = decryptCommand(
    manifest.encryption,
    dumpPath,
    args.passphraseEnv,
  );
  console.log(
    `Decrypting with ${manifest.encryption}${args.passphraseEnv ? '' : ' (it asks for the passphrase)'}...`,
  );
  await runToFile(decrypt.cmd, decrypt.args, plain, { secrets });
  record('decrypt', true);

  for (const table of AUTH_TABLES_RESTORED)
    await run(
      'pg_restore',
      [...pgRestoreAuthArgs(table), '-d', target.database, plain],
      {
        env,
        secrets,
        input: '',
      },
    );
  record('restore auth.users and auth.identities rows', true);
  const list = join(work, 'restore.list');
  const { stdout: toc } = await run('pg_restore', ['--list', plain], {
    secrets,
    input: '',
  });
  writeFileSync(list, restoreList(toc, manifest.schemas), { mode: 0o600 });
  await run(
    'pg_restore',
    [...pgRestoreAppArgs(list), '-d', target.database, plain],
    {
      env,
      secrets,
      input: '',
    },
  );
  record(
    'restore the app schemas (one transaction)',
    true,
    `${manifest.schemas.length} schemas`,
  );

  const counts = compareCounts(
    manifest.rowCounts,
    parseRowCounts(await sql(rowCountSql(manifest.schemas))),
  );
  for (const row of counts.rows.filter((r) => !r.ok))
    console.log(
      `      ${row.table}: backup ${row.expected ?? '-'}, restored ${row.actual ?? '-'}`,
    );
  record(
    'row counts match the manifest',
    counts.ok,
    `${counts.rows.filter((r) => r.ok).length}/${counts.rows.length} tables`,
  );

  const entries = journal();
  const [before] = (await sql(migrationsSql)).trim().split('\n');
  const [appliedBefore, lastBefore] = before.split('|').map(Number);
  const known = entries.filter((e) => e.when <= lastBefore).length;
  record(
    'restored migration journal matches the repository',
    appliedBefore === known,
    `${appliedBefore} applied, ${entries.length} in the repository`,
  );
  if (stack)
    await run('pnpm', ['local:migrate'], { cwd: root, inherit: true, secrets });
  else
    await run('pnpm', ['--filter', '@elzero/database', 'db:migrate'], {
      cwd: root,
      env: { MIGRATION_DATABASE_URL: targetUrl },
      secrets,
    });
  const [after] = (await sql(migrationsSql)).trim().split('\n');
  const appliedAfter = Number(after.split('|')[0]);
  record(
    'migrations apply on the restored database',
    appliedAfter === entries.length,
    appliedAfter === appliedBefore
      ? 'none pending'
      : `${appliedAfter - appliedBefore} newer migrations applied`,
  );

  if (stack) {
    await run('pnpm', ['local:api-role'], {
      cwd: root,
      inherit: true,
      secrets,
    });
    record('elzero_api can log in', true);
    try {
      await run('pnpm', ['test:local-rls'], {
        cwd: root,
        inherit: true,
        secrets,
      });
      record('pnpm test:local-rls', true);
    } catch {
      record('pnpm test:local-rls', false);
    }
  } else {
    record('elzero_api can log in', null, 'no local Supabase stack');
    record('pnpm test:local-rls', null, 'no local Supabase stack');
  }
} catch (error) {
  const message =
    error instanceof OpsError ? error.message : 'unexpected failure';
  record('drill', false, redact(message, secrets));
} finally {
  cleanup();
}

const minutes = ((Date.now() - started) / 60000).toFixed(1);
const failed = results.filter((r) => r.ok === false).length;
const skipped = results.filter((r) => r.ok === null).length;
console.log(
  failed
    ? `\nDrill FAILED (${failed} step(s)) after ${minutes} min.`
    : skipped
      ? `\nDrill PARTIAL: passed, ${skipped} step(s) skipped, in ${minutes} min.`
      : `\nDrill PASSED in ${minutes} min. Record the date and this time in docs/backup-restore.md.`,
);
process.exitCode = failed ? 1 : 0;
