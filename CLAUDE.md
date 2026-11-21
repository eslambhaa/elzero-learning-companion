# Claude Code Guide — Elzero Learning Companion

This repository is **Elzero Learning Companion**, an independent, free, unofficial web companion for Elzero Web School's Front-End roadmap. Read `AGENTS.md` alongside this file; both share the same architecture, security, and verification standards.

## Sources of Truth

1. `Elzero Learning Companion - PRD v1.2.md` (business rules & acceptance criteria `AC-01`–`AC-28`)
2. `Elzero Learning Companion - Technical Design v0.1.md` (API contracts, DB/RLS, isolated grading boundary)
3. `Elzero Learning Companion - Development Backlog v0.1.md` (issue breakdown)
4. **Approved UI/UX Design Reference (`docs/design/` & `prototype/`):**
   - `docs/design/design-tokens.json` — Material Design 3 (M3) Academy Blue & Amber tokens (Light & Dark), layout dimensions, Main-first course order, and icon specs
   - `docs/design/design-system.md` — Inset Rounded Canvas Shell, fixed header & sidebar, inset scrollbars, RTL/LTR logical CSS, WCAG 2.2 AA, and soft-rounded iconography
   - `docs/design/screens-spec.md` & `docs/design/student-journey.md` — all 18 production routes and end-to-end student journey gates
   - `docs/design/agent-handoff.md` — vertical slice order (`Slice A`–`Slice G`) and verification gate
   - `prototype/index.html` — clickable approved visual prototype (**reference only; never import `prototype/` files into `apps/web` or `packages/ui`**)

## Approved UI/UX Non-Negotiables

- **Design System:** Material Design 3 (M3) with Academy Blue (`#005ac1` light / `#adc6ff` dark) & Warm Amber tertiary. Never hardcode hex values inside components.
- **Shell:** Borderless unified `surface-container-low` outer chrome, fixed `58px` Top App Bar, fixed collapsible Sidebar (`68px` collapsed default ↔ `236px` expanded) with a single topbar toggle, `20px`-rounded inner-scrollable main canvas sheet with inset rounded scrollbars (`margin-block: 16px` on track), and inner scroll reset on route change.
- **Sidebar & Icons:** 6 primary items in 2 groups separated by 1 hairline divider (`Dashboard, Roadmap, Planner` | `Progress, Achievements, Community`) + `Settings` pinned at the bottom above the user avatar. Active route uses inverted negative-space filled icons; inactive routes use soft-rounded outline stroke icons. Strictly soft-rounded corners across all icons (zero sharp corners, zero emojis).
- **Courses:** Ordered Main first (`HTML, CSS, JavaScript, Reactjs`), then Extra (`Command Line, Jest, TypeScript, SASS`), using the 8 custom soft-rounded SVG course icons (`30×30px` in `42px–54px` tiles).
- **Public Screens:** Floating M3 Welcome (`/`), centered `980px` Split-Canvas Login (`/login`), and centered `780px` 3-step M3 Onboarding Wizard (`/onboarding`) matching `prototype/views-learning.js`.
- **PRD Guardrails:** Always display unofficial attribution; `0 XP` on YouTube watching; never auto-verify external Elzero scores or GitHub URLs; enforce `≥ 50% Full Track` Community gate and `100% Full Track` Certificate gate on `apps/api`; no PWA (`DEC-10`), no Coins/Store (`F51`), no Study Groups/Lesson Comments (`F35`).

## Workspace & Commands

- `apps/web` — Next.js App Router frontend
- `apps/api` — Fastify REST API (all server-side business logic & authorization)
- `packages/database` — Drizzle ORM + Supabase PostgreSQL
- `packages/shared` — Shared TypeScript types & Zod schemas
- `packages/ui` — Shared React UI primitives

Before finishing any task or PR, run from the repository root:

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```
