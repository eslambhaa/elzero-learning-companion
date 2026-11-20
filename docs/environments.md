# Environments and secret scanning

## Environment boundaries

| Environment | Web and API endpoints                                                                                                   | Database and authentication                                                                                                          | Credentials                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Local       | Web on `http://localhost:3000` and API on `http://localhost:3001` by default.                                           | The bootstrap runs without a database or authentication service. Use a local development instance when integration needs one.        | Use local development credentials in ignored local files or the process environment. |
| Staging     | Send staging and preview builds to the staging API on a separate Render service. Give staging its own web and API URLs. | Use a dedicated staging Supabase project for PostgreSQL and Auth. Register staging and preview callbacks there when Auth is enabled. | Issue staging credentials and scope them to staging resources.                       |
| Production  | Send the production web app to the production API on its own Render service. Give production its own web and API URLs.  | Use a separate production Supabase project for PostgreSQL and Auth. Register production callbacks there when Auth is enabled.        | Issue production credentials and scope them to production resources.                 |

- Every `NEXT_PUBLIC_` value is browser-visible. Set `NEXT_PUBLIC_API_URL` to the matching environment's public API URL and keep credentials out of these variables.
- Keep `DATABASE_URL`, database passwords, service-role keys, and other server credentials server-side. Store hosted API secrets in that environment's Render service settings and Supabase-managed secrets in that environment's Supabase project settings.
- The web app reads local settings from `apps/web/.env.local`. The API reads `PORT` and `HOST` from its process environment. On Render, set `HOST=0.0.0.0` and use the supplied `PORT`. `DATABASE_URL` is reserved for future server integration.
- Commit only safe values or placeholders in `.env.example` files. Local bootstrap and CI need no live Supabase or Render credentials.

## Owner setup

Configure a branch protection rule or repository ruleset for `main` after this workflow and `.github/CODEOWNERS` are on `main` and **Secret scan (pull request)** has run successfully.

1. Require pull requests and reviews from code owners. Apply the rule to everyone who can merge, including administrators, and dismiss stale approvals when new commits are pushed. The PR run uses the proposed merge commit's workflow definition, so enforced owner approval protects changes to every definition in `.github/workflows/` and to `.github/CODEOWNERS` itself. Arrange an eligible second code owner when a code owner authors a workflow change.
2. Require the GitHub Actions status check named **Secret scan (pull request)** and require branches to be up to date before merging. This check covers the current PR range and runs again when its base changes. **Secret scan (push)** reports the scan of commits introduced by a push.

These rules make a failed PR scan block merges covered by the rule. GitHub Actions runs after GitHub accepts a push. GitHub push protection, if separately enabled, can reject a push before GitHub accepts its commits.

Provision the staging and production services and Supabase projects separately, then configure their endpoints and provider secrets. The workflow runs the repository checks and secret scan without connecting to either hosted environment.

## Reproduce the scan

CI runs Gitleaks v8.30.1 with its built-in rules in a bare repository. For an existing ref or PR, the scan uses `base..head`, where the base is the previous pushed head or the PR base tip. This excludes the commits already reachable from the base. For a new ref, it scans all commits reachable from the head. CI displays only the scan outcome and suppresses the scanner's raw diagnostics.

Install [Gitleaks v8.30.1](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) for your platform and verify its release checksum. With Gitleaks, Git, and OpenSSL on your path, run this Bash snippet to verify the rules, range scanning, and redaction in a temporary Git repository. It generates an inert sample in memory and uses it only in the disposable repository.

```bash
(
  set -euo pipefail
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  cd "$scratch"

  git init -q --template= repo
  git -C repo config user.name 'Scan verification'
  git -C repo config user.email 'scan@example.invalid'
  git -C repo commit --allow-empty -qm base
  base=$(git -C repo rev-parse HEAD)
  printf 'Hello\n' > repo/note.txt
  git -C repo add note.txt
  git -C repo commit -qm clean
  clean=$(git -C repo rev-parse HEAD)

  sample="ghp_$(openssl rand -hex 18)"
  printf '%s\n' "$sample" > repo/sample.txt
  git -C repo add sample.txt
  git -C repo commit -qm 'add synthetic sample'
  git -C repo rm -q sample.txt
  git -C repo commit -qm 'remove synthetic sample'
  head=$(git -C repo rev-parse HEAD)
  git clone -q --bare repo history.git
  unset GITLEAKS_CONFIG GITLEAKS_CONFIG_TOML

  scan() {
    gitleaks git --redact=100 --ignore-gitleaks-allow --exit-code=42 --verbose \
      --log-opts="--root --full-history --diff-merges=first-parent --no-ext-diff --no-textconv --no-renames --text $1 --" \
      history.git
  }

  scan "$base..$clean" > clean.log 2>&1
  result=0
  scan "$clean..$head" > finding.log 2>&1 || result=$?
  test "$result" -eq 42
  if grep -Fq -- "$sample" finding.log; then
    echo 'Redaction failed.'
    exit 1
  fi
  echo 'Clean range passed. The add-and-remove range failed with the sample redacted.'
)
```
