# Grading worker: threat model, isolation options and cost analysis

> **Status: design proposal for ADR-T01** (Technical Design v0.1 §H). It is not an approved decision. This document was written without running or deploying anything: no code, container, VM, sandbox or test case from it has been run, and nothing in it has been deployed. The provider choice and the ADR-T01 decision stay with the owner.

Scope: backlog item B019 (issue #19). It gives the owner the evidence to decide how to host automated grading. B020 (automated checks and job lifecycle) and B035 (in-browser editor) depend on the outcome. Source rules: Technical Design §A, §B, §C, §E ("Assignment grading"), §F, §G, §H and PRD v1.2 AC-10 and DEC-15.

## Current state

- First slice (B020, issue #20) is browser-only (ADR-T03): HTML/CSS checks run in a sandboxed iframe in the learner's browser (`sandbox="allow-scripts"`, no `allow-same-origin`, CSP `default-src 'none'`). No learner code runs on the server and no worker exists. Results are stored in `public.assignment_check_jobs` (migration `0016_grading_jobs`) with `result_source = 'browser'` and `verification_status = 'unverified'`; they never pass an assignment, change stage progress or XP, or unlock a stage. Limits live in `gradingLimits` (`packages/shared/src/grading-limits.ts`). A worker migration will widen `result_source` once ADR-T01 is decided. Since #109 each assignment can have its own declarative criteria from the versioned, Zod-validated catalog in `packages/shared/src/assignment-checks.ts` (closed set of check kinds, read as data by one fixed interpreter script in the sandbox); an assignment without a definition uses the 6 generic criteria as the fallback. Either way the results stay unverified feedback. Criterion ids are append-only: never rename an id or reuse it with a new meaning (a removed criterion's id is never reused; stored jobs are read leniently, only new reports are checked against the catalog). When a catalog change adds new ids, release the API (Render) before the web (Vercel) serves CheckRunner with them, otherwise the old API rejects the report.
- No grading worker, `grader/` app or queue exists yet.
- Submissions are stored as `status = 'submitted'`, `evidence_source = 'github_url'` and `verification_status = 'unverified'` (`packages/database/src/assignments.ts`, migration `0011_assignment_submissions`).
- `githubRepositoryUrlSchema` (`packages/shared/src/assignment.ts`) validates GitHub URLs. Nothing fetches, clones or runs them today (see [architecture](architecture.md)).
- The API connects as the limited `elzero_api` role, never uses the service-role key, and writes through `security definer` functions in unexposed schemas.

## Threat model

### Assets

| Asset                                                                                                     | Why it matters                                                                                           |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Server secrets and credentials (Render and Supabase secret settings, database credentials, OAuth secrets) | Compromise gives full access to learner data                                                             |
| The Supabase database and its roles                                                                       | Holds all learner data, progress and results                                                             |
| The Fastify API and its internal endpoints                                                                | Awards XP, unlocks stages, issues certificates                                                           |
| Other learners' submissions and results                                                                   | Privacy; a worker that reuses state could expose them                                                    |
| Integrity of `passed` results, XP and stage unlocks                                                       | The product promise is that progress is server-verified (Technical Design §A, §C: "submitted != passed") |
| Provider quotas and spend                                                                                 | Abuse can exhaust free tiers or create a bill                                                            |

### Actors and entry points

Actors:

- **Learner acting in good faith:** submits a normal repository or file; may submit broken code that loops or uses a lot of memory by accident.
- **Malicious learner:** tries to escape the sandbox, reach internal services, read secrets, forge a pass, read other submissions or run up cost.
- **Compromised or buggy worker:** returns wrong or forged results, leaks data, or fails.

Entry points:

- Submitted code or files.
- GitHub repository URLs (SSRF, redirects, large payloads).
- The job queue and the `grading_jobs` record (Technical Design §C, planned for B020).
- The worker's result message back to the API.

### Trust boundaries

Consistent with the Technical Design §A diagram. Only the API holds credentials; the worker returns a result without credentials.

| Boundary        | What crosses, and direction                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Web to API      | Learner session token and submission (URL or file metadata), web to API. Progress and results from the client are never trusted.    |
| API to database | The API writes through the limited `elzero_api` role and `security definer` functions. The worker has no database path.             |
| API to queue    | The API enqueues a bounded task: job id, assignment id, check version and validated input reference. No secrets, no session tokens. |
| Queue to worker | The worker pulls or receives the task. Task content is treated as data, not code.                                                   |
| Worker to API   | A result (outcome, per-check status, bounded diagnostics) with no credentials. The API treats it as untrusted input.                |

### Threats and mitigations

Rule column: TD = Technical Design v0.1.

| Threat                                                                                                                     | Mitigation                                                                                                                                                                                                                                                                                                                        | Rule                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Sandbox escape**: submitted code breaks out of the container or VM                                                       | Run code only on a separate worker host that is never the API host or a developer machine; use a strong isolation layer (microVM, gVisor or Firecracker, or a dedicated VM); drop capabilities, run as non-root, read-only root filesystem; one fresh sandbox per job; independent security review before launch                  | TD §F (sandbox hardening, independent review), TD §A                                  |
| **Resource exhaustion**: CPU, memory, disk, process count (fork bomb), wall time                                           | Hard per-job limits on CPU, memory, disk, process count and wall-clock time; kill the sandbox on timeout; cap concurrent jobs                                                                                                                                                                                                     | TD §F (CPU/memory/time/resource limits), TD §E step 3                                 |
| **Network egress and SSRF**: reaching private IP ranges, cloud metadata endpoints, following redirects, oversized payloads | Default-deny egress from the sandbox; for repository fetch, allow only the GitHub host over HTTPS, resolve and block private, loopback and link-local ranges (including the metadata address), do not follow redirects off the allowlist, cap download size and time; fetch outside the code sandbox or from a restricted fetcher | TD §F (SSRF defense, block private IP, metadata endpoints, redirects, giant payloads) |
| **Secret exposure**: code reads environment variables or files holding credentials                                         | The worker holds no database, API or provider secrets; the sandbox environment is empty; no mounted credentials; the result path needs none                                                                                                                                                                                       | TD §F (no secrets), TD §G (secrets only in Render/Supabase settings), TD §A           |
| **Access to internal endpoints**: the sandbox calls the API, database or provider admin endpoints                          | Network isolation with no route to the API or database from the sandbox; the worker returns results over a one-way channel the API validates                                                                                                                                                                                      | TD §F (no access to internal endpoints), TD §A                                        |
| **Leakage between submissions**: one job sees files, processes or output of another                                        | One fresh, disposable sandbox per job, destroyed after the result; no shared writable volume or cache; unique job ids                                                                                                                                                                                                             | TD §F (isolation), TD §A                                                              |
| **Result tampering or forged "passed" results**: worker or learner claims a pass                                           | A worker result is untrusted input. The API validates its shape, job id, assignment and check version against the `grading_jobs` record, and only the API writes `passed`; the worker has no database access; results are idempotent per job                                                                                      | TD §E steps 4 and 6, TD §C ("submitted != passed"), AC-10                             |
| **Queue abuse and cost abuse**: flooding the queue, resubmitting to burn compute, large inputs                             | Per-learner and global rate limits for grading; bounded queue depth and job size; one active job per learner and assignment; spend cap and usage tracking                                                                                                                                                                         | TD §F (rate limits for grading), TD §G (cost alerts or independent usage tracking)    |
| **Learner answers leaking into logs**                                                                                      | Log job id, timings, outcome and error class only; never log submitted code, notes or full answers; redact worker output before storing                                                                                                                                                                                           | TD §F (no full student answers/notes in logs)                                         |
| **Infrastructure failure unfairly failing a learner**                                                                      | Worker error, timeout or infrastructure failure leaves the attempt pending and retryable                                                                                                                                                                                                                                          | AC-10, TD §E step 6                                                                   |

### Worker failure semantics

A worker error, timeout or infrastructure failure leaves the attempt pending and retryable. It is never recorded as failed and never as passed (PRD AC-10, Technical Design §E step 6). A worker result is untrusted input: the API validates it, and only the API writes `passed`.

## Isolation options comparison

Fixed criteria:

1. **Isolation strength**
2. **Resource and network limits**
3. **Cold start**
4. **Operating effort**
5. **Fit with Render, Supabase and the current stack**
6. **Free-tier or low-cost viability**

Services are described by category. Named examples are for orientation only; this job did not test any of them. Assessments are qualitative and based on the public descriptions of the technologies at the linked pages.

| Option                                                                                                                                                           | 1. Isolation strength                                                                                                                    | 2. Resource and network limits                               | 3. Cold start                                                            | 4. Operating effort                                                  | 5. Fit with stack                                                            | 6. Cost viability                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------ |
| (a) Hosted microVM or sandbox service (a managed service for running untrusted code)                                                                             | Strong, provider-operated hardware-virtualised isolation (the provider's claim; verify)                                                  | Usually configurable per sandbox; confirm egress control     | Typically short; measure in the demo                                     | Low: provider runs the hosts                                         | Separate vendor and API; the API enqueues over HTTPS, no Render change       | Per-use pricing; price not confirmed                         |
| (b) Container platform running gVisor or Firecracker (self-assembled, e.g. [gVisor](https://gvisor.dev/), [Firecracker](https://firecracker-microvm.github.io/)) | Strong: user-space kernel (gVisor) or microVM (Firecracker)                                                                              | Full control of cgroups and network policy, but you build it | Firecracker is designed for fast microVM start; measure in the demo      | High: owner maintains hosts, images, patches and the isolation layer | Needs a host with virtualisation support; outside Render's standard services | Host cost plus staff time; price not confirmed               |
| (c) Separate locked-down VM (dedicated VM, no secrets, restricted network, reset between jobs)                                                                   | Good if hardened and reset per job; weaker than a per-job microVM if reused                                                              | Good with hypervisor or firewall rules                       | Slow if created per job; fast if long-lived, but then leakage risk rises | Medium to high: patching, snapshot and reset                         | Independent of Render and Supabase; simple one-way link to API               | Always-on VM cost; price not confirmed                       |
| (d) Browser-only checks for HTML/CSS (ADR-T03 direction: DOM and screenshot comparison plus rubric)                                                              | No server-side execution of learner code; code runs in the learner's own browser, so server risk is small; client result still untrusted | Browser limits only; server fetches nothing                  | None server-side                                                         | Low                                                                  | Fits the current web app; no new worker                                      | No new infrastructure cost; covers only HTML/CSS style tasks |
| (e) Baseline: no automated execution, manual or rubric review only                                                                                               | None needed; no untrusted execution                                                                                                      | Not applicable                                               | Not applicable                                                           | Human review queue (ADR-T04)                                         | Fits the current stack, no worker                                            | No compute cost; staff time grows with learners              |

Note on (d): a browser-side result cannot be trusted by itself. It can inform a rubric or a human reviewer; `passed` still requires trustworthy checks or authorized review (Technical Design §E step 4).

## Cost analysis

### Workload assumptions

The PRD gives no traffic figures (ADR-T07 leaves traffic benchmarking open), so these are planning assumptions to replace with real data.

| Scenario | Jobs per day | Seconds per job | Memory per job |
| -------- | ------------ | --------------- | -------------- |
| Low      | 50           | 30              | 512 MB         |
| High     | 2,000        | 60              | 1 GB           |

Derived compute time, from the assumptions only:

- Low: 50 jobs x 30 s = 1,500 s per day (25 minutes).
- High: 2,000 jobs x 60 s = 120,000 s per day (about 33 hours), plus a safety margin for retries and cold start.

### Estimate per option

No money estimate can be given for any option: no provider price was confirmed by this job, so every price is "price not confirmed". Compute volumes above are what the owner multiplies by the confirmed unit price.

| Option                             | Cost driver                                  | Price                                          | Source to check                                                                                                                                         | Retrieved                               |
| ---------------------------------- | -------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| (a) Hosted sandbox service         | Per sandbox-second, memory and concurrency   | price not confirmed                            | Owner picks a provider; use its public pricing page                                                                                                     | not retrieved; re-check before deciding |
| (b) gVisor or Firecracker platform | Host instance hours, plus operating time     | price not confirmed                            | Host provider's pricing page; software: https://gvisor.dev/ and https://firecracker-microvm.github.io/ (both open source projects; hosting is separate) | not retrieved; re-check before deciding |
| (c) Dedicated VM                   | Always-on instance hours, storage, bandwidth | price not confirmed                            | VM provider's pricing page                                                                                                                              | not retrieved; re-check before deciding |
| (d) Browser-only checks            | No worker infrastructure                     | no separate price expected                     | Not applicable                                                                                                                                          | Not applicable                          |
| (e) Manual or rubric review        | Reviewer time per submission, queue handling | price not confirmed (staff time, set by owner) | Not applicable                                                                                                                                          | Not applicable                          |

Option (e) cost, qualitatively: no compute spend and no sandbox risk, but human review time grows linearly with submissions, feedback is slower, and ADR-T04 requires a realistic review capacity and SLA before public launch. At the high scenario, 2,000 reviews per day is likely not sustainable by hand.

Cost controls: Technical Design §G expects cost alerts wherever the provider supports them and independent usage tracking otherwise. Whatever is chosen should have a monthly spend cap or alert, a global job cap and per-learner rate limits (Technical Design §F). Free tiers alone are not a production-readiness claim (§F).

## Sandbox demo plan

This is the spike the owner would run. **The factory job that wrote this document did not run the demo and must not run it.** The demo runs only on isolated infrastructure that is never the API host or a developer machine, and holds no real secrets, credentials or learner data.

### Environment and limits to set

- A throwaway environment in its own account or project, with no link to Render, Supabase or production secrets, and a spend cap.
- Per job: CPU quota, memory limit, disk quota, process count limit, wall-clock timeout, output size cap.
- Network: default-deny egress, no route to internal services. Only a test canary host the owner controls may be allowed for the network case, to prove blocking.
- Fresh sandbox per job, destroyed afterwards; no shared volume.

### Harmless test cases

| Case                         | Expected outcome                                                                                       | Evidence to capture               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Passing HTML/CSS or JS check | Check passes, result reported within limits                                                            | Result, timing, resource readings |
| Failing HTML/CSS or JS check | Check fails with a bounded message; reported as a learner failure only because the check ran correctly | Result, timing                    |

### Adversarial test cases

| Case                                  | Expected outcome                                                                                       | Evidence to capture                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Fork bomb                             | Process limit hit; sandbox killed; host and other jobs unaffected; attempt stays pending and retryable | Process count limit observed, host health, job state |
| Memory hog                            | Memory limit hit; sandbox killed; no host impact                                                       | Limit observed, kill event, host memory              |
| Infinite loop                         | Wall-clock timeout kills the job; attempt stays pending and retryable, not failed (AC-10)              | Time to kill, job state                              |
| Outbound network attempt              | Connection blocked                                                                                     | Connection error, canary host sees no traffic        |
| Metadata endpoint probe               | Blocked                                                                                                | Connection error, no metadata data returned          |
| Private IP probe                      | Blocked (private, loopback and link-local ranges)                                                      | Connection errors per range                          |
| Filesystem probe                      | No access outside the sandbox; no other job's files visible                                            | Directory listing, absence of previous job files     |
| Environment-variable and secret probe | Environment has no secrets or credentials                                                              | Printed environment shows none                       |

### Evidence to capture overall

- The limits as observed, not just as configured.
- Logs that contain no learner answers or submitted code (job id, timings, outcome and error class only).
- Cold start and per-job timings for the low and high scenarios.
- Cost readings from the provider dashboard for the test run, compared with the spend cap.
- Independent security review notes (Technical Design §F).

## Recommendation and open decisions

### Recommendation

**Proposal — awaiting owner decision on ADR-T01.**

1. Start with options (d) and (e) for HTML/CSS tasks: browser-side DOM and screenshot checks as evidence, plus a rubric and human review. This adds no server-side execution and keeps `passed` on trustworthy paths only (ADR-T03).
2. For JS tasks that need real execution, evaluate option (a) (a hosted microVM or sandbox service) first through the demo above, because it has the lowest operating effort and does not need Render changes. Keep option (b) as the fallback if the provider's egress controls or cost do not fit. Option (c) is the least attractive: it needs the most ongoing effort for weaker per-job isolation.
3. In every case, apply the boundaries above: no secrets in the worker, an API-validated result, and worker failures leaving attempts pending and retryable.

This recommendation rests on qualitative reasoning only. It must be confirmed by the demo and by confirmed prices.

### Open decisions for the owner

- Provider and hosting for the grading worker.
- Budget ceiling and the cost-alert setup (Technical Design §G).
- Who runs the demo, and on which isolated infrastructure.
- Which task types get automated checks in B020, and which get a rubric in B021.
- Who performs the independent security review (Technical Design §F).
