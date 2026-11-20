# Elzero Learning Companion

Private TypeScript monorepo bootstrapping the frontend and API for the Elzero Web School Front-End roadmap. This is an independent project; no product features are implemented yet.

## Prerequisites

- Node.js 24 and Corepack (or pnpm 11.25.0 installed separately).
- No database, Supabase account, or credentials are needed for the bootstrap checks.

## Setup and development

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

Web: http://localhost:3000. API: http://127.0.0.1:3001/health (returns `{ "status": "ok" }`). `GET /v1/me` with `Authorization: Bearer <Supabase access token>` returns the caller's profile as `{ "id": "<uuid>", "profile": { "createdAt": "<ISO date>", "updatedAt": "<ISO date>" } }`, creating the profile on the first call; a missing or invalid token gets 401 `{ "code": "unauthorized", "message": "Authentication required.", "requestId": "..." }`. Without `DATABASE_URL`, an authenticated `GET /v1/me` returns 503 `{ "code": "service_unavailable", "message": "Profile storage is not configured.", "requestId": "..." }`. Stop both with Ctrl+C. Run an individual app with `pnpm --filter @elzero/web dev` or `pnpm --filter @elzero/api dev`; build workspace dependencies first with `pnpm build` for these individual commands.

The optional `.env.example` files provide safe configuration examples. See the [environment guide](docs/environments.md) for local, staging, and production settings, secret scan verification, and the owner's required-check and provider setup.

## Checks

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

CI runs the same checks using the lockfile. `pnpm format` formats the repository.

## Layout

- `apps/web`: Next.js App Router application.
- `apps/api`: Fastify API and health check.
- `packages/database`: Drizzle/PostgreSQL connection factory, `profiles` schema, SQL migrations in `packages/database/migrations`, the per-user transaction helper and profile store, and a test-only PGlite harness (`@elzero/database/testing`).
- `packages/shared`: Zod contracts and TypeScript types.
- `packages/ui`: shared React components.
- `docs`: architecture notes. The PRD, technical design, and backlog in the project root are the source of truth.

See [architecture](docs/architecture.md) for the hybrid architecture and grading boundary. Tailwind/shadcn and deployment configuration are future work.

Contributors and coding agents should follow the [project and contributor guide](AGENTS.md).

## Database

Migrations are hand-written SQL in `packages/database/migrations`, applied with Drizzle's migrator. To apply them to a local Postgres or a Supabase project, use the owner (`postgres`) connection string; never the API's `DATABASE_URL`:

```sh
MIGRATION_DATABASE_URL=postgres://... pnpm --filter @elzero/database db:migrate
```

The script exits with an error when `MIGRATION_DATABASE_URL` is missing. CI never runs it. The profile isolation tests run on an in-memory PGlite database with a small Supabase stand-in, so they need no credentials or network database. Run them with `pnpm test`, or individually with `pnpm --filter @elzero/database test` (database-level RLS) and `pnpm --filter @elzero/api test` (API-level). Build workspace dependencies with `pnpm build` before the API tests.

## Web shell verification

Visit `/`, `/dashboard`, and `/roadmap`. The latter two are placeholders. Use the language and appearance controls to switch Arabic/RTL and English/LTR and light/dark. Navigate between routes, reload, and open a direct route to verify both browser preferences persist independently. On mobile and desktop, use Tab to reach the skip link, navigation, and controls; verify visible focus and the active page. Preferences are stored in same-site cookies and are not synced between devices.

## Auth verification

Without Supabase configuration, every page shows a "Sign in" link, and both buttons on `/login` return to `/login` with a "Sign-in is not available" message. With real configuration (see the [environment guide](docs/environments.md#authentication-setup)), the owner checks that Google and GitHub sign-in land on `/dashboard`, that the header shows "Signed in", that sign-out returns to `/`, and that `/v1/me` accepts a real access token and rejects a modified one.
