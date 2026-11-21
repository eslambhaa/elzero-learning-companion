# Environments and secret scanning

## Environment boundaries

| Environment | Web and API endpoints                                                                                                   | Database and authentication                                                                                                          | Credentials                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Local       | Web on `http://localhost:3000` and API on `http://localhost:3001` by default.                                           | The bootstrap runs without a database or authentication service. Use a local development instance when integration needs one.        | Use local development credentials in ignored local files or the process environment. |
| Staging     | Send staging and preview builds to the staging API on a separate Render service. Give staging its own web and API URLs. | Use a dedicated staging Supabase project for PostgreSQL and Auth. Register staging and preview callbacks there when Auth is enabled. | Issue staging credentials and scope them to staging resources.                       |
| Production  | Send the production web app to the production API on its own Render service. Give production its own web and API URLs.  | Use a separate production Supabase project for PostgreSQL and Auth. Register production callbacks there when Auth is enabled.        | Issue production credentials and scope them to production resources.                 |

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

## Database setup

Applying migrations to staging and production is an owner step; CI never runs migrations. Repeat these steps for each environment's Supabase project:

1. Apply the migrations with the project's owner connection string: `MIGRATION_DATABASE_URL=<owner connection string> pnpm --filter @elzero/database db:migrate`. This creates `public.profiles` with forced row level security and the `elzero_api` role, which cannot log in yet. The `0001_user_preferences` migration then creates `public.user_preferences` with the same forced row level security; the owner must apply it to each environment before onboarding can save settings there, since `/v1/me/preferences` returns 500 until the table exists. The `0002_content_registry` migration then creates the content registry tables (`public.tracks`, `public.content_versions`, `public.stage_versions`, `public.content_items` and `public.source_links`) with forced row level security and no client access.
2. In the Supabase SQL editor, run `alter role elzero_api with login password '<secret>';` with a newly generated password. The password stays out of this repository.
3. Set the API service's `DATABASE_URL` to a connection string for `elzero_api` with that password, for example through the project's connection pooler. Verify that `GET /v1/me` with a real access token returns the caller's profile, and that `GET /v1/me/preferences` returns the caller's preferences (all `null` before onboarding).

### Stage access migration

Migration `0005_stage_access` adds `stage_progress`, `stage_prerequisite_rules` and `stage_prerequisites` after the existing content and roadmap migrations. It leaves current registry rows intact and adds no default rules or progress. Run `pnpm --filter @elzero/database test` to exercise the migration from the preceding version and verify the real policies, grants and access decisions through two isolated learners in the PGlite harness. The suite also checks published rule immutability and preservation of historical progress.

A local PostgreSQL stand-in needs the Supabase `service_role` before applying migration 0005. The test harness provisions it with automatic table grants and verifies the migration revokes those grants despite the role's ability to bypass RLS. [Supabase grant documentation](https://supabase.com/docs/guides/api/securing-your-api#default-privileges) · [Supabase RLS documentation](https://supabase.com/docs/guides/database/postgres/row-level-security#bypassing-row-level-security)

After security and owner review, apply the migration to the separate staging database with the owner command above. On staging, verify the three tables have forced RLS and no `service_role` grants, the API connection can still use its authenticated role and the existing roadmap returns its normal response. Test qualifying evidence and reviewed rules only in isolated fixtures. This change was verified locally with PGlite, and staging and production were not exercised.

For an application rollback, revert the store code and keep the additive tables and their policies in place so all progress and authored rules are preserved. If the schema must be removed, first stop any consumers. Use a restricted backup of the three tables and verify restoration with their original content and stage version IDs. Then use a separately reviewed forward migration to drop the three tables in dependency order (edges, rules, progress), which also removes their triggers, policies and grants. Keep the shared content guard and the original migration history.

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
