# Factory notes

Rules every factory agent (intake, spec writer, builder, reviewers, approver)
reads for this project, on top of `AGENTS.md` / `CLAUDE.md`. Keep it short and
specific. Delete the sections you don't need.

## What this project is

One paragraph: what it is, who uses it, what is in scope right now.

## How to run and look at it

The dev-server command, with a port placeholder (`--port <port>`), and the
pages or screens to open. Agents get their own port from the factory.

## Must-follow rules

- Example: every library comes from npm, no CDN links.
- Example: all user-facing text is Arabic, the layout is right-to-left.

## Always escalate to the owner

Changes the approver must never merge on its own, beyond the factory's
defaults (auth, payments, dependencies, CI, data):

- Example: any change to how a page looks; the owner checks it against the design.

## Reviewer focus

- UI: what the design reference is (Figma file, screenshots in `design/`) and
  the widths to check.
- Security: this project's hot spots.
