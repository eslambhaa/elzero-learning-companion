# Project notes for Abdy's team

## Project

Elzero Learning Companion is an independent learning companion for the Elzero
Web School Front-End roadmap. The source of truth is PRD v1.2, Technical Design
v0.1 and Development Backlog v0.1 in the repository root.

## Development and checks

- Use Node.js 24 and pnpm 11.25.0.
- Install with `pnpm install --frozen-lockfile`.
- Run locally with `pnpm dev`; web defaults to port 3000 and API to 3001.
- Run `.abdy/checks.sh` before review.
- Use the assigned port when running a web server for a Abdy job.

## Architecture and rules

- Keep Next.js web and Fastify API as separate applications.
- Supabase provides PostgreSQL and Auth; use Drizzle for database access.
- Validate API boundaries with Zod. Authorization and progress decisions
  belong on the server.
- Never run untrusted learner code in the API process or on the developer's
  machine. A grading worker requires separate isolation and security review.
- No PWA. Support Arabic and English, RTL/LTR, responsive layouts and
  accessibility as those features are implemented.
- Never commit credentials or expose server secrets in browser variables.
- Do not present the platform or its certificates as officially issued by
  Elzero Web School.

## Always escalate to the owner

- Changes to approved product requirements or architecture.
- Security-sensitive changes, including authentication, authorization, RLS,
  grading isolation, secrets and deployment.
- Changes affecting cost, paid services, privacy, content rights or public
  release.
- Product-facing design decisions without an approved reference.

## Reviewer focus

- Security: ownership checks, data isolation, server-side validation, secrets
  and the boundary around untrusted code.
- UI and UX: Arabic/English, RTL/LTR, keyboard access, responsive behavior,
  and clear loading, empty and error states.

## Conventions learned so far

- PR bodies must contain `Closes #<n>`.
- CI runs gitleaks: never put long literals next to names containing
  key/token/secret (hold them in a differently named variable). Never touch
  `.github/security/gitleaks-historical.ignore`; don't rely on `gitleaks:allow`.
- Anything touching migrations, auth, RLS or grading isolation goes to the owner.
