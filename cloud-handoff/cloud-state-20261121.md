# Cloud factory state snapshot — 2026-11-21

`cloud-factory-state-20261121.tar.gz` is a private transfer snapshot, not a merge candidate. SHA-256: `44e2c4478f8e122313300bf5f3aa9ff9956fdcb8732bc3107149c85a6d918aa8`.

Captured around 2026-11-21 22:45 UTC from the cloud checkout. It contains 21 job directories (001–021), their available Markdown and JSON artifacts, and `factory-state/project-config/{config.json,checks.sh,notes.md}`. Every included `job.json` was compared byte-for-byte with its source; none was edited. There was no `.factory/jobs/.plan.json` (the optional custom queue order and deferred list) in this cloud state. The archive also contains the available `source-snapshot.json` for job 008.

Excluded: all five `*.log` files and all 21 `.lock` files; environment files, credentials, Git configuration, caches, dependencies, browser artifacts, worktrees and `.factory/sources/`; anything other than Markdown/JSON under jobs; and all files outside the explicitly listed project configuration. The earlier handoff had already omitted logs and `004-b005-supabase-auth-google/spec.md` after a secret-scan finding; that file was not present in the cloud snapshot and is not recovered here. The older `factory-handoff.tar.gz` remains unchanged.

The staged contents were scanned using checksum-verified Gitleaks v8.30.1 with redacted output; it reported no findings. This scan cannot guarantee absence of every secret. The archive contains internal issue and review text and historical machine paths and should remain private.

## Restore and reconcile

Inspect the archive in an isolated directory first. Copy `factory-state/jobs/` into a separate checkout's ignored `.factory/jobs/` only after preserving any existing state; do not overwrite newer jobs. The config files are a reference: compare them with the target checkout instead of blindly replacing them. Local worktree paths in `job.json` belong to the cloud or the original Mac and must not be treated as valid on another machine. Use supported factory commands and the reconciliation patch; do not manually edit `job.json`.

The saved state is a point-in-time snapshot and may already be stale. In particular, job 021 records `needs-human` while GitHub PR #73 was observed merged; PRs #69 and #71 were also observed merged. Job 017 (B011) is `needs-human`; job 019 (B013 follow-up #70) is `needs-info`; job 018 (B013 partial) and job 020 (B022 partial) record `merged`. A merged partial PR does not mean the original B013 or B022 issue is complete. Reconcile PRs, issues, labels and any newer local state with GitHub before resuming; use `factory doctor` and `factory job queue` with the documented missing-worktree reconciliation patch. Ensure only one orchestrator is active. No jobs were started, resumed or reconciled while creating this snapshot.
