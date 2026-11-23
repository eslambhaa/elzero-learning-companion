# Project and contributor guide

This guide applies to people and coding agents working on Elzero Learning Companion, an independent companion for Elzero Web School's Front-End roadmap.

## Sources and setup

- [PRD v1.2](Elzero%20Learning%20Companion%20-%20PRD%20v1.2.md), [Technical Design v0.1](Elzero%20Learning%20Companion%20-%20Technical%20Design%20v0.1.md), and [Development Backlog v0.1](Elzero%20Learning%20Companion%20-%20Development%20Backlog%20v0.1.md) are the project sources of truth. Distinguish approved decisions from proposals and open decisions.
- For UI/UX implementation, follow the approved design reference in `docs/design/` ([design tokens](docs/design/design-tokens.json), [design system](docs/design/design-system.md), [screens spec](docs/design/screens-spec.md), and [agent handoff](docs/design/agent-handoff.md)) and the clickable visual prototype in `prototype/index.html` (do not import `prototype/` files into `apps/web`).
- Follow the [README](README.md) for setup and checks, and [architecture notes](docs/architecture.md) for service boundaries.

## Workspace and architecture

- `apps/web`: Next.js App Router frontend and user interface. The shared shell and preferences live in `apps/web/app`; see the README web shell verification steps for browser checks.
- `apps/api`: separate Fastify REST API, intended for Render; server-side business logic and authorization belong here.
- `packages/database`: Drizzle access to Supabase PostgreSQL; Supabase Auth provides authentication.
- `packages/shared`: shared TypeScript types and Zod contracts; validate at API boundaries.
- `packages/ui`: shared React components. `docs` holds supporting documentation.

The grading worker must be a separate isolation boundary. Its hosting, isolation design and cost remain open decisions (see the proposal in [docs/grading-worker.md](docs/grading-worker.md)); no untrusted learner code may run in the API process or on developer machines. The product is responsive web, with no PWA. Implement Arabic and English, RTL/LTR, theme, responsive and accessible behavior when those capabilities are in scope.

## Security and owner review

- Keep credentials and secrets out of commits, logs, prompts and client code, including `NEXT_PUBLIC_` variables. `.env.example` files contain only safe examples or placeholders.
- Follow the [environment guide](docs/environments.md) for environment boundaries, secret scan verification, and the owner's required-check and provider setup.
- Validate untrusted input at API boundaries with Zod. Enforce authentication and ownership or role checks on the server; do not trust client-side progress or authorization decisions. When data access changes, verify isolation with applicable RLS and authorization tests.
- Escalate changes to approved scope or architecture; security-sensitive work including authentication, authorization, RLS, grading, secrets and deployment; costs or paid services; privacy, rights and public release; and product-facing design decisions without an approved reference.
- Do not present the platform or certificates as officially issued by Elzero Web School.

## Changes and definition of done

Keep each change scoped to its issue. Follow the existing TypeScript configuration, ESLint rules and Prettier settings; update affected documentation and add tests appropriate to changed behavior. Review the diff and ensure no secrets are included.

Run the CI-equivalent checks from the repository root:

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

For backend changes, apply the relevant requirements in [Technical Design §I](Elzero%20Learning%20Companion%20-%20Technical%20Design%20v0.1.md#i-definition-of-done-for-a-backend-task): document contracts and validation, verify authorization and data isolation, exercise relevant failure and duplicate paths, assess migration safety, and provide review and staging evidence as applicable. Do not claim completion of checks or deployment that did not occur.

In the pull request, describe the problem and changes, list verification and results, identify remaining risks or limitations, and link the issue. Obtain the appropriate review and owner decisions before merging.
