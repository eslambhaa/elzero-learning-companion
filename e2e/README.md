# Browser journeys and accessibility checks

Playwright tests (#40 40b, 40c) against the local Supabase stack, the built API and the built web app. They are not part of `pnpm test`; the `e2e` workflow runs them on every pull request. Seeded `@example.test` accounts only.

- `seed.setup.ts` runs `scripts/local/seed.mjs` and `seed/seed-e2e.mjs`: test accounts, the inventory imported and published through the API's admin routes, and Full Track progress for three learners (49.9 %, 50.1 %, 100 %).
- `auth.setup.ts` signs each learner in through the local test sign-in form and saves the cookies under `e2e/.auth/` (git-ignored).
- `journeys/` holds the acceptance journeys; `journeys/not-seedable.spec.ts` lists the ones marked `fixme`, with the reason.
- `a11y/` holds the axe scan and the scripted WCAG 2.2 checks; see `docs/accessibility-checklist.md`.
- Every request to a host other than localhost is refused in the browser (`support/test.ts`).

Run locally (Docker and the Supabase CLI, as in docs/environments.md, Local Supabase):

```sh
supabase start && pnpm local:migrate && pnpm local:api-role
node e2e/support/ci-env.mjs > /tmp/e2e.env && set -a && . /tmp/e2e.env && set +a
pnpm build
pnpm exec playwright install chromium
E2E_START_SERVERS=1 pnpm test:e2e
```

Without `E2E_START_SERVERS=1`, start the API on 3001 and the web app on 3000 yourself first (for example `pnpm dev:local`).
