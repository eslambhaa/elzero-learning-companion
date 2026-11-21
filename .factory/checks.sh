#!/usr/bin/env bash
# The project's checks. Exit 0 only when a branch is fit to review.
#
# The factory's gate runs this script from the main checkout, with the job's
# worktree as the working directory, so a branch can't change what it is judged
# by. Keep it fast, deterministic and non-interactive: no watch modes, no
# prompts, nothing that rewrites files (no `--fix`).
#
# `factory init` guessed the commands below from the project's files. Edit them
# to match how this project is really tested, linted and built.
set -euo pipefail

pnpm install --frozen-lockfile --silent
pnpm run format:check
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
