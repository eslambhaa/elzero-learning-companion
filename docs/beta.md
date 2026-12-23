# Beta kit

How a small private beta runs before launch (#42, part 42e). The owner chooses the testers, the dates and when it ends; the team keeps the test plan and the report form.

## Who

- A few testers the owner invites himself, for example 5 to 10 learners who follow Elzero Web School courses, in Arabic and English, on phones and laptops.
- The **invite list is kept by the owner**, outside the repository (names and emails never go into the repository, an issue or a pull request).
- Testers use the staging site, sign in with Google or GitHub, and know it is a test: data may be reset, and the site is independent and not affiliated with Elzero Web School.

## What to test

The journeys of the #40 acceptance map, in this order:

1. Sign in, onboarding (language, theme, time zone, daily goals) and the dashboard.
2. The roadmap, a stage page and a lesson: the player or the official links, marking a lesson done, notes.
3. An assignment: the code editor, its checks, submitting a GitHub link, and the review result.
4. Placement for a stage, and the assessment page.
5. The planner and study timer, the streak and rewards.
6. Community: friends, a challenge, the showcase; reporting and blocking.
7. Settings, notifications, the data export, and the certificate page (eligibility, printing, verify and share links).
8. The same in the other language and the other theme, on a phone (320 px wide and up) and a laptop.

## How to report

Each tester opens a GitHub issue with the **Beta report** template (`.github/ISSUE_TEMPLATE/beta-report.md`): the page's path, what they did, what they expected, what happened, the device and browser, and the language and theme. The template asks for **no personal data**: no email, name, phone number, password, sign-in code, token or account detail, and no screenshot that shows them. Issues are public. A tester who cannot use GitHub sends the same fields to the owner, who files the issue for them.

## Exit criteria

The beta ends when all of these hold, or when the owner ends it:

- Every journey above was done at least once in each language, on a phone and a laptop.
- No open beta report is about data shown to the wrong person, a sign-in problem, lost work or a crash.
- Every other open report is triaged (fixed, planned or accepted) by the owner.
- The uptime check has passed for the beta's last week (`docs/monitoring.md`).

## The in-app Beta label

The spec offers a "Beta" label in the shell footer (one copy key, Arabic and English, removed at launch by one line). It is **not added**: whether to show it is the owner's call, and the team adds it when he asks.

## Owner-only steps

- Choose and invite the testers, and keep the invite list.
- Set the beta's dates and tell the testers how to report.
- Read and triage the reports; decide when the exit criteria are met.
- Decide whether the in-app Beta label should be shown.
