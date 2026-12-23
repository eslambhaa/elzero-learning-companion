# Deploy guide: web, API and database

This guide puts the app online as one **staging** environment, so the owner can see each update after it is merged. It follows the boundaries in the [environment guide](environments.md) and the [architecture notes](architecture.md). Nothing in this guide has been deployed yet. Every step that needs an account, a sign-in, a password or a key is an owner step.

**Free tiers only.** Every part runs on its provider's free plan: Vercel Hobby for the web app, a Render free web service for the API and the Supabase free plan for the database and Auth. Moving any part to a paid plan is an owner decision and is not part of this guide.

> Putting the site on a public URL is a release decision. The [content README](../content/README.md) and the environment guide say that a public release needs the owner's rights review, and the site must not look like an official Elzero Web School product. Treat the staging URL as private until the owner decides.

## What goes where

| Part               | Host                                               | Why                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (`apps/web`)   | Vercel (Hobby)                                     | Next.js App Router runs on Vercel with no extra config. Each pull request gets its own preview URL once the GitHub repo is connected.                                                                                                                                                                                                                               |
| API (`apps/api`)   | Render, one Node web service                       | The architecture notes and the environment guide already place the API on Render. The API is a long-running Fastify server: it keeps one database pool, and its rate limits live in process memory, so they work best in one always-running process rather than in short-lived serverless functions. Moving it to Vercel functions would be an architecture change. |
| Database and Auth  | Supabase, one project                              | PostgreSQL with the repo's migrations, and Supabase Auth for Google and GitHub sign-in.                                                                                                                                                                                                                                                                             |
| Grading worker     | Nothing to deploy                                  | No worker exists. HTML/CSS checks run in the learner's browser (ADR-T03), and the worker decision (ADR-T01, [grading-worker.md](grading-worker.md)) is still open.                                                                                                                                                                                                  |
| Database migration | The owner's Mac, by hand, after each merged change | CI never runs migrations, and the owner connection string must never be stored on Render or Vercel.                                                                                                                                                                                                                                                                 |

The web app calls the API only from server code, so the browser never talks to the API and the API needs no CORS setting. The API checks every access token against the Supabase project's public keys (JWKS); it needs no JWT secret and no service-role key.

Later, before a public launch, repeat the same steps for a separate **production** set (a second Supabase project, a second Render service and the Vercel production environment), as the environment guide describes.

## Free-tier limits that matter here

These come from the providers' own docs, read on 2026-12-12. Check them again before relying on them.

- **Render free web service**: it stops after 15 minutes with no requests and takes about a minute to start again. A workspace gets 750 free instance hours a month. Render says not to use free instances for production. See the known limitation below.
- **Render preview environments** (a copy of the API per pull request) need a paid Pro workspace, so this guide does not use them.
- **Supabase free plan**: 2 active projects, 500 MB of database storage each, and a free project is paused after a week with too little database activity.
- **Vercel Hobby**: free, for personal and non-commercial use. A private staging site fits that; check the terms again before any commercial use. The owner already uses Vercel for a personal site.

**Known staging limitation: the API's cold start.** The web app waits at most 3 seconds for the API (`timeoutMs` in `apps/web/app/api-client.ts`; 10 seconds, `adminWriteTimeoutMs`, for the content admin calls, the role change and the admin analytics read). A sleeping Render free service takes about a minute to start. The dashboard (#179), the private profile (#183), the progress and achievements pages and a lesson page for a signed-in learner (#183b), the planner, settings, certificate, placement and assignment pages (183c), and the community page and the signed-in admin pages (183d) handle this: when every one of a page's reads fails (on a lesson page, when the lesson itself can't be read), it shows "Connecting to the server" instead of a message on each card, the browser asks the web app to check the API's `/health` (for a signed-in learner only, with one check shared across callers for 2 seconds; if the session has ended, the page reloads once and shows its signed-out view) for up to about 90 seconds, and the page loads itself when the API answers. If the API still does not answer, it says "Can't reach the server" and offers "Try again" (which reloads the page if an earlier check is still stuck). It says the page could not load only once the API has answered, all three page refreshes it allows have finished, and the page is still waiting; if the API answered and a refresh finished but later checks fail until the panel gives up, it shows "Can't reach the server" instead. Otherwise, when one or more of the profile's rewards, progress, community or certificate sections fails to load, the profile shows "Some sections could not be loaded." with "Try again", as the dashboard does, and so do the progress, achievements, planner and settings pages when one of their cards fails; a failed read that shows nothing of its own (such as the saved preferences or the admin roles) alone, or a sign-in (401) failure, shows no banner. On the admin pages a read that fails with a server error also counts as unreachable (their API calls do not tell the two apart), so there the panel ends on the could-not-load message once the API has answered. Other pages (the public roadmap and a signed-out lesson) still show their "could not load" message after 15 quiet minutes: wait a minute and reload. The timeouts and the hosting plans are unchanged; this stays until the owner decides otherwise.

## Before you start

You need:

- The GitHub repository, with admin access, so Vercel and Render can connect to it.
- Accounts on Vercel, Render and Supabase.
- A Google Cloud account (for the Google sign-in client) and your GitHub account (for the GitHub OAuth app).
- On your Mac: the repository checked out, Node.js 24 and pnpm 11.25.0, and `pnpm install --frozen-lockfile` done once.

Keep every password and key in a password manager. Never paste them into the repository, an issue, a pull request or a chat.

## Step 1: Create the Supabase project

1. In Supabase, create a new project named for example `elzero-staging`. Pick a region close to your learners (for example Frankfurt, `eu-central-1`). Pick the same or a nearby region on Render later.
2. Supabase asks for a **database password**. Generate a long one and save it in your password manager. This is the owner (`postgres`) password. It is used only for migrations.
3. When the project is ready, open **Connect** and note:
   - the **project URL**, `https://<project-ref>.supabase.co`;
   - the **Session pooler** connection details: host `aws-<n>-<region>.pooler.supabase.com`, port `5432`, user `postgres.<project-ref>`.
4. Open **Project Settings → API Keys** and note the **publishable key** (or the legacy anon key). It is safe for the browser. Do not copy the secret (service-role) key anywhere; this project never uses it.
5. Open **Integrations → Data API → Settings** (or the Data API settings page) and check that the exposed schemas are only `public` and `graphql_public`. The migrations create private schemas (for example `grading_private` and `content_admin`) that must stay unexposed. Keep this list as it is after each migration. The check in Step 7 also confirms that the API roles cannot use any private schema.
6. Before Step 2, turn off Supabase's automatic grants on new objects in `public`. Supabase may give every new table, sequence and function in `public` to `anon`, `authenticated` and `service_role` ([Supabase API security](https://supabase.com/docs/guides/api/securing-your-api)). Some migrations do not revoke all of these, so without this step `service_role` keeps access to some tables and the check in Step 7 fails. In the **SQL editor**, run:

   ```sql
   alter default privileges for role postgres in schema public
     revoke all on tables from anon, authenticated, service_role;
   alter default privileges for role postgres in schema public
     revoke all on sequences from anon, authenticated, service_role;
   alter default privileges for role postgres in schema public
     revoke all on functions from anon, authenticated, service_role;
   ```

   This changes only objects created later. The migrations grant everything the app needs explicitly. If the Data API settings show **Automatically expose new tables**, turn it off as well.

## Step 2: Apply the migrations from your Mac

Every file in `packages/database/migrations` is a plain SQL migration. Drizzle's migrator applies them in order and records each one in the database, so running the command again applies only new files.

From the repository root on your Mac:

```sh
git switch main && git pull
pnpm install --frozen-lockfile
pnpm build
MIGRATION_DATABASE_URL='postgresql://postgres.<project-ref>:<database password>@aws-<n>-<region>.pooler.supabase.com:5432/postgres?sslmode=require' \
  pnpm --filter @elzero/database db:migrate
```

- Use the **session pooler** (port `5432`). It works over IPv4 on every plan. The direct host `db.<project-ref>.supabase.co` is IPv6 by default.
- If the password has characters such as `@`, `:`, `/`, `?`, `#` or `%`, URL-encode them, or the URL will not parse. The command then stops with a short message and never prints the URL.
- `sslmode=require` encrypts the connection but does not check the server's certificate. Optional, for stronger protection: download the project's CA certificate from Supabase (Database settings, SSL configuration), and use `sslmode=verify-full` with `NODE_EXTRA_CA_CERTS=<path to the certificate>` in front of the command.
- Success prints `Migrations applied.`
- Type the command in your own terminal only. Do not save it in a file in the repository. To keep it out of your shell history, put the value in a local file outside the repo and `source` it, or type a space before the command if your shell ignores such lines.

What the migrations create: all tables with forced row level security (RLS), the private schemas and their `security definer` functions, and the `elzero_api` role that the API logs in as. `elzero_api` cannot log in until Step 3. Seeded config rows (scoring config, rubric v1, rewards) come from the migrations themselves. There is no separate seed for staging: `pnpm local:seed` is for the local Supabase stack only and must not be pointed at staging.

**Future migrations.** When a merged pull request adds a migration (a new `00NN_*.sql` file), run the same command again from an up-to-date `main`, then the database check in Step 7. Migrations are additive, so do it right after the merge. Until you do, only the new feature's routes fail; older routes keep working. Before applying, read the matching section of the [environment guide](environments.md#database-setup); some migrations list extra checks for staging. Never apply a migration from a branch that is not merged.

## Step 3: Let the API role log in

1. On your Mac, make a password with only letters and digits, so it needs no URL encoding:

   ```sh
   openssl rand -hex 32
   ```

   Save it in your password manager as the `elzero_api` password.

2. Set it from your Mac with `psql` (on macOS, `brew install libpq` provides it), with `MIGRATION_DATABASE_URL` set to the owner URL as in Step 2:

   ```sh
   psql "$MIGRATION_DATABASE_URL" -c '\password elzero_api'
   psql "$MIGRATION_DATABASE_URL" -c 'alter role elzero_api login'
   ```

   `\password` asks for the password twice and sends the database only a hash of it, so the password itself does not reach the SQL history or the database logs. Avoid typing `alter role ... password '...'` in the Supabase SQL editor: the editor can keep the query in its history or snippets. If you have no other choice, close that query tab afterwards and never save it as a snippet.

3. Build the API's database URL. Through the shared pooler, a custom role signs in as `<role>.<project-ref>`:

   ```text
   postgresql://elzero_api.<project-ref>:<elzero_api password>@aws-<n>-<region>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

   Use the **session** pooler (port `5432`), not the transaction pooler (port `6543`). The API's database client (postgres.js) uses prepared statements by default, and the transaction pooler does not support them. This URL is the API's `DATABASE_URL`. It is a secret.

## Step 4: Set up sign-in (Supabase Auth)

These are the [authentication setup](environments.md#authentication-setup) steps, with the hosted URLs filled in.

1. **Signing key.** In Supabase, open **Project Settings → JWT Keys**. Make sure the current signing key is asymmetric (ECC P-256 / ES256, or RSA / RS256). If the project still signs with the legacy shared secret (HS256), create an asymmetric key and rotate to it. The API rejects HS256 tokens, so sign-in would fail with 401.
2. **Google.** In Google Cloud, create an OAuth client (type: Web application). Set its authorized redirect URI to `https://<project-ref>.supabase.co/auth/v1/callback`. In Supabase, **Authentication → Sign In / Providers → Google**, turn it on and paste the client ID and client secret.
3. **GitHub.** In GitHub, **Settings → Developer settings → OAuth Apps → New OAuth App**. Set the callback URL to `https://<project-ref>.supabase.co/auth/v1/callback`. In Supabase, turn on **GitHub** and paste its client ID and client secret.
4. **URLs.** In Supabase, **Authentication → URL Configuration**:
   - **Site URL**: your Vercel production URL, for example `https://<vercel-project>.vercel.app` (fill it in after Step 6).
   - **Redirect URLs**: add only `https://<vercel-project>.vercel.app/auth/callback`, the exact production callback. Do not add a wildcard.

   **Preview sign-in is off for now.** Pull request previews have their own URLs, which are not registered, so sign-in does not work there; test sign-in on the main staging URL. A wildcard such as `https://*-<slug>.vercel.app/**` would also match `vercel.app` sites that other people can create, so an attacker could receive a learner's sign-in code and take over their staging session. Turning preview sign-in on is an owner security decision; ask the team first.

The provider client secrets stay in Supabase. They never go in this repository, on Render or on Vercel.

## Step 5: Deploy the API on Render

Create a **Web Service** from the GitHub repository with these settings:

| Setting           | Value                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| Branch            | `main`                                                                                                |
| Runtime           | Node                                                                                                  |
| Root directory    | leave empty (the repository root), because the API needs the workspace packages                       |
| Build command     | `corepack enable && pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=@elzero/api` |
| Start command     | `node apps/api/dist/index.js`                                                                         |
| Health check path | `/health`                                                                                             |
| Region            | the same as or near the Supabase project                                                              |
| Instance type     | Free (see the limits above)                                                                           |
| Auto-deploy       | On commit                                                                                             |
| Build filters     | optional: ignored paths `apps/web/**`, `packages/ui/**`, `docs/**`, `prototype/**`                    |

Environment variables on the service:

| Name           | Value                                           | Secret |
| -------------- | ----------------------------------------------- | ------ |
| `HOST`         | `0.0.0.0`                                       | no     |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co`             | no     |
| `DATABASE_URL` | the `elzero_api` session pooler URL from Step 3 | yes    |

- Names only, for the staging service: `HOST`, `SUPABASE_URL`, `DATABASE_URL`, and `NODE_VERSION` only if needed. Render supplies `PORT`. No value belongs in the repository.
- Do not set `PORT`; Render sets it and the API reads it.
- The Node version comes from `engines.node` in the root `package.json` (`>=24 <25`). Set `NODE_VERSION=24` only if a build picks another version.
- Do not set `NODE_ENV=production` for the build; the build needs the TypeScript and Turborepo dev dependencies.
- Never set `MIGRATION_DATABASE_URL`, the database owner password or the Supabase secret key on Render.
- The build command was checked on a Linux machine with Node 24 (`turbo run build --filter=@elzero/api`, then `node apps/api/dist/index.js` answered `/health`). It was not run on Render. If `corepack enable` fails there, use `npm install -g pnpm@11.25.0 && pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=@elzero/api` instead.

When it is live, open `https://<render-service>.onrender.com/health`. It should return `{"status":"ok"}`. On Render (which sets `RENDER=true`) or with `NODE_ENV=production`, the API refuses to start when `DATABASE_URL`, `SUPABASE_URL` or `HOST` is missing or invalid, and the deploy log names the variables (never their values); Render then keeps the previous deploy running. Elsewhere it starts and logs a warning instead. `LOG_LEVEL` is optional (default `info`; `debug` and `trace` are ignored in production). See docs/security-report.md.

## Step 6: Deploy the web app on Vercel

1. In Vercel, **Add New → Project** and import the GitHub repository.
2. Settings:

   | Setting           | Value                                                                |
   | ----------------- | -------------------------------------------------------------------- |
   | Root Directory    | `apps/web`                                                           |
   | Framework preset  | Next.js (detected)                                                   |
   | Build command     | default (Vercel runs `turbo run build` for the `apps/web` workspace) |
   | Install command   | default (pnpm, detected from `pnpm-lock.yaml` and `packageManager`)  |
   | Node.js version   | 24.x                                                                 |
   | Production branch | `main`                                                               |

   Keep "Include files outside the Root Directory" on, so the build can use `packages/shared` and `packages/ui`.

3. Environment variables (set each for **Production** and **Preview**; both point at the staging API and Supabase project for now):

   | Name                                   | Value                                   | Secret                |
   | -------------------------------------- | --------------------------------------- | --------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`             | `https://<project-ref>.supabase.co`     | no (browser-visible)  |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable key from Step 1         | no (browser-safe key) |
   | `NEXT_PUBLIC_API_URL`                  | `https://<render-service>.onrender.com` | no (browser-visible)  |

   `NEXT_PUBLIC_` values are built into the page, so after changing one, redeploy. Never put a secret in a `NEXT_PUBLIC_` variable.

4. Deploy. Then go back to Step 4.4 and fill in the Site URL and the redirect URL with the real Vercel URL.
5. Optional: under **Settings → Deployment Protection**, check who can open preview and production URLs, and limit them while the site is private.

## Step 7: Check that it works

### Check the database (read-only)

From the repository root on your Mac, on the same up-to-date `main` you used in Step 2, run:

```sh
VERIFY_DATABASE_URL='<the same owner URL as MIGRATION_DATABASE_URL in Step 2>' \
  pnpm --filter @elzero/database verify:staging
```

- It needs the owner connection, because only the owner can read the migration records. Treat the value as in Step 2: type it in your own terminal and never save it in the repository.
- It never writes. It opens one read-only transaction and only runs `SELECT` on PostgreSQL's catalogs and on the migration records.
- It builds the expected state in memory from the migrations in your checkout, the same way the tests do, and compares the staging database with it. No network access is needed apart from the database.
- It prints `PASS`, `FAIL` or `NOTE` for each check. The exit code is `0` when nothing failed, `1` when a check failed or the database could not be read, and `2` when `VERIFY_DATABASE_URL` is missing.

| Check                       | What `PASS` means                                                                                                                                                                                                                                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrations                  | Staging has applied exactly the migration files in your checkout, in order, with the same contents.                                                                                                                                                                                                                     |
| Forced RLS                  | Every table the migrations create with forced row level security has it enabled and forced, in `public` and in the private schemas. Only tables the migrations themselves leave without it (the `content_admin` tables) may lack it, and only while no client role has any grant on them. Any other table needs it too. |
| Owners                      | Every app schema, table, view, sequence and function has the owner the migrations give it, and none is owned by `anon`, `authenticated`, `service_role` or `elzero_api`.                                                                                                                                                |
| Client grants               | `PUBLIC`, `anon`, `authenticated` and `service_role` have exactly the schema, table, column, sequence and function grants the migrations create, nothing more.                                                                                                                                                          |
| `service_role`              | `service_role` has no grant on any app schema, table, column, sequence or function. This project never uses the secret key.                                                                                                                                                                                             |
| Private schemas             | `anon`, `authenticated` and `service_role` have no `USAGE` on any private schema, so the Data API cannot reach them even if one were exposed.                                                                                                                                                                           |
| `elzero_api` role           | `elzero_api` is not a superuser, has `noinherit` and no `bypassrls`, belongs only to `authenticated`, and can log in (Step 3).                                                                                                                                                                                          |
| `elzero_api` EXECUTE grants | `elzero_api` can execute exactly the functions the migrations grant it, no more and no fewer.                                                                                                                                                                                                                           |
| `elzero_api` other grants   | `elzero_api`'s schema, table, column and sequence grants match the migrations.                                                                                                                                                                                                                                          |
| Broad roles                 | None of the client roles or `elzero_api` is a superuser or a member of the table owner, `pg_read_all_data` or `pg_write_all_data`.                                                                                                                                                                                      |
| Data API exposed schemas    | No private schema is in the exposed list. If the list is not stored in the database (hosted Supabase may keep it in its platform settings), the check prints a `NOTE` and you confirm it in the dashboard (Step 1.5).                                                                                                   |
| JWT signing key             | Always a `NOTE`: SQL cannot see it. Confirm the asymmetric key in the dashboard (Step 4.1).                                                                                                                                                                                                                             |

If it fails:

- **`elzero_api ... cannot log in yet`**: do Step 3.
- **Migrations not applied, or applied migrations not in this checkout**: update `main` and run Step 2, or check whether someone applied an unmerged migration.
- **Unexpected grants to `service_role`, or to `anon` and `authenticated` on a sequence in `public`**: Step 1.6 was skipped before the migrations ran. Do Step 1.6 now, then remove the grants Supabase added, in the SQL editor:

  ```sql
  revoke all on all tables in schema public from service_role;
  revoke all on all sequences in schema public from anon, authenticated, service_role;
  revoke all on all functions in schema public from service_role;
  ```

  The migrations grant none of these, so the app keeps working. Run the check again.

- **Any other `FAIL`**: stop and ask the team before changing anything; it means staging differs from the reviewed migrations.

Run this check again after every migration you apply (Step 2, Future migrations).

### Check the running site

1. `https://<render-service>.onrender.com/health` returns `{"status":"ok"}`, and `/health/db` returns `{"status":"ok"}` once the API reaches the database. To watch both, see [monitoring](monitoring.md).
2. Open the Vercel URL. The welcome page loads.
3. On `/login` of the main staging URL (not a preview), sign in with Google, then sign out and sign in with GitHub. Each should land on `/onboarding` the first time, then `/dashboard`.
4. Finish onboarding, reload, and check the settings stayed.
5. The roadmap is empty until content is published (Step 8). This is expected.

If sign-in fails, check the Step 4 URLs and the signing key. If pages say settings cannot be loaded, check `NEXT_PUBLIC_API_URL`, wait a minute for a sleeping Render service, and check the Render log for the `DATABASE_URL` warning.

## Step 8: Publish the roadmap content (owner decision)

A new database has no published roadmap. Publishing is an owner decision and needs the rights review noted above.

1. Sign in once on the site, then in Supabase open **Authentication → Users** and copy your user UUID.
2. In the SQL editor, give yourself the editor and publisher grants, one at a time ([content administration](environments.md#content-administration-migration)):

   ```sql
   select content_admin.set_grant('<your user uuid>', 'editor', true);
   select content_admin.set_grant('<your user uuid>', 'publisher', true);
   ```

3. Open `/admin` on the site, import the reviewed inventory from `content/`, review the comparison and publish it.

Reviewer rights for manual review (`set_reviewer`) and rubric approval are also owner-only SQL steps; see the [manual review migration](environments.md#manual-review-migration).

## How each update reaches the site

1. A pull request is opened. Vercel builds a **preview** of the web app for it and posts the link on the pull request.
2. The pull request is merged into `main`.
3. Vercel deploys the web app to the production URL. Render rebuilds and restarts the API.
4. If the pull request added a migration, the owner runs the Step 2 command from an up-to-date `main`.

## What a pull request preview covers

- **Covered:** the web app from the pull request's branch, with its own URL. It uses the shared staging API and the shared staging database.
- **Not covered:** the pull request's API code and its migrations. The preview talks to the API built from `main` and to the database as it is now. A pull request that changes the API or adds a migration shows its new screens only after it is merged, deployed and (for migrations) applied. Until then, its preview may show error states for the new parts.
- **Do not** apply an unmerged migration to the staging database to make a preview work. Migrations change shared data and need review first.
- Full-stack previews (a copy of the API and a separate database per pull request) would need paid features (Render preview environments on a Pro workspace, and Supabase branching), so they are not part of this setup.
- Previews cannot sign in for now: only the exact production callback is registered (Step 4.4). Test sign-in on the main staging URL after the merge.

## Environment variable reference

| Service                | Variable                               | Secret | Where the value comes from                                                             |
| ---------------------- | -------------------------------------- | ------ | -------------------------------------------------------------------------------------- |
| Web (Vercel)           | `NEXT_PUBLIC_SUPABASE_URL`             | no     | Supabase project URL                                                                   |
| Web (Vercel)           | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | no     | Supabase publishable (or legacy anon) key; browser-safe by design                      |
| Web (Vercel)           | `NEXT_PUBLIC_API_URL`                  | no     | The Render service URL                                                                 |
| API (Render)           | `SUPABASE_URL`                         | no     | Supabase project URL (the API derives the token issuer and JWKS URL from it)           |
| API (Render)           | `DATABASE_URL`                         | yes    | Session pooler URL for `elzero_api`, with the password the owner generated in Step 3   |
| API (Render)           | `HOST`                                 | no     | `0.0.0.0`                                                                              |
| API (Render)           | `PORT`                                 | no     | Set by Render; do not set it yourself                                                  |
| API (Render, optional) | `NODE_VERSION`                         | no     | `24`, only if the build picks another Node version                                     |
| Owner's Mac only       | `MIGRATION_DATABASE_URL`               | yes    | Session pooler URL for `postgres.<project-ref>` with the database password from Step 1 |
| Owner's Mac only       | `VERIFY_DATABASE_URL`                  | yes    | The same owner URL, used only by the read-only check in Step 7                         |
| Supabase dashboard     | Google client ID and secret            | yes    | Google Cloud OAuth client; stays in Supabase                                           |
| Supabase dashboard     | GitHub client ID and secret            | yes    | GitHub OAuth app; stays in Supabase                                                    |

Not used by any hosted service: the Supabase secret (service-role) key, the legacy JWT secret, and the local-only variables (`ELZERO_API_DB_PASSWORD`, `RELEASE_FIXTURE_*`).

If a secret leaks, rotate it: a new `elzero_api` password (Step 3, then update Render), a new database password in Supabase, or a new OAuth client secret.
