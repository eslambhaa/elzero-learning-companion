# Monitoring (free)

How the team watches the staging site without paying for anything (#42, part 42c): two public health routes on the API, a GitHub Actions workflow that checks them and opens one issue when they fail, and the free-tier limits each alert is about.

## What is checked

| Check            | Route                                                     | Healthy answer        | What it proves                                                                          |
| ---------------- | --------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| API `/health`    | `GET /health` on the API                                  | 200 `{"status":"ok"}` | The Render service is running (and wakes it if it slept).                               |
| API `/health/db` | `GET /health/db` on the API                               | 200 `{"status":"ok"}` | The API reaches the database: one `select 1` through its own connection (`elzero_api`). |
| Web `/`          | The web app's home page (only if `UPTIME_WEB_URL` is set) | 200                   | Vercel serves the site.                                                                 |

`GET /health/db` needs no sign-in (any `Authorization` header is ignored) and answers only `{"status": …}`:

- `ok` (200): the database answered.
- `unavailable` (503): no `DATABASE_URL`, the query failed, or it took longer than 2 seconds. The API log has one line with the category `health_db_failed` and never the error text (a connection error can name the host or the role).
- `rate_limited` (429, with `Retry-After`): more than 30 checks in a minute from all callers together. The limit runs before the database is asked, so a flood costs at most 30 queries a minute. It carries the same security headers as every API response (#112) and `Cache-Control: no-store`.

## The uptime workflow

`.github/workflows/uptime.yml` runs `node scripts/ops/uptime-check.mjs` with the URLs from the repository **variables** (Settings → Secrets and variables → Actions → Variables):

- `UPTIME_API_URL`: the API's base URL, for example the Render service's `https://…onrender.com`.
- `UPTIME_WEB_URL` (optional): the web app's base URL.

They are variables, not secrets, because they are not secret, but the repository is public, so the script never prints them: its log lines and the issue name each check by path only ("API /health/db: failed (HTTP 503)"). It needs https (http only for 127.0.0.1 or localhost), refuses a URL with a user, password, query or fragment, does not follow redirects, and waits up to 90 seconds per request (a sleeping Render service takes about a minute to start).

When a check fails, the workflow opens an issue titled **Uptime check failing**, or adds a comment to the open one, with the failed checks, the time and a link to the run. When the site is healthy again, close the issue by hand. A manual run has a **dry run** box: it checks and shows the result, but opens or updates no issue.

It ships with **manual runs only** (`workflow_dispatch`): nothing runs on a timer until the owner turns the schedule on.

The CI dry run is part of `pnpm test` (`apps/api/src/ops-scripts.test.ts`): it runs the same script against small servers on 127.0.0.1 (healthy, failing, redirecting, silent and closed), so CI never calls a real host.

## Turn on the schedule

An owner step. In `.github/workflows/uptime.yml`, add a `schedule` under `on:`, next to `workflow_dispatch`, for example:

```yaml
on:
  schedule:
    - cron: '17 6,18 * * *' # twice a day, 06:17 and 18:17 UTC
  workflow_dispatch:
```

Then update `apps/api/src/ops-docs.test.ts`, which checks that the workflow has no schedule. Pick the frequency knowing that **every check wakes the Render free API** and keeps it awake for 15 minutes, which uses instance hours: a check every 15 minutes keeps it awake all month (about 720 of the 750 free hours, leaving almost none for real use), while twice a day costs about 15 hours a month. GitHub may delay or skip scheduled runs when it is busy, and it turns off a schedule in a public repository after 60 days without commits.

## Free-tier limits

From the providers' own pages, read on 2026-12-12 (deploy guide) and 2026-12-23. Check them again before relying on them.

- **Render free web service**: 750 free instance hours a month per workspace. It stops after 15 minutes with no requests and takes about a minute to start again; a stopped service uses no hours. When the hours run out, Render suspends every free web service until the start of the next month. Render emails the account when it nears and when it passes a usage limit.
- **Supabase free plan**: 500 MB of database storage per project, 2 active projects, and a free project is paused after a week with too little activity (a paused project must be restored from the Supabase dashboard). The free plan is never charged.
- **Vercel Hobby**: free, for personal and non-commercial use. When a project passes a Hobby limit, the feature stops until 30 days have passed; nothing is charged.
- **GitHub Actions**: free for this public repository on GitHub's standard runners.

## What each alert means

| Alert                                                                    | Likely cause                                                                                                                                                      | What to do                                                                                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `API /health: failed (no answer within 90 s)` or `(network error)`       | The Render service is down, still deploying, or suspended because the 750 free hours ran out.                                                                     | Render dashboard → the service → Events and Logs. If suspended for hours, it comes back on the 1st; reduce the check frequency. |
| `API /health: failed (HTTP 5xx)`                                         | The API started but crashes, or Render shows its own error page.                                                                                                  | Render logs. A deploy that failed to start keeps the previous one running; see the deploy guide.                                |
| `API /health/db: failed (HTTP 503)` (`unavailable`)                      | The database did not answer in 2 seconds: the Supabase project is paused (a week without activity), down, or `DATABASE_URL` / the `elzero_api` password is wrong. | Supabase dashboard: restore a paused project. Check the Render variable and the role (deploy guide, Steps 3 and 7).             |
| `API /health/db: failed (HTTP 429)` (`rate_limited`)                     | Something else is calling `/health/db` more than 30 times a minute.                                                                                               | Wait a minute and run the workflow again; if it repeats, look at the Render logs for who calls it.                              |
| `Web /: failed (HTTP …)`                                                 | Vercel is down, the deploy failed, or a Hobby limit stopped the project.                                                                                          | Vercel dashboard → the project → Deployments and Usage.                                                                         |
| `failed (HTTP 301/302/307/308)`                                          | The URL in the variable is not the final one (redirects are not followed).                                                                                        | Set the variable to the final https address.                                                                                    |
| `Configuration: UPTIME_API_URL is not set` (or must be https, and so on) | A repository variable is missing or malformed.                                                                                                                    | Fix it in Settings → Secrets and variables → Actions → Variables.                                                               |
| An email from Render or Supabase about usage                             | A free limit is near (hours, storage, bandwidth).                                                                                                                 | See the cost guard (`docs/cost-guard.md`).                                                                                      |

## Owner-only steps

- Set the repository variables `UPTIME_API_URL` and (optionally) `UPTIME_WEB_URL` with the staging URLs.
- Run the workflow once by hand (Actions → Uptime → Run workflow), first with the dry run box ticked.
- Decide whether to turn on the schedule and how often (it uses Render instance hours), and make that change.
- Turn on the providers' own email notifications if wanted: Render (notification settings for deploys and service failures), Supabase (usage emails go to the organisation's billing email) and Vercel (notification settings for failed deployments).
- Close the "Uptime check failing" issue when the site is healthy again.
