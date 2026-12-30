# Environments and secret scanning

## Environment boundaries

| Environment | Web and API endpoints                                                                                                   | Database and authentication                                                                                                          | Credentials                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Local       | Web on `http://localhost:3000` and API on `http://localhost:3001` by default.                                           | The bootstrap runs without a database or authentication service. For integration, run the Supabase CLI stack (see Local Supabase).   | Use local development credentials in ignored local files or the process environment. |
| Staging     | Send staging and preview builds to the staging API on a separate Render service. Give staging its own web and API URLs. | Use a dedicated staging Supabase project for PostgreSQL and Auth. Register staging and preview callbacks there when Auth is enabled. | Issue staging credentials and scope them to staging resources.                       |
| Production  | Send the production web app to the production API on its own Render service. Give production its own web and API URLs.  | Use a separate production Supabase project for PostgreSQL and Auth. Register production callbacks there when Auth is enabled.        | Issue production credentials and scope them to production resources.                 |

- The [deploy guide](deploy.md) gives the step-by-step hosting setup for these environments.
- Every `NEXT_PUBLIC_` value is browser-visible. Set `NEXT_PUBLIC_API_URL` to the matching environment's public API URL and keep credentials out of these variables. The web app also reads `NEXT_PUBLIC_API_URL` on the server to load and save onboarding preferences and to check onboarding after sign-in; without it, `/onboarding` reports that settings cannot be loaded and sign-in lands on its usual page.
- Keep `DATABASE_URL`, database passwords, service-role keys, and other server credentials server-side. Store hosted API secrets in that environment's Render service settings and Supabase-managed secrets in that environment's Supabase project settings.
- The web app reads local settings from `apps/web/.env.local`. The API reads `PORT` and `HOST` from its process environment. On Render, set `HOST=0.0.0.0` and use the supplied `PORT`. The API reads `DATABASE_URL` to store profiles; see [database variables](#database-variables).

### Authentication variables

| Variable                               | Read by | Value                                                                                |
| -------------------------------------- | ------- | ------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SUPABASE_URL`             | Web     | The environment's Supabase project URL, such as `https://<project-ref>.supabase.co`. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Web     | The project's publishable key (or legacy anon key). It is browser-safe.              |
| `SUPABASE_URL`                         | API     | The same project URL. The API derives the token issuer and JWKS URL from it.         |

- The publishable or anon key is designed to be public and is the only Supabase key the web app uses. Never give the service-role key to the web app or the API for this flow, and never put it in a `NEXT_PUBLIC_` variable.
- Without the web variables, the app runs signed out and `/login` reports that sign-in is unavailable. Without a valid `SUPABASE_URL` (`https:`, or `http:` only for `localhost` or `127.0.0.1`), the API starts, logs a warning, and every `/v1` route returns 401.
- Commit only safe values or placeholders in `.env.example` files. Local bootstrap and CI need no live Supabase or Render credentials.

### Database variables

| Variable                 | Read by                     | Value                                                                                                                                                                                                                           |
| ------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | API                         | A connection string that logs in as the `elzero_api` role. Never use the `postgres` owner or the service-role key. Without it the API starts, logs a warning, and `GET /v1/me` and `GET`/`PATCH /v1/me/preferences` return 503. |
| `MIGRATION_DATABASE_URL` | `db:migrate` script (local) | The owner (`postgres`) connection string, used only to apply migrations. Never set it on Render or in the API's environment.                                                                                                    |

## Owner setup

Configure a branch protection rule or repository ruleset for `main` after this workflow and `.github/CODEOWNERS` are on `main` and **Secret scan (pull request)** has run successfully.

1. Require pull requests and reviews from code owners. Apply the rule to everyone who can merge, including administrators, and dismiss stale approvals when new commits are pushed. The PR run uses the proposed merge commit's workflow definition, so enforced owner approval protects changes to every definition in `.github/workflows/` and to `.github/CODEOWNERS` itself. Arrange an eligible second code owner when a code owner authors a workflow change.
2. Require the GitHub Actions status check named **Secret scan (pull request)** and require branches to be up to date before merging. This check covers the current PR range and runs again when its base changes. **Secret scan (push)** reports the scan of commits introduced by a push.

These rules make a failed PR scan block merges covered by the rule. GitHub Actions runs after GitHub accepts a push. GitHub push protection, if separately enabled, can reject a push before GitHub accepts its commits.

Provision the staging and production services and Supabase projects separately, then configure their endpoints and provider secrets. The workflow runs the repository checks and secret scan without connecting to either hosted environment.

## Authentication setup

Repeat these steps for each environment's Supabase project (local development, staging and production).

1. Create a Google OAuth client and a GitHub OAuth app for the environment. Set each provider's authorized callback URL to `https://<project-ref>.supabase.co/auth/v1/callback`.
2. In the Supabase project, enable the Google and GitHub providers under Authentication and enter each provider's client ID and secret there. These secrets stay in Supabase and never go in this repository or in Render.
3. Set the Site URL to the environment's web URL, and add the web app's callback to the redirect allowlist: `http://localhost:3000/auth/callback` for local development, and the staging, preview and production `/auth/callback` URLs for their projects.
4. Enable asymmetric JWT signing keys (ES256 or RS256) on the project and make one the current signing key. The API accepts only ES256 and RS256 tokens verified through the project's JWKS, and rejects HS256 tokens signed with the legacy shared secret.
5. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the web deployment and `SUPABASE_URL` for the API service.

## Local Supabase

Run PostgreSQL and Auth on your machine with the Supabase CLI and a Docker runtime such as OrbStack. The stack is for local development and QA only; it never touches staging or production. `supabase/config.toml` keeps every service in the 5433x port block (API `54331`, database `54332`, Studio `54333`, mail catcher `54334`, shadow database `54330`, pooler `54339`, analytics `54337`), enables email and password sign-up with email confirmation off, and exposes only the `public` and `graphql_public` schemas. Migrations stay in `packages/database/migrations`; `supabase/migrations` stays empty.

All generated values go in git-ignored files: the signing key in `supabase/signing_keys.json`, the `elzero_api` password in `.env.local.db`, the test learners' credentials in `.env.local.seed`, and the app settings in `apps/web/.env.local` and `apps/api/.env.local`. Never commit them or paste them into `.env.example` files. The secret (service-role) key is used only by the seed script and never reaches the web or API environment.

1. Install OrbStack and the Supabase CLI (`brew install orbstack supabase/tap/supabase`), start OrbStack, and run `pnpm install --frozen-lockfile`.
2. Generate the local asymmetric ES256 signing key once. Supabase CLI 3.x needs the keys file to exist first, and asks before overwriting it:

   ```sh
   printf '[]' > supabase/signing_keys.json
   supabase gen signing-key --algorithm ES256
   chmod 600 supabase/signing_keys.json
   ```

   The private JWK goes to `supabase/signing_keys.json`, the `signing_keys_path` in `supabase/config.toml`; every `supabase` command fails until it exists. RS256 also works (`--algorithm RS256`). Access tokens are then signed with this key and published at `http://127.0.0.1:54331/auth/v1/.well-known/jwks.json`, which the API verifies against (issuer `http://127.0.0.1:54331/auth/v1`). The API never accepts HS256.

3. Start the stack from the repository root: `supabase start`.
4. Apply the migrations with the local owner connection: `pnpm local:migrate`. It runs `MIGRATION_DATABASE_URL=<local owner URL> pnpm --filter @elzero/database db:migrate` with the `DB_URL` printed by `supabase status`.
5. Let `elzero_api` log in: `pnpm local:api-role`. It generates a password into `.env.local.db` (or uses `ELZERO_API_DB_PASSWORD` from your environment), sends Postgres only its SCRAM verifier, and checks the login. Re-running applies the same password.
6. Seed the test learners: `pnpm local:seed`. It creates or updates the confirmed learners `learner-a@example.test` and `learner-b@example.test` through the local Auth admin API, writes their random passwords to `.env.local.seed`, marks their onboarding complete, and gives each one lesson completion and one assignment submission on a draft `local-smoke` fixture version that no roadmap shows. Re-running keeps exactly these two learners.
7. Start the apps: `pnpm dev:local`. It checks `supabase status`, writes `apps/web/.env.local` and `apps/api/.env.local`, builds the workspace packages, and starts web on `http://localhost:3000` and the API on `http://localhost:3001`. It refuses to overwrite an `.env.local` file it did not generate. Then open `http://localhost:3000/login?next=/planner` and use the **Local test sign-in** form with `LEARNER_A_EMAIL` and `LEARNER_A_PASSWORD` from the ignored `.env.local.seed` file; you land on `/planner`. A plain `/login` without `next` lands on `/dashboard` after sign-in, as OAuth does. The form and its `/auth/password` route exist only when `NEXT_PUBLIC_SUPABASE_URL` points at `127.0.0.1` or `localhost`; staging and production show only Google and GitHub, and the route returns 404 there.
8. Check row level security: `pnpm test:local-rls`. It signs in both learners and fails if either learner's seeded rows are missing (so the check is never vacuous), or if either can read the other's `profiles`, `user_preferences`, `lesson_progress` or `assignment_submissions` rows through the Data API, or if tokens are not ES256/RS256. `pnpm test:local-rls --force-leak` adds a temporary permissive policy on `public.profiles` and must fail; the policy is dropped afterwards. This check is not part of `pnpm test` or CI.

If `supabase start` times out on a health check, another app may hold a port in the block; check with `lsof -nP -iTCP:54331 -sTCP:LISTEN` (repeat for `54332`-`54334`) and stop that app or pick a free block in `supabase/config.toml`.

Studio runs on `http://127.0.0.1:54333` and the local mail catcher (Mailpit) on `http://127.0.0.1:54334`. Stop the stack with `supabase stop`; add `--no-backup` to discard the local data.

## Database setup

Applying migrations to staging and production is an owner step; CI never runs migrations. Repeat these steps for each environment's Supabase project:

1. Apply the migrations with the project's owner connection string: `MIGRATION_DATABASE_URL=<owner connection string> pnpm --filter @elzero/database db:migrate`. This creates `public.profiles` with forced row level security and the `elzero_api` role, which cannot log in yet. The `0001_user_preferences` migration then creates `public.user_preferences` with the same forced row level security; the owner must apply it to each environment before onboarding can save settings there, since `/v1/me/preferences` returns 500 until the table exists. The `0002_content_registry` migration then creates the content registry tables (`public.tracks`, `public.content_versions`, `public.stage_versions`, `public.content_items` and `public.source_links`) with forced row level security and no client access.
2. Let `elzero_api` log in with a newly generated password. Prefer `psql` with the owner connection string: run `alter role elzero_api login`, then `\password elzero_api`, which sends only a hash of the password ([deploy guide, Step 3](deploy.md#step-3-let-the-api-role-log-in)). The SQL editor can keep a typed `alter role ... password '<secret>'` in its history, so avoid it there. The password stays out of this repository.
3. Set the API service's `DATABASE_URL` to a connection string for `elzero_api` with that password, for example through the project's connection pooler. Verify that `GET /v1/me` with a real access token returns the caller's profile, and that `GET /v1/me/preferences` returns the caller's preferences (all `null` before onboarding).
4. On a hosted project, run the read-only database check, `VERIFY_DATABASE_URL=<owner connection string> pnpm --filter @elzero/database verify:staging`, after every migration. It compares forced RLS, grants and the `elzero_api` role with a fresh database built from the migrations; see [Step 7 of the deploy guide](deploy.md#check-the-database-read-only).

### Stage access migration

Migration `0005_stage_access` adds `stage_progress`, `stage_prerequisite_rules` and `stage_prerequisites` after the existing content and roadmap migrations. It leaves current registry rows intact and adds no default rules or progress. Run `pnpm --filter @elzero/database test` to exercise the migration from the preceding version and verify the real policies, grants and access decisions through two isolated learners in the PGlite harness. The suite also checks published rule immutability and preservation of historical progress.

A local PostgreSQL stand-in needs the Supabase `service_role` before applying migration 0005. The test harness provisions it with automatic table grants and verifies the migration revokes those grants despite the role's ability to bypass RLS. [Supabase grant documentation](https://supabase.com/docs/guides/api/securing-your-api#default-privileges) · [Supabase RLS documentation](https://supabase.com/docs/guides/database/postgres/row-level-security#bypassing-row-level-security)

After security and owner review, apply the migration to the separate staging database with the owner command above. On staging, verify the three tables have forced RLS and no `service_role` grants, the API connection can still use its authenticated role and the existing roadmap returns its normal response. Test qualifying evidence and reviewed rules only in isolated fixtures. This change was verified locally with PGlite, and staging and production were not exercised.

For an application rollback, revert the store code and keep the additive tables and their policies in place so all progress and authored rules are preserved. If the schema must be removed, first stop any consumers. Use a restricted backup of the three tables and verify restoration with their original content and stage version IDs. Then use a separately reviewed forward migration to drop the three tables in dependency order (edges, rules, progress), which also removes their triggers, policies and grants. Keep the shared content guard and the original migration history.

### Placement attempts migration

Migration `0014_placement_attempts` is additive. It creates the scoring config (seed version 1), `public.placement_attempts`, the private `placement_attempts_private` schema and four security-definer functions. Before applying it to staging, confirm with the owner connection that `placement_attempts_private` is absent from the Data API's exposed schemas, that `elzero_api` has `EXECUTE` only on the four functions and no table privileges, and that forced RLS is on both tables. Run `pnpm --filter @elzero/database test` for the submit, freeze, cross-user and learner-deletion checks, and `pnpm --filter @elzero/api test` for the route contract. Rolling back the API leaves the schema in place; attempts are not used by any other route.

### Study sessions migration

Migration `0015_study_sessions` is additive. It creates `public.study_sessions`, the private `study_sessions_private` schema and three security-definer functions (`start_session`, `lock_session`, `save_session`). It does not change existing tables, and it has no XP column: study time never grants XP.

Access is tighter than the spec's owner insert/update policies. `authenticated` gets `SELECT` only, limited to `user_id = auth.uid()`. Clients have no insert, update or delete policy or grant, and `anon` has no access. `elzero_api` can execute only the three functions and has no direct table privileges. All writes go through those functions, and every time comes from the server clock. The table has a partial unique index allowing one active session per learner, and a unique `(user_id, idempotency_key)`. Check constraints cap `accumulated_seconds` at 14400 and limit `segments` to 1000 entries.

The timer rules are versioned config in `studyTimerConfig` (`packages/shared/src/study-timer.ts`, version 1), not environment variables: a 4h maximum session (`maxSessionSeconds`) and a 60s hidden grace (`hiddenGraceSeconds`). Change either value only with a new config version. The 14400 check mirrors the 4h cap as a second guard. The write rate limit (`STUDY_SESSION_WRITES_PER_WINDOW`, 30 per minute) is in code.

Before applying it to staging, confirm with the owner connection that `study_sessions_private` is absent from the Data API's exposed schemas, that `elzero_api` has `EXECUTE` only on the three functions and no table privileges, that `authenticated` has `SELECT` only on `public.study_sessions`, and that forced RLS is on. Run `pnpm --filter @elzero/database test` for the RLS suite (direct insert and update rejected for owner and foreign users, private functions not callable by `authenticated`, cap and check constraints) and the study-session store tests. Run `pnpm --filter @elzero/api test` for the route contract and the isolation checks. The planner at `/planner` is the only consumer. Rolling back the planner and the study-session routes stops new writes; the schema stays in place.

### Grading checks migration

Migration `0016_grading_jobs` is additive. It creates `public.assignment_check_jobs` for browser-run HTML/CSS checks (B020), the private `grading_private` schema and four security-definer functions (`create_job`, `report_result`, `get_job`, `expire_stale`). It changes no existing table, row or policy.

Access is read-only for learners. `authenticated` gets `SELECT` only, limited to `user_id = auth.uid()`. No client role has insert, update or delete, and `anon` has no access. `elzero_api` can execute only the four functions and has no direct table privileges. The functions decide every state change, including `needs_review`. Limits come from `gradingLimits` (`packages/shared/src/grading-limits.ts`, version 1) and are passed in as arguments, so the SQL has no limit literals: 10 jobs per learner per hour, 1 active job per learner and assignment, 500 per day globally, 1 MB submission, 30 s wall time, 2 retries. A third error sets `needs_review`.

No worker exists and no learner code runs on the server (ADR-T01 deferred). A browser result is unverified feedback: it never changes submissions, stage progress or XP, and never unlocks a stage.

Before applying it to staging, confirm with the owner connection that `grading_private` is absent from the Data API's exposed schemas, that `elzero_api` has `EXECUTE` only on the four functions and no table privileges, that `authenticated` has `SELECT` only on `public.assignment_check_jobs`, and that forced RLS is on. Run `pnpm --filter @elzero/database test` for the grading-jobs suite (RLS and cross-user access, per-learner, global and size limits, 30 s late result, 3rd error to `needs_review`) and `pnpm --filter @elzero/api test` for the check routes. Owner security review of the RLS, grants and functions is required before staging. Rolling back the check routes stops new jobs; the schema stays in place.

### Manual review migration

Migration `0017_manual_review` (B021) is additive. It creates the rubric versions and criteria (v1 seeded: correctness 40, structure_semantics 25, styling_responsive 20, code_quality 15; pass threshold 70), `public.manual_review_config`, `public.manual_reviews` and `public.manual_review_audit`, plus the unexposed `manual_review_private` schema with the reviewer table and its audit. Approved rubric versions, criteria and config rows are immutable. A finalized review accepts one change only: `reviewer_id` set to null when its reviewer account is deleted. There are no delete triggers; learner, submission and original-review foreign keys cascade.

Access: RLS is enabled and forced and all grants are revoked. `authenticated` gets column-level `SELECT` on safe review columns of its own rows, plus rubric and config. The audit has no learner access. `set_reviewer` and `approve_rubric` are operator-only (`session_user = current_user`, no grant). `elzero_api` alone can execute `open_review`, `claim_review`, `save_scores`, `finalize_review`, `appeal_review` and `learner_review`; self-review, same-reviewer appeal, state and score checks run inside those functions. One appeal per attempt is enforced by unique `(submission_id, reason)` and unique `original_review_id`. No AI review or grading exists; reviews are human-only.

Before staging, confirm `manual_review_private` is absent from the Data API's exposed schemas, that `elzero_api` has execute on the six functions and no table privileges, and that forced RLS is on for every table. Run `pnpm --filter @elzero/database test` (manual-review suite) and `pnpm --filter @elzero/api test` (manual-review routes). Owner security review of the RLS, grants, reviewer table and functions is required before staging. Rolling back the routes stops new reviews; the schema stays in place.

### Private placement migration

Migration `0006_private_placement` is additive. It creates an empty bank with three tables and three trigger functions in `placement_private`. It leaves existing registry and progress rows intact. Run `pnpm --filter @elzero/database test` for the populated 0005 upgrade, pinned revisions, mutation guards and role checks. Build the workspace dependencies and run `pnpm --filter @elzero/api test` for the learner contract and log checks. Both suites use isolated synthetic data.

#### Verify staging after security and owner review

1. Before applying the owner migration command above, capture owner-only row counts and key sets for the registry and stage progress. Compare them after migration and confirm all three bank tables are empty on first application. Run the verification during a quiet period or account for ordinary learner writes. Leave fixture data in the isolated tests.
2. Under **Integrations → Data API → Settings** in the staging Supabase Dashboard, verify `placement_private` is absent from the exposed schemas and any extra search path. If the Data API is enabled, send a read-only request to `/rest/v1/question_revisions?select=question_key&limit=1` with the staging publishable key and `Accept-Profile: placement_private`. Expect a schema rejection. Keep keys and tokens in local environment variables and record only the status and error code. [Supabase custom schemas](https://supabase.com/docs/guides/api/using-custom-schemas) · [Supabase API security](https://supabase.com/docs/guides/api/securing-your-api)
3. Run the catalog checks below over the owner connection. Expect three tables with both RLS flags enabled, policies for the recorded table owner only and zero rows from the grant query. The grant query inspects schema, relation, column and function ACLs, including the implicit function default. Check that the four named roles have no membership in the owner or in provider-wide read/write roles such as `pg_read_all_data` and `pg_write_all_data`. Inspect existing default ACLs before adding objects, and explicitly revoke application and provider grants on any new private objects in the migration that creates them.
4. Using the existing staging API and authorized test learner, check `GET /v1/me`, `GET /v1/me/preferences` and `GET /v1/tracks/front-end` against their existing contracts. Confirm that the API connection still uses its authenticated role switch. Keep the staging smoke check read-only with respect to the bank.

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) as table_owner, p.roles
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
where n.nspname = 'placement_private' and c.relkind = 'r'
order by c.relname;

with objects as (
  select 'schema' as object_kind, nspname as object_name, nspowner as owner,
         coalesce(nspacl, acldefault('n', nspowner)) as acl
  from pg_namespace where nspname = 'placement_private'
  union all
  select 'table', relname, relowner, coalesce(relacl, acldefault('r', relowner))
  from pg_class where relnamespace = 'placement_private'::regnamespace and relkind = 'r'
  union all
  select 'column', c.relname || '.' || a.attname, c.relowner, a.attacl
  from pg_class c join pg_attribute a on a.attrelid = c.oid
  where c.relnamespace = 'placement_private'::regnamespace and c.relkind = 'r'
    and a.attnum > 0 and not a.attisdropped
  union all
  select 'function', proname, proowner, coalesce(proacl, acldefault('f', proowner))
  from pg_proc where pronamespace = 'placement_private'::regnamespace
)
select object_kind, object_name, grantee, privilege_type
from objects cross join lateral aclexplode(acl)
where grantee <> owner;
```

#### Verify concurrent writes in isolated PostgreSQL

Review updates the assessment row. A membership insert first updates that same row, so it must finish before review can commit or wait for the reviewing transaction. The guard rejects the update if the row is already reviewed. At higher isolation, PostgreSQL rejects a concurrent update based on an older snapshot with a serialization failure. The update creates a new tuple even when the draft state is unchanged, so a concurrent review cannot use an older snapshot and still commit. [PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)

To reproduce, use two owner sessions against a disposable PostgreSQL database with migration 0006. Create a draft with one pinned question and a second unpinned question revision using the synthetic fixtures. In session A, begin a transaction and set the draft's `review_state` to `reviewed` without committing. In session B, begin a transaction and insert another membership row for that same draft revision using a new position. B should wait for A. Commit A and confirm B receives SQLSTATE `55000` and cannot add the member. Roll back B and repeat on a fresh draft with the membership insert first. Review should wait, then commit with both pins after the insert commits. Repeat with `BEGIN ISOLATION LEVEL REPEATABLE READ` and a snapshot taken before the other commit. Expect SQLSTATE `40001` on the waiting writer and verify the final committed pins. PGlite exercises the guards in one session. The separate two-session verification and hosted checks remain pending.

#### Preserve the bank during rollback

Keep the additive schema in place for an application rollback. If schema removal is needed, stop authoring and future bank consumers first. Before running `pg_dump --schema=placement_private --format=custom` from the owner connection, provision and verify access-restricted storage with encryption at rest. Write the dump directly to that storage and keep all retained copies and temporary files on encrypted storage. Manage access to the encryption keys separately from archive access. The custom format packages the backup for `pg_restore`. Encryption at rest comes from the storage layer. Restore the archive into an empty, restricted database with the required roles using `pg_restore --exit-on-error --single-transaction` and verify ownership, grants and forced RLS. Compare both databases' owner-only snapshots for assessment and question key/revision pairs, exact membership positions and pins, review states, scope, answers and rubric contents. Keep the comparison output private.

Once verified, use a separately reviewed forward migration to drop the three tables in dependency order (membership, questions, assessments), then remove the trigger functions and schema. Retain the migration history and backup. Recovery uses the verified archive to restore the schema and data before re-enabling consumers. A full archive restores triggers after loading the stored revisions, so reviewed states and pins retain their original identities.

## Reproduce the scan

CI runs Gitleaks v8.30.1 with its built-in rules in a bare repository. For an existing ref or PR, the scan uses `base..head`, where the base is the previous pushed head or the PR base tip. This excludes the commits already reachable from the base. For a new ref, it scans all commits reachable from the head. CI displays only the scan outcome and suppresses the scanner's raw diagnostics.

The scanner excludes a pinned list of exact historical fingerprints for content inventory identifiers, which the generic API-key rule reports as false positives. The exceptions identify specific commits and findings, rather than excluding files, fields, or future commits. The workflow verifies the list's SHA-256 before use; changes to the list and digest require security review. Never add a finding without investigating it, and never put secret values into the list.

Install [Gitleaks v8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) for your platform and verify its release checksum. With Gitleaks, Git, and OpenSSL on your path, run this Bash snippet to verify the rules, range scanning, and redaction in a temporary Git repository. It generates an inert sample in memory and uses it only in the disposable repository.

```bash
(
  set -euo pipefail
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  cd "$scratch"

  git init -q --template= repo
  git -C repo config user.name 'Scan verification'
  git -C repo config user.email 'scan@example.invalid'
  git -C repo commit --allow-empty -qm base
  base=$(git -C repo rev-parse HEAD)
  printf 'Hello\n' > repo/note.txt
  git -C repo add note.txt
  git -C repo commit -qm clean
  clean=$(git -C repo rev-parse HEAD)

  sample="ghp_$(openssl rand -hex 18)"
  printf '%s\n' "$sample" > repo/sample.txt
  git -C repo add sample.txt
  git -C repo commit -qm 'add synthetic sample'
  git -C repo rm -q sample.txt
  git -C repo commit -qm 'remove synthetic sample'
  head=$(git -C repo rev-parse HEAD)
  git clone -q --bare repo history.git
  unset GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML

  scan() {
    gitleaks git --redact=100 --ignore-gitleaks-allow --exit-code=42 --verbose \
      --log-opts="--root --full-history --diff-merges=first-parent --no-ext-diff --no-textconv --no-renames --text $1 --" \
      history.git
  }

  scan "$base..$clean" > clean.log 2>&1
  result=0
  scan "$clean..$head" > finding.log 2>&1 || result=$?
  test "$result" -eq 42
  if grep -Fq -- "$sample" finding.log; then
    echo 'Redaction failed.'
    exit 1
  fi
  echo 'Clean range passed. The add-and-remove range failed with the sample redacted.'
)
```

### Content administration migration

Apply `0007_content_admin` using the existing owner migration connection. Keep `content_admin` outside the Supabase Data API's exposed schemas. The migration starts with no grants and checks no external sources. The existing API connection as `elzero_api` needs no new environment variable. Keep that credential available only to Fastify and rotate it if exposed.

Admins now manage `editor` and `publisher` grants from `/admin/roles` (see the [admin roles migration](#admin-roles-migration)). The owner SQL below still works and remains the fallback. Use the verified UUID from Supabase Auth's Users view and confirm the account before granting. Use a parameterized command or replace the inert sample UUID in the SQL editor. Apply each role separately.

```sql
select content_admin.set_grant('00000000-0000-0000-0000-000000000000', 'editor', true);
select content_admin.set_grant('00000000-0000-0000-0000-000000000000', 'publisher', true);
select content_admin.set_grant('00000000-0000-0000-0000-000000000000', 'editor', false);
```

`true` as a result means the operation changed the grant and wrote its audit event. `false` means the grant already had the requested state. The target must exist in `auth.users` for a grant. Revoke both grants before deleting a privileged account. The audit table records the operator's database login, target user UUID, role, action and time. Use the owner connection to inspect those records and keep any export in access-controlled storage.

Verify with `pnpm test` in a disposable checkout. The PGlite suite checks migration upgrades with populated registry and progress rows, including a legacy baseline. The Fastify suite signs ephemeral JWTs and exercises the actual migration under the API role. Before staging verification, use isolated accounts for editor-only, publisher-only, dual-role and ungranted cases. Use review-safe fixture material, check that revocation affects subsequent requests and that two separate database connections cannot release from the same stale baseline. Obtain owner approval for any hosted publication. Public release still requires the project's separate rights review.

For reversal, first disable the admin endpoints and confirm active use has stopped. Back up immutable snapshots, audit history and registry versions with approved access controls. Revoke API execution on the five workflow functions to freeze administration while retaining records. If schema removal is necessary, drop the registry's `content_versions_lock_track` trigger before removing the private schema in a subsequent reviewed migration. Preserve the registry's existing immutability triggers and data, including archived releases and learner references. Review dependent grants and restore only the permissions intended for that environment. A release correction uses a new reviewed version.

### Release history migration

Migration `0008_release_history` adds an archive ordering index and two read-only security-definer projections in an unexposed schema. It does not alter existing rows, publishing, grants or RLS policies. Only `elzero_api` receives schema usage and execute; `PUBLIC`, `anon`, `authenticated` and `service_role` do not. Run `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` for local synthetic fixture checks. Security and owner review of the database permission change is required before merge or staging.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify function ownership, fixed search paths, schema and function ACLs, and unchanged base-table permissions for each direct client role; exercise paginated history and a comparison using an authorized staging test learner. Confirm the existing roadmap remains current-only and registry and progress rows are unchanged by repeated reads. Do not publish content solely for this check without owner approval. To reverse, first disable the release-history API and UI, then as the owner drop the two functions, the empty `release_history` schema and the `public.content_versions_release_history` index; this does not delete or modify registry or progress rows. Coordinate migration bookkeeping before any reapplication. Staging and provider checks remain pending; isolated local checks are reported in the build record.

### Lesson progress migration

Migration `0009_lesson_progress` adds `public.lesson_progress`, a self-reported, unverified completion record per learner, lesson item and content version, and the `lesson_progress_private` schema with an idempotency-key table and two `security definer` functions with a fixed empty search path. Authenticated learners may select only their own completions under forced RLS; no client role can write them. Only `elzero_api` receives schema usage and execute; `PUBLIC`, `anon`, `authenticated` and `service_role` do not. Keep `lesson_progress_private` out of the Supabase Data API's exposed schemas. The migration changes no existing rows, grants or policies, and adds no grant on `content_items`. Run `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` for local synthetic fixture checks. Owner security review of the RLS, grants and write functions is required before staging.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify forced RLS on both tables, function ownership and search paths, and schema, table and function ACLs for each client role. Confirm that an authorized staging test learner can record a lesson only in an available stage, that a repeated request returns the same record, and that `stage_progress` is unchanged. To reverse, first disable `PUT /v1/lessons/:id/progress`, then as the owner revoke execute on the two `lesson_progress_private` functions from `elzero_api`. Keep the recorded completions and keys; removing the tables needs a separate reviewed migration. Staging and provider checks remain pending; isolated local checks are reported in the build record.

### Lesson read migration

Migration `0010_lesson_read` adds the unexposed `lesson_read` schema and one `security definer` function, `lesson_read.get_lesson(text)`, with `search_path = ''`. It returns a published Front-End lesson, its source URL, its course and the course's lesson outline, and raises on conflicting publications. The migration revokes the schema and function from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`, then grants schema usage and function execute to `elzero_api` only. It adds no table grant and changes no existing rows, grants or policies.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify function ownership and the fixed search path, and the schema and function ACLs for each client role. Confirm that `authenticated`, `anon` and `service_role` cannot execute the function or select from `content_items`, that an authorized staging test learner can open a lesson in an available or unknown stage, and that a locked stage returns 403. To reverse, first disable `GET /v1/lessons/:id`, then as the owner revoke execute on `lesson_read.get_lesson(text)` and usage on `lesson_read` from `elzero_api`. Dropping the function and schema needs a separate reviewed migration. Staging and provider checks remain pending; isolated local checks are reported in the build record.

### Assignment submissions migration

Migration `0011_assignment_submissions` adds the content tables `public.assignment_groups`, `public.assignment_group_sources` and `public.assignment_group_items`, guarded by `content_rows_guard` and a membership trigger, with forced RLS and all privileges revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`. It replaces `content_admin.project_release` with the same signature, settings and ACL so that publishing also writes groups and aborts on an ungrouped assignment. It adds `public.assignment_submissions` with forced RLS, a column `select` grant and select-own policy for `authenticated`, an owner policy, and no insert, update or delete grant for any client role. It adds the unexposed `assignment_private` schema with an idempotency-key table and `security definer` functions with an empty search path; only `elzero_api` receives schema usage and execute on `resolve_assignment`, `record_submission`, `get_submission` and `get_assignment`. Keep `assignment_private` out of the Supabase Data API's exposed schemas. The migration changes no existing rows and does not backfill groups into versions already published. Run `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` for local synthetic fixture checks. Owner security review of the RLS, grants, write functions and URL rules is required before staging.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify forced RLS on the four public tables and the key table, function ownership and search paths, and schema, table and function ACLs for each client role. Confirm that `anon`, `authenticated` and `service_role` cannot read the group tables or execute the functions, that an authorized staging test learner can read an assignment and its own submission but not another learner's, that a submission is refused unless the stage is available, and that `stage_progress` and `lesson_progress` are unchanged. Publish a new version only with owner approval; the existing published version has no groups until then. To reverse, first disable `GET /v1/assignments/:id`, `POST /v1/submissions` and `GET /v1/submissions/:id`, then as the owner revoke execute on the four `assignment_private` functions and usage on the schema from `elzero_api`. Keep submissions, keys and group rows; restoring the 0007 `project_release`, dropping the tables or removing the schema needs a separate reviewed migration. Staging and provider checks remain pending; isolated local checks are reported in the build record.

### Lesson notes migration

Migration `0012_lesson_notes` adds `public.lesson_notes` and `public.lesson_note_revisions` with forced RLS, all privileges revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`, a column `select` grant and select-own policy for `authenticated`, and an owner policy on each. It adds the unexposed `lesson_notes_private` schema with one `security definer` function, `save_note(uuid, text, text, boolean, integer)`, with an empty search path; only `elzero_api` receives schema usage and execute. Keep `lesson_notes_private` out of the Supabase Data API's exposed schemas. The migration changes no existing rows, grants or policies. Run `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` for local synthetic fixture checks. Owner security review of the RLS, grants, the save function and the notes access rule (only `locked` refused) is required before staging.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify forced RLS on both tables, function ownership and search path, and table, schema and function ACLs for each client role. Confirm that `anon`, `authenticated` and `service_role` cannot write either table or execute the function, that an authorized staging test learner can save and read a note but sees no other learner's note, that a stale save returns 409 `note_conflict`, and that at most 20 revisions are kept. To reverse, first disable `GET` and `PUT /v1/lessons/:id/notes`, then as the owner revoke execute on the function and usage on `lesson_notes_private` from `elzero_api`. Dropping the tables deletes every learner's notes and revisions, so back them up first and do it only in a separate reviewed migration. Staging and provider checks remain pending; isolated local checks are reported in the build record.

### Progress migration

Migration `0013_progress` adds `public.stage_classifications` with a composite foreign key to `stage_versions`, the `content_rows_guard` trigger, forced RLS, an owner policy, and all privileges revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`. No client role can read or write it. It backfills one row per course of every already-published version from `content_admin.imports.snapshot`, only when `sourceLabel` is exactly `main` or `extra`, before the guard trigger is created; it changes no other row. It replaces `content_admin.project_release` with the 0011 body plus one insert into `stage_classifications`, with the same signature, `search_path`, ownership and ACL. It adds the unexposed `progress_read` schema and one `security definer` function, `progress_read.version_structure()`, with `search_path = ''`, which raises on conflicting publications and returns no learner data. Only `elzero_api` receives schema usage and function execute. Keep `progress_read` out of the Supabase Data API's exposed schemas. Run `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` for local synthetic fixture checks. Owner security review of the RLS, grants, the replaced `project_release` and the backfill is required before staging.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify forced RLS on `stage_classifications`, function ownership and search path, and table, schema and function ACLs for each client role. Check the backfill: `select s.stage_key, c.classification from public.stage_classifications c join public.stage_versions s on s.id = c.stage_version_id` should list the published version's courses with the labels of the reviewed inventory, and stages absent from it are unclassified. Confirm that `anon`, `authenticated` and `service_role` cannot select the table or execute the function, that an authorized staging test learner gets a `GET /v1/progress` body with only their own counts and 0 verified, and that `lesson_progress`, `assignment_submissions` and `stage_progress` are unchanged. To reverse, first disable `GET /v1/progress`, then as the owner revoke execute on `progress_read.version_structure()` and usage on `progress_read` from `elzero_api`. Keep the classifications; restoring the 0011 `project_release`, dropping the table or removing the schema needs a separate reviewed migration. Staging and provider checks remain pending; isolated local checks are reported in the build record.

### Community friends migration

Migration `0023_community_friends` adds `public.friend_requests`, `public.friendships`, `public.member_blocks` and `public.reports` with forced RLS, owner policies and every privilege revoked from `anon`, `authenticated`, `service_role` and `elzero_api`; ten `community_private` functions executable only by `elzero_api`; four internal helpers executable by nobody; and it moves the `elzero_api` grant from `community_private.leaderboard(integer, integer)` to `community_private.leaderboard_for(uuid, integer, integer)`. It is security-sensitive and goes to the owner for review before merge.

After approval, apply the additive migration to an isolated staging database using the owner migration command, after 0022. Verify RLS enabled and forced on the four tables, that no client role has SELECT, INSERT, UPDATE or DELETE on them (`has_table_privilege`), function ownership and the empty search path, and that `has_function_privilege` is true only for `elzero_api` on the ten functions plus `join`, `withdraw` and `set_alias`, and false for every client role on `is_member`, `blocked_between`, `lock_pair`, `visible_member`, `full_track_pct` and `leaderboard(integer, integer)`. With two authorized staging test members, confirm a request, accept, remove, block (the other side then gets `member_not_found`), unblock and a report, and that no response carries a user id. `pnpm test:local-rls` must still pass on the local stack.

To reverse, first disable the ten friends, blocks and reports routes and the Friends card, and switch `GET /v1/community/leaderboard` back to `community_private.leaderboard`. Then, as the owner, drop the ten functions (`find_member`, `request_friend`, `respond_friend`, `cancel_friend_request`, `remove_friend`, `block_member`, `unblock_member`, `report_member`, `relations`, `leaderboard_for`) and the four helpers (`is_member`, `blocked_between`, `lock_pair`, `visible_member`); drop `public.reports`, `public.friendships`, `public.friend_requests` and `public.member_blocks` (back up the reports first: dropping them deletes the moderation queue); re-grant execute on `community_private.leaderboard(integer, integer)` to `elzero_api`; and remove journal entry idx 23 before any reapplication.

### Certificates migration

Migration `0024_certificates` adds `public.certificates` with forced RLS, the owner policy, the own-row select policy for `authenticated`, every other privilege revoked from `anon`, `authenticated`, `service_role` and `elzero_api`, the `public.certificates_guard` trigger (executable by no client role), and the `certificates_private` schema with `issue(uuid, text, text)` and `verify(text)`, executable only by `elzero_api`. It changes no 0022 or 0023 grant and adds no environment variable. It is security-sensitive and goes to the owner for review before merge; apply it to staging after 0023.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Verify RLS enabled and forced (`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.certificates'::regclass`), that `has_table_privilege` is true only for `authenticated` with SELECT and false for every other role and privilege, that `has_function_privilege(role, 'certificates_private.issue(uuid, text, text)', 'EXECUTE')` and the same for `certificates_private.verify(text)` are true only for `elzero_api`, that `has_schema_privilege(role, 'certificates_private', 'USAGE')` is true only for `elzero_api`, and that `public.certificates_guard()` is executable by no client role. Keep `certificates_private` out of the Supabase Data API's exposed schemas. With an authorized staging test learner, confirm `GET /v1/certificates/me` answers `locked` (no real learner can reach 100% yet) and that `GET /v1/certificates/verify/<32 characters>` answers `404 certificate_not_found` without a token. `pnpm test:local-rls` checks, on the local stack, that learners cannot write the table and that two concurrent issues on two API-role connections leave one row; it needs a published Front-End version where 100% is reachable.

There was no revoke route or UI in 36a. Since `0027_admin_actions`, an admin revokes a certificate from `/admin/certificates` with a reason, and the owner revokes one with an audited function instead of a raw `update` (see the [admin actions migration](#admin-actions-migration)). A revoked certificate is never re-issued.

To reverse, first disable the three `/v1/certificates` routes and the `/certificate` and `/certificates/verify` pages. Then, as the owner, back up `public.certificates` (dropping it deletes every certificate and its code stops verifying), run `drop schema certificates_private cascade; drop table public.certificates; drop function public.certificates_guard();` and remove journal entry idx 24 before any reapplication. Verify with `to_regclass('public.certificates')` and `to_regnamespace('certificates_private')` returning null.

### Admin roles migration

Migration `0025_admin_roles` adds the unexposed `admin_private` schema with `role_grants` (`admin` and `moderator`) and the append-only `audit_events`, both with forced RLS, an owner policy and every privilege revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`. Four `security definer` functions, `my_roles(uuid)`, `role_holders(uuid)`, `set_role(uuid, uuid, text, boolean, text)` and `audit_feed(uuid, timestamptz, integer, bigint, integer)`, are executable only by `elzero_api`. `operator_set_role(uuid, text, boolean, text)`, the helpers `roles_of`, `hold_admin`, `check_admin`, `valid_reason` and `apply_role`, and the trigger function `reject_mutation` are executable by no client role. It changes no 0007 or 0017 grant or function and adds no environment variable; it adds two indexes for the audit feed, `content_admin.content_admin_audit_feed` and `manual_review_private.reviewer_audit_feed`. It is security-sensitive and goes to the owner for review before merge; apply it to staging after 0024. Keep `admin_private` out of the Supabase Data API's exposed schemas.

After approval, apply the additive migration to an isolated staging database using the owner migration command. Then grant the first admin from the owner connection. Copy the account's UUID from Supabase Auth's Users view, confirm it is the right account, and replace the inert sample UUID:

```sql
select admin_private.operator_set_role('00000000-0000-0000-0000-000000000000', 'admin', true, 'Initial admin');
```

`true` means the role was granted and an audit event was written; `false` means the account already held it. Revoke it the same way with `false` as the third argument. `admin` can only be granted or revoked like this. An admin manages `editor`, `publisher`, `reviewer` and `moderator` for other accounts from `/admin/roles`, and the history of every change, including the older content and reviewer logs, is on `/admin/audit`.

Verify RLS enabled and forced on both tables (`select relname, relrowsecurity, relforcerowsecurity from pg_class where oid in ('admin_private.role_grants'::regclass, 'admin_private.audit_events'::regclass)`), that `has_table_privilege` is false for every client role and privilege on both tables, and that `has_schema_privilege(role, 'admin_private', 'USAGE')` is true only for `elzero_api`. Check the functions with one loop over the client roles:

```sql
select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('admin_private.my_roles(uuid)'),
  ('admin_private.role_holders(uuid)'),
  ('admin_private.set_role(uuid, uuid, text, boolean, text)'),
  ('admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)'),
  ('admin_private.operator_set_role(uuid, text, boolean, text)'),
  ('admin_private.roles_of(uuid)'),
  ('admin_private.hold_admin(uuid)'),
  ('admin_private.check_admin(uuid)'),
  ('admin_private.valid_reason(text)'),
  ('admin_private.apply_role(uuid, text, boolean)'),
  ('admin_private.reject_mutation()')
) as f(fn)
order by 1, 2;
```

Only the first four functions may show `true`, and only for `elzero_api`. Check that the append-only trigger is still enabled; the expected result is one row with `O` (enabled):

```sql
select tgenabled from pg_trigger
where tgrelid = 'admin_private.audit_events'::regclass
  and tgname = 'audit_events_append_only';
```

With the first admin and a second staging test account, grant and revoke `moderator` from `/admin/roles` and confirm both changes appear on `/admin/audit` with their reason, that the admin cannot change their own roles, and that the second account gets the forbidden message on both pages. `pnpm test:local-rls` checks on the local stack that two concurrent grants on two API-role connections give one change and one audit row.

### Review queue migration

Migration `0026_review_queue` adds three reviewer functions to `manual_review_private`, `review_queue(uuid, integer)`, `start_check_review(uuid, uuid)` and `reviewer_review(uuid, uuid)`, executable only by `elzero_api`, and two helpers, `check_reviewer(uuid)` and `assignment_of(uuid)`, executable by no client role. It replaces `admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)` with the same function plus review events and a `review_id` column, granted again only to `elzero_api`. It adds the indexes `public.assignment_check_jobs_needs_review` and `public.manual_review_audit_feed`, changes no table privilege and adds no environment variable. It is security-sensitive and goes to the owner for review before merge; apply it to staging after 0025.

A reviewer is granted from `/admin/roles` by an admin (or by the owner SQL, as in the admin roles migration). The "Grading queue" tab then appears for that account. Check the functions with one loop over the client roles:

```sql
select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('manual_review_private.review_queue(uuid, integer)'),
  ('manual_review_private.start_check_review(uuid, uuid)'),
  ('manual_review_private.reviewer_review(uuid, uuid)'),
  ('admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)'),
  ('manual_review_private.check_reviewer(uuid)'),
  ('manual_review_private.assignment_of(uuid)')
) as f(fn)
order by 1, 2;
```

Only the first four functions may show `true`, and only for `elzero_api`. With two staging reviewer accounts and a submission whose check ended in `needs_review`, start the review from `/admin/reviews` with one account, confirm the other no longer sees the check and cannot open the review, score and finalize it, and confirm the review events appear on `/admin/audit` without scores or feedback. `pnpm test:local-rls` checks on the local stack that two reviewers starting the same check job on two API-role connections give one claimed review and one `review_conflict`; it needs an approved review rubric.

To reverse it, first remove the three `/v1/review-queue` routes (deploy the previous API), then from the owner connection drop `review_queue`, `start_check_review`, `reviewer_review`, `check_reviewer` and `assignment_of`, drop `admin_private.audit_feed` and recreate it from `0025_admin_roles.sql` with its revoke and grant, drop the two indexes, and remove journal entry 26 (`0026_review_queue`). Reviews opened through the queue are ordinary 0017 rows and stay.

To reverse, first disable the four `/v1/admin` routes (`me`, `roles`, `role-changes`, `audit`) and the two pages, then as the owner revoke execute on the four functions and usage on `admin_private` from `elzero_api`. Back up `admin_private.audit_events` with approved access controls: it is the only record of changes made from the app. Then run `drop schema admin_private cascade;` and `drop index content_admin.content_admin_audit_feed, manual_review_private.reviewer_audit_feed;`, and remove journal entry idx 25 before any reapplication. `editor`, `publisher` and `reviewer` grants made from the app stay in `content_admin.grants` and `manual_review_private.reviewers`; `admin` and `moderator` grants are dropped with the schema.

### Admin actions migration

Migration `0027_admin_actions` widens `admin_private.audit_events` (four nullable columns `xp_ledger_id`, `xp_delta`, `certificate_id` and `rubric_version`; nullable `target_user_id` and `role`; the checks `audit_events_action_check`, `audit_events_role_check` and `audit_events_shape`), adds `xp_ledger_of(uuid, uuid, integer)`, `reverse_xp(uuid, uuid, uuid, text)`, `certificate_of(uuid, uuid, text)`, `revoke_certificate(uuid, uuid, text)` and `rubric_versions(uuid)`, executable only by `elzero_api`, and `operator_revoke_certificate(text, text)`, executable by no client role. It replaces `manual_review_private.approve_rubric(integer)` with `approve_rubric(integer, text)` (owner only, no grant; a one-argument call still works) and `admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)` with the same function plus three columns, granted again only to `elzero_api`. It changes no table, schema or sequence privilege and adds no environment variable. It is security-sensitive and goes to the owner for review before merge; apply it to staging after 0026.

Check the constraints and the functions:

```sql
select conname from pg_constraint
where conrelid = 'admin_private.audit_events'::regclass and contype = 'c'
order by 1;

select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('admin_private.xp_ledger_of(uuid, uuid, integer)'),
  ('admin_private.reverse_xp(uuid, uuid, uuid, text)'),
  ('admin_private.certificate_of(uuid, uuid, text)'),
  ('admin_private.revoke_certificate(uuid, uuid, text)'),
  ('admin_private.rubric_versions(uuid)'),
  ('admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)'),
  ('admin_private.operator_revoke_certificate(text, text)'),
  ('manual_review_private.approve_rubric(integer, text)')
) as f(fn)
order by 1, 2;
```

The constraints must include `audit_events_action_check`, `audit_events_role_check` and `audit_events_shape`. Only the first six functions may show `true`, and only for `elzero_api`.

The owner approves a draft rubric version (its criteria must total exactly 100) from the owner connection, with a reason that is recorded in the audit log:

```sql
select manual_review_private.approve_rubric(2, 'Reason');
```

New reviews then pin version 2; reviews already claimed keep their version. The owner revokes a certificate by its canonical code: lower case, with the dashes and spaces removed (`0123-4567-89AB-…` becomes `0123456789ab…`, 32 characters). Replace `<canonical code>` with it, keeping the quotes:

```sql
select admin_private.operator_revoke_certificate('<canonical code>', 'Reason');
```

`true` means the certificate was revoked and an audit event was written; `false` means it was already revoked. An unknown code raises `admin_not_found`. Revocation is final and the learner can never be issued another certificate.

With an admin and two staging test learners, reverse an assignment award from `/admin/rewards` and revoke a certificate from `/admin/certificates`, then confirm both appear on `/admin/audit` with their reason, that the learner's ledger row reads `admin reversal`, that the public verification page shows the certificate as revoked, and that the admin cannot reverse their own XP or revoke their own certificate. `pnpm test:local-rls` checks on the local stack that two concurrent reversals of one award and two concurrent revocations of one certificate, each on two API-role connections, give one change, one `unchanged` and one audit row.

To reverse it, first remove the five routes that call the database (`xp`, `xp-reversals`, `certificates`, `certificate-revocations`, `rubrics`; deploy the previous API), then from the owner connection revoke execute on the new functions from `elzero_api` and back up `admin_private.audit_events` with approved access controls. Drop the six new functions (`xp_ledger_of`, `reverse_xp`, `certificate_of`, `revoke_certificate`, `operator_revoke_certificate`, `rubric_versions`), drop `manual_review_private.approve_rubric(integer, text)` and recreate the one-argument function from `0017_manual_review.sql`, then run `revoke all on function manual_review_private.approve_rubric(integer) from public, anon, authenticated, service_role, elzero_api;` (in 0017 that revoke came from a schema-wide statement, and a re-created function is executable by PUBLIC by default), drop the index `admin_private.audit_events_rubric_approve`, drop `admin_private.audit_feed` and recreate it from `0026_review_queue.sql` with its revoke and grant, and remove journal entry 27 (`0027_admin_actions`). The widened `audit_events` table stays: it is append-only, and narrowing its checks would fail once 37c rows exist. Reversals and revocations already made are ordinary 0021 and 0024 rows and stay.

### Notifications migration

Migration `0028_notifications` must follow `0027_admin_actions` (PR #138); if main moves, renumber it. It adds `public.notification_preferences`, `public.notification_consent_events` and `public.notifications` with forced RLS, the trigger function `public.notification_consent_events_guard()` (executable by no client role) and the schema `notifications_private` with `insert_notice(uuid, text, text, jsonb, text, timestamptz, integer, integer, text[])`, `mark_read(uuid, uuid, timestamptz)`, `mark_all_read(uuid, timestamptz)` and `set_preferences(uuid, boolean, boolean, boolean, integer, timestamptz, jsonb)`, all `security definer` with `search_path = ''` and executable only by `elzero_api`. `authenticated` gets only SELECT on its own rows of the three tables; switches and consent events change only through `set_preferences` (an owner-changeable decision from the round-2 review: the spec had granted learners direct writes to their preference row and consent events). No other client role gets a table privilege. It adds no environment variable, secret, scheduler or outside provider. It is security-sensitive (RLS, grants and security-definer functions) and goes to the owner for review before merge; apply it to staging after 0027.

Check the functions with one loop over the client roles:

```sql
select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('notifications_private.insert_notice(uuid, text, text, jsonb, text, timestamptz, integer, integer, text[])'),
  ('notifications_private.mark_read(uuid, uuid, timestamptz)'),
  ('notifications_private.mark_all_read(uuid, timestamptz)'),
  ('notifications_private.set_preferences(uuid, boolean, boolean, boolean, integer, timestamptz, jsonb)')
) as f(fn)
order by 1, 2;
```

Only `elzero_api` may show `true`. `pnpm test:local-rls` also checks that a learner cannot write any of the three tables through PostgREST (switches and consent events included) and, with seeded rows, reads only their own rows of the three tables.

To reverse it, first remove the five notification routes (deploy the previous API), then from the owner connection run `drop schema notifications_private cascade;`, drop the three tables and `public.notification_consent_events_guard()`, and remove journal entry 28 (`0028_notifications`). This loses only the notices, the switches and the consent log; nothing else depends on them. Back up `public.notification_consent_events` first if the consent record must be kept.

### Analytics migration

Migration `0029_analytics` must follow `0028_notifications`; if main moves, renumber it. It adds the schema `analytics_private` with no relation in it: the functions `activation(uuid, timestamptz, integer, integer)`, `retention(uuid, timestamptz, integer, integer)` and `stage_funnel(uuid, timestamptz, integer, integer)`, executable only by `elzero_api`, and the helpers `staff()`, `learners()`, `activity(timestamptz, timestamptz)`, `check_args(timestamptz, integer, integer, integer, integer)`, `cell(bigint, bigint, integer)`, `rate(bigint, bigint, integer)` and `shown_total(bigint, boolean)`, executable by no client role. All are `security definer` with `search_path = ''` and `stable` or `immutable`; they read every learner's rows across RLS by design and return aggregates only. The migration creates no table, view or materialised view and changes no existing table, policy or grant. It adds no environment variable, secret or outside provider, and `analytics_private` must stay out of the Data API's exposed schemas (leave the Supabase API settings as they are). It is security-sensitive (definer functions that read across learners, and privacy definitions) and goes to the owner for review before merge; apply it to staging after 0028 with `pnpm local:migrate` locally or the usual owner connection.

Check the schema and the functions:

```sql
select r.role,
  has_schema_privilege(r.role, 'analytics_private', 'USAGE') as can_use
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('analytics_private.activation(uuid, timestamptz, integer, integer)'),
  ('analytics_private.retention(uuid, timestamptz, integer, integer)'),
  ('analytics_private.stage_funnel(uuid, timestamptz, integer, integer)'),
  ('analytics_private.activity(timestamptz, timestamptz)'),
  ('analytics_private.learners()')
) as f(fn)
order by 1, 2;

select count(*) from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'analytics_private';
```

Only `elzero_api` may show `true`, and only for the first three functions; the last query must return 0. Signed in as an admin, `GET /v1/admin/analytics` returns the figures; as anyone else it returns `403 forbidden`.

Then check the admin page: as an admin, open `/admin/analytics` in Arabic and English, in light and dark, and at 320px wide; the three tables read without horizontal scrolling and the weeks selector changes the figures. As a signed-in non-admin, the page shows "Only admins can use this page." and no figure.

To reverse it, first remove `GET /v1/admin/analytics` (deploy the previous API), then from the owner connection run `drop schema analytics_private cascade;` and remove journal entry 29 (`0029_analytics`). No learner data is lost: the schema holds only functions.

### Audit ids migration

Migration `0030_audit_uuid_ids` (#115) must follow `0029_analytics`; if main moves, renumber it. It gives the four audit tables, `content_admin.audit` (0007), `public.manual_review_audit` and `manual_review_private.reviewer_audit` (0017) and `admin_private.audit_events` (0025), a uuid `id`, in place. For each table the old `id` column (`bigint generated always as identity`) is renamed to `seq`: it keeps its values, its identity and its sequence, and every index that listed `id` now lists `seq` under the same name. A new column `id uuid not null default gen_random_uuid()` gives every existing row its own uuid. The primary key keeps its name (`<table>_pkey`) and moves to `id`; `seq` stays unique (`<table>_seq_key`). Every row is kept with every other column unchanged, and the old numbers stay in `seq`.

`seq` is a hidden ordering column. It never leaves the database: no API response, shared schema or web page shows it, and event ids and cursors use the uuid. Several audit rows written in one transaction share one time, and `seq` keeps them in the order they were written. Two functions change: `content_admin.detail(uuid, uuid)` orders an import's events by `occurred_at`, then `seq`, and `admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)` is replaced by `admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)`, which returns `id uuid` (not `seq`), finds the `seq` of the cursor's event in the table its source names, and pages and orders by `(occurred_at, source, seq)`, newest first. A cursor whose event is not in that table is refused as `admin_invalid`, like a malformed cursor in 0027, and the API answers `400`. Otherwise it is the 0027 function, granted again only to `elzero_api`. No grant, policy, RLS flag, trigger or other function changes, and it adds no environment variable. The migration runs in one transaction, so a failure changes nothing. It is security-sensitive and goes to the owner for review before merge; the team never applies it.

On the wire an audit event id becomes `<source>-<uuid>` (it was `<source>-<number>`), and the cursor of `GET /v1/admin/audit` carries a uuid. A cursor issued before the change is refused with `400`, which `/admin/audit` shows as the "expired" state; open the page again from the menu. The same happens in the rare case that a review is deleted (its audit rows go with it) while an admin holds a cursor on one of its events.

Deploy window: Render (API) and Vercel (web) deploy the merge by themselves. Between that deploy and the migration, only `/admin/audit` shows an error; every other page keeps working. Apply the migration within a few minutes after merging, at a quiet time.

Owner steps:

1. Pick a quiet time when no admin is working.
2. Back up the four tables (recommended, even though the old numbers are kept in `seq`): Supabase dashboard, **SQL Editor**, run each line on its own and click **Download CSV** for each result:
   `select * from content_admin.audit;`
   `select * from public.manual_review_audit;`
   `select * from manual_review_private.reviewer_audit;`
   `select * from admin_private.audit_events;`
3. Write down the row counts:
   `select (select count(*) from content_admin.audit) a, (select count(*) from public.manual_review_audit) b, (select count(*) from manual_review_private.reviewer_audit) c, (select count(*) from admin_private.audit_events) d;`
4. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
5. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
6. Run the checks below.
7. As an admin, open **Admin**, **Audit**: the events show, and **Show older** works when it appears.

Checks (the four counts of step 3 must be the same as before):

```sql
select table_schema, table_name, column_name, data_type, column_default, is_identity
from information_schema.columns
where column_name in ('id', 'seq')
  and (table_schema, table_name) in (('content_admin', 'audit'),
    ('public', 'manual_review_audit'), ('manual_review_private', 'reviewer_audit'),
    ('admin_private', 'audit_events'))
order by 1, 2, 3;

select r.role, has_function_privilege(r.role,
  'admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer)', 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select to_regprocedure('admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)');
```

The first query returns eight rows: for each table `id` is `uuid` with default `gen_random_uuid()` and `is_identity` `NO`, and `seq` is `bigint` with `is_identity` `YES`. Only `elzero_api` may show `true`. The last query returns null (the bigint feed is gone). The `audit_feed(..., bigint, ...)` checks in the admin roles, review queue and admin actions sections above describe the database before 0030; after it the fourth argument is `uuid`. `pnpm test:local-rls` passes on a local stack after `pnpm local:migrate`.

To reverse it, first deploy the previous API and web. Then, from the owner connection, run this as one script (it gives every row its old number back as `id`):

```sql
begin;
alter table content_admin.audit drop constraint audit_pkey;
alter table content_admin.audit drop column id;
alter table content_admin.audit drop constraint audit_seq_key;
alter table content_admin.audit rename column seq to id;
alter table content_admin.audit add constraint audit_pkey primary key (id);
alter table public.manual_review_audit drop constraint manual_review_audit_pkey;
alter table public.manual_review_audit drop column id;
alter table public.manual_review_audit drop constraint manual_review_audit_seq_key;
alter table public.manual_review_audit rename column seq to id;
alter table public.manual_review_audit add constraint manual_review_audit_pkey primary key (id);
alter table manual_review_private.reviewer_audit drop constraint reviewer_audit_pkey;
alter table manual_review_private.reviewer_audit drop column id;
alter table manual_review_private.reviewer_audit drop constraint reviewer_audit_seq_key;
alter table manual_review_private.reviewer_audit rename column seq to id;
alter table manual_review_private.reviewer_audit add constraint reviewer_audit_pkey primary key (id);
alter table admin_private.audit_events drop constraint audit_events_pkey;
alter table admin_private.audit_events drop column id;
alter table admin_private.audit_events drop constraint audit_events_seq_key;
alter table admin_private.audit_events rename column seq to id;
alter table admin_private.audit_events add constraint audit_events_pkey primary key (id);
-- here: the content_admin.detail function of 0007_content_admin.sql, as create or replace function
drop function admin_private.audit_feed(uuid, timestamptz, integer, uuid, integer);
-- here: the admin_private.audit_feed function of 0027_admin_actions.sql, unchanged
revoke all on function admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  from public, anon, authenticated, service_role, elzero_api;
grant execute on function admin_private.audit_feed(uuid, timestamptz, integer, bigint, integer)
  to elzero_api;
delete from drizzle.__drizzle_migrations where created_at = 1766275200000;
commit;
```

Paste the two functions where the comments say, copied whole from `create ... function` to its closing `$$;`. The last delete removes the 0030 record (journal entry 30; the table has no name column, so it matches the migration's time). Afterwards every table is as it was at 0029: the same columns, numeric identity ids with their old numbers and sequences, the same index and key names, and the 0007 and 0027 functions.

### Idempotency key retention migration

Migration `0031_idempotency_key_retention` (#101) must follow `0030_audit_uuid_ids`; if main moves, renumber it. It bounds the two idempotency key tables, `lesson_progress_private.idempotency_keys` (0009) and `assignment_private.idempotency_keys` (0011). A stored key is honoured for 24 hours from its `created_at`, and at most the newest 100 keys are kept per learner in each table. There is no cron job: `lesson_progress_private.record_completion(uuid, uuid, text)` and `assignment_private.record_submission(uuid, text, text, text)` are replaced with `create or replace` (same signature, owner, `security definer`, `search_path = ''` and grant: only `elzero_api` executes them), and right before storing a key each one takes a transaction advisory lock for the caller and its key table (held to commit, so one learner's concurrent requests run one after another and cannot together pass the cap), then deletes the caller's own expired keys and the caller's keys beyond the newest 99 others. The current request's key is never evicted by its own call; it goes only when it has expired, and is then stored again. Invalid, `not_found` and stage-refused requests delete nothing, and no learner's write touches another learner's keys. An expired or evicted key is a new request: marking a lesson complete returns the same body as before, and submitting a link records a new attempt with a new id (the earlier attempt is kept). When it is applied, the migration also deletes, once, every learner's expired keys and keys beyond the newest 100. Only key rows are deleted: `lesson_progress` and `assignment_submissions` rows stay as they are. No table, index, policy, RLS flag, grant or other function changes, and it adds no environment variable. The migration runs in one transaction, so a failure changes nothing. It is security-sensitive and goes to the owner for review before merge; the team never applies it.

There is no deploy window: the API and web do not change, so apply it any time after merging.

Owner steps:

1. Supabase dashboard, **SQL Editor**: write down the time `t0` and the row counts:
   `select now() t0, (select count(*) from public.lesson_progress) a, (select count(*) from public.assignment_submissions) b, (select count(*) from lesson_progress_private.idempotency_keys) c, (select count(*) from assignment_private.idempotency_keys) d;`
2. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
3. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string. The migration first locks both key tables until it commits: it waits for saves that have already stored their key (normally a fraction of a second), and saves that reach a key table meanwhile wait for it to finish; reads are not blocked. A save that started before the apply finished but had not yet reached its key table waits, then finishes with the old function and can store one key without pruning; that learner's next save prunes it.
4. Run the checks below.
5. As a test learner, mark a lesson complete twice: both times show the same result.

Checks. The app stays live while you apply, so learners can save new completions and submissions meanwhile: plain counts of `lesson_progress` and `assignment_submissions` can only grow from those writes, and `c` and `d` may be lower or higher. What must hold is that 0031 deleted no completion or submission, so count only the rows that existed at `t0`. Replace `<t0>` below with the time from step 1 exactly as shown, for example `2026-12-15 09:30:00.123456+00`; keep the quotes that are already around it. With that time the first line reads `select (select count(*) from public.lesson_progress where completed_at <= '2026-12-15 09:30:00.123456+00') a,`.

```sql
select (select count(*) from public.lesson_progress where completed_at <= '<t0>') a,
       (select count(*) from public.assignment_submissions where created_at <= '<t0>') b;

select user_id, count(*) from lesson_progress_private.idempotency_keys group by 1 having count(*) > 100;
select user_id, count(*) from assignment_private.idempotency_keys group by 1 having count(*) > 100;

select (select count(*) from lesson_progress_private.idempotency_keys
          where created_at <= timestamptz '<t0>' - interval '24 hours') lessons,
       (select count(*) from assignment_private.idempotency_keys
          where created_at <= timestamptz '<t0>' - interval '24 hours') submissions;

select r.role,
  has_function_privilege(r.role, 'lesson_progress_private.record_completion(uuid, uuid, text)', 'EXECUTE') as completion,
  has_function_privilege(r.role, 'assignment_private.record_submission(uuid, text, text, text)', 'EXECUTE') as submission
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);
```

The first query returns the same `a` and `b` as step 1 (slightly higher only means a learner was saving at the very moment step 1 ran; lower means rows were deleted, unless a learner account was deleted in between: stop and send the team the numbers). The next two return no rows; a learner shown with 101 right after the apply made a save during it (see step 3), and drops to 100 on their next save. The fourth returns `0` and `0`: the trim used the time it ran, which is after `t0`, so no key from before `t0` minus 24 hours is left. Keys that turn 24 hours old after the apply stay stored until that learner's next write removes them, so the same query with `now()` instead of `<t0>` may show more than `0` later; that is expected and such keys are never honoured. In the last, only `elzero_api` shows `true`. `pnpm test:local-rls` passes on a local stack after `pnpm local:migrate`.

To reverse it, from the owner connection, `create or replace` both functions with their old bodies and delete the migration record, as one script:

```sql
begin;
-- here: the lesson_progress_private.record_completion function of 0009_lesson_progress.sql, as create or replace function
-- here: the assignment_private.record_submission function of 0011_assignment_submissions.sql, as create or replace function
delete from drizzle.__drizzle_migrations where created_at = 1766361600000;
commit;
```

Paste the two functions where the comments say, copied whole from `create function` to its closing `$$;`, with `create` changed to `create or replace`; that keeps their owner and grant. The last delete removes the 0031 record (journal entry 31). Deleted keys do not come back; a replay of one is a new request, as after 0031. No app deploy is needed.

### Code drafts migration

Migration `0032_code_drafts` (#126, B035c) must follow `0031_idempotency_key_retention`; if main moves, renumber it. It adds `public.code_drafts`, one row per learner and assignment item key with the editor's `html` and `css` (at most 50,000 characters each), a `version` and `created_at`/`updated_at`. The row references `auth.users` with `on delete cascade` and its primary key `(user_id, assignment_key)` is its only index. The table has forced RLS (`force row level security`), all privileges revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`, a column `select` grant and select-own policy for `authenticated`, and an owner policy. It adds the unexposed `code_drafts_private` schema with one `security definer` function, `save_draft(uuid, text, text, text, integer)`, with an empty search path; only `elzero_api` receives schema usage and execute. Keep `code_drafts_private` out of the Supabase Data API's exposed schemas. `save_draft` follows the notes design: it saves only when the base version matches (otherwise a conflict that returns the stored draft and writes nothing), an identical save changes nothing, and emptying both fields keeps the row with empty text at the next version, so a version number is never reused and a device on an old version always gets a conflict. There are no revisions and no expiry: a draft lasts until the account is deleted. Drafts are inert text; the API never parses, runs or logs them. No existing table, grant, policy or function changes, and nothing is backfilled. The migration runs in one transaction, so a failure changes nothing. It is security-sensitive and goes to the owner for review before merge; the team never applies it.

Apply it before you deploy the API and web that use it. If the web goes out first, the editor keeps drafts on the device and shows "Not saved to your account yet".

Owner steps:

1. Review the PR: the migration (RLS, grants, `save_draft`) and the `GET` and `PUT /v1/assignments/:id/draft` routes. Merge only after your yes.
2. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
3. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
4. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.
5. Deploy the API, then the web. As a test learner, type in an assignment editor, open the same assignment in another browser and see "Draft restored from your account".

Checks:

```sql
select c.relrowsecurity, c.relforcerowsecurity
from pg_class c where c.oid = 'public.code_drafts'::regclass;

select r.role,
  has_table_privilege(r.role, 'public.code_drafts', 'INSERT, UPDATE, DELETE') as can_write,
  has_any_column_privilege(r.role, 'public.code_drafts', 'SELECT') as can_read,
  has_schema_privilege(r.role, 'code_drafts_private', 'USAGE') as can_use,
  has_function_privilege(r.role, 'code_drafts_private.save_draft(uuid, text, text, text, integer)', 'EXECUTE') as can_save
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select p.prosecdef, p.proconfig
from pg_proc p where p.oid = 'code_drafts_private.save_draft(uuid, text, text, text, integer)'::regprocedure;
```

The first returns `true` and `true` (RLS enabled and forced). In the second, `can_write` is `false` for every role, `can_read` is `true` only for `authenticated`, and `can_use` and `can_save` are `true` only for `elzero_api`. The last returns `true` and `{search_path=""}`. `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` run the synthetic fixture checks, and `pnpm test:local-rls` on a local stack after `pnpm local:migrate` shows that a learner cannot write `code_drafts` through PostgREST and reads only their own rows.

To reverse it, first stop account writes while this API stays up, so learners can still read their account drafts. From the owner connection:

```sql
revoke execute on function code_drafts_private.save_draft(uuid, text, text, text, integer) from elzero_api;
```

Saves then fail and the editor keeps drafts on the device ("Not saved to your account yet"), while `GET /v1/assignments/:id/draft` still returns each learner's account draft. Only after that, and only if needed, deploy the previous API and web. The previous API has no draft routes, so account drafts are not shown while it runs, but they stay stored: keep the 0032 record and the table, and they come back when the draft-capable API returns. To turn account saves back on later, first re-enable the function from the owner connection, because `db:migrate` skips 0032 once it is recorded and will not grant it again:

```sql
grant execute on function code_drafts_private.save_draft(uuid, text, text, text, integer) to elzero_api;
```

Then run the `verify:staging` command and the checks above again (`can_save` is `true` only for `elzero_api`), and redeploy this API and web if you rolled them back.

Dropping the table deletes every learner's drafts, so it needs a separate reviewed migration, together with `delete from drizzle.__drizzle_migrations where created_at = 1766448000000;` to remove the 0032 record (journal entry 32).

### Certificate share links migration

Migration `0033_certificate_public_links` (#128, B036c) must follow `0032_code_drafts`; if main moves, renumber it. It adds `public.certificate_public_links`: one row means a learner's optional public link is on, no row means it is off. Each row holds the `certificate_id` (primary key, references `public.certificates` with `on delete cascade`), the `user_id` (references `auth.users` with `on delete cascade`), a random `share_code` (24 lower-case Crockford characters, checked) and `created_at`, with unique indexes on `user_id` and `share_code`. Rows are inserted and deleted, never updated: the `before update` trigger `public.certificate_public_links_guard()` raises `certificates_immutable` for every role, the owner included. The table has forced RLS (`force row level security`), all privileges revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`, a column `select` grant on `user_id`, `share_code` and `created_at` (not `certificate_id`) and a select-own policy for `authenticated`, and an owner policy. It adds two `security definer` functions with an empty search path to the existing `certificates_private` schema: `set_share(uuid, boolean, text)` turns the actor's link on (the text is the new code; an existing link is returned unchanged; refused for a revoked certificate with no link) or off (the text is the share code the learner's page showed, required and canonical: the link is deleted only if it is still that link; with no link it is a no-op; when another link is stored, made in another tab or device, it changes nothing and raises `certificates_share_changed`), and `view_shared(text)` returns what verification by code returns (status, printed name and issue date, or only the status and revocation date when revoked). Both are revoked from every client role by name and granted to `elzero_api` only, so `issue` and `verify` keep their 0024 grants. The share code is never the verification code: verification by code keeps working whether a link is on or off. No existing table, grant, policy or function changes, and nothing is backfilled. The migration runs in one transaction, so a failure changes nothing. It is security-sensitive and goes to the owner for review before merge; the team never applies it.

Deploy window: Render (API) and Vercel (web) deploy the merge by themselves, so the new API goes out before the migration is applied. Until 0033 is applied, `GET /v1/certificates/me` fails for learners with a certificate (no real learner holds one yet) and the share routes answer `500`; verification by code and issuing (`POST /v1/certificates`, which reads only the certificate) keep working. Apply the migration within a few minutes after merging, at a quiet time. If you ever deploy by hand, apply it before you deploy the API, and deploy the web, then the API. The web on main checks `/me` strictly and rejects the `share` field the new API adds, so with the new API and the old web, learners with a certificate see the certificate error until the new web is out. The new web works with the old API: the certificate page simply shows no share card, and a share address says "This link does not work".

Owner steps:

1. Review the PR: the migration (RLS, grants, the trigger, `set_share` and `view_shared`) and the `PUT /v1/certificates/me/share` and `GET /v1/certificates/share/:code` routes. Merge only after your yes, at a quiet time: the deploys start on merge, so go straight on to steps 2 to 4.
2. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
3. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
4. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.
5. Check that both deploys (Render and Vercel) finished, then as a test learner with a fixture certificate, open `/certificate`, turn the public link on, open the link in a signed-out window and see the certificate status, then turn the link off and see "This link does not work" at the old address. Verification by code keeps working throughout.

Checks:

```sql
select c.relrowsecurity, c.relforcerowsecurity
from pg_class c where c.oid = 'public.certificate_public_links'::regclass;

select r.role,
  has_table_privilege(r.role, 'public.certificate_public_links', 'INSERT, UPDATE, DELETE') as can_write,
  has_any_column_privilege(r.role, 'public.certificate_public_links', 'SELECT') as can_read,
  has_column_privilege(r.role, 'public.certificate_public_links', 'certificate_id', 'SELECT') as can_read_id,
  has_function_privilege(r.role, 'certificates_private.set_share(uuid, boolean, text)', 'EXECUTE') as can_set,
  has_function_privilege(r.role, 'certificates_private.view_shared(text)', 'EXECUTE') as can_view,
  has_function_privilege(r.role, 'certificates_private.issue(uuid, text, text)', 'EXECUTE') as can_issue,
  has_function_privilege(r.role, 'certificates_private.verify(text)', 'EXECUTE') as can_verify
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select p.oid::regprocedure, p.prosecdef, p.proconfig
from pg_proc p
where p.oid in ('certificates_private.set_share(uuid, boolean, text)'::regprocedure,
  'certificates_private.view_shared(text)'::regprocedure);
```

The first returns `true` and `true` (RLS enabled and forced). In the second, `can_write` and `can_read_id` are `false` for every role, `can_read` is `true` only for `authenticated`, and `can_set`, `can_view`, `can_issue` and `can_verify` are `true` only for `elzero_api` (so the 0024 grants on `issue` and `verify` survived). The last returns `true` and `{search_path=""}` for both functions. `pnpm --filter @elzero/database test` and `pnpm --filter @elzero/api test` run the synthetic fixture checks, and `pnpm test:local-rls` on a local stack after `pnpm local:migrate` shows that a learner cannot write `certificate_public_links` through PostgREST and reads only their own row, that `anon` reads nothing, and that an enable racing an admin revocation ends consistent.

To reverse it, take one of the three steps below from the owner connection. Each keeps the data.

**Pause shared pages** (the normal step). It stops every public read and nothing else:

```sql
revoke execute on function certificates_private.view_shared(text) from elzero_api;
```

The shared-view route then answers `503 service_unavailable`, so shared pages show that the check is not available right now. The switch on `/certificate` keeps working: turning a link off deletes it at once, so a learner can always withdraw a link during the pause. A link turned on during the pause stays dark until the restore below, because no shared page can be read. Verification by code is untouched.

**Restore after a pause**. Grant the read again from the owner connection, because `db:migrate` skips 0033 once it is recorded and will not grant it again:

```sql
grant execute on function certificates_private.view_shared(text) to elzero_api;
```

Then run the `verify:staging` command and the checks above again.

**Full stop** (stronger, only when `set_share` itself must stop). It stops new links, withdrawals and every shared page:

```sql
revoke execute on function certificates_private.set_share(uuid, boolean, text), certificates_private.view_shared(text) from elzero_api;
```

Warning: the full stop also blocks learners from turning a link off. Both share routes answer `503 service_unavailable`, so the switch on `/certificate` fails with "Sharing is not available right now" and shared pages show that the check is not available right now; verification by code is untouched. Do not grant both functions back at once: restoring both at once would reopen links that learners tried to withdraw during the stop. Restore in two steps. First grant the switch again:

```sql
grant execute on function certificates_private.set_share(uuid, boolean, text) to elzero_api;
```

Leave a gap, so learners can turn links off while nothing is public yet. Then grant the shared pages again with the line from the restore step, and run the `verify:staging` command and the checks above again:

```sql
grant execute on function certificates_private.view_shared(text) to elzero_api;
```

To turn every link off at once (learners can turn sharing on again and get new links):

```sql
delete from public.certificate_public_links;
```

Removing the feature for good needs a separate reviewed migration (`drop function certificates_private.set_share(uuid, boolean, text), certificates_private.view_shared(text); drop table public.certificate_public_links; drop function public.certificate_public_links_guard();`), together with `delete from drizzle.__drizzle_migrations where created_at = 1766534400000;` to remove the 0033 record (journal entry 33). Never drop the `certificates_private` schema: the 36a and 37c functions live there.

### Lesson read ids migration

Migration `0034_lesson_read_ids` (#81b) must follow `0033_certificate_public_links`; if main moves, renumber it. It replaces one function, `lesson_read.get_lesson(text)`, with `create or replace`: the body is the 0010 body plus the content item id of the lesson (`lesson.id`) and of every outline entry (`outline[].id`). The signature, `stable security definer`, `search_path = ''`, the conflicting-publication check and the elzero.org source filter stay the same, and `create or replace` keeps the owner and the ACL, so only `elzero_api` executes it. No table, index, policy, grant or other function changes, and nothing is backfilled. The API uses the ids on the server only, to read the learner's own completions and to record a completion by lesson key (`PUT /v1/lessons/:id/progress` now takes the key); they are never sent to the browser. The migration runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge; the team never applies it.

Rollout order: merge first, wait until both Render (API) and Vercel (web) show the new deploy live, and only then apply 0034. Never apply 0034 while the API from before #81b is still serving: its strict parser rejects the ids that 0034 adds, so it answers `500` for every lesson read. Render and Vercel deploy the merge by themselves, so the new API runs on the 0010 function for a while: it still opens lessons (none shows as done) and `PUT /v1/lessons/:id/progress` answers `500` until 0034 is applied; no page calls it yet. Apply 0034 soon after both deploys are live, at a quiet time. The API always sends `completion` and `completed`, and the new web treats a lesson body without them as not done, so a new web with the old API still opens lessons, just without done marks. The other way round cannot be fixed in code: the web on main parses the lesson response strictly and rejects the new fields, so while the new API is live and Vercel has not finished, lesson pages may show the lesson load error; it clears once Vercel's deploy is live. If you ever deploy by hand, deploy the API and the web one right after the other, check both are live, and only then apply 0034.

Owner steps:

1. Review the PR: the migration and the `GET /v1/lessons/:id` and `PUT /v1/lessons/:id/progress` routes. Merge only after your yes.
2. Wait until both deploys show live: the new commit on Render (API) and on Vercel (web). Then as a test learner open one lesson page and see it load (no lesson shows as done yet). Do not go on while either deploy is still running.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Before you apply it, record the function's current ACL from the owner connection, and keep the `proacl` value it returns to compare with the second check below:
   `select p.proacl from pg_proc p where p.oid = 'lesson_read.get_lesson(text)'::regprocedure;`
5. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
6. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below, then as a test learner open one lesson page again and see it load.

Checks:

```sql
select r.role,
  has_function_privilege(r.role, 'lesson_read.get_lesson(text)', 'EXECUTE') as can_read
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select p.prosecdef, p.provolatile, p.proconfig, p.proacl
from pg_proc p where p.oid = 'lesson_read.get_lesson(text)'::regprocedure;

set role elzero_api;
select lesson_read.get_lesson('<a published lesson key>') -> 'lesson' ->> 'id' as lesson_id,
  jsonb_array_length(lesson_read.get_lesson('<a published lesson key>') -> 'outline') as outline;
reset role;
```

In the first, `can_read` is `true` only for `elzero_api`. The second returns `true`, `s`, `{search_path=""}` and the same `proacl` you recorded in step 3. The sample call returns the lesson's id and the length of its outline; every outline entry has an `id`. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0034 alone on a 0033 database and compare every answer with the one before.

To reverse it, re-apply the 0010 function body from the owner connection: copy the `create function lesson_read.get_lesson(lesson_key text) ... $$;` statement from `packages/database/migrations/0010_lesson_read.sql`, change `create function` to `create or replace function`, and run it. The owner and grants stay. Do this before you deploy an API from before #81b, because that API answers `500` for a lesson that carries ids. With the 0010 body, the #81b API still opens lessons (none shows as done) and its completion write answers `500`. Then roll the web and the API back together, both to commits from before #81b: the web from before #81b parses the lesson response strictly, so while it is live with the #81b API every lesson page shows the lesson load error (a #81b web with an older API still opens lessons, without done marks). Check that both deploys finished, then open one lesson. Then remove the record with `delete from drizzle.__drizzle_migrations where created_at = 1766620800000;` (journal entry 34). Recorded completions stay.

### Content removal migration

Migration `0035_content_removal` (admin-unpublish, owner request 2026-12-22) must follow `0034_lesson_read_ids`; if main moves, renumber it. It lets an admin withdraw a published content version (publisher grant) or discard a never-published draft (editor grant) from `/admin`. Nothing is deleted. It widens the two `content_admin.audit` check constraints (`audit_action_check`, `audit_check`, same names) to allow `withdraw` and `discard`, adds the unique index `content_admin_single_removal` (one removal row per import), adds `content_admin.withdraw(uuid, uuid)` and `content_admin.discard(uuid, uuid)`, and replaces five function bodies with `create or replace`: `content_admin.catalog` and `content_admin.transition` (0007), `content_admin.detail` (0030), `release_history.list_releases` and `release_history.compare_releases` (0008). Each body is the old one plus only the discard check or the withdraw filter, and `create or replace` keeps the owner, `security definer`, `search_path = ''` and the ACL. Only `elzero_api` executes the two new functions. No table, foreign key, policy or other grant changes, and the migration writes no data row. It runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge, and it must not be applied to the live database until the owner's final approval; the team never applies it.

Withdraw moves the track's current published version to `archived` with no replacement. Learners then see no content on that track until another version is published, and the version leaves the learner release history. Its rows, its snapshot and every learner row stay. Today the only live content is the published version labelled "html test", so withdrawing it empties the site until another version is published. To show content again, import a file (the old one under a new label, or new content), then review and publish it. Discard hides a draft from the catalog; its snapshot and audit rows stay, and its label stays taken.

Rollout order: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0035. Until 0035 is applied, the new routes answer `500` and the rest of `/admin` works as before.

Owner steps:

1. Review the PR: the migration, the `POST /v1/admin/content-versions/:id/withdraw` and `/:id/discard` routes and the two forms on `/admin`. Merge only after your yes.
2. Wait until both deploys show live on Render and Vercel.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
5. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.

Checks:

```sql
select r.role,
  has_function_privilege(r.role, 'content_admin.withdraw(uuid, uuid)', 'EXECUTE') as can_withdraw,
  has_function_privilege(r.role, 'content_admin.discard(uuid, uuid)', 'EXECUTE') as can_discard
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select pg_get_constraintdef(c.oid) from pg_constraint c
where c.conrelid = 'content_admin.audit'::regclass
  and c.conname in ('audit_action_check', 'audit_check');

select indexdef from pg_indexes
where schemaname = 'content_admin' and indexname = 'content_admin_single_removal';

select count(*) from content_admin.audit where action in ('withdraw', 'discard');
```

In the first, both columns are `true` only for `elzero_api`. The constraints list `withdraw` and `discard`, the index exists, and the count is `0` until someone uses the new forms. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0035 alone on a 0034 database and compare the catalog, the constraints and every row.

To reverse it, first count the removal rows, before you deploy anything, from the owner connection: `select count(*) from content_admin.audit where action in ('withdraw', 'discard');`. The answer decides the path.

If the count is `0`, deploy the previous API and web first, so no caller uses the new routes. Then, from the owner connection, in one transaction:

```sql
begin;
drop function content_admin.withdraw(uuid, uuid);
drop function content_admin.discard(uuid, uuid);
-- Recreate content_admin.catalog and content_admin.transition from
-- packages/database/migrations/0007_content_admin.sql, content_admin.detail
-- from 0030_audit_uuid_ids.sql, and release_history.list_releases and
-- release_history.compare_releases from 0008_release_history.sql: copy each
-- statement and change `create function` to `create or replace function`
-- (detail in 0030 already reads `create or replace`).
drop index content_admin.content_admin_single_removal;
delete from drizzle.__drizzle_migrations where created_at = 1766707200000;
commit;
```

In the same transaction, before `commit;`, restore the 0007 checks: `alter table content_admin.audit drop constraint audit_action_check, drop constraint audit_check, add constraint audit_action_check check (action in ('import', 'review', 'publish', 'grant', 'revoke')), add constraint audit_check check (...)` with the `audit_check` definition from `0007_content_admin.sql`. Run the count once more before you commit; if it is no longer `0`, roll back and take the path below.

If the count is more than `0`, do not roll the API and web back to a build from before admin-unpublish. Keep this release's code: its schemas know both actions. The audit rows are append-only and must not be deleted, and the old database functions accept them, but the old API and web reject them. To switch the feature off, run from the owner connection `revoke execute on function content_admin.withdraw(uuid, uuid), content_admin.discard(uuid, uuid) from elzero_api;`. The withdraw and discard routes then answer 500, and the rest of `/admin` keeps working. Leave the functions, the index and the wider checks in place. If an older build must be deployed anyway, know what breaks: `/admin/audit` answers 500 on every page that holds a removal row (the first page, newest first, right after a withdraw), the detail page of the withdrawn version and of every discarded draft fails, and discarded drafts show up again in the catalog and become publishable again. In that case, after that deploy, run the transaction above without restoring the 0007 checks; the withdrawn version stays `archived` and shows up again in the release history.

Reversing a withdrawal itself is not a migration step: import the content again under a new label and review and publish it (the checked-in inventory is `content/front-end-development.inventory.json`, and the old snapshot stays in `content_admin.imports`).

### Assignment submission review migration

Migration `0036_assignment_review` (assignments-live, #41) follows `0035_content_removal`; if main moves, renumber it. It puts assignment submissions in front of a human reviewer under an honest reason, with at most one waiting unclaimed review per learner and assignment. It does three things and nothing else: it widens the check constraint `manual_reviews_reason_check` on `public.manual_reviews` so `reason` also accepts `assignment_submission`; it replaces `manual_review_private.open_review(uuid, text)` with `create or replace`, the 0017 body with `assignment_submission` added to the accepted reasons and one added step for that reason: while the learner has an unclaimed `assignment_submission` review (`review_needed`, no reviewer) for the same assignment key, a new submission is stored but opens no second review, and `open_review` returns the waiting one (a lock per learner and assignment serializes parallel submissions); once a reviewer claims it, the next submission opens a new review; and it replaces `manual_review_private.review_queue(uuid, integer)` with `create or replace`, the 0026 body with one predicate changed so a stuck check of a submission that already has an `assignment_submission` review is not listed again. `create or replace` keeps the owner, the ACL, `security definer` and `search_path = ''` of both functions, so only `elzero_api` executes them. No table, column, index, policy or grant changes, existing reviews are untouched, and nothing is backfilled: only submissions made after the new API is live open a review. The migration runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge; the team never applies it.

Rollout order: apply 0036 before the new API serves submissions, because the new API calls `open_review` with `assignment_submission` in the same transaction as each submission and, without 0036, `open_review` refuses that reason and `POST /v1/submissions` answers `500` (nothing is stored). Today every real stage is `unknown`, so the old API refuses every real submission anyway; the old API keeps working with 0036 applied. So merge, apply 0036 right away at a quiet time, then check the deploys.

Owner steps:

1. Review the PR: the migration and the change to `POST /v1/submissions`. Merge only after your yes.
2. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
3. Apply it with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
4. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.
5. After the deploys are live, as a test learner submit a GitHub link on one assignment, then as a reviewer open `/admin/reviews` and see an "Assignment submission" row with its key. Reviews need an approved rubric version and a reviewer role (admin actions).

Checks:

```sql
select pg_get_constraintdef(c.oid)
from pg_constraint c
where c.conrelid = 'public.manual_reviews'::regclass and c.conname = 'manual_reviews_reason_check';

select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('manual_review_private.open_review(uuid, text)'),
  ('manual_review_private.review_queue(uuid, integer)')
) as f(fn)
order by 1, 2;
```

The first returns the four reasons `project_submission`, `check_failed`, `appeal` and `assignment_submission`. In the second, `can_execute` is `true` only for `elzero_api`. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0036 alone on a database at the entry before it and compare the catalog, every constraint and every row with the ones before.

To reverse it, first deploy the API from before this change, so no new `assignment_submission` review is opened. Then run this script from the owner connection, with the two old function bodies pasted where its comments say: copy each `create function ... $$;` statement from the named file and change `create function` to `create or replace function`. The owner and grants stay.

```sql
begin;
do $$
begin
  if exists (select 1 from public.manual_reviews where reason = 'assignment_submission') then
    raise exception 'assignment_submission reviews exist; the old reason check cannot come back';
  end if;
end
$$;
alter table public.manual_reviews drop constraint manual_reviews_reason_check, add constraint manual_reviews_reason_check check (reason in ('project_submission', 'check_failed', 'appeal'));
-- here: the manual_review_private.open_review function of 0017_manual_review.sql, as create or replace function
-- here: the manual_review_private.review_queue function of 0026_review_queue.sql, as create or replace function
delete from drizzle.__drizzle_migrations where created_at = 1766793600000;
commit;
```

When any `assignment_submission` review exists, the script stops at its first step and changes nothing (run `rollback;` to end the transaction): the old constraint cannot come back while such rows exist, and the script never deletes or changes a review or its audit. In that case leave 0036 in place (the old API works with it) and ask the team; those reviews are learners' work and are kept.

### Friend challenges migration

Migration `0037_friend_challenges` (#123) must follow `0034_lesson_read_ids` and the 0035 and 0036 migrations of the jobs that land before it; if main moves, renumber it. It adds `public.friend_challenges` with forced RLS, the owner policy, a partial unique index for open challenges, two lookup indexes and every privilege revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`; four `community_private` functions executable only by `elzero_api` (`create_challenge(uuid, text, text, text, integer, integer, date, timestamptz, timestamptz)`, `respond_challenge(uuid, uuid, boolean)`, `cancel_challenge(uuid, uuid)`, `challenges(uuid)`); two helpers executable by nobody (`are_friends(uuid, uuid)`, `challenge_progress(uuid, timestamptz, timestamptz, integer)`); and it replaces `community_private.remove_friend(uuid, text)` and `community_private.block_member(uuid, text)` with `create or replace`, keeping their owner and ACL. Grants and revokes are by signature, so the 13 existing `community_private` ACLs stay. It writes no XP. It is security-sensitive and goes to the owner for review before merge; the team never applies it, and it must not be applied to the live database before the owner's final approval.

After approval, apply it to an isolated staging database with the owner migration command first, then deploy the API with the challenge routes. The older API never calls the new functions, so it is unaffected by the migration; an API with the challenge routes on a database without 0037 answers `500` on those routes until the migration is applied. Verify RLS enabled and forced (`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.friend_challenges'::regclass`), that `has_table_privilege` is false for every client role and privilege on the table, and the functions with one loop:

```sql
select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('community_private.create_challenge(uuid, text, text, text, integer, integer, date, timestamptz, timestamptz)'),
  ('community_private.respond_challenge(uuid, uuid, boolean)'),
  ('community_private.cancel_challenge(uuid, uuid)'),
  ('community_private.challenges(uuid)'),
  ('community_private.are_friends(uuid, uuid)'),
  ('community_private.challenge_progress(uuid, timestamptz, timestamptz, integer)'),
  ('community_private.remove_friend(uuid, text)'),
  ('community_private.block_member(uuid, text)')) as f(fn)
order by 1, 2;
```

`can_execute` is `true` only for `elzero_api`, and only on `create_challenge`, `respond_challenge`, `cancel_challenge`, `challenges`, `remove_friend` and `block_member`. With two authorized staging test members who are friends, confirm an invite, accept (both see progress), decline, leave, and that a block removes the challenge for both, and that no response carries a user id. `pnpm test:local-rls` must still pass on the local stack.

To reverse it:

1. Deploy an API without the challenge routes and a web build without the Challenges section.
2. As the owner, `create or replace` `community_private.remove_friend` and `community_private.block_member` with their 0023 bodies (copy them from `packages/database/migrations/0023_community_friends.sql` and change `create function` to `create or replace function`). The owner and grants stay.
3. Drop the four granted functions and the two helpers: `drop function community_private.create_challenge(uuid, text, text, text, integer, integer, date, timestamptz, timestamptz), community_private.respond_challenge(uuid, uuid, boolean), community_private.cancel_challenge(uuid, uuid), community_private.challenges(uuid), community_private.challenge_progress(uuid, timestamptz, timestamptz, integer), community_private.are_friends(uuid, uuid);`
4. `drop table public.friend_challenges;` This deletes challenge history only; no XP, friendship or report is touched.
5. Remove the record (journal entry 37): `delete from drizzle.__drizzle_migrations where created_at = 1766880000000;`

### Planner schedule migration

Migration `0038_planner_schedule` (#84c) adds `public.study_week_plans` (a learner's week template, written by the learner under forced RLS), `public.lesson_review_schedule` and `public.learner_milestones` (read-only to their learner, written only through `planner_private.save_review` and `planner_private.record_milestones`, executable only by `elzero_api`), the guard `public.learner_milestones_guard()` and the trigger `lesson_notes_review_cleared` on `public.lesson_notes`, which clears a lesson's review schedule when its flag goes off. No existing table, column, grant, policy or function changes, and nothing is backfilled. It runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge, and it must not be applied to the live database until the owner's final approval; the team never applies it.

Rollout order: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0038 together with every other pending migration. Migration order: apply every pending migration from 0035 onward together, in one `db:migrate` run, which applies them in number order. Never apply 0038 ahead of a lower-numbered migration that is not yet applied (0035, 0036 or 0037, or any other number below 0038): Drizzle's migrator runs only the migrations whose `when` is later than the newest one already recorded, so a lower number applied after 0038 is skipped for good while the run still prints `Migrations applied.` If one of them is not merged yet, wait for it, and apply them all in the same run once it is. Until then the new routes (`/v1/habits/week`, `/v1/habits/week-plan`, `/v1/habits/review-schedule` and `/v1/rewards/milestones`) answer `503`, `GET /v1/progress` is unchanged (recording a milestone is skipped), and the planner's week and review cards show their error states. Older code runs fine on a 0038 database.

Owner steps:

1. Review the PR: the migration, the five routes and the docs. Merge only after your yes.
2. Wait until both deploys show live on Render and Vercel.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Apply it, together with every other pending migration from 0035 onward, in this one run, with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
5. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.

Checks:

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c
where c.oid in ('public.study_week_plans'::regclass,
  'public.lesson_review_schedule'::regclass, 'public.learner_milestones'::regclass);

select r.role,
  has_table_privilege(r.role, 'public.study_week_plans', 'INSERT') as plan_write,
  has_table_privilege(r.role, 'public.lesson_review_schedule', 'INSERT') as review_write,
  has_table_privilege(r.role, 'public.learner_milestones', 'SELECT') as milestones_read,
  has_function_privilege(r.role, 'planner_private.save_review(uuid, text, integer, integer, date, date)', 'EXECUTE') as can_review,
  has_function_privilege(r.role, 'planner_private.record_milestones(uuid, integer[], text)', 'EXECUTE') as can_record
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);

select p.oid::regprocedure, p.prosecdef, p.proconfig from pg_proc p
join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'planner_private';
```

RLS is on and forced (`true`, `true`) for the three tables. `plan_write` and `milestones_read` are `true` only for `authenticated`, `review_write` is `false` for every role, and `can_review` and `can_record` are `true` only for `elzero_api`. The three functions show `prosecdef` `true` and `proconfig` `{search_path=""}`. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0038 alone on the earlier database and compare the catalog and every row.

To pause the writes and keep the reads, from the owner connection:

```sql
revoke execute on function planner_private.save_review(uuid, text, integer, integer, date, date), planner_private.record_milestones(uuid, integer[], text) from elzero_api;
revoke insert, update, delete on public.study_week_plans from authenticated;
```

The week plan and review writes then answer `503`, and recording milestones is skipped. To restore them, run the matching grants by hand, because `db:migrate` skips 0038 once it is recorded:

```sql
grant execute on function planner_private.save_review(uuid, text, integer, integer, date, date), planner_private.record_milestones(uuid, integer[], text) to elzero_api;
grant insert, update, delete on public.study_week_plans to authenticated;
```

Full removal needs a separate reviewed migration, after the previous API and web are deployed, in one transaction:

```sql
begin;
drop trigger lesson_notes_review_cleared on public.lesson_notes;
drop schema planner_private cascade;
drop table public.lesson_review_schedule, public.study_week_plans, public.learner_milestones;
drop function public.learner_milestones_guard();
delete from drizzle.__drizzle_migrations where created_at = 1766966400000;
commit;
```

It deletes the learners' week plans, review dates and recorded milestones. Notes, review-later flags, streak and XP are untouched.

### Project showcase migration

Migration `0039_project_showcase` (#124, B034c; owner Q3 and Q4 approved 2026-12-08) follows `0038_planner_schedule` (journal index 39, `when` 1767052800000), after 0035 to 0038. If main moves, renumber it. It adds the optional project showcase and the moderation queue. A learner may share, per project item, one submission that a human reviewer passed (a finalized pass of its `project_submission` review, or of an appeal of one); only active community members with no block either way see it, and the learner can unpublish it at any time, also while suspended or after leaving the community; `community_private.showcase_mine` (`GET /v1/community/showcase/mine`) lists the learner's own projects and entries in those states too, so they can find the entry to unpublish, and never anyone else's. Moderators work a queue of open reports with four manual actions (dismiss, hide, remove, suspend); nothing happens automatically and the reporter is never returned. A hide puts a hold on the learner and that project: if the learner then unpublishes the hidden entry, the hold stays, and sharing that project again answers `409 showcase_on_hold` until a moderator restores it. A remove acts on the learner and project the report was about, so it still bars that project after the learner unpublished the entry (or shared it again under a new entry).

What it adds, all in the unexposed `community_private` schema, each table with forced RLS, an owner policy and every privilege revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`:

- `community_private.showcase_entries`: one row per learner and project item (`unique (user_id, content_item_id)`), the shared `submission_id` (unique, `on delete cascade`), `state` (`visible` or `hidden`, with `hidden_at` set exactly when hidden) and `published_at`.
- `community_private.showcase_removals`: a learner and project item a moderator removed; that learner cannot share that project again.
- `community_private.showcase_holds`: one hold per learner and project item (primary key `(user_id, content_item_id)`), written by a hide and kept when the learner unpublishes the hidden entry, with the hidden entry's id (`entry_id`, unique, no foreign key, so it outlives the entry) and `held_at`. While it exists that learner cannot share that project again (`showcase_on_hold`). Restore deletes it; so does a remove, which bars the project for good.
- `community_private.showcase_report_items`: the project item each showcase report was about (`report_id`, `on delete cascade` from `public.reports`), so a remove still finds the learner and project once the entry is gone.
- `community_private.suspensions`: one row per suspended member; lifting deletes it.
- `community_private.moderation_actions`: the append-only log (one row per action, with the moderator, the action, the report or entry, the target and the reason). A statement trigger runs `admin_private.reject_mutation()` on update, delete and truncate, for every role, the owner included. Its user ids have no foreign key, so the log outlives accounts.

The one change to an existing table is `public.reports`: `target_kind` takes `showcase_entry` besides `member` (check `reports_target_kind_check`), the check `reports_check1` is replaced by `reports_target_ref_check` (`(target_kind = 'member') = (target_ref is null)`), and the unique index `reports_open_showcase` keeps one open showcase report per reporter and entry. Existing member reports are unchanged. Two helpers are replaced with `create or replace`, keeping their signature, owner and grants: `community_private.is_member` and `community_private.leaderboard_for` also leave out suspended members, so a suspension applies everywhere the community checks membership (leaderboard, friends, search, challenges, showcase). With no suspension they return what 0023 returned. It adds 14 `security definer` functions with an empty search path. Only `elzero_api` executes the 11 API functions (`showcase_list`, `showcase_mine`, `showcase_publish`, `showcase_unpublish`, `report_showcase_entry`, `suspended`, `moderation_queue`, `moderate`, `moderation_holds`, `restore_entry`, `lift_suspension`), revoked from every client role by name so the 0023 and 0037 grants stay; the helpers `check_moderator`, `hold_moderator` and `passed_project` are executable by no client role. The migration writes no data row and runs in one transaction, so a failure changes nothing. It is security-sensitive and goes to the owner for review; **it is not applied until the owner's final approval**, and the team never applies it.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0039 together with every other pending migration. Migration order: apply every pending migration from 0035 onward together, in one `db:migrate` run, which applies them in number order. Never apply 0039 ahead of a lower-numbered migration that is not yet applied (0035, 0036, 0037 or 0038, or any other number below 0039): Drizzle's migrator runs only the migrations whose `when` is later than the newest one already recorded, so a lower number applied after 0039 is skipped for good while the run still prints `Migrations applied.` If one of them is not merged yet, wait for it, and apply them all in the same run once it is. Until then the showcase and moderation routes answer `503 service_unavailable` and `GET /v1/community` works as before, without `suspended`. Old code works on a 0039 database: the replaced helpers keep their signatures, and with no suspension they return what 0023 returned.

Who moderates: the `moderator` role in `admin_private.role_grants`; being an admin alone is not enough. An admin grants it on `/admin/roles`, or the owner runs `admin_private.operator_set_role` from the owner connection, as documented for the admin roles migration above.

Owner steps:

1. Review the PR: the migration (RLS, grants, the report checks, the two replaced helpers, the 14 functions) and the showcase and moderation routes. Merge only after your yes.
2. Wait until both deploys show live on Render and Vercel.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Apply it, together with every other pending migration from 0035 onward, in this one run, with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
5. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.
6. Grant `moderator` to the people who will moderate (see above).

Checks:

```sql
select c.oid::regclass, c.relrowsecurity, c.relforcerowsecurity
from pg_class c
where c.oid in ('community_private.showcase_entries'::regclass, 'community_private.showcase_removals'::regclass,
  'community_private.showcase_holds'::regclass, 'community_private.showcase_report_items'::regclass,
  'community_private.suspensions'::regclass, 'community_private.moderation_actions'::regclass);

select r.role, t.name,
  has_table_privilege(r.role, t.name, 'SELECT, INSERT, UPDATE, DELETE') as can_touch
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values ('community_private.showcase_entries'), ('community_private.showcase_removals'),
  ('community_private.showcase_holds'), ('community_private.showcase_report_items'),
  ('community_private.suspensions'), ('community_private.moderation_actions')) as t(name);

select p.oid::regprocedure, p.prosecdef, p.proconfig,
  has_function_privilege('elzero_api', p.oid, 'EXECUTE') as api,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as learner
from pg_proc p
where p.pronamespace = 'community_private'::regnamespace
  and p.proname in ('showcase_list', 'showcase_mine', 'showcase_publish', 'showcase_unpublish',
    'report_showcase_entry', 'suspended', 'moderation_queue', 'moderate', 'moderation_holds',
    'restore_entry', 'lift_suspension', 'check_moderator', 'hold_moderator', 'passed_project');

select conname, pg_get_constraintdef(oid) from pg_constraint
where conrelid = 'public.reports'::regclass
  and conname in ('reports_target_kind_check', 'reports_target_ref_check');

delete from community_private.moderation_actions where false;
```

The first returns `true` and `true` for the six tables. In the second, `can_touch` is `false` everywhere, `elzero_api` included. In the third, every row has `prosecdef` `true` and `proconfig` `{search_path=""}`, `learner` is `false` everywhere, and `api` is `true` for the 11 API functions and `false` for the three helpers. The fourth shows both report checks with `showcase_entry`. The last fails with `admin_audit_append_only`: the log refuses update and delete even when no row matches. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0039 alone on the earlier database under hostile default privileges and compare the catalog and every row.

To reverse it, first pause the feature and keep the data, from the owner connection:

```sql
revoke execute on function community_private.showcase_list(uuid, integer, integer), community_private.showcase_mine(uuid), community_private.showcase_publish(uuid, uuid), community_private.showcase_unpublish(uuid, uuid), community_private.report_showcase_entry(uuid, uuid, text, text), community_private.suspended(uuid), community_private.moderation_queue(uuid, integer, integer), community_private.moderate(uuid, uuid, text, text), community_private.moderation_holds(uuid), community_private.restore_entry(uuid, uuid, text), community_private.lift_suspension(uuid, text, text) from elzero_api;
```

The showcase and moderation routes then answer `503`, the rest of the community keeps working, and existing suspensions keep applying through `is_member`. To turn it back on, run the same statement with `grant execute on function ... to elzero_api;` (`db:migrate` skips 0039 once it is recorded). To lift every suspension at once:

```sql
delete from community_private.suspensions;
```

Removing the feature for good needs a separate reviewed migration, in one transaction: restore the 0023 bodies of `community_private.is_member` and `community_private.leaderboard_for` (copy each statement from `packages/database/migrations/0023_community_friends.sql` and change `create function` to `create or replace function`); drop the 14 new functions and the six tables; run `delete from public.reports where target_kind = 'showcase_entry';` (this deletes the showcase reports) before restoring the two report checks; `drop index public.reports_open_showcase;`; drop `reports_target_ref_check`, restore `reports_target_kind_check` as `check (target_kind in ('member'))` and add back `reports_check1` as `check (target_kind <> 'member' or target_ref is null)`; and remove the record with `delete from drizzle.__drizzle_migrations where created_at = 1767052800000;` (journal entry 39). Member reports stay.

### Placement practical migration

Migration `0040_placement_practical` (#117, part 117a; owner delegation 2026-12-22, lead pick Q2 = B) follows `0039_project_showcase` (journal index 40, `when` 1767139200000), after 0035 to 0039. If main moves, renumber it. It adds the practical part of placement, reviewed by people: after the theory submit the learner sends one plain-text answer per practical question of the attempt's pinned revision; a reviewer (anyone in `manual_review_private.reviewers`, never the learner of the attempt) claims it, ticks every rubric criterion as met or not met and finalizes it. The score is `round(100 × met / total, 2)`, and finalize calls the existing `placement_attempts_private.record_result(attempt, score, 'manual_review', true)` in the same transaction, so the pinned weights, thresholds, cooldown and unlock apply as before. Answers are stored as text and never run.

What it adds, each table with forced RLS, an owner policy and every privilege revoked from `public`, `anon`, `authenticated`, `service_role` and `elzero_api`:

- `public.placement_practical_answers`: one row per attempt and practical question (`answer` 1 to 20 000 characters, `submitted_at`), insert-only (the guard `public.placement_practical_answers_guard()` rejects update, delete and truncate except the account or attempt cascade). No learner select.
- `public.placement_practical_reviews`: one row per attempt (`review_needed`, `claimed`, `finalized`, `due_at` 72 hours after the submit, the reviewer, the criteria, the feedback and the practical score). The guard `public.placement_practical_reviews_guard()` keeps a finalized row unchanged (only the reviewer reference may become null when that account is deleted) and puts a claim back in the queue when the claimer's account is deleted. A learner selects five columns of their own row: `attempt_id`, `state`, `due_at`, `created_at`, `finalized_at`.
- `placement_attempts_private.practical_audit`: one row per action (`submitted`, `claimed`, `released`, `finalized`) with the actor.
- Seven `security definer` functions with an empty search path, revoked by name from every role and granted to `elzero_api` only: `practical_questions`, `submit_practical`, `practical_queue`, `claim_practical`, `release_practical`, `practical_detail` and `finalize_practical` (all in `placement_attempts_private`). The two guard functions are executable by nobody.

No existing table, column, function, grant or policy changes (`manual_reviews`, `record_result` and `record_activity` are untouched), and nothing is backfilled. The migration runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge; **it is not applied until the owner's final approval**, and the team never applies it.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0040 together with every other pending migration. Migration order: apply all pending migrations from 0035 onward together, in one `db:migrate` run, which applies them in number order. Never apply 0040 ahead of a lower-numbered migration that is not yet applied (0035 to 0039, or any other number below 0040): Drizzle's migrator runs only the migrations whose `when` is later than the newest one already recorded, so a lower number applied after 0040 is skipped for good while the run still prints `Migrations applied.` If one of them is not merged yet, wait for it, and apply them all in the same run once it is. Until 0040 is applied, the new routes (`/v1/placement/attempts/:id/practical` and `/v1/placement-reviews/*`) answer `500 internal_error` and the theory placement routes work as before; without `DATABASE_URL` they answer `503`. Old code works on a 0040 database. Until a reviewed revision with a practical question exists (content work, #41), the submit answers `409 practical_unavailable` and placement shows "The practical part is not available yet".

Owner steps:

1. Review the PR: the migration (RLS, grants, the two guards, the seven functions) and the routes. Merge only after your yes.
2. Wait until both deploys show live on Render and Vercel.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Apply it, together with every other pending migration from 0035 onward, in this one run, with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
5. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.
6. Grant the reviewer permission to whoever reviews placement practicals (the existing admin roles page).

Checks:

```sql
select c.oid::regclass, c.relrowsecurity, c.relforcerowsecurity
from pg_class c
where c.oid in ('public.placement_practical_answers'::regclass, 'public.placement_practical_reviews'::regclass,
  'placement_attempts_private.practical_audit'::regclass);

select r.role, t.name,
  has_table_privilege(r.role, t.name, 'SELECT, INSERT, UPDATE, DELETE') as can_touch
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values ('public.placement_practical_answers'), ('public.placement_practical_reviews'),
  ('placement_attempts_private.practical_audit')) as t(name);

select p.oid::regprocedure, p.prosecdef, p.proconfig,
  has_function_privilege('elzero_api', p.oid, 'EXECUTE') as api,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as learner
from pg_proc p
where p.pronamespace = 'placement_attempts_private'::regnamespace
  and p.proname in ('practical_questions', 'submit_practical', 'practical_queue', 'claim_practical',
    'release_practical', 'practical_detail', 'finalize_practical');
```

The first returns `true` and `true` for the three tables. In the second, `can_touch` is `false` everywhere (the learner's read of five review columns is a column grant, which this check does not count). In the third, every row has `prosecdef` `true`, `proconfig` `{search_path=""}`, `api` `true` and `learner` `false`. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0040 alone on the earlier database under hostile default privileges and compare the catalog and every row.

To reverse it, first pause the feature and keep the data, from the owner connection:

```sql
revoke execute on function placement_attempts_private.practical_questions(uuid, uuid), placement_attempts_private.submit_practical(uuid, uuid, jsonb), placement_attempts_private.practical_queue(uuid), placement_attempts_private.claim_practical(uuid, uuid), placement_attempts_private.release_practical(uuid, uuid), placement_attempts_private.practical_detail(uuid, uuid), placement_attempts_private.finalize_practical(uuid, uuid, jsonb, text) from elzero_api;
```

The practical routes then answer `500`, and theory placement keeps working. To turn it back on, run the same statement with `grant execute on function ... to elzero_api;` (`db:migrate` skips 0040 once it is recorded). Removing the feature for good needs a separate reviewed migration, in one transaction, that runs `drop table public.placement_practical_reviews, public.placement_practical_answers, placement_attempts_private.practical_audit;`, drops the seven functions and the two guard functions (the exact statements are in the migration's header), and removes the record with `delete from drizzle.__drizzle_migrations where created_at = 1767139200000;` (journal entry 40). It deletes the answers and reviews; placement results, unlocks and XP already recorded stay.

### Code drafts script migration

Migration `0041_code_drafts_script` (#125, part 125a; spec `.abdy/jobs/125/spec.md`) follows `0040_placement_practical` (journal index 41, `when` 1767225600000), after 0035 to 0040. If main moves, renumber it. It lets a JavaScript exercise keep the learner's script in the same private draft as the HTML and CSS of #126 (`0032_code_drafts`), so it follows the learner across devices. The script is inert text, never run or parsed by the database or the API: it runs only in the learner's own browser, in a Web Worker inside the sandboxed check frame, and its result is unverified feedback that never unlocks a stage (owner decision #20).

What it adds:

- `public.code_drafts.script`: `text`, null when the draft has none, at most 50,000 characters (like `html` and `css`). Learners read it through a column grant (`select (script)` for `authenticated`), and forced RLS with the existing select-own policy limits that read to their own rows. No role can write it directly.
- `code_drafts_private.save_draft(uuid, text, text, text, text, integer)`: the #126 save with a script, `security definer` with an empty search path, revoked by signature from every role and granted to `elzero_api` only. A null script keeps the stored one (an HTML/CSS editor), a text script replaces it, and the #126 version and conflict rules count the script too.

The #126 `code_drafts_private.save_draft(uuid, text, text, text, integer)` stays as it is, so an older API keeps working on a 0041 database and never touches the script. No existing table, column, grant, policy or function changes, and nothing is backfilled: existing drafts read back with `script = null`. The migration runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge; **it is not applied until the owner's final approval**, and the team never applies it.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0041 together with every other pending migration. Migration order: apply all pending migrations from 0035 onward together, in one `db:migrate` run, which applies them in number order. Never apply 0041 ahead of a lower-numbered migration that is not yet applied (0035 to 0040, or any other number below 0041): Drizzle's migrator runs only the migrations whose `when` is later than the newest one already recorded, so a lower number applied after 0041 is skipped for good while the run still prints `Migrations applied.` If one of them is not merged yet, wait for it, and apply them all in the same run once it is. Until 0041 is applied, the draft routes (`GET` and `PUT /v1/assignments/:id/draft`) answer `500 internal_error` (the new API reads and writes the script column), and the editor keeps every draft on the device and says "Not saved to your account yet. Kept on this device." until the account answers again; without `DATABASE_URL` they answer `503`. Checks are not affected.

Owner steps:

1. Review the PR: the migration (the column, its grant, the new function and its grants) and the editor's JavaScript check. Merge only after your yes.
2. Wait until both deploys show live on Render and Vercel.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Apply it, together with every other pending migration from 0035 onward, in this one run, with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
5. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.

Checks:

```sql
select c.relrowsecurity, c.relforcerowsecurity,
  has_column_privilege('authenticated', 'public.code_drafts', 'script', 'SELECT') as learner_reads,
  has_column_privilege('authenticated', 'public.code_drafts', 'script', 'UPDATE') as learner_writes,
  has_column_privilege('elzero_api', 'public.code_drafts', 'script', 'UPDATE') as api_writes
from pg_class c
where c.oid = 'public.code_drafts'::regclass;

select p.oid::regprocedure, p.prosecdef, p.proconfig,
  has_function_privilege('elzero_api', p.oid, 'EXECUTE') as api,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as learner
from pg_proc p
where p.oid = 'code_drafts_private.save_draft(uuid, text, text, text, text, integer)'::regprocedure;
```

The first returns `true`, `true`, `true`, `false` and `false`. The second returns one row with `prosecdef` `true`, `proconfig` `{search_path=""}`, `api` `true` and `learner` `false`. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0041 alone on the earlier database under hostile default privileges and compare the catalog and every row.

To reverse it, first pause script saves and keep the data, from the owner connection:

```sql
revoke execute on function code_drafts_private.save_draft(uuid, text, text, text, text, integer) from elzero_api;
```

Draft saves then answer `500`, and the editor keeps drafts on the device; reads keep working. To turn saves back on, run `grant execute on function code_drafts_private.save_draft(uuid, text, text, text, text, integer) to elzero_api;` (`db:migrate` skips 0041 once it is recorded). Removing the script for good needs a separate reviewed migration, in one transaction, that runs `drop function code_drafts_private.save_draft(uuid, text, text, text, text, integer);` and `alter table public.code_drafts drop column script;` (this deletes every learner's scripts; HTML and CSS stay), after rolling the API back to a build without #125, and removes the record with `delete from drizzle.__drizzle_migrations where created_at = 1767225600000;` (journal entry 41).

### Assignment results migration

Migration `0042_assignment_results` (#41, part 41b; spec `.abdy/jobs/41b/spec.md`) follows `0041_code_drafts_script` (journal index 42, `when` 1767312000000), after 0035 to 0041. If main moves, renumber it. It does two things and nothing else:

- It replaces `manual_review_private.reviewer_review(uuid, uuid)` with `create or replace`, the 0026 body with one added branch: an `assignment_submission` review also carries the newest finished browser check job (`passed`, `failed` or `needs_review`) of its own submission, as `{ attemptCount, criteria, status }`, so the reviewer sees the learner's check on `/admin/reviews/[id]`, read-only. That result is unverified feedback from the learner's browser (owner decision #20): it never decides the review, unlocks a stage or awards anything. A `check_failed` review keeps its 0026 check exactly; project and appeal reviews still get none. `create or replace` keeps the owner, the ACL, `security definer` and `search_path = ''`, so only `elzero_api` executes it.
- It adds `grading_private.check_target(uuid, uuid)`: the assignment key and course key of the caller's own submission, or null. It is `stable`, `security definer` with an empty search path, revoked by signature from every role and granted to `elzero_api` only. The API uses it to refuse a browser check job for an assignment the page offers no check for (`POST /v1/check-jobs` answers `409 check_not_offered`): HTML and CSS, and a key with its own check definition (the #125 JavaScript samples), keep working.

No table, column, index, policy or table grant changes, and nothing is backfilled. The learner's results on `/assignments/[id]` (their newest check and their review: state, and once finalized the score, verdict, rubric points and feedback, never the reviewer) need no migration: they are read as the learner under RLS and through the existing `learner_review`. The migration runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge; **it is not applied until the owner's final approval**, and the team never applies it.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0042 together with every other pending migration. Migration order: apply all pending migrations from 0035 onward together, in one `db:migrate` run, which applies them in number order. Never apply 0042 ahead of a lower-numbered migration that is not yet applied (0035 to 0041): Drizzle's migrator runs only the migrations whose `when` is later than the newest one already recorded, so a lower number applied after 0042 is skipped for good while the run still prints `Migrations applied.` Until 0042 is applied, `POST /v1/check-jobs` answers `503 service_unavailable` (the new API calls `check_target` first and finds no such function), so the check runner shows its error and nothing is stored; the assignment page, its results and every review keep working, and reviewers see no check on an `assignment_submission` review yet.

Owner steps:

1. Review the PR: the migration (the replaced function, the new function and its grants), the results on the assignment page and the check-job refusal. Merge only after your yes.
2. Wait until both deploys show live on Render and Vercel.
3. In the project folder, get the merged code: `git checkout main && git pull`, then `pnpm install --frozen-lockfile`.
4. Apply it, together with every other pending migration from 0035 onward, in this one run, with the owner connection, as in [deploy](deploy.md) (session pooler, port 5432). Type your own connection string where shown and never paste it into chat or a file in the repo:
   `MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`
   It prints `Migrations applied.` On `Migrations failed`, nothing changed; send the team the error text without the connection string.
5. Run `VERIFY_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database verify:staging` and the checks below.

Checks:

```sql
select r.role, f.fn, has_function_privilege(r.role, f.fn, 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
cross join (values
  ('manual_review_private.reviewer_review(uuid, uuid)'),
  ('grading_private.check_target(uuid, uuid)')
) as f(fn)
order by 1, 2;

select p.oid::regprocedure, p.prosecdef, p.proconfig, p.provolatile
from pg_proc p
where p.oid in ('manual_review_private.reviewer_review(uuid, uuid)'::regprocedure,
  'grading_private.check_target(uuid, uuid)'::regprocedure);
```

In the first, `can_execute` is `true` only for `elzero_api`. The second returns two rows, each with `prosecdef` `true`, `proconfig` `{search_path=""}` and `provolatile` `s`. `pnpm --filter @elzero/database test` runs the synthetic fixture checks, which apply 0042 alone on the earlier database under hostile default privileges and compare the catalog and every row.

To reverse it, first pause the refusal if needed (check jobs then answer `503 service_unavailable`):

```sql
revoke execute on function grading_private.check_target(uuid, uuid) from elzero_api;
```

and `grant execute on function grading_private.check_target(uuid, uuid) to elzero_api;` turns it back on (`db:migrate` skips 0042 once it is recorded). For the full reversal, first deploy the API from before this change, then run this script from the owner connection, with the old function body pasted where its comment says: copy the `create function manual_review_private.reviewer_review( ... $$;` statement from the named file and change `create function` to `create or replace function`. The owner and grants stay. It deletes no data row; it removes only the migration record.

```sql
begin;
-- here: the manual_review_private.reviewer_review function of 0026_review_queue.sql, as create or replace function
drop function grading_private.check_target(uuid, uuid);
delete from drizzle.__drizzle_migrations where created_at = 1767312000000;
commit;
```

### Public sequence grants migration

Migration `0043_public_sequence_grants` (#112, part 112c item 3) follows `0042_assignment_results` (journal index 43, `when` 1767398400000), after 0035 to 0042. If main moves, renumber it. It does one thing: `revoke all on all sequences in schema public from public, anon, authenticated;`. Supabase's default privileges give `anon` and `authenticated` every privilege on each new sequence in `public`, and no earlier migration took them back for the identity sequence of `public.manual_review_audit` (`public.manual_review_audit_id_seq`, 0017). Its rows are written only by security definer functions, so no client role needs it; with the grant, a client role could read the sequence and learn how many review audit rows exist. The catalog test `packages/database/src/rls-catalog.test.ts` builds the database under Supabase-like default privileges and now fails on any client privilege on a sequence. No table, column, function, policy or other grant changes, nothing is backfilled, and `service_role` and `elzero_api` keep what they have. It does not change default privileges, so a sequence added to `public` later gets Supabase's `anon` and `authenticated` grants again; the catalog test fails on that, and the migration that adds it must revoke them. The migration runs in one transaction. **It is not applied until the owner's final approval**, and the team never applies it.

Deploy window: none needed; the app never uses the sequence from a client role. Apply it together with every other pending migration from 0035 onward, in one `db:migrate` run, in number order. Never apply 0043 ahead of a lower-numbered migration that is not yet applied (0035 to 0042): Drizzle runs only migrations whose `when` is later than the newest recorded one, so a lower number applied after 0043 is skipped for good.

Owner steps: the same one run as for 0042 above (`MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`, typed by you, never pasted into chat or a file), then this check:

```sql
select c.oid::regclass, r.role,
  has_sequence_privilege(r.role, c.oid, 'usage, select, update') as can_use
from pg_class c join pg_namespace n on n.oid = c.relnamespace
cross join (values ('anon'), ('authenticated')) as r(role)
where c.relkind = 'S' and n.nspname = 'public'
order by 1, 2;
```

Every row shows `can_use` `false`.

To reverse it (not advised; nothing in the app needs the grant), run from the owner connection:

```sql
begin;
grant all on sequence public.manual_review_audit_id_seq to anon, authenticated;
delete from drizzle.__drizzle_migrations where created_at = 1767398400000;
commit;
```

### Code submissions migration

Migration `0044_code_submissions` (solve the lesson assignments on the platform, phase 1) follows `0043_public_sequence_grants` (journal index 44, `when` 1767484800000), after 0035 to 0043. If main moves, renumber it. A learner can now submit the code written in the in-app editor as an assignment submission; a GitHub link becomes optional. It does these things and nothing else:

- `public.assignment_submissions`: `evidence_source` also takes `'code'`; `github_url` becomes nullable, and the new check `assignment_submissions_evidence_link_check` ties it to the evidence (a `github_url` submission has a link, a `code` submission has none). The link format check stays. Every existing row is a `github_url` row with a link, so nothing is backfilled.
- `public.assignment_submission_code` (new): the code of one code submission (`html`, `css`, `script`, at most 50,000 characters each), inert text that the server stores and returns and never runs. RLS is enabled and forced, every automatic grant is revoked, `authenticated` may read its columns only for its own submissions, and no client role may write it. Its rows go with their submission (`on delete cascade`).
- `assignment_private.idempotency_keys`: `github_url` becomes nullable and a `code_digest` column (the SHA-256 of the submitted code) is added, with a check that each key holds exactly one of the two.
- `assignment_private.submit_code(uuid, text, text, text, text, text)` (new): records one submitted, unverified code submission and its code, as `record_submission` (0031) does for a link: the same published-version lock, the same per-learner key lock, the 24-hour and 100-key retention, the replay of a known key and the conflict for a key reused with other code, a link or another assignment. One learner's stored code is capped at 10 MB: new code past that is refused (`409 submission_storage_full`) and nothing is stored, while links and replays still work. The API checks stage access first and opens the human review in the same transaction, as for a link. It is `security definer` with an empty search path, revoked from every role and granted to `elzero_api` only.
- `manual_review_private.reviewer_review(uuid, uuid)` is replaced with `create or replace` (the 0042 body; owner, ACL, `security definer` and `search_path = ''` kept): the assignment in the reviewer's view now also carries `code` (the code of a code submission, null for a link), so a reviewer can read a code submission on `/admin/reviews/[id]`.
- `manual_review_private.open_review(uuid, text)` is replaced with `create or replace` (the 0036 body; owner, ACL, `security definer` and `search_path = ''` kept): the learner's waiting unclaimed `assignment_submission` review moves to their newest submission of that assignment, where 0036 left it on the first one. Code is a frozen copy, so the reviewer would otherwise grade old code. **This changes link resubmissions too**: the reviewer now sees the newest link. The review keeps its id, due date and place in the queue, and the move writes no audit row. A claimed or finalized review, an appeal and the other reasons never move; a resubmission after the claim opens a new review, as before. A replayed key of an older submission moves and opens nothing. Reviews already waiting when 0044 is applied stay on their submission until the learner submits that assignment again. A stuck check of a superseded submission can show in the reviewer's checks list.

Check jobs keep their `submission_id` foreign key: a code submission takes browser check jobs like a link submission. The data export adds a `submissionCode` section (the learner's own code, read under RLS). The migration runs in one transaction, so a failure changes nothing. It goes to the owner for review before merge; **it is not applied until the owner's final approval**, and the team never applies it.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, then apply 0044 in one `db:migrate` run. On the live database it is the only one waiting: a read-only check on 2026-12-27 found 0035 to 0043 applied (the full `verify:staging` check has not been run since). 0044 was applied there on 2026-12-28. On any other database the run also applies what is still missing there, in number order. Never apply 0044 ahead of a lower-numbered migration that is not yet applied: Drizzle runs only migrations whose `when` is later than the newest recorded one, so a lower number applied after 0044 is skipped for good. Until 0044 is applied, two things fail in the new API. "Submit code" on an on-platform task answers `500 internal_error` (the API calls `submit_code`, which does not exist yet): the page says the code was not saved and nothing is stored. The data export (`GET /v1/me/export`) also answers `500 internal_error` for every learner, because it reads `public.assignment_submission_code`; nothing is lost, and it works again once 0044 is applied. So apply 0044 right after both deploys are live. Links, local runs, drafts and reviews keep working, with the 0036 rule (a waiting review stays on the first submission).

Owner steps: the same command as for 0042 above (`MIGRATION_DATABASE_URL='<your owner connection string>' pnpm --filter @elzero/database db:migrate`, typed by you, never pasted into chat or a file), then `verify:staging` as in the 0042 steps, then these checks:

```sql
select r.role, has_function_privilege(r.role,
  'assignment_private.submit_code(uuid, text, text, text, text, text)', 'EXECUTE') as can_execute
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role)
order by 1;

select c.relrowsecurity, c.relforcerowsecurity
from pg_class c where c.oid = 'public.assignment_submission_code'::regclass;

select conname from pg_constraint
where conrelid = 'public.assignment_submissions'::regclass
  and conname in ('assignment_submissions_evidence_source_check',
    'assignment_submissions_evidence_link_check')
order by 1;
```

In the first, `can_execute` is `true` only for `elzero_api`. The second returns `true`, `true`. The third returns both names. `pnpm --filter @elzero/database test` runs the fixture checks (`src/code-submissions.test.ts`).

To reverse it before any code submission exists (it deletes nothing else), first deploy the API and web from before this change, then run this script from the owner connection, with the two old function bodies pasted over its two `paste here:` lines (left in place, they are a syntax error and nothing changes): copy the `create or replace function manual_review_private.open_review( ... $$;` statement from `0036_assignment_review.sql` and the `create or replace function manual_review_private.reviewer_review( ... $$;` statement from `0042_assignment_results.sql`. Reviews that moved stay on the submission they moved to:

```sql
begin;
paste here: the manual_review_private.open_review function of 0036_assignment_review.sql
paste here: the manual_review_private.reviewer_review function of 0042_assignment_results.sql
drop function assignment_private.submit_code(uuid, text, text, text, text, text);
drop table public.assignment_submission_code;
alter table assignment_private.idempotency_keys
  drop constraint idempotency_keys_one_evidence_check,
  drop column code_digest,
  alter column github_url set not null;
alter table public.assignment_submissions
  drop constraint assignment_submissions_evidence_link_check,
  drop constraint assignment_submissions_evidence_source_check,
  add constraint assignment_submissions_evidence_source_check check (evidence_source = 'github_url'),
  alter column github_url set not null;
delete from drizzle.__drizzle_migrations where created_at = 1767484800000;
commit;
```

### Placement draw migration

Migration `0045_placement_draw` (random placement questions, #41, owner request 2026-12-29) follows `0044_code_submissions` (journal index 45, `when` 1767571200000), after 0035 to 0044. If main moves, renumber it. It does these things and nothing else:

- `placement_attempts_private.attempt_questions` (new): the frozen questions of each attempt, with the prompt as shown and the expected answer after the shuffle. Existing attempts are backfilled with every pinned question, unshuffled, which is what they were shown.
- `placement_attempts_private.attempt_draws` (new): when the questions of a drawn attempt were first given, and when a restart closed it. Both tables have forced RLS with an owner policy, no client grant, and go with their attempt (`on delete cascade`).
- `shuffle_choices(text, text)` and the trigger function `draw_questions()` with the trigger `placement_attempts_draw` (new): executable by no client role.
- `start_attempt` (0019), `get_questions` and `submit_attempt` (0014), `practical_questions`, `submit_practical` and `practical_detail` (0040) are replaced with `create or replace`: same signature, owner, ACL, `security definer` and empty search path. They read the attempt's own questions; a restart closes an open drawn attempt and draws again, at most 3 times in 24 hours.

It loads no question. An assessment without `draw` in its skill scope behaves as before. The migration runs in one transaction. The owner approved it on 2026-12-29, and it was applied on the live database that day.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, apply 0045, then load the reviewed questions. The new web and API work before 0045 is applied (an open attempt is then resumed with the same questions, and there is no draw), so nothing breaks in between. Load no assessment with a `draw` before 0045: the old functions would give the whole pool.

Owner steps: the same command as for 0044 above, then `verify:staging`, then these checks:

```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c where c.oid in ('placement_attempts_private.attempt_questions'::regclass,
  'placement_attempts_private.attempt_draws'::regclass);

select r.role, has_table_privilege(r.role,
  'placement_attempts_private.attempt_questions', 'SELECT') as can_read
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);
```

The first returns `true`, `true` twice, the second `false` four times. `pnpm --filter @elzero/database test` runs the fixture checks (`src/placement-draw.test.ts`).

To reverse it, first withdraw every assessment that has a `draw`, then run this from the owner connection, with the six old function bodies pasted over their lines (left in place, they are a syntax error and nothing changes) as `create or replace function`: `start_attempt` from `0019_placement_pass_rule.sql`, `get_questions` and `submit_attempt` from `0014_placement_attempts.sql`, and the three practical ones from `0040_placement_practical.sql`. It deletes the stored draws, so an attempt that is still open or waiting for its review must be finished first:

```sql
begin;
paste here: start_attempt of 0019_placement_pass_rule.sql
paste here: get_questions and submit_attempt of 0014_placement_attempts.sql
paste here: practical_questions, submit_practical and practical_detail of 0040_placement_practical.sql
drop trigger placement_attempts_draw on public.placement_attempts;
drop function placement_attempts_private.draw_questions();
drop function placement_attempts_private.shuffle_choices(text, text);
drop table placement_attempts_private.attempt_draws, placement_attempts_private.attempt_questions;
delete from drizzle.__drizzle_migrations where created_at = 1767571200000;
commit;
```

### Placement English migration

Migration `0046_placement_english` (every placement test in Arabic and English, #41, owner request 2026-12-29) follows `0045_placement_draw` (journal index 46, `when` 1767657600000), after 0035 to 0045. If main moves, renumber it. It does these things and nothing else:

- `placement_private.question_revisions.prompt_en` and `placement_attempts_private.attempt_questions.prompt_en` (new, nullable): the English text of a question whose prompt is Arabic. No existing row changes.
- `prompt_choices(text)` and `shuffle_choices(text, text, text)` (new), executable by no client role; `shuffle_choices(text, text)` of 0045 is dropped. One shuffle orders the choices of both texts.
- `draw_questions`, `get_questions`, `practical_questions` and `practical_detail` (0045) are replaced with `create or replace`: same signature, owner, ACL, `security definer` and empty search path. They carry the English text as `promptEn` (and `observationEn` for a rubric item that has one).

It loads no question. A question without an English text behaves as before. The migration runs in one transaction. The owner approved it on 2026-12-29, and it was applied on the live database that day.

Deploy window: merge, wait until both Render (API) and Vercel (web) show the new deploy live, apply 0046, then load the questions in two languages as a new revision of the assessment. The new web and API work before 0046 is applied, because the English keys are optional; the old web refuses an answer that has them, so apply it only once the web is live.

Owner steps: the same command as for 0045 above, then `verify:staging`, then this check, which returns `false` four times:

```sql
select r.role, has_function_privilege(r.role,
  'placement_attempts_private.shuffle_choices(text, text, text)', 'EXECUTE') as can_run
from (values ('anon'), ('authenticated'), ('service_role'), ('elzero_api')) as r(role);
```

`pnpm --filter @elzero/database test` runs the fixture checks (`src/placement-english.test.ts`).

To reverse it, run this from the owner connection, with the five function bodies of `0045_placement_draw.sql` pasted over their lines (left in place, they are a syntax error and nothing changes): `shuffle_choices` with its `revoke`, and `draw_questions`, `get_questions`, `practical_questions` and `practical_detail` as `create or replace function`. It deletes the English texts; the Arabic ones and every attempt stay:

```sql
begin;
drop function placement_attempts_private.shuffle_choices(text, text, text);
drop function placement_attempts_private.prompt_choices(text);
paste here: shuffle_choices of 0045_placement_draw.sql, with its revoke
paste here: draw_questions, get_questions, practical_questions and practical_detail of 0045_placement_draw.sql
alter table placement_attempts_private.attempt_questions drop column prompt_en;
alter table placement_private.question_revisions drop column prompt_en;
delete from drizzle.__drizzle_migrations where created_at = 1767657600000;
commit;
```

### Placement projects migration

Migration `0047_placement_projects` (one practical project per placement test, #41, owner request 2026-12-29) follows `0046_placement_english` (journal index 47, `when` 1767744000000), after 0035 to 0046. If main moves, renumber it. It does these things and nothing else:

- `public.placement_practical_answers.answer` may hold 60 000 characters in place of 20 000: the column's check is replaced. No stored answer changes.
- `submit_practical` (0045) and `practical_detail` (0046) are replaced with `create or replace`: same signature, owner, ACL, `security definer` and empty search path. The first takes the higher limit; the second also returns `checks` and `person` of a rubric item that has them, to the reviewer who holds the review only.

It loads no question. The migration runs in one transaction and takes a short lock on `placement_practical_answers` while its rows are checked.

Order: 0047 can be applied before the merge, because it returns `checks` only for a rubric that has them and no loaded question does yet. The question rows of the projects can be loaded then too, since no assessment draws them. Merge, and wait until both Render (API) and Vercel (web) show the new deploy live. Only then add the new assessment revisions that draw a project: the old web shows a project as one plain field, and the old API refuses a review detail that has `checks`.

Owner steps: the same command as for 0046 above, then `verify:staging`, then this check, which returns one row with `60000` in it:

```sql
select pg_get_constraintdef(oid) from pg_constraint
where conrelid = 'public.placement_practical_answers'::regclass
  and conname = 'placement_practical_answers_answer_check';
```

`pnpm --filter @elzero/database test` runs the fixture checks (`src/placement-projects.test.ts`).

To reverse it, first check that no stored answer is longer than 20 000 characters (the old check refuses it), then run this from the owner connection, with `submit_practical` of `0045_placement_draw.sql` and `practical_detail` of `0046_placement_english.sql` pasted over their line as `create or replace function`:

```sql
begin;
alter table public.placement_practical_answers
  drop constraint placement_practical_answers_answer_check;
alter table public.placement_practical_answers
  add constraint placement_practical_answers_answer_check
  check (char_length(answer) between 1 and 20000 and btrim(answer) <> '');
PASTE the bodies of submit_practical (0045) and practical_detail (0046) HERE
delete from drizzle.__drizzle_migrations where created_at = 1767744000000;
commit;
```
