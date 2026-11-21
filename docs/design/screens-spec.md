# Elzero Learning Companion — Screen-by-Screen UI/UX & Engineering Spec

**Reference Prototype:** `prototype/index.html` (`views-learning.js` + `views-hub.js`)  
**Product Source of Truth:** `Elzero Learning Companion - PRD v1.2.md` (§4, §16, §18, §22)  
**API Reference:** `Elzero Learning Companion - Technical Design v0.1.md` (§D)

---

## Route & Screen Inventory (18 Product Routes)

| # | Route | Prototype View | Primary APIs | Required UI States | Key Acceptance Criteria |
|---|---|---|---|---|---|
| 1 | `/` | `welcome` | `GET /v1/tracks/:trackId` | Guest, Signed-in redirect/CTA | Floating M3 rounded top nav (AR/EN + Theme), `28px` Hero Card with 4 Main courses + 4 Extra icon strip, 4-stat proof strip, 3 tonal feature cards, Academy Blue CTA banner, unofficial & free disclaimer |
| 2 | `/login` | `login` | Supabase OAuth (`Google`, `GitHub`) | Centered Split-Canvas (`28px` card), Idle, Provider unavailable, Auth error | Official Google/GitHub OAuth pills, Guest browse CTA, Academy Blue track showcase, Privacy note: OAuth name/email never public |
| 3 | `/onboarding` | `onboarding` | `PATCH /v1/me/preferences` | Centered 3-step M3 Wizard (`28px` card + visual stepper), Save error + retry | Skip grants 0 progress; prior log is self-reported only (no unlock/XP); Step 1 AR/EN + Light/Dark + Timezone, Step 2 Dual Daily Goal, Step 3 Entry Path cards |
| 4 | `/dashboard` | `dashboard` | `GET /v1/progress`, `GET /v1/rewards` | New user, Active, Returning after break, Save error | Continue Learning CTA, Dual Daily Goal rings, Core vs Full Track bars, Content Update banner |
| 5 | `/roadmap` | `roadmap` | `GET /v1/tracks/:trackId` | List view, Skill Tree DAG view, Main/Extra filter, Locked Preview modal | Preview locked stages without completion; Main DAG deps vs Extra flexibility (AC-02) |
| 6 | `/roadmap/[stage]` | `stage` | `GET /v1/stages/:id` | Available, In Progress, Completed Learning, Completed Alternative, Bypassed Placement, Locked | Grouped lessons & assignments (e.g. 1–5 → 4 tasks); distinguish Elzero vs Platform additions |
| 7 | `/learn/[lesson]` | `lesson` | `GET /v1/lessons/:id`, `PUT /v1/lessons/:id/progress`, `PUT /v1/lessons/:id/notes` | Focus Mode, Embed Unavailable fallback, Notes (`saved`/`saving`/`offline`/`conflict`) | 0 XP for YouTube playback/watch; 2-device note conflict UI (AC-03, AC-12) |
| 8 | `/assignments/[id]` | `assignment` | `POST /v1/submissions`, `GET /v1/submissions/:id` | Draft, Submitted, Checking, Passed, Failed, Manual Pending, Self-reported, Grader Outage | Sandboxed code editor + GitHub URL tab; GitHub URL ≠ Passed; outage ≠ Fail (AC-05, AC-10) |
| 9 | `/assessments/[id]` | `assessment` | Stage assessment metadata | Available (External), Unavailable (Alternative Policy), Self-Reported, Verified | Link to Elzero source; never label external self-reported score as Verified (AC-06, AC-07) |
| 10 | `/placement/[stage]` | `placement` | `POST /v1/placement/:stageId/attempts`, `POST .../submit`, `GET .../result` | Intro, Live Exam (Theory+Practical), Pass, Partial Fail + 24h Cooldown, Pending Review | Composite pass `≥80` total, `≥60` theory, `≥70` practical; 24h server cooldown; atomic unlock (AC-08, AC-09, AC-18, AC-19, AC-20) |
| 11 | `/planner` | `planner` | `POST /v1/study-sessions`, `PATCH /v1/study-sessions/:id` | No plan, On track, Behind, Paused, Goal met | Explicit Focus Timer (auto-pause on hidden); Spaced Review Queue; estimated completion disclaimer |
| 12 | `/progress` | `progress` | `GET /v1/progress` | Normal, Zero denominator ("Unavailable"), Version history diff | Separate Core vs Full Track, Simple vs Weighted, Skill Evidence Matrix, Prior self-reported isolated |
| 13 | `/achievements` | `achievements` | `GET /v1/rewards` | Earned/Locked badges, Ledger entries + reversals, Streak 12h grace | Immutable XP ledger; reversed entry visible; Weekly Challenge XP only on verified pass (AC-04, AC-13, AC-21) |
| 14 | `/community` | `community` | `GET /v1/community/leaderboard`, `POST /v1/community/consent` | `<50%` Full Track (hidden/calm), `≥50%` Opt-in Invite, Active Pseudonym, Withdrawn | No invite before 50% Full Track; Pseudonym only; Friends request/block; Showcase report; instant withdraw (AC-14, AC-22, AC-25) |
| 15 | `/certificate` & `/certificates/verify/[token]` | `certificate` | `GET /v1/certificates/me`, `GET /v1/certificates/verify/:token` | Locked (Core only), Unlocked (100% Full Track), Public Link On/Off, Revoked | Single PDF per Full Track edition; unofficial disclaimer; privacy-safe public verifier (AC-23, AC-24) |
| 16 | `/profile` | `profile` | `GET /v1/me`, `GET /v1/progress` | Private default, Portfolio items (Reviewed vs Self-reported) | Private by default; GitHub link alone does not verify project quality |
| 17 | `/settings` | `settings` | `PATCH /v1/me/preferences`, `POST /v1/content-migrations` | Locale/Theme/Motion/Mascot toggles, Migration Diff modal, Export JSON, Delete confirm | Preferences persist across sessions; opt-in content migration with Diff (AC-16, AC-26) |
| 18 | `/admin` | `admin` | `POST /v1/admin/content-versions/:id/publish` | Role-gated (403 for students), Diff Review, Audit Log, Manual Review Queue | Server + DB role enforcement; versioned publish + rollback; SLA queue (AC-11, AC-15) |

---

## Layout Architecture Rules

1. **Public Shell (`/`, `/login`, `/onboarding`):** No persistent left/right app sidebar; clean top nav with brand mark, unofficial badge, and language/theme switchers. On `/login`, center the `980px` M3 Split-Canvas card (`28px` radius, `margin-block: auto`) vertically and horizontally in the viewport, pairing the OAuth form pane (Google/GitHub official SVG pills, Guest browse CTA, privacy shield box) with the Academy Blue showcase pane (4 Main course pills + 3 value highlights; stacks to 1 column below `860px`).
2. **Authenticated App Shell (All other routes):**
   - Use the authenticated shell dimensions and six-item navigation groups specified in `design-system.md` §3: 58px topbar and a 68px collapsed / 236px expanded sidebar on desktop, with a drawer below 920px.
   - Optional Companion Mascot (`F41`): Use an accessible compact launcher or reserved area; its open state must not obscure content, controls, focus, or navigation. Honor the hide preference and reduced motion; see `design-system.md` §6.
3. **Lesson Workspace Focus Mode (`/learn/[lesson]`):** Hides Sidebar, Topbar, Course Outline, and Mascot while keeping the YouTube Player, Lesson Actions, and Private Notes panel active.


## Dashboard & Lesson Refinements

- **Dashboard:** Prioritize the appropriate Continue Learning / first-step action, followed by the daily goal. Keep Core and Full progress distinct and available; style challenges, recommendations, updates, and placement prompts as secondary without removing necessary information. Display the new, active, or returning state from real learner data rather than prototype state tabs.
- **Lesson:** Keep video, the relevant lesson outline, actions, and private notes discoverable while preserving the existing Focus Mode rules. Render the bookmark icon and localized `مراجعة لاحقًا` / `Review later` label correctly; never expose the prototype's literal `IC(...)` expression.
- **Companion:** Check open, collapsed, and hidden states on dashboard and lesson at desktop and mobile widths, including keyboard focus and scrolling. Neither the launcher nor open companion may obscure interactive or essential content.
- **Copy:** Arabic labels use clear Arabic first; introduce English terms only when useful. Preserve meaning in English and keep technical terms and code legible in RTL.
