# Elzero Learning Companion — Technical Design v0.1

**التاريخ:** 20 نوفمبر 2026 · **الحالة:** تصميم تقني مقترح للتنفيذ، يخضع لمراجعة الأمن والتكلفة والتجربة · **مرجع المنتج:** PRD v1.2.

> **حدود هذه الوثيقة:** المكونات الرئيسية اختارها مالك المنتج. تفاصيل APIs، الجداول، ترتيب التنفيذ، آليات التحقق، والأكواد أدناه **اقتراحات هندسية وليست قرارات مستخدم معتمدة**. لا يُنشر فاحص أكواد غير موثوقة قبل مراجعة أمنية مستقلة. لا يُفترض ثبات حدود الخدمات المجانية.

## A. المعمارية المعتمدة

```mermaid
flowchart TD
  A[Next.js + TypeScript Web] -->|Supabase access token| B[Fastify REST API on Render]
  A -->|OAuth sign-in| C[Supabase Auth]
  B -->|JWT verification / role checks| C
  B -->|Drizzle + PostgreSQL transactions| D[(Supabase PostgreSQL)]
  B -->|enqueue bounded tasks| E[Grading Queue / Jobs]
  E --> F[Isolated Grading Worker]
  F -->|result, no credentials| B
  B --> G[Notifications / Audit / Analytics]
```

- **Frontend:** Next.js App Router, TypeScript, Tailwind + shadcn/ui مع دعم RTL/LTR، Dark/Light، responsive، accessibility، بدون PWA.
- **Backend:** Node.js + TypeScript + Fastify على Render. Modules: `auth`, `content`, `progress`, `assignments`, `placement`, `rewards`, `planner`, `community`, `certificates`, `admin`, `notifications`.
- **DB/Auth:** Supabase PostgreSQL وSupabase Auth (Google/GitHub OAuth). استخدام Drizzle ORM للـ migrations والمعاملات، Zod للتحقق من حدود الـ API.
- **Worker:** فصل كامل عن الـ API وعن قاعدة البيانات الحساسة؛ آلية استضافته وأمانه وتكلفته **مفتوحة**. ممنوع تشغيل كود طلاب مجهول داخل Render API process أو على جهاز التطوير.
- **المبدأ:** السيرفر يتحقق من كل عملية تمنح XP أو تفتح مرحلة أو تصدر شهادة؛ لا ثقة في Progress أو results قادمة من العميل.

## B. Monorepo المقترح

```text
apps/
  web/                # Next.js UI, i18n and screens
  api/                # Fastify HTTP server
  grader/             # isolated grading boundary (deployment separate)
packages/
  db/                 # Drizzle schema, migrations, seed
  contracts/          # Zod API contracts and types
  ui/                 # shared design components
  config/             # shared lint/typescript configuration
  content-import/     # versioned source import & diff logic
infra/
  render/             # infrastructure definitions where supported
  scripts/            # backup / deploy / verification utilities
 docs/
```

**توصية:** نستخدم `pnpm workspaces`؛ تجنب إدخال Queue/Redis خارجي قبل إثبات الحاجة. جدول DB jobs يمكن أن يكفي للتطوير الأولي؛ إنتاج code grading يتطلب تدقيق الاستقرار والعزل.

## C. Data Model (logical ERD)

```mermaid
erDiagram
  USER ||--|| PROFILE : owns
  USER ||--o{ LESSON_PROGRESS : records
  USER ||--o{ SUBMISSION : submits
  USER ||--o{ ASSESSMENT_ATTEMPT : takes
  USER ||--o{ XP_LEDGER : receives
  USER ||--o{ STUDY_SESSION : starts
  USER ||--o{ CERTIFICATE : earns
  TRACK ||--o{ CONTENT_VERSION : publishes
  CONTENT_VERSION ||--o{ STAGE_VERSION : contains
  STAGE_VERSION ||--o{ CONTENT_ITEM : contains
  STAGE_VERSION ||--o{ STAGE_REQUIREMENT : defines
  STAGE_VERSION ||--o{ ASSESSMENT_VERSION : assesses
  CONTENT_ITEM ||--o{ LESSON_PROGRESS : completed_by
  CONTENT_ITEM ||--o{ SUBMISSION : submitted_for
  ASSESSMENT_VERSION ||--o{ ASSESSMENT_ATTEMPT : attempted
```

### الجداول الأهم وقيودها

| المجموعة | جداول مقترحة | ثوابت جوهرية |
|---|---|---|
| Identity | `profiles`, `user_preferences`, `roles`, `user_roles` | `profiles.user_id` مرتبط بـ Supabase auth uid؛ unique على handle المجتمعي مع فصل الاسم العلني |
| Content | `tracks`, `content_versions`, `stage_versions`, `content_items`, `source_links`, `stage_prerequisites`, `stage_requirements` | published versions immutable؛ IDs منطقية ثابتة؛ عدم وجود دوائر في التبعيات |
| Progress | `learner_content_versions`, `lesson_progress`, `stage_progress`, `skill_evidence`, `notes`, `note_revisions` | `(user, item, version)` فريد؛ `evidence_source` و`verification_status` لا يُختزلان في boolean |
| Assignments | `assignments`, `submissions`, `submission_reviews`, `grading_jobs` | submitted != passed؛ job errors != learner failure |
| Assessments | `assessments`, `assessment_versions`, `questions`, `assessment_attempts`, `attempt_results` | question secrets محمية؛ retry timestamp يتخزن على السيرفر؛ نجاح نظري وعملي معًا |
| Gamification | `xp_ledger`, `badges`, `user_badges`, `challenges`, `challenge_participation` | unique award event; correction via compensating ledger entry |
| Habits | `study_goals`, `study_sessions`, `daily_activity`, `review_queue` | timezone محفوظ؛ time overlap normalized؛ Streak 12h policy audited |
| Community | `community_consent`, `public_aliases`, `friend_requests`, `reports`, `moderation_actions` | no default listing; leaderboard invitation only >=50% full track |
| Certificates | `certificates`, `certificate_public_links` | one per user+full-track edition؛ random verification token؛ revocable |
| Admin | `content_imports`, `content_change_reviews`, `audit_events`, `notification_preferences` | review + publish with audit; migrate only on student consent |

**نسخ المحتوى:** `learner_content_versions(user_id, track_id, active_version_id, migrated_at, consent_event_id)`؛ يحصل الطالب على اختلافات النسخة قبل تأكيد الترحيل. تاريخ الطالب لا يُحذف.

### SQL rules مبدئية (ليست migrations نهائية)

- uniqueness على `(user_id, event_kind, source_id, award_version)` في سجل XP الموجب؛ تعويض المعاملة في صف منفصل.
- unique على `(user_id, track_id, track_completion_edition)` للشهادة الواحدة.
- verified placement يشير إلى `assessment_version_id`, `attempt_id`, `skill_scope`, `graded_at`.
- final stage unlock وXP award داخل transaction واحدة مع isolation مناسب وفحص event uniqueness.
- access token يُتحقق منه على Backend عبر JWKS موثوق؛ لا تستخدم Service Role key في المتصفح. استخدم DB role محدود للـ API وRLS/permissions واضحة واختبارات عزل.

## D. API Contracts (draft)

| Method | Path | Purpose | Auth |
|---|---|---|---|
| GET | `/v1/me` | Profile, preferences | User |
| PATCH | `/v1/me/preferences` | Locale, timezone, theme, goal | User |
| GET | `/v1/tracks/:trackId` | Roadmap and active version | Optional visitor |
| GET | `/v1/stages/:id` | Stage preview/full details | Optional visitor |
| GET | `/v1/lessons/:id` | Video/source/task metadata | Access-aware |
| PUT | `/v1/lessons/:id/progress` | Self-reported completion, by lesson key | User + not locked |
| PUT | `/v1/lessons/:id/notes` | Version-aware draft save | User + owner |
| POST | `/v1/submissions` | Submit repo / task evidence | User + allowed |
| GET | `/v1/submissions/:id` | Status and feedback | Owner / reviewer |
| POST | `/v1/placement/:stageId/attempts` | Start attempt, enforce cooldown | User |
| POST | `/v1/placement/attempts/:id/submit` | Submit theory/practical | Attempt owner |
| GET | `/v1/placement/attempts/:id/result` | Scores and eligible retry | Attempt owner |
| GET | `/v1/progress` | Core/full, weighted, verified evidence | User |
| GET | `/v1/rewards` | XP and badges | User |
| POST | `/v1/study-sessions` | Start session | User |
| PATCH | `/v1/study-sessions/:id` | Pause/end session | Owner |
| GET | `/v1/community/leaderboard` | Pseudonyms only, opt-in members | Eligible user |
| POST | `/v1/community/consent` | Explicit opt-in after >=50% | Eligible user |
| POST | `/v1/content-migrations` | Accept a reviewed content upgrade | User |
| GET | `/v1/certificates/me` | Full-track completion cert | User |
| GET | `/v1/certificates/verify/:token` | Privacy-limited public verification | Public |
| POST | `/v1/admin/content-versions/:id/publish` | Publish approved version | Publisher role |

**API conventions:** `Authorization: Bearer <jwt>`, Zod validation, `Idempotency-Key` for state-changing operations, pagination for lists, problem-details error shape `{ code, message, requestId, details? }`. Auth, error codes, and rate limits need API-by-API review before code freeze.

## E. Critical workflows

### Lesson completion
1. Validate session and stage access. 2. Save self-reported lesson completion once. 3. Recalculate percentage for learner version. 4. **No XP for YouTube watch/playback or declaration of watching.** 5. Return server truth and next step.

### Assignment grading
1. Validate allowed assignment and submission URL/file. 2. Save `submitted`. 3. If supported, queue grade job with strict limits; else self-report/manual rubric. 4. Mark `passed` only from trustworthy automated checks or authorized human review. 5. Atomic award and dependent stage recalculation. 6. Technical error stays pending/retryable, not learner failed.

### Placement
1. Auth and cooldown check, create version-pinned attempt. 2. Grade theory and practical with independent rubrics. 3. If manual check necessary, `pending_review`. 4. Determine pass: `overall >=80 AND theory >=60 AND practical >=70` (actual component weights versioned, **40/60 only candidate**). 5. On fail set `retry_eligible_at = failed_at + 24 hours`; show review hints. 6. On verified pass transactionally record scoped evidence and bypass unlock, without creating fictitious lesson completions.

### Streak
An eligible activity recorded in learner timezone; 12-hour grace can count a qualifying activity for a missing prior day according to the agreed single-day attribution rule. No double-counting, no lost historical XP. Test DST and changing timezone.

### Community
Eligibility to **see invitation** derives from `full_track_completion >= 50%`; opt-in and public alias are distinct explicit actions. Before opt-in, no leaderboard listing. Withdrawal hides leaderboard appearance and stops future sharing.

### Certificate
Generate only when all requirements of Full Track edition are satisfied; a single PDF per user/edition with random public verification code and optional public link. Public verifier must not expose email, detailed grade, private profile or all student's XP. Certificate must declare unofficial status.

## F. Security, privacy and reliability checklist

- JWT signature/issuer/audience validation; roles checked on API + DB; no admin role solely from frontend. Supabase Auth OAuth flows reviewed.
- RLS and database permissions tested with two users and unauthorized ID swaps. Sensitive data and answers never returned from list APIs.
- Rate limits for login, placement, grading and public cert verification; audit event for privileged changes.
- Untrusted code: isolation by separate worker, CPU/memory/time/network/resource limits, no secrets or access to internal endpoints, sandbox hardening and independent security review.
- SSRF defense for external repository URLs; block private IP, metadata endpoints, redirects, giant payloads and untrusted execution.
- Encrypted/controlled backups and recovery drills; no claim production readiness on free-tier alone.
- Notifications and analytics with data minimization and consent where required; no full student answers/notes in logs.
- Versioned content imports reviewed with legal/attribution checks before publish; no changes to student progress without an explicit migration decision.
- Accessibility: keyboard, RTL/LTR, screen readers, reduced motion and error/loading/empty states.

## G. Deployment / local development

- `.env.example` documents variables; secrets only in Render/Supabase secret settings, not in repository or agents' prompts.
- `web`: deployment target to choose after checking terms and budget (Render, compatible platform, etc.). `api`: Render. `database/auth`: Supabase. `grader`: **TBD** pending security and cost evaluation.
- Environments `local`, `staging`, `production` isolated, migrations reviewed, preview changes non-production. Use CI lint/typecheck/unit/integration/security tests and migration dry-run.
- Backups: export + restoration test frequency before production; monitoring for Render cold starts/quotas and Supabase Free pausing/storage limits. Cost alerts wherever provider supports them, otherwise independent usage tracking.

## H. Technical open decisions / ADRs to settle

| ID | Decision | Recommendation / decision trigger |
|---|---|---|
| ADR-T01 | Code grading hosting and isolation | Choose after a threat model, sandbox test and cost benchmark |
| ADR-T02 | Weight of placement theory/practical | 40/60 candidate; calibrate against real learner attempts before production |
| ADR-T03 | Secure grading for visual CSS | DOM / screenshot comparisons plus rubric; use human escalation for subjective cases |
| ADR-T04 | Manual review capacity and SLA | Must set realistic queue handling before public launch |
| ADR-T05 | Certificate PDF generation/signature | Select library and verification-token design; test revocation and privacy |
| ADR-T06 | Content DAG dependencies | Audit real Elzero content; do not infer dependencies from course display order |
| ADR-T07 | Production free-tier suitability | Benchmark traffic and evaluate uptime/backup provider terms before launch |
| ADR-T08 | Migration exceptions | Define safety/legal override process with review and learner notification |
| ADR-T09 | Age, consent, retention, export/deletion | Legal/policy review before onboarding public users |

## I. Definition of Done for a backend task

- Relevant contract documented; Zod validation; ownership + authorization and RLS tests.
- Idempotency and transaction tests for state changes; errors do not create false success.
- Observability without private data; retry story; Arabic/English error messages where user-visible.
- Unit/integration test coverage of happy, denied, duplicate, stale version and provider failure paths.
- Migration reversible or explicitly safe; reviewer approved; deployed to staging and smoke-tested.

**Sources:** PRD v1.2; project decisions in this conversation. All external provider limits and terms require re-check at deployment time.
