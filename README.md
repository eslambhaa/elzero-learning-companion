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

Web: http://localhost:3000. API: http://127.0.0.1:3001/health (returns `{ "status": "ok" }`). Stop both with Ctrl+C. Run an individual app with `pnpm --filter @elzero/web dev` or `pnpm --filter @elzero/api dev`; build workspace dependencies first with `pnpm build` for these individual commands.

Optional examples are in `apps/web/.env.example`, `apps/api/.env.example`, and `packages/database/.env.example`. Copy them to a local `.env` file only when needed. The API reads `PORT` and `HOST` from its process environment; export them or provide them through your hosting environment. The web example uses Next.js's `.env.local` convention. The database URL is for future server-side integration and is not loaded or used by this bootstrap. Never put credentials in `NEXT_PUBLIC_` variables or commit actual env files. For Render set `HOST=0.0.0.0` and use the supplied `PORT`.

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
- `packages/database`: Drizzle/PostgreSQL connection factory; no schema or migrations yet.
- `packages/shared`: Zod contracts and TypeScript types.
- `packages/ui`: shared React components.
- `docs`: architecture notes. The PRD, technical design, and backlog in the project root are the source of truth.

See [architecture](docs/architecture.md) for the hybrid architecture and grading boundary. Tailwind/shadcn, localization, themes, auth, database schema, and deployment configuration are future work, not part of this bootstrap.

Contributors and coding agents should follow the [project and contributor guide](AGENTS.md).
