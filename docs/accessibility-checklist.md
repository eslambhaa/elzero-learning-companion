# Accessibility checklist (#40 40c)

Target: WCAG 2.2 level AA on every main page, in Arabic (RTL) and English (LTR), light and dark.

## What runs automatically

The `e2e` workflow (`.github/workflows/e2e.yml`) runs on every pull request against a local Supabase stack on the GitHub runner. Locally, see `e2e/README.md`.

| Check                                 | Where                             | What fails the run                                                                                                                                                                                                                                                       |
| ------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| axe-core rules for WCAG 2.0–2.2 A/AA  | `e2e/a11y/axe.spec.ts`            | Any `serious` or `critical` violation on a main page in `ar`/`en` × `light`/`dark`. Moderate and minor findings are listed as test annotations in the report.                                                                                                            |
| 2.5.8 Target Size (Minimum)           | `e2e/a11y/wcag22.spec.ts`         | A pointer target under 24 × 24 CSS px that is not an inline link in a sentence and fails the 24 px spacing exception (desktop 1280 px and phone 360 px). A target is the element's box, grown by an absolutely positioned `::before`/`::after` hit area when it has one. |
| Our phone rule (stricter than 2.5.8)  | `e2e/a11y/wcag22.spec.ts`         | At 360 px, a button under 44 × 44 CSS px, or a text field, select or text area under 44 px tall.                                                                                                                                                                         |
| 2.4.11 Focus Not Obscured (Minimum)   | `e2e/a11y/wcag22.spec.ts`         | A keyboard focus stop (first 60 Tab stops, then as many back with Shift+Tab) outside the viewport, or entirely covered by a sticky or fixed bar it is not part of and that is painted over it (desktop and phone).                                                       |
| Reduced motion                        | `e2e/a11y/wcag22.spec.ts`         | Any animation still running (infinite, or longer than 1 ms) with the in-app choice (`data-reduced-motion="true"`), or with only the system setting (`prefers-reduced-motion: reduce`).                                                                                   |
| Keyboard-only lesson flow (AC-17)     | `e2e/journeys/lesson.spec.ts`     | The skip link is not the first stop, or Tab and Enter alone cannot mark a lesson complete.                                                                                                                                                                               |
| Responsive, no install prompt (AC-27) | `e2e/journeys/responsive.spec.ts` | Sideways scrolling at 360 px or 1440 px, a web app manifest, or a service worker.                                                                                                                                                                                        |

Main pages: signed in as the seeded learner-a, `/dashboard`, `/roadmap`, `/roadmap/html`, `/learn/html.lesson-06`, `/assignments/html.assignment-04`, `/planner`, `/progress`, `/achievements`, `/community`, `/profile`, `/settings`, `/certificate`; signed out, `/`, `/login`, `/certificates/verify`, `/onboarding`. Learner code previews and the YouTube player run in sandboxed frames and are left out of the axe scan. The admin pages are not in the list yet (they need a seeded admin with every grant).

Automated checks find only part of the problems. The manual passes below cover what they cannot: reading order, names that make sense when spoken, live announcements, and the experience in a real screen reader.

## Manual screen-reader passes

Run each pass on the deployed staging site (or `pnpm dev:local`), signed in as a test learner, never a real account. Use the latest browser and screen reader versions available, with no extensions that change pages.

| Pass | Setup                                     |
| ---- | ----------------------------------------- |
| N1   | Windows, NVDA, Firefox or Chrome, Arabic  |
| N2   | Windows, NVDA, Firefox or Chrome, English |
| V1   | macOS, VoiceOver, Safari, Arabic          |
| V2   | iOS, VoiceOver, Safari, English, phone    |

For each pass, check:

1. Sign in, then the skip link: the first Tab stop says "Skip to main content" (or "انتقل إلى المحتوى الرئيسي") and moves to the main content.
2. Onboarding: every step's heading is announced when it appears; the language and theme radios read their group names; the saved message is announced.
3. Roadmap and a stage page: the stage list reads as a list with each stage's state ("Locked (preview only)" when locked); headings form a sensible outline.
4. A lesson: the player (or "Video unavailable here" with its two official links), then "Mark lesson complete (0 XP)"; after pressing it, "Marked complete (self-reported)" is announced.
5. Private notes: the field's label is read; "Saved", "Offline…" and the conflict choices are announced when they change.
6. An assignment: the GitHub link field reads its label and hint; the outcome ("Your link was saved as an unverified submission.") is announced.
7. Dialogs (certificate issue, search): focus moves into the dialog, Escape closes it, focus returns to the button that opened it.
8. Arabic: text is read in Arabic, numbers and links in their own direction; nothing is read twice.
9. Reduced motion on (system setting and the in-app switch): nothing moves on its own.
10. Zoom to 200 % and to 400 % (320 px wide): nothing is cut off and no sideways scroll is needed except inside code blocks.

Record each finding as an issue with the pass id, the page and the step.

## Results

| Date | Pass | Tester | Build (commit) | Result      | Issues |
| ---- | ---- | ------ | -------------- | ----------- | ------ |
|      |      |        |                | Not run yet |        |

No team member has run a screen-reader pass yet. If nobody on the team has NVDA or VoiceOver, the owner runs these passes on the owner's own devices (see `.abdy/jobs/40/spec.md`, owner-only).
