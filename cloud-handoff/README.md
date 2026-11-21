# Cloud factory handoff snapshot

Private transfer snapshot for Elzero Learning Companion. This branch is a handoff, not a product change or merge candidate.

- The archive `factory-handoff.tar.gz` contains `factory-kit/`, which is the tracked content of the owner's local factory-kit at commit `12fabc6`; it has no configured remote.
- Inside the archive, `factory-state/jobs/` is a snapshot of local factory jobs. Logs and one historical spec flagged by the secret scanner were omitted. Local machine paths inside job metadata are historical and must not be used as cloud paths.
- The snapshot may be stale: reconcile PR and issue states with GitHub using the factory's own commands. In particular job 016 is recorded as `needs-human` locally while PR #67 has merged.
- This snapshot excludes local `.env` files, Git credentials, and untracked `.factory/sources/`. No credentials should be copied into this branch.
- Verify the kit and snapshot, install the kit in the cloud according to its instructions, copy the job snapshot to the cloud checkout's ignored `.factory/jobs/`, and run `factory doctor` and `factory job queue`. Do not edit `job.json` manually. Ensure only one orchestrator is active before continuing.
- The Codex Cloud agent roles must be available in the running session; installation on disk alone does not establish that. If they are unavailable, stop and report the limitation.
