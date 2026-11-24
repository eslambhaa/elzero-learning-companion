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
- Live checks (Hana/QA) use the local Supabase stack: `supabase start`,
  `pnpm local:migrate`, `pnpm local:api-role`, `pnpm local:seed`,
  `pnpm dev:local`, `pnpm test:local-rls` (docs/environments.md).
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

## Decisions

- #79: Figma file (zfiOYRdrXO45eCx3QWgnYj; nodes 2:8304 welcome, 2:8476 login, 2:8576 onboarding) is the primary visual reference; the prototype and docs/design/screens (PR #88) are secondary. Check Arabic, English, light, dark. Say what Figma lacks (e.g. mobile sizes). (owner · 2026-11-22)
- #79: Download and wire Figma icons/assets locally; do everything not needing Supabase; real auth/save tests need the Supabase test env, so name them, and use isolated test data for the rest. (owner · 2026-11-22)
- #93: Secret-scan false positives: hold fixture values in a variable not named key (`const group = ...`), rewrite branch history so no commit has the flagged lines. (owner · 2026-11-23)
- #17: Every required item weighs 1 until official weights are published; Core/Full totals count lessons, assignments and quizzes; history is out of the first slice. (owner · 2026-11-23)
- #15: Keep the last 20 revisions per learner per lesson, delete older ones automatically; review-later is a private per-lesson flag stored with the note, in scope. (owner · 2026-11-23)
- #14: Video comes from each course's YouTube playlist by lesson position, no per-lesson URLs; full /learn/[lesson] design in scope; Command Line playlist ID must be verified; Reactjs shows the "video unavailable" state with the official elzero.org link. (owner · 2026-11-22)
- #9: Factory may fetch public elzero.org pages and playlists; store only titles, kind, order, original link (no video or lesson text); first job covers the HTML course only. (owner · 2026-11-21)

## Owner decisions (Abdy)

- 2026-11-23: Placement/stage assessment attempt cap = 3 attempts (owner). In scope for #26 alongside the 24h cooldown. Behaviour after the 3rd failed attempt: not yet decided.
