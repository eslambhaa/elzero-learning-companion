# Backup and restore drill

How the owner backs up the Supabase database and proves the backup can be restored (#42, part 42b). The Supabase **free plan** has no downloadable backups and no point-in-time recovery (PITR); both are paid add-ons, and paying is an owner decision. So the backup is a `pg_dump` the owner makes on his own Mac, encrypted before it touches the disk, and the drill restores it into the **local** Supabase stack, never into a hosted project.

Two scripts, plain Node with no dependency:

- `scripts/ops/backup.mjs` makes an encrypted backup of a database.
- `scripts/ops/restore-drill.mjs` restores a backup into the local stack and checks it.

## Targets

These are the targets the team proposes; the owner accepts or changes them.

| Target                          | Proposed                                                         | Why                                                                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **RPO** (data that may be lost) | 7 days: one backup a week, and one before every migration run    | Staging data is test data. A weekly backup on the free plan costs nothing; the backup before a migration covers the riskiest change.                               |
| **RTO** (time to be back up)    | 4 hours from the decision to restore                             | A new Supabase project, the restore below, the API role's password (deploy guide, Step 3) and a new `DATABASE_URL` on Render. The drill measures the restore part. |
| Drill                           | Once before launch, then after each migration run                | Proves the newest backup restores with the current migrations.                                                                                                     |
| Backups kept                    | The last 4, plus the one before each migration run, for 3 months | Enough to step back past a bad week without keeping personal data longer than needed.                                                                              |

Record each drill below (date, backup date, minutes the drill printed, result).

| Drill date | Backup date | Minutes | Result |
| ---------- | ----------- | ------- | ------ |
|            |             |         |        |

## What a backup holds

- One custom-format `pg_dump` of the whole database minus the Supabase-managed schemas (`storage`, `realtime`, `vault`, `supabase_functions`, `extensions` and the others listed in `scripts/ops/lib.mjs`). It includes the app's schemas (`public`, `drizzle` and the `*_private` and read schemas) with their grants and row level security, and the rows of `auth.users` and `auth.identities`, so restored rows still belong to their accounts.
- **Never** the rows of `auth.sessions`, `auth.refresh_tokens`, `auth.one_time_tokens`, the MFA tables, `auth.flow_state` or the auth audit log: after a restore every learner signs in again.
- A folder `elzero-backup-<UTC time>/` with `database.dump.enc` (the encrypted dump, owner-only file) and `manifest.json` (format, time, encryption method, the dump's sha256, the `pg_dump` version, `local` or `remote`, the schema list and every table's row count; no host, user or password).

The backup holds learners' personal data (emails in `auth.users`, notes, submissions). Treat the folder like a password: keep it on the owner's Mac or an encrypted drive, never in the repository (the script refuses a folder inside it), an issue, a chat or a shared drive, and delete old ones.

## Make a backup

On the owner's Mac, from the repository folder:

1. Install the PostgreSQL client tools once, at the same major version as the Supabase database or newer (Supabase → Project settings → Infrastructure shows it), for example `brew install postgresql@17`, and put them on `PATH`. `openssl` is already on macOS; `age` is used only if it is installed and asked for (`--encryption age`).
2. In Supabase → Connect, copy the **session pooler** (or direct) connection string for the `postgres` user and fill in the database password from the password manager.
3. Set it for this one command only, typed into the shell, and run the backup:

   ```sh
   read -rs ELZERO_BACKUP_DATABASE_URL && export ELZERO_BACKUP_DATABASE_URL
   # paste the connection string, press Enter (nothing is shown)
   node scripts/ops/backup.mjs --out ~/elzero-backups
   unset ELZERO_BACKUP_DATABASE_URL
   ```

4. openssl asks for a new passphrase twice. Use a long one from the password manager and keep it there, apart from the backup: without it the backup cannot be read, and nobody can recover it.

The connection string is **never stored**: the script takes it from `ELZERO_BACKUP_DATABASE_URL` only, refuses it on the command line, hands it to `pg_dump` and `psql` as `PG*` variables, never writes it to a file and removes it from every error message. The dump goes straight from `pg_dump` into `openssl`, so the plain dump never touches the disk, and openssl reads the passphrase itself: the script never sees it.

## Run the restore drill

The drill runs against the **local Supabase stack only** (`docs/environments.md`, Local Supabase). It takes its target from `supabase status` and stops unless that is 127.0.0.1, localhost or ::1. It never reads `ELZERO_BACKUP_DATABASE_URL`.

```sh
supabase start
node scripts/ops/restore-drill.mjs --reset-local ~/elzero-backups/elzero-backup-<UTC time>
```

`--reset-local` runs `supabase db reset` first, which wipes the **local** database (and only it). Without it, the local database must not hold app tables yet. openssl asks for the backup's passphrase. The drill prints one PASS, FAIL or SKIP line per step, then the result and the minutes it took.

## Practice drill on synthetic data

To practise without real data, make a synthetic backup of the local stack itself and restore it:

```sh
supabase start
pnpm local:migrate
pnpm local:api-role
pnpm local:seed
ELZERO_BACKUP_DATABASE_URL="$(supabase status -o env | sed -n 's/^DB_URL="\(.*\)"$/\1/p')" \
  node scripts/ops/backup.mjs --out ~/elzero-drill
node scripts/ops/restore-drill.mjs --reset-local ~/elzero-drill/elzero-backup-<UTC time>
```

The local stack's password is the well-known local default, so this is the one case where the URL may sit on the command line.

## What the drill checks

1. The folder has `manifest.json` and `database.dump.enc`, the manifest is valid and the dump's sha256 matches it.
2. The local database is empty of app tables (or `--reset-local` wiped it).
3. The `elzero_api` role exists (created as migration 0000 does; roles are not in a dump).
4. Decrypt to a private temporary file (removed at the end, pass or fail).
5. Restore the `auth.users` rows, then the `auth.identities` rows.
6. Restore the app schemas, their objects, grants and row level security in **one transaction** (any error rolls the whole step back).
7. Every table's row count equals the manifest's.
8. The restored migration journal (`drizzle.__drizzle_migrations`) matches the repository, then `pnpm local:migrate` applies any newer migrations (a drill of an older backup proves the newer migrations apply on top of it).
9. `pnpm local:api-role` lets `elzero_api` log in.
10. `pnpm test:local-rls` passes: each seeded learner sees only their own rows.

A real backup's learners have no local passwords, so step 10 needs the seeded learners: run `pnpm local:seed` before it if the backup came from staging (it adds the two local learners and their rows).

`ELZERO_DRILL_DATABASE_URL` (local hosts only) can point the drill at a plain local PostgreSQL instead of the stack; steps 9 and 10 are then skipped and the drill reports **PARTIAL**. The team checked the scripts this way on Dec 23, 2026: a synthetic backup (made with `--passphrase-env`) of a scratch PostgreSQL 16 on 127.0.0.1, with stand-in `auth` tables, all 43 migrations applied and a few synthetic auth rows, restored into a second empty scratch database with steps 1 to 8 passing (74/74 tables matched, no `auth.sessions` rows carried over), a second run on the now non-empty database refused, and a non-local `ELZERO_DRILL_DATABASE_URL` refused before anything ran. The full drill against the local Supabase stack was **not run** by the team (no Docker in its environment); the owner's first drill is the first full run.

## Restore onto a new project (a real recovery)

The drill script refuses any database that is not on this machine, on purpose. A real recovery onto a new Supabase project is done by hand by the owner, with the same steps the drill runs (3 to 8 above), the new project's owner connection string set as `PG*` variables in his shell (never typed on a command line), and the passphrase:

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in database.dump.enc -out database.dump
psql -c "create role elzero_api nologin noinherit nobypassrls; grant authenticated to elzero_api;"
pg_restore --data-only --schema=auth --table=users -d postgres database.dump
pg_restore --data-only --schema=auth --table=identities -d postgres database.dump
pg_restore --list database.dump > full.list   # keep only the app lines, as restoreList() in scripts/ops/lib.mjs does
pg_restore --exit-on-error --single-transaction --use-list=app.list -d postgres database.dump
rm database.dump
```

Then `pnpm --filter @elzero/database db:migrate` with the new owner connection string (applies any newer migrations), the API role's password (deploy guide, Step 3) and the new `DATABASE_URL` on Render. A team member can prepare `app.list` from `full.list` with `restoreList()`; it holds no data.

## Owner-only steps

- Install the client tools and make the real backups with his owner connection string on his Mac; keep the folders and the passphrase apart, in his password manager and his own storage.
- Run the drill once on a staging backup before launch, and fill in the drill table above.
- Accept or change the RPO, RTO and retention targets.
- Decide whether to pay for Supabase backups or PITR (paid add-ons); nothing here needs them.
- Delete backups older than the retention period.
