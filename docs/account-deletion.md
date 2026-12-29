# Account deletion

How a learner's account is deleted (#40, part 40f; acceptance criterion AC-16). Deletion is an **owner step**: the API never holds the Supabase service-role key (by design), so it cannot delete a Supabase Auth user. The app offers the data export (`/settings` → "Export your data", `GET /v1/me/export`) and tells the learner how to ask for deletion: "Email the site owner to delete your account."

The contact address and the period within which a deletion is done are the owner's to choose. Until the owner adds them to `/settings` (`apps/web/app/settings/settings-copy.ts`, `deleteText` in both languages), the page shows the sentence above with no address and no period.

## What the export holds

`GET /v1/me/export` (and the `/settings` button, which downloads it as `elzero-data-export.json`) returns the caller's own rows through the existing own-row reads, as that learner under row level security: profile, preferences, notification settings and consent events, lesson and stage progress, review schedule, notes and their revisions, code drafts, submissions, check jobs, the learner's view of each manual review (state, and scores and feedback once finalized, never the reviewer), placement attempts, results, unlocks and practical review states (with the reviewer's feedback once finalized, never the reviewer), study sessions, week plan, streak days, XP ledger, milestones, community consent, alias, friends, challenges and showcase entries (while a member), certificates, share links and notifications. Sections are listed in `dataExportSections` (`packages/database/src/data-export.ts`). Values are exported as stored: only each row's own column names become camelCase and only timestamp columns become ISO strings; jsonb values (review scores, check criteria, study segments, notification payloads) and the learner's text are unchanged.

Not in the export, because no own-row read exists for them and adding one needs a new database function (a migration): reports the learner made about other members, and the text of placement practical answers. Both are still deleted or cleared with the account, as below.

## Procedure (owner)

1. Confirm the request comes from the account's own email address. Reply from your own mailbox; never ask for a password or a sign-in code.
2. Optional: suggest that the learner downloads their data first from `/settings` → "Export your data". After deletion nothing can be exported.
3. If the account holds a content role (editor or publisher), revoke it first in `/admin`. `content_admin.grants` refers to the user with `on delete restrict`, so Supabase refuses the deletion while such a grant exists. Other admin roles (`admin_private.role_grants`) are removed by the cascade.
4. In the Supabase dashboard: **Authentication → Users**, find the user by email, **Delete user**. Do this in the production project only, from your own signed-in session.
5. Reply to the learner that the account is deleted, within the period you published.

## What the deletion removes

Every learner-owned table refers to `auth.users (id)` with `on delete cascade`, so deleting the Auth user removes, in the same transaction (tables named as in `packages/database/migrations`):

- profile and preferences: `profiles`, `user_preferences`;
- learning: `stage_progress`, `lesson_progress`, `lesson_notes` (and their revisions), `code_drafts`, `study_sessions`, `study_week_plans`, `learner_milestones`, `streak_days`, `xp_ledger`;
- work and reviews: `assignment_submissions`, `assignment_check_jobs`, the learner's own `manual_reviews`, `placement_attempts`, `placement_results`, `placement_unlocks`, `placement_practical_answers`, `placement_practical_reviews`, the private draw of each placement attempt, and the private idempotency keys of progress and submissions;
- community: `community_consent`, `public_aliases`, `friend_requests` and `friendships` (both sides), `member_blocks` (both sides), `friend_challenges` (both sides), reports about the learner, showcase entries, removals, holds and suspensions;
- certificates: `certificates`, `certificate_public_links`;
- notifications: `notifications`, `notification_preferences`, `notification_consent_events`;
- roles: `admin_private.role_grants`, `manual_review_private.reviewers` and the reviewer audit rows about the learner.

## What stays, and why

- **Rows about other people keep their own data.** Columns that point at the deleted user as a helper of someone else are cleared, not deleted (`on delete set null`): the reviewer of another learner's review (`manual_reviews.reviewer_id`, `placement_practical_reviews.reviewer_id`), the actor of a review or practical audit row, the reporter of a community report (a report the learner made stays, without their id) and who resolved it, who suspended a showcase member. The other learner's review, report or entry stays, without the deleted user's id.
- **Audit logs keep a bare id.** `admin_private.audit_events`, `content_admin.audit` and `community_private.moderation_actions` are append-only and have no foreign key by design: they outlive accounts. They keep the deleted user's id (no name, no email) next to role changes and moderation actions. No client role can read these schemas.
- **Backups.** Supabase keeps its own backups for the project's plan; a deleted account disappears from them when they expire. State this in the published period if you promise one.

## Certificates and verification

A certificate row and its share links are deleted with the account. After that, the public verification page and a share link for that certificate answer as an unknown code (`404 certificate_not_found`), exactly as for a code that never existed. A PDF the learner downloaded earlier keeps its printed code, but the code no longer verifies. Tell the learner this before you delete if they hold a certificate.

## Checking

After the deletion, in the SQL editor of the production project (read only):

```sql
select count(*) from public.profiles where user_id = '<deleted user id>';
select count(*) from public.certificates where user_id = '<deleted user id>';
```

Both counts are 0.
