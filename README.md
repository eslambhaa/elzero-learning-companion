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

Web: http://localhost:3000. API: http://127.0.0.1:3001/health (returns `{ "status": "ok" }`). `GET /v1/me` with `Authorization: Bearer <Supabase access token>` returns the caller's profile as `{ "id": "<uuid>", "profile": { "createdAt": "<ISO date>", "updatedAt": "<ISO date>" } }`, creating the profile on the first call; a missing or invalid token gets 401 `{ "code": "unauthorized", "message": "Authentication required.", "requestId": "..." }`. Without `DATABASE_URL`, an authenticated `GET /v1/me` returns 503 `{ "code": "service_unavailable", "message": "Profile storage is not configured.", "requestId": "..." }`.

The caller's private preferences live at `/v1/me/preferences`, scoped only by the verified token; any user id in the query, body or headers is ignored or rejected:

- `GET /v1/me/preferences` returns `{ "locale": "ar" | "en" | null, "theme": "light" | "dark" | null, "timeZone": "<IANA zone>" | null, "dailyMinutesGoal": <integer> | null, "dailyTasksGoal": <integer> | null, "onboardingCompletedAt": "<ISO date>" | null }`. Before the first `PATCH` every field is `null`; `GET` never creates a row.
- `PATCH /v1/me/preferences` takes a JSON object with at least one of `locale`, `theme`, `timeZone` (a valid IANA zone such as `Africa/Cairo`; UTC offsets such as `+02:00` are rejected), `dailyMinutesGoal` (whole minutes, 5–480), `dailyTasksGoal` (whole tasks, 1–20) and `completeOnboarding: true`. It changes only the fields sent and returns the updated preferences. `completeOnboarding` sets `onboardingCompletedAt` once and keeps the first time, so repeating the same `PATCH` returns the same body. The goal bounds are provisional and await owner review.
- An empty, malformed, non-JSON or unknown-key body (including `userId`) gets 400 `{ "code": "invalid_request", "message": "The request is invalid.", "requestId": "...", "details": [{ "path": "dailyMinutesGoal", "code": "too_small" }] }`; `details` lists only field paths and validation codes, never the values sent.
- A missing or invalid token gets the same 401 as `/v1/me`. Without `DATABASE_URL`, both routes return the same 503 as `/v1/me`; a storage failure returns 500 `{ "code": "internal_error", "message": "Something went wrong.", "requestId": "..." }` and is logged only.

`PUT /v1/lessons/:id/progress` marks a lesson in the published Front-End version as complete for the verified caller. It requires an `Idempotency-Key` header (8–128 characters of `A-Z`, `a-z`, `0-9`, `_` and `-`) and the JSON body `{ "status": "completed" }`; unknown keys such as `userId` are rejected. The server records the completion only when the lesson's stage is available to the caller, and returns 200 `{ "lessonId": "<uuid>", "progress": { "status": "completed", "evidenceSource": "self_report", "verificationStatus": "unverified", "completedAt": "<ISO date>" }, "stageAccess": { "state": "available" } }`. A completion is self-reported and unverified: it awards no XP, sets no stage outcome and unlocks no stage. Repeating the request, with the same key or a new one, returns the same body and keeps one record. Errors use the problem shape above: 400 `invalid_request` for a non-UUID id, a missing or invalid key, or an invalid body; 401 `unauthorized`; 403 `stage_locked` or `stage_access_unknown`; 404 `lesson_not_found` for anything that is not a lesson in the published Front-End version; 409 `idempotency_key_reused` when the caller used the key for another lesson; 503 `service_unavailable` without `DATABASE_URL`; and 500 `internal_error`. Refused requests store nothing.

`GET /v1/lessons/:id` returns a lesson for the lesson page. `:id` is the lesson's item key, such as `html.lesson-07`, not a UUID. A 200 body is `{ "lesson": { "key", "number", "titleAr", "titleEn", "sourceUrl" }, "course": { "key", "titleAr", "titleEn" }, "video": { "playlistId", "index" } | null, "outline": [{ "key", "number", "titleAr", "titleEn" }], "previousKey", "nextKey" }`, with no item, stage or version ids. `number` is the 1-based position among the course's lessons (assignments are not counted), `sourceUrl` is the lesson's elzero.org page or null, and `previousKey` and `nextKey` are null at the course's first and last lesson. `video` is worked out on the server from an owner-approved course playlist map in `apps/api/src/lesson-videos.ts` (HTML, CSS, JavaScript, Sass, TypeScript and Jest); `index` is the lesson number. Command Line and Reactjs have no video (`video` is null) until a real, embeddable Command Line playlist is confirmed. The lesson is served when the caller's stage access is `available` or `unknown`, because no prerequisite rules are reviewed yet, and refused only when it is `locked`. Errors use the problem shape above: 401 `unauthorized`; 403 `stage_locked` with no lesson data; 404 `lesson_not_found` for a malformed or unknown key, an assignment, or an item outside the published Front-End version; 503 `service_unavailable` without `DATABASE_URL`; and 500 `internal_error`. The web page `/learn/[lesson]` plays the cued playlist video with YouTube's IFrame Player API and shows a "video unavailable here" state with the official links when the video is missing, the script or player fails, or the browser is offline. Watching a video earns 0 XP and does not count as progress, and no player event or watch time is sent to any server.

`GET /v1/lessons/:id/notes` returns the caller's private note for a lesson, and `PUT /v1/lessons/:id/notes` saves it. `:id` is the lesson's item key, as on `GET /v1/lessons/:id`. A 200 body is `{ "note": { "text", "version", "reviewLater", "updatedAt" } }`; a lesson without a note returns `{ "note": { "text": "", "version": 0, "reviewLater": false, "updatedAt": null } }`. `PUT` takes the JSON body `{ "text": "...", "reviewLater": false, "baseVersion": 0 }`, where `text` is at most 20000 characters with no NUL (an empty string clears the note) and `baseVersion` is the version the caller last received; unknown keys such as `userId` or `version` are rejected. When the server holds a different version, it returns 409 `note_conflict` with `details: { "note": <the server note> }` and overwrites nothing. An identical save changes nothing; any other accepted save increases `version` by one. The server keeps the last 20 text revisions of each note; they are not exposed by any route. Like lesson reads, notes are served when stage access is `available` or `unknown` and refused only when `locked`. Errors: 400 `invalid_request` for an invalid or non-JSON body, with `details` listing only paths and codes; 401 `unauthorized`; 403 `stage_locked`; 404 `lesson_not_found` for a malformed or unknown key, an assignment, or an item outside the published Front-End version; 409 `note_conflict`; 503 `service_unavailable` without `DATABASE_URL`; and 500 `internal_error`. Note text is never logged. The lesson page autosaves the note, keeps a per-learner local draft until the server accepts it, shows both versions on a conflict, and has a Review later toggle that shows the saved flag.

`GET /v1/assignments/:id` returns an assignment of the published Front-End version with its official Elzero group. `:id` is the assignment's item key, such as `css.assignment-01`, not a UUID. A 200 body is `{ "assignment": { "key", "titleAr", "titleEn", "source": { "url", "sourceName", "retrievedOn", "attributionNote" } | null }, "course": { "key", "titleAr", "titleEn" }, "group": { "key", "position", "titleAr", "titleEn", "firstLesson", "lastLesson" } | null, "latestSubmission": <submission> | null }`, with no item, stage or version ids. `source` is the assignment's elzero.org page, `group` is null only for versions published before migration 0011, and `latestSubmission` is the caller's newest attempt in that version. Like lessons, it is served when stage access is `available` or `unknown` and refused only when `locked`. Errors: 401 `unauthorized`; 403 `stage_locked` with no assignment data; 404 `assignment_not_found` for a malformed or unknown key, a non-assignment item, or an item outside the published Front-End version; 503 `service_unavailable` without `DATABASE_URL`; and 500 `internal_error`.

`POST /v1/submissions` submits a GitHub link for an assignment for the verified caller. It requires an `Idempotency-Key` header (the same format as lesson progress) and the JSON body `{ "assignmentKey": "css.assignment-01", "githubUrl": "https://github.com/<owner>/<repo>" }`; unknown keys such as `userId`, `status` or `verificationStatus` are rejected. Only `https://github.com/<owner>/<repo>` links, optionally followed by a path such as `/tree/main/src`, are accepted: no other scheme or host (including `www.github.com`, `gist.github.com` and `github.io`), user info, port, query, fragment, whitespace, backslash, dot segment or more than 500 characters. The server lowercases the scheme and host and removes one trailing slash; it never fetches, clones or runs the link. A 201 body is `{ "submission": { "id": "<uuid>", "assignmentKey", "status": "submitted", "evidenceSource": "github_url", "verificationStatus": "unverified", "githubUrl", "submittedAt": "<ISO date>" } }`. A submission is self-reported and unverified: nobody reviews it yet, it awards no XP, sets no stage outcome and unlocks no stage. It is refused unless the caller's stage access is `available`; because imports write no prerequisite rules yet, that currently means every real stage is refused with `stage_access_unknown`. Repeating a request with the same key and body returns the same submission; a new key records a new attempt and keeps earlier ones. Errors: 400 `invalid_request` for a missing or invalid key, an invalid or non-JSON body, or a rejected URL, with `details` listing only paths and codes; 401 `unauthorized`; 403 `stage_locked` or `stage_access_unknown`; 404 `assignment_not_found`; 409 `idempotency_key_reused` when the caller used the key for another assignment or URL; 503 `service_unavailable`; and 500 `internal_error`. Refused requests store nothing.

`GET /v1/submissions/:id` returns 200 `{ "submission": <submission> }` to the learner who created it, including after its content version is archived. A malformed id, an unknown id and another learner's id all get the same 404 `submission_not_found`. Other errors: 401 `unauthorized`, 503 `service_unavailable` and 500 `internal_error`.

Stop both with Ctrl+C. Run an individual app with `pnpm --filter @elzero/web dev` or `pnpm --filter @elzero/api dev`; build workspace dependencies first with `pnpm build` for these individual commands.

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
- `packages/database`: Drizzle/PostgreSQL connection factory, `profiles` and `user_preferences` schemas, the content registry schemas (`tracks`, `content_versions`, `stage_versions`, `content_items` and `source_links`), SQL migrations in `packages/database/migrations`, the per-user transaction helper, the profile and preference stores, and a test-only PGlite harness (`@elzero/database/testing`).
- `packages/shared`: Zod contracts and TypeScript types.
- `packages/ui`: shared React components.
- `content`: the reviewed Front-End roadmap inventory (`front-end-development.inventory.json`) and its README.
- `docs`: architecture notes. The PRD, technical design, and backlog in the project root are the source of truth.

See [architecture](docs/architecture.md) for the hybrid architecture and grading boundary. Tailwind/shadcn and deployment configuration are future work.

Contributors and coding agents should follow the [project and contributor guide](AGENTS.md).

## Database

Migrations are hand-written SQL in `packages/database/migrations`, applied with Drizzle's migrator. To apply them to a local Postgres or a Supabase project, use the owner (`postgres`) connection string; never the API's `DATABASE_URL`:

```sh
MIGRATION_DATABASE_URL=postgres://... pnpm --filter @elzero/database db:migrate
```

The script exits with an error when `MIGRATION_DATABASE_URL` is missing. CI never runs it. `0000_profiles` creates `public.profiles` and the `elzero_api` role; `0001_user_preferences` creates `public.user_preferences` (locale, theme, time zone, daily minutes and tasks goals, and the onboarding completion time) with the same forced row level security: each user can select, insert and update only their own row, nobody can delete, and `anon` has no access. The database checks only that goals are positive, so the provisional upper bounds in the API contract can change without a migration. `0002_content_registry` creates the versioned content registry: `public.tracks`, `public.content_versions`, `public.stage_versions`, `public.content_items` and `public.source_links`, with logical-key checks and triggers that make a published or archived version and its rows immutable (the move from published to archived is the only change allowed). The content tables have forced row level security and no grants or policies, so no client role can read or write them yet. The profile, preference and content registry tests run on an in-memory PGlite database with a small Supabase stand-in, so they need no credentials or network database. Run them with `pnpm test`, or individually with `pnpm --filter @elzero/database test` (database-level RLS) and `pnpm --filter @elzero/api test` (API-level). Build workspace dependencies with `pnpm build` before the API tests.

## Web shell verification

Visit `/`, `/login`, and `/onboarding` for the public header (the welcome page has floating navigation), then `/dashboard` and `/roadmap` for the app shell. At desktop widths, toggle the rail, scroll the inset canvas and navigate to check it resets. At 920px and 320px, open the drawer and close it with Escape, its close button and the backdrop. Verify focus returns to the trigger and closed links cannot be tabbed to. Exercise the skip link and Tab/Shift+Tab, including nested routes, in Arabic/RTL and English/LTR, light and dark; check preferences persist after navigation and reload. The rail shows only available routes. Sign-in actions depend on configured Supabase; no new motion preference is stored, and the shell respects the operating system reduced-motion setting.

## Auth verification

The guest link on `/login` opens the public course preview on `/`; check its dated attribution and official source link without credentials. At desktop and 320px, verify the split card stacks and both provider controls remain reachable. Without Supabase configuration, every page shows a "Sign in" link, and both buttons on `/login` return to `/login` with a "Sign-in is not available" message. With real configuration (see the [environment guide](docs/environments.md#authentication-setup)), the owner checks that Google and GitHub sign-in land on `/dashboard`, that the header shows "Signed in", that sign-out returns to `/`, and that `/v1/me` accepts a real access token and rejects a modified one.

## Onboarding verification

`/onboarding` lets a signed-in learner choose a language, appearance, time zone and separate daily minutes and tasks goals. The web app reads and saves them only from server code through the API, with the learner's access token. Check each state in English/LTR and Arabic/RTL, in light and dark, at 320px and on desktop:

1. **Signed out** (for example with no Supabase configuration): `/onboarding` shows the explanation and a "Sign in" link to `/login?next=/onboarding`, and no form fields.
2. **Loading**: while the server reads saved preferences, the page announces "Loading your settings…".
3. **Load failed**: signed in with the API stopped, `NEXT_PUBLIC_API_URL` unset or the API's `DATABASE_URL` unset, the page shows an alert with "Try again" (reloads `/onboarding`) and "Skip for now" (`/roadmap`), and no form, so guesses cannot overwrite saved settings.
4. **Form**: signed in with the API running, the three-step wizard shows language, theme and time zone first, separate minutes and tasks goals second, and the fresh-start path third. Use Back and Next to check that edits persist. Language and theme start from the current cookies, the time zone from the browser, and both goals start empty with only their allowed range as a hint. Reloading after a save shows the saved values.
5. **Validation**: Next validates the current step; out-of-range or fractional goals are blocked by the browser; if they reach the API, the page announces the invalid-input alert and keeps every value.
6. **Saving and success**: submitting disables the button, shows "Saving…" and announces the save. Then the page confirms the save with one "Go to the roadmap" link. Choosing Arabic and dark switches the shell to RTL and dark straight away, and the choice persists after reload.
7. **Save failed**: stopping the API before submitting shows an announced alert, keeps every value and leaves the button enabled for a retry. An expired session shows a sign-in link.
8. **Skip**: "Skip for now" goes to `/roadmap` and saves nothing, so onboarding is offered again on the next sign-in.
9. **Keyboard**: every control is reachable with Tab in visual order with a visible focus ring, and the form submits with Enter.
10. **Shell link**: when signed in, the header shows "Learning setup" linking to `/onboarding`; signed out it does not.
11. **Sign-in redirect**: a new user (no `onboardingCompletedAt`) lands on `/onboarding` after the auth callback, even when `next` names another page. After onboarding has been saved, sign-in lands on `/dashboard` or the safe `next`. With the API down or slower than 3 seconds, sign-in lands on `/dashboard` (or the safe `next`) as before.

## Release history verification

With an isolated signed-in test learner and synthetic published and archived Front-End releases, open the secondary Release history control on `/dashboard`. Navigate older and newer pages, select a prior release and check the recorded stage groups and item counts. Check empty history, no current publication, identical structure, stale selection and unavailable storage. The dialog explains that personalized impact is unavailable and does not change progress. Check signed-out behavior, Arabic/RTL and English/LTR, light and dark, 320px and desktop, keyboard selection, Escape and focus return. The API reads with the session token and never switches versions. See the environment guide for role checks and staging review.

For a disposable local browser fixture, first build workspace packages (`pnpm build`), then run `pnpm --filter @elzero/api exec tsx scripts/release-history-fixture.ts`. It starts a loopback-only mock auth service on port 5331, an API backed by in-memory PGlite on 5332, and prints the path of a synthetic session cookie in a newly created private temporary directory. Set `RELEASE_FIXTURE_AUTH_PORT` and `RELEASE_FIXTURE_API_PORT` to use different loopback ports, and match them in the web environment variables. Start the web app on port 5330 with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:5331 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=synthetic NEXT_PUBLIC_API_URL=http://127.0.0.1:5332 pnpm --filter @elzero/web dev --port 5330`. In an isolated browser session set the `sb-127-auth-token` cookie for `http://127.0.0.1:5330` to the printed file's contents, then visit `/dashboard`. Set `RELEASE_FIXTURE_SCENARIO` to `identical`, `no-prior`, `no-current`, `many`, `mixed`, `stale`, or `unavailable` before starting the fixture to exercise those states. All identities, keys and data are generated locally and disappear when the processes stop. Clear the browser session and remove the printed temporary directory afterward. These loopback fixtures are for local testing only.
