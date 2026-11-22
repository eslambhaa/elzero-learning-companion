# Agent Implementation Handoff — Claude Code & Codex

This playbook defines how **Claude Code** (`CLAUDE.md`) and **Codex** (`AGENTS.md`) translate the final approved UI/UX prototype (`prototype/`) and design specs (`docs/design/`) into production TypeScript/React code inside `packages/ui` and `apps/web`.

The owner-designated [Figma file](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=0-1) is the primary visual reference. The [prototype screen index](screens/README.md) documents the earlier prototype as historical supporting evidence; it does not override Figma or imply that illustrated product capabilities are implemented.

---

## 1. Source-of-Truth Hierarchy

When implementing any frontend or full-stack issue, read in this order:
1. `Elzero Learning Companion - PRD v1.2.md` (business rules & acceptance criteria `AC-01`–`AC-28`)
2. `Elzero Learning Companion - Technical Design v0.1.md` (API contracts, DB/RLS, grading boundary)
3. `docs/design/design-tokens.json` & `docs/design/design-system.md` (approved **M3 Academy Blue & Amber** tokens, Inset Rounded Canvas Shell, soft-rounded iconography, RTL/LTR & WCAG 2.2 AA rules)
4. `docs/design/screens-spec.md`, `docs/design/student-journey.md`, and `prototype/` (`index.html`, `styles.css`, `data.js`, `app.js`, `views-learning.js`, `views-hub.js`) as the visual & interactive reference, subject to the refinements in `design-system.md` §6 and `screens-spec.md`

> **Important:** `prototype/` is a standalone static design reference only. Never import files from `prototype/` into `apps/web` or `packages/ui`. Rebuild components cleanly in TypeScript/React inside `packages/ui` and `apps/web`.

---

## 2. Approved Design Checklist

- **Shell:** Borderless unified `surface-container-low` outer chrome with fixed **Top App Bar (`58px`)** and fixed collapsible **Sidebar (`68px` default collapsed ↔ `236px` expanded)**; main page content scrolls inside an inset `20px`-rounded canvas sheet with **inset rounded scrollbars (`margin-block: 16px`)** that never clip the rounded corners, resetting `scrollTop = 0` on route change.
- **Sidebar Structure:** 6 primary items in 2 groups separated by 1 hairline divider (`Dashboard, Roadmap, Planner` | `Progress, Achievements, Community`) + **`Settings` pinned at the bottom** directly above the profile avatar; single sidebar toggle in the Top App Bar.
- **Icons:** Strictly soft-rounded corners (`stroke-linecap="round"`, `stroke-linejoin="round"`, zero sharp vertices, zero emojis); active sidebar items use **inverted negative-space filled icons**, inactive items use **outline stroke icons**; custom Dark Mode (crescent + 4-point star) and Light Mode (bold ring + 8 short pill rays) icons.
- **Courses:** Ordered **Main first (1. HTML, 2. CSS, 3. JavaScript, 4. Reactjs)** then **Extra (5. Command Line, 6. Jest, 7. TypeScript, 8. SASS)**, each with its custom `30×30px` soft-rounded SVG course icon inside a `42px–54px` colored rounded tile.
- **Quick Search (`⌘K`):** Live-filtering M3 modal with pill search bar, soft close button, grouped course + quick-jump results, and clean empty state.
- **Public Screens (`/`, `/login`, `/onboarding`):**
  - **Welcome (`/`):** Floating `20px` M3 top nav, `28px` Hero Card with 4 Main courses + 4 Extra icon strip, 4-stat proof strip, 3 tonal feature cards, and Academy Blue CTA banner.
  - **Login (`/login`):** Vertically & horizontally centered `980px` M3 Split-Canvas card (`28px` radius) with official Google/GitHub OAuth pill buttons, Guest browse CTA, privacy shield box, and Academy Blue showcase pane.
  - **Onboarding (`/onboarding`):** Vertically & horizontally centered `780px` 3-step M3 Wizard card (`28px` radius) with visual stepper, tonal preference/goal boxes, and selectable entry-path cards.
- **Dashboard and companion:** Follow `design-system.md` §6 and `screens-spec.md` refinements for visual hierarchy, non-obstructive mascot, and Arabic-first copy. These refinements override conflicting prototype presentation details.
- **Prototype defects and controls:** Do not reproduce literal code in visible labels (including the lesson bookmark icon defect), demo state selectors, or sample data as live product behavior.

---

## 3. Recommended Vertical Slice Order (PRD §19)

Work sequentially (one slice / issue per PR; do not run Claude Code and Codex concurrently on the same branch on an 8GB RAM Mac):

1. **Slice A — Design Tokens, Icon Set, Shared Primitives & Inset Rounded App Shell**
   - Keep `apps/web/app/styles.css` aligned with `docs/design/design-tokens.json` (M3 Academy Blue & Amber, light/dark, inset rounded scrollbars).
   - Build core primitives in `packages/ui`: `Button`, `Card`, `StatusBadge`, `CourseBadge` (with the 8 soft-rounded course SVGs), `Banner`, `ProgressBar`, `ProgressRing`, `SegmentedTabs`, `ModalDialog`, `Switch`, `AppIcon` (outline + inverted-fill nav pairs + custom theme icons).
   - Upgrade `apps/web/app/shell.tsx` to the approved Inset Rounded Canvas Shell (fixed header & sidebar, `68px`↔`236px` rail, bottom-pinned Settings, live `⌘K` Quick Search modal, cookie-persisted AR/RTL, EN/LTR, Light/Dark, Reduced Motion).
   - Implement `/`, `/login`, and `/onboarding`.
2. **Slice B — Roadmap (Main-First Ordering), Stage Details & Lesson Workspace**
   - Implement `/roadmap` (List + Skill Tree DAG toggle, Main/Extra filter, Locked Preview modal, Main-first course ordering).
   - Implement `/roadmap/[stage]` (lesson groups with grouped assignments, Elzero vs Platform requirement labels).
   - Implement `/learn/[lesson]` (3-pane desktop layout, Focus Mode, YouTube embed + unavailable fallback, 0 XP watch notice).
3. **Slice C — Notes Sync, Progress & Content Versioning**
   - Wire Private Notes auto-save, offline local draft, and 2-device conflict resolution UI in `/learn/[lesson]`.
   - Implement `/progress` (Core vs Full Track, Simple vs Weighted, Skill Evidence Matrix).
   - Implement Content Migration Diff modal (`v1.2 → v1.3`) in `/dashboard` and `/settings`.
4. **Slice D — Assignments, Sandbox Editor & Review States**
   - Implement `/assignments/[id]` (Code editor UI + GitHub submission tab + Rubric + all submission states).
   - Untrusted code execution MUST stay isolated in the separate grading worker boundary, never inside `apps/api` or local dev machines.
5. **Slice E — Official Assessments & Placement Exam**
   - Implement `/assessments/[id]` (official link, alternative completion fallback, honest self-reported status).
   - Implement `/placement/[stage]` (Intro with 80/60/70 rules, Theory+Practical exam UI, Pass/Partial-Fail+24h Cooldown/Pending-Review results).
6. **Slice F — Planner, Timer, Streak & Gamification**
   - Implement `/planner` (explicit Focus Timer with visibility auto-pause, weekly schedule, Spaced Review Queue).
   - Implement `/achievements` (Badges, 10/25/50/100% milestones, Immutable XP Ledger with reversals, 12h Streak grace, Weekly Challenges).
7. **Slice G — Community, Certificate, Profile, Settings & Admin**
   - Implement `/community` with server-enforced `≥ 50% Full Track` gate, explicit opt-in pseudonym flow, Friends, Showcase, and instant withdrawal.
   - Implement `/certificate` & `/certificates/verify/[token]` (Full-Track-only PDF, unofficial disclaimer, privacy-safe verifier).
   - Implement `/profile`, `/settings` (export + deletion flow), and role-gated `/admin` (Diff review, Publish/Rollback, Manual Review Queue).

---

## 4. Ready-to-Copy Starter Prompts for Claude Code & Codex

### Prompt 1 — Start Slice A (App Shell, Tokens, Icons & Quick Search)

```text
Read CLAUDE.md / AGENTS.md, docs/design/design-tokens.json, docs/design/design-system.md, and docs/design/agent-handoff.md.
Inspect prototype/index.html, prototype/styles.css, prototype/data.js, and prototype/app.js as a visual reference, with the refinements in docs/design/design-system.md §6 and docs/design/screens-spec.md taking precedence (do NOT import from prototype/).

Implement Slice A in packages/ui and apps/web:
1. Build shared M3 primitives and the strictly soft-rounded SVG icon set (outline + inverted-fill active nav icons, custom dark/light theme icons, and the 8 course icons).
2. Upgrade apps/web/app/shell.tsx and apps/web/app/styles.css to the approved Inset Rounded Canvas Shell:
   - Borderless unified surface-container-low outer chrome, fixed 58px Top App Bar, fixed collapsible Sidebar (68px default <-> 236px expanded), single topbar sidebar toggle.
   - 6 primary nav items in 2 groups + Settings pinned at the bottom above the profile avatar.
   - 20px rounded inner-scrollable main canvas sheet with inset rounded scrollbars (margin-block: 16px) and scrollTop reset on route change.
   - Live-filtering Quick Search modal (Cmd/Ctrl+K).
3. Preserve AR/RTL, EN/LTR, Light/Dark, Reduced Motion, and WCAG 2.2 AA compliance.
4. Run and report: pnpm format:check, pnpm lint, pnpm typecheck, pnpm test, pnpm build.
```

### Prompt 2 — Implement Any Subsequent Slice (B through G)

```text
Implement [Slice B / C / D / E / F / G — Screen Names] in apps/web (and shared components in packages/ui).
Follow:
- Elzero Learning Companion - PRD v1.2.md ([relevant section & AC IDs])
- docs/design/design-tokens.json & docs/design/design-system.md (M3 Academy Blue & Amber, soft-rounded icons, zero emojis, CSS logical properties)
- docs/design/screens-spec.md and prototype/[views-learning.js or views-hub.js] for layout, Main-first course ordering, and interactive states; apply the documented refinements rather than copying prototype defects or simulation controls.

Constraints:
- No hardcoded colors; use M3 CSS variables/tokens.
- Enforce all authorization, gating (50% Community / 100% Certificate), and progress rules server-side via apps/api.
- Do not modify prototype/ or add PWA/service workers.
- Run and report: pnpm format:check, pnpm lint, pnpm typecheck, pnpm test, pnpm build.
```

---

## 5. Verification Gate Before Merging Any UI PR

- [ ] Both **Arabic (`dir="rtl"`)** and **English (`dir="ltr"`)** verified with zero layout clipping or flipped arrows.
- [ ] Both **Light** and **Dark** themes verified against M3 Academy Blue & Amber tokens.
- [ ] Fixed Top App Bar & Sidebar verified with inner-scrollable `20px` canvas sheet and inset rounded scrollbars (no scrollbar touching rounded corners).
- [ ] All icons verified soft-rounded with zero sharp corners and zero emojis; active sidebar icon shows inverted negative-space fill and Settings stays pinned at the bottom.
- [ ] Keyboard navigation (`Tab`, `Shift+Tab`, `Cmd/Ctrl+K`, `Escape` on modals) and visible focus rings verified.
- [ ] Mobile viewport (`320px`) checked with zero horizontal overflow.
- [ ] `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` all pass.

- [ ] Dashboard emphasizes the next learning step and daily goal; Core and Full progress remain distinct and secondary items remain accessible.
- [ ] Companion launcher and open/hidden states never cover essential content, controls, or focused elements at desktop, 320px mobile, and zoomed layouts.
- [ ] Arabic copy uses consistent Arabic-first labels; mixed-direction technical text remains readable.
- [ ] No raw template expressions appear in visible or accessible labels; prototype-only controls and sample numbers are not shipped as live behavior.
