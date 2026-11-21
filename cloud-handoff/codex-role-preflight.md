# Codex Cloud factory preflight

Eight independent Codex agents loaded their generated role instructions and wrote separate synthetic artifacts with scoped filesystem access.

| Role | Observed result |
| --- | --- |
| factory-intake | Wrote REJECT for a fictional request to expose credentials |
| factory-spec-writer | Wrote a bounded spec for a heading change |
| factory-builder | Wrote the isolated HTML fixture and READY report |
| factory-reviewer-code | Wrote PASS against the fictional commit and heading spec |
| factory-reviewer-ui | Wrote a copy-only verdict and recorded that rendered checks were not performed |
| factory-reviewer-ux | Wrote a copy-only verdict and recorded that browser checks were not performed |
| factory-reviewer-security | Wrote CHANGES for fictional credential exposure |
| factory-approver | Wrote ESCALATE for a sensitive change without owner approval |

The project's factory check script passed on an isolated checkout of main, including install, format, lint, type checking, tests, and build. The probes exercised role separation and scoped writes. Review evidence for any real change must come from that change, including browser checks when required. See [role dispatch](codex-role-dispatch.md) for dispatch configuration.

## B011 resume

Job `017-b011-admin-import-diff` reached `needs-info` in the cloud, before implementation. The issue has the [intake questions](https://github.com/eslambhaa/elzero-learning-companion/issues/11#issuecomment-7058148826).

Eslam answered in the cloud chat that he will manage the editor and publisher grants before B037, and that his account may both review and publish the same draft. Keep review and publication as separate audited actions with review preceding publication. The grants storage and enforcement design is for the spec and security review. This decision is limited to intake questions and does not approve a design, PR, or merge.

Resume on Codex Cloud. Recover the latest available factory state and match it to GitHub before replaying any transitions. The original handoff archive predates job 017.
