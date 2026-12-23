# Local load baseline (#40 40d)

This measures our API code on a developer machine, not the free hosting: Render's free instance and Supabase's free project have their own limits (cold starts, shared CPU, quotas), and load against them uses the owner's quotas and is the owner's decision (see `.abdy/jobs/40/spec.md`, owner-only). The script refuses any target but `127.0.0.1` or `localhost`, and it is not part of CI.

## How to run

1. Start the local stack and the API as in [Local Supabase](environments.md#local-supabase): `supabase start`, `pnpm local:migrate`, `pnpm local:api-role`, `pnpm local:seed`, then the API (`pnpm dev:local`, or `pnpm build` and `node apps/api/dist/index.js` with the same settings).
2. Publish the inventory and create the load learners: `node e2e/seed/seed-e2e.mjs`. It imports `content/` through the API's admin import route, reviews and publishes it, and creates `load-01@example.test` … `load-50@example.test` (random passwords in the git-ignored `.env.local.e2e`).
3. Run `pnpm load:local`. Optional settings: `LOAD_SECONDS` (default `60`), `LOAD_LEVELS` (default `10,25,50`), `LOAD_API_URL` (default `http://127.0.0.1:3001`, local hosts only).

Each row is one route at one concurrency: that many seeded learners, one connection each, for `LOAD_SECONDS`. The script prints the table below and saves the raw numbers to `load-results/<time>.json` (git-ignored). It fails when any row has a server error (5xx) or a connection error, or when the write burst does not get a 429.

| Route                           | Why                                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /health`                   | The floor: no token, no database.                                                                          |
| `GET /v1/tracks/front-end`      | The roadmap (the spec's `GET /v1/roadmap`): the published version and each stage's access for the learner. |
| `GET /v1/lessons/:key`          | A lesson read, rotating over 30 HTML lessons.                                                              |
| `PUT /v1/lessons/:key/progress` | A self-reported completion with a fresh `Idempotency-Key` each time.                                       |
| `GET /v1/progress`              | The learner's progress summary.                                                                            |

The write route is limited to 30 writes a minute per learner (`apps/api/src/write-limit.ts`), so in a 60 s row each learner gets about 30 answers of 200 and the rest are 429. The 429 column counts them; they are the limit working, not errors, and their latency is part of the row. A last check sends 60 completions at once for one learner: some must answer 429 and none may answer 500.

## Results

| Date | Machine | Commit | Route            | Learners | Requests | Req/s | p50 | p95 | p99 | 429 | Error rate |
| ---- | ------- | ------ | ---------------- | -------- | -------- | ----- | --- | --- | --- | --- | ---------- |
|      |         |        | Not recorded yet |          |          |       |     |     |     |     |            |

The baseline has not been recorded: the build environment that wrote this script has no Docker runtime for the local stack. The first run on a developer machine fills this table (paste the script's table and add the date, the machine — CPU, memory, OS — and the commit).
