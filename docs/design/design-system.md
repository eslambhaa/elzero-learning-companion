# Elzero Learning Companion — Material Design 3 (M3) Design System

**Status:** Final Approved UI/UX Reference · **System:** Material Design 3 (M3) · **Seed Palette:** Academy Blue & Amber  
**Visual Reference:** `prototype/index.html` (19 interactive screens) · **Tokens:** `docs/design/design-tokens.json`

This document is the single source of truth for implementing `apps/web` and `packages/ui` with **Claude Code** and **Codex** using **Material Design 3 (M3)** principles.

---

## 1. Material Design 3 Color Roles & Tonal Surface Ladder

Never hardcode hex colors inside components. Always use M3 CSS custom properties (`--md-sys-color-*` and semantic aliases in `apps/web/app/styles.css`).

| M3 Role | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- |
| `primary` / `on-primary` | `#005ac1` / `#ffffff` | `#adc6ff` / `#002e69` | Filled Buttons, Primary Hero Card, Active Progress Indicator |
| `primary-container` | `#d8e2ff` (`on`: `#001a41`) | `#004494` (`on`: `#d8e2ff`) | XP Chip, Primary Tonal Banners, Avatar Surface |
| `secondary-container` | `#dbe2f9` (`on`: `#141b2c`) | `#3e4759` (`on`: `#dbe2f9`) | Active Navigation Pill, Filled Tonal Buttons, Active Segmented Tab |
| `tertiary` / `tertiary-container` | `#924c00` / `#ffdcbe` | `#ffb870` / `#6f3800` | Daily Streak Chip, 12h Grace Badges, Warning Banners |
| `error` / `error-container` | `#ba1a1a` / `#ffdad6` | `#ffb4ab` / `#93000a` | Failed Grader, Sync Conflict, Account Deletion |
| `surface` | `#faf9fd` | `#111318` | Base page background (and dark-mode canvas sheet) |
| `surface-container-lowest` | `#ffffff` | `#0c0e13` | Light-mode canvas sheet, Elevated Cards, Outlined Inputs |
| `surface-container-low` | `#f3f4fa` | `#191c22` | Unified outer shell chrome (Sidebar + Top App Bar) |
| `surface-container` | `#edeff7` | `#1d2026` | Table Headers, Nested Tonal Cards |
| `surface-container-high` | `#e7e9f2` | `#282a31` | M3 Dialogs (`28px`), Mascot Sheet |
| `outline` / `outline-variant` | `#74777f` / `#c4c6d0` | `#8e9099` / `#44474f` | Outlined Buttons, Inputs, Dividers, Card Hairlines |

---

## 2. M3 Shape Scale, Elevation & Motion

- **Shape Scale:** `xs: 4px` (Inputs, Snackbars) · `sm: 8px` (Assist Chips, Status Badges) · `md: 12px` (Brand Mark, Nav Active Tile, Tables) · `lg: 16px` (Cards, Banners) · `canvasSheet: 20px` (Inset Main Content Sheet) · `xl: 28px` (Dialogs, Hero Card, Video Stage, Tour Sheet) · `full: 9999px` (Buttons, Search Bar Pill, Segmented Buttons, Switches, Scrollbar Thumbs).
- **Elevation:** Use M3 Levels 1–3 (`--md-elev-1` on cards, `--md-elev-2` on hover/hero/video, `--md-elev-3` on M3 Dialogs, Snackbars, and Mobile Drawer).
- **Emphasized Motion:** `cubic-bezier(0.2, 0, 0, 1)` (`180ms–240ms`), disabled automatically under `prefers-reduced-motion: reduce` and `data-reduced-motion="true"`.

---

## 3. Approved Shell, Navigation & Scrollbar Architecture

1. **Inset Rounded Canvas Shell (Fixed Chrome + Inner Scroll):**
   - **Zero harsh divider lines:** Sidebar and Top App Bar share one unified soft surface (`surface-container-low`) with **no vertical border** on the sidebar, **no bottom border** on the topbar, and **no top border** on the sidebar footer.
   - **Fixed Outer Shell (`> 920px`):** Lock the authenticated outer shell (`height: 100vh; overflow: hidden`) so both the **Top App Bar (`58px`)** and **Sidebar** remain permanently fixed while main content scrolls inside its elevated rounded canvas (`border-radius: 20px`, subtle hairline border, `12px` inset padding, `overflow-y: auto; overscroll-behavior: contain;`). Reset inner container `scrollTop = 0` on route navigation.
   - **Inset Rounded Scrollbars:** Style thin, pill-rounded scrollbars with `margin-block: 16px` on the scrollbar track (`scrollbar-gutter: stable`) so scrollbars remain strictly inside the `20px` rounded frame and never touch or protrude past the rounded corners.
   - **Single Sidebar Toggle:** One clean sidebar toggle button in the Top App Bar next to the sidebar edge (never duplicated inside the sidebar header).
2. **Minimal Collapsible Sidebar (`68px` Default Collapsed ↔ `236px` Expanded):**
   - **Primary Nav (6 items in 2 groups separated by 1 hairline divider):**
     - Group 1: `Dashboard`, `Roadmap`, `Planner`
     - Group 2: `Progress`, `Achievements`, `Community (Opt-in)`
   - **Bottom-Pinned Footer:** `Settings` pinned directly above the user `Profile` avatar in both collapsed and expanded states.
   - **Inverted Negative-Space Cutout Active Icons:** The active route renders a **solid filled icon** with transparent negative-space cutouts (`fill-rule="evenodd"` / SVG `<mask>`) inside a soft `42×42px` rounded tile (`12px` radius); navigating away returns it to a soft-rounded **outline stroke icon**.
   - Below `920px`, the sidebar becomes a slide-in drawer and outer scrolling falls back gracefully to normal viewport scroll.
3. **Top App Bar (`58px`) & Live Quick Search (`⌘K`):**
   - Interactive pill Search Trigger (`38px`, `⌘K`) opening the M3 Quick Search Dialog with a rounded pill input, soft-rounded close button, live filtering across all 8 courses, lesson groups, and quick-jump routes, and `14px` rounded tonal result rows.
   - M3 Assist Chips (`8px` radius) for Streak (`tertiary-container`) & XP (`primary-container`).
   - Standard `40×40px` circular Icon Buttons for sidebar toggle, language (`AR`/`EN`), and theme toggle.
4. **Public Screens (`/`, `/login`, `/onboarding`):**
   - **Welcome (`/`):** Floating rounded M3 top nav (`20px`, brand + unofficial badge + AR/EN + theme toggle + Sign In/Start Free), `28px` Hero Card showcasing the 4 Main courses (`HTML, CSS, JavaScript, Reactjs`) + 4 Extra icon strip, 4-stat proof strip, 3 tonal feature cards, and Academy Blue CTA banner.
   - **Login (`/login`):** Minimal top bar above a vertically & horizontally centered `980px` Split-Canvas card (`28px` radius, `margin-block: auto`) pairing official Google & GitHub OAuth pill buttons, Guest browse CTA, and privacy shield box with an Academy Blue track showcase pane (stacks to 1 column below `860px`).
   - **Onboarding (`/onboarding`):** Minimal top bar above a vertically & horizontally centered `780px` 3-step M3 Wizard card (`28px` radius) with visual 3-step stepper (`1. Preferences & Timezone` → `2. Dual Daily Goal` → `3. Starting Path`), tonal field boxes, and selectable entry-path cards.

---

## 4. Iconography & Course Visual Standards

- **Strictly Soft-Rounded Icons (Zero Sharp Corners, Zero Emojis):** Every SVG icon across the entire site must use `stroke-linecap="round"`, `stroke-linejoin="round"`, soft corner radii (`rx >= 3`), and smooth curves—never sharp `<polygon>` or angular corners, and **zero emojis** anywhere in the UI.
- **Theme Toggle Icons:**
  - **Dark Mode:** Soft-rounded crescent moon with a 4-point rounded star nestled inside its inner curve.
  - **Light Mode:** Bold center circle ring surrounded by 8 short, rounded pill rays.
- **Course Ordering (Main First, Then Extra) & Custom Soft-Rounded Course Icons (`30×30px` inside `42px–54px` colored rounded tiles):**
  1. **HTML (Main):** Soft-rounded HTML5 shield with `5` (`--skill-html`)
  2. **CSS (Main):** Soft-rounded CSS3 shield with `3` (`--skill-css`)
  3. **JavaScript (Main):** Soft-rounded `JS` bottom-right monogram (`--skill-js`)
  4. **Reactjs (Main):** Soft-rounded 3-orbit React atom with center nucleus (`--skill-react`)
  5. **Command Line (Extra):** Soft-rounded terminal window with 3 header dots and `>_` prompt (`--skill-cli`)
  6. **Jest (Extra):** Soft-rounded Jest jester crown & swooping boot with 3 dots (`--skill-jest`)
  7. **TypeScript (Extra):** Soft-rounded `TS` bottom-right monogram (`--skill-ts`)
  8. **SASS (Extra):** Soft-rounded circle with flowing script `S` (`--skill-sass`)

---

## 5. RTL/LTR, WCAG 2.2 AA & PRD Guardrails

- **CSS Logical Properties ONLY:** Always use `margin-inline`, `padding-inline`, `border-inline-start`, `inset-inline`, and `text-align: start`. Force `direction: ltr; text-align: left;` on code blocks and URLs.
- **Accessibility:** Skip link on every route, `3px solid var(--focus)` focus rings, never rely on color alone for statuses, responsive down to `320px`.
- **PRD Non-Negotiables:** Unofficial attribution on site & certificate; `0 XP` on YouTube video watching; external Elzero scores & GitHub URLs are never auto-verified; no Leaderboard invite before `50% Full Track`; no PWA (`DEC-10`); no Coins/Store (`F51`) or Study Groups/Lesson Comments (`F35`).


---

## 6. Dashboard Hierarchy, Companion & Language

These refinements preserve the approved M3 visual direction and take precedence over conflicting presentation details in the static prototype. They apply to both Codex and Claude Code implementations.

- **Dashboard hierarchy:** Make Continue Learning the single strongest primary action. Keep the daily goal easy to scan as the next priority. Show Core and Full progress separately; retain their meaning and access to evidence. Give content updates, challenges, recommendations, and placement prompts quieter visual weight without hiding required actions or urgent information. A new learner should see an appropriate first step, and a returning learner a welcoming next step.
- **Companion:** The mascot is optional, unobtrusive, and dismissible. Prefer a compact, accessible launcher or a reserved layout area. Its open card or sheet must not cover essential text, controls, focus indicators, notes, or navigation at any supported viewport, zoom level, language, or theme. Reflow or close it as needed on small screens; respect the user's hide preference and reduced motion.
- **Arabic-first copy in Arabic mode:** Use natural Arabic as the primary label; add English on first mention only when it aids recognition. Examples: `اختبار تحديد المستوى (Placement)` and `وضع التركيز` for focus mode. Keep technical code and proper course names intact, preserve bidi isolation for mixed-direction text, and use consistent terminology throughout. English mode should read naturally in English.
- **Prototype-only controls and sample data:** Screen-state selectors, simulated save states, and the prototype toolbar are demonstration tools, not product UI. Render real state from authoritative data in production. Course counts and sample progress are dated examples, never fixed live claims.
- **Rendering quality:** Do not display raw template expressions, source fragments, or icon function calls in visible text or accessible names. In particular, the prototype's `مراجعة لاحقًا` control contains a literal icon expression; render a proper accessible icon and localized label instead of copying the defect.
