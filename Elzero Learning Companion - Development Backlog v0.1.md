# Elzero Learning Companion — Development Backlog v0.1

**تاريخ:** 20 نوفمبر 2026 · **المرجع:** PRD v1.2 وTechnical Design v0.1 · **النطاق:** المسار كاملًا وجميع المميزات المعتمدة قبل إطلاق عام، مع شرائح تنفيذ داخلية قابلة للاختبار.

**قواعد إدارة المهام:** كل Task لها Owner (افتراضيًا صاحب المشروع مع Codex/Claude Code)، Dependencies، Acceptance Criteria، Test، وتصنيف Priority. لا تبدأ كتابة الكود الجماعي قبل إنهاء أساس المستودع وSecurity baseline. تقديرات الوقت تُحدد بعد معاينة المستودع وأول Spike ولا تُختلق هنا.

| ID | Slice / Epic | Task | Dependency | Acceptance / evidence |
|---|---|---|---|---|
| B001 | Foundation | Setup private monorepo pnpm/Next/Fastify/TS | — | build/typecheck/lint CI ناجحة |
| B002 | Foundation | Define code style, AGENTS.md and contributor contracts | B001 | قواعد للـ AI tools واضحة، لا أسرار |
| B003 | Foundation | Environments + secrets + CI staging | B001 | فصل dev/staging/prod ورفض secret commits |
| B004 | Foundation | RTL/LTR + i18n + theme + responsive shell | B001 | شاشة عربية/إنجليزية قابلة للاستخدام |
| B005 | Identity | Supabase Auth Google/GitHub + API JWT verification | B003 | login/logout, JWT invalid rejected |
| B006 | Identity | Profiles, permissions, RLS and two-user isolation tests | B005 | لا يمكن قراءة حساب غير مملوك |
| B007 | Identity | Onboarding, daily goals, private profile | B004,B006 | أول خطوة واضحة وحفظ إعدادات |
| B008 | Content | Content registry + versioned schema + source attribution | B006 | immutable published version and stable IDs |
| B009 | Content | Audit 8 course inventory from Elzero source | B008 | item-level list + links/source/dates, no false official claims |
| B010 | Content | Define Main/Extra DAG based on actual prerequisites | B009 | no cycles; Extra doesn't block Core without dependency |
| B011 | Content | Admin import/diff/review/publish workflow | B008 | review before publishing, audit logged |
| B012 | Content | Student opt-in content migration + version history | B011 | no silent progress changes |
| B013 | Roadmap | Stage list with optional skill tree and preview | B008,B010 | Locked preview; no completion on locked stages |
| B014 | Lesson | YouTube embedded player + official link fallback | B013 | embed error fallback; no XP for playback |
| B015 | Lesson | Notes autosave, revisions, conflict UI, review later | B014,B006 | no silent draft loss |
| B016 | Progress | Self-reported completion and idempotent stage engine | B013,B006 | duplicate requests safe; no fake verified mastery |
| B017 | Progress | Core/Full/weighted progress, skill evidence and history | B016,B010 | accurate denominators, no verified without evidence |
| B018 | Assignments | Official assignment grouping, submit links, manual status | B009,B016 | submitted distinct from passed; GitHub URL validated |
| B019 | Grading | Threat model, isolated worker Spike and cost analysis | B018 | documented sandbox demo, no unsafe prod code |
| B020 | Grading | Automated checks for supported tasks + job lifecycle | B019 | error != failed; rate/resource limits enforced |
| B021 | Grading | Rubric review workflow for projects and submissions | B018,B020 | audit/feedback/review-needed states |
| B022 | Assessment | Official Elzero quiz registry + truthful source/verification states | B009 | missing vs unverified external result distinct |
| B023 | Assessment | Alternative stage completion rules when quiz unavailable | B018,B022 | alternative completion without verified claim |
| B024 | Placement | Skill blueprint + original question bank + assessment versioning | B009 | reviewed skills/question secrecy |
| B025 | Placement | Theory engine + practical submission and grading | B024,B020 | frozen attempt version and component scores |
| B026 | Placement | Pass 80/60/70, cooldown 24h, appeal/manual review | B025,B021 | API blocks 23h retry; unlock only after verified pass |
| B027 | Rewards | XP ledger, idempotency, level thresholds and badges | B016,B021 | no duplicate rewards; reversal recorded |
| B028 | Rewards | Weekly and monthly challenges, verified XP conditions | B027 | submitted-only yields 0 reward; accepted once |
| B029 | Habits | Study timer, targets time+tasks, idle handling | B007 | no double-counted minutes |
| B030 | Habits | Streak with 12h grace + timezone edge tests | B029 | no double attribution, no XP loss |
| B031 | Habits | Review queue, tailored plan, ETA, weekly summaries | B017,B029 | useful return flow, estimates labeled |
| B032 | UX | Mascot, confetti, milestones, reduced-motion control | B027,B031 | quiet mode works; not distracting |
| B033 | Community | 50% Full Track invitation gate + opt-in pseudonym leaderboard | B017,B006 | no invite <50%; private by default |
| B034 | Community | Friends, challenges, optional showcase, reports/moderation | B033 | invitation/consent, report/block function |
| B035 | Editor | Safe in-browser code editor, supported exercise formats | B019 | no untrusted server execution in API |
| B036 | Certificates | Single unofficial Full Track PDF + verification number | B017,B023,B026 | one issuance; public verifier leaks no private data |
| B037 | Admin | User roles, grading queue, rewards config, audit views | B011,B021,B027 | authorized roles only, audit all change |
| B038 | Notifications | Opt-in reminders, milestone and weekly summary notifications | B031,B027 | opt-out honored; no spam |
| B039 | Analytics | Activation, retention, stage dropout and privacy safeguards | B017 | documented event schema, no notes/answers logged |
| B040 | Hardening | Unit/integration/E2E + WCAG 2.2 AA checks + load/security tests | all core | pass AC-01 to AC-28 and key audit paths |
| B041 | Full Content | Complete all course lessons/assignments/stage requirements and placement coverage | B009,B021,B026 | verified item-level source inventory for release |
| B042 | Release | Rights/branding review, restore drills, monitoring/cost alerts, beta and release gate | B040,B041 | signed off; no blocking gaps |

## Milestones & execution order

- **M0 — Environment and security:** B001–B007.
- **M1 — Real learning slice:** B008–B016 with one *real*, audited course segment end-to-end.
- **M2 — Correctness:** B017–B023 (assignments, checks, versioned completion).
- **M3 — Placement:** B024–B026 with a real theory/practical assessment and explicit security review.
- **M4 — Motivation:** B027–B032.
- **M5 — Community and utility:** B033–B039.
- **M6 — Production gate:** B040–B042, complete all content and features.

## First 10 executable tickets (brief acceptance)

1. **B001** Create private Git repo with `apps/web`, `apps/api`, `packages/contracts`, `packages/db`; one command installs, tests and builds.
2. **B002** Write `AGENTS.md`: architecture decisions, non-negotiable security rules, Definition of Done and PRD paths.
3. **B003** Add GitHub Actions for lint/types/tests; `.env.example`, secrets scanning and staging separation.
4. **B004** Create responsive app shell with language + theme toggles, accessible focus and route skeletons, no PWA.
5. **B005** Integrate Supabase OAuth; Fastify middleware validates user JWT, invalid token gets 401.
6. **B006** Write `profiles` migration; RLS and API authorization tests with two synthetic users.
7. **B007** Build onboarding with goal time+tasks, private account and meaningful error/loading states.
8. **B008** Define content model with stable ids, version ids, links, provenance and publish states.
9. **B009** Build content audit/import for the official Elzero Front-End page; ensure course totals are treated as a dated snapshot, not live constants.
10. **B010** Add graph validation and Core/Full progress test fixtures, including Extra Skills without Main blocking.

## Critical acceptance examples

- Accessing another student's note ID returns denied/no data even if IDs are guessed.
- Direct PUT for a Locked stage rejects completion even if UI controls are bypassed.
- Weekly challenge submitted-only is **not** verified, earns no XP; repeated approved event earns XP once.
- Placement 85 overall / 55 theory fails; API rejects retry at 23 hours and allows after 24h (unless technical failure route applies).
- No community invitation at 49.9% Full; invitation at 50%, **no automatic membership**.
- Certificate cannot be issued after Core-only completion; after Full it generates a unique verification number and no public email leak.
- Student remains on old content version until opting into reviewed new version; previous progress remains visible.
- Site works responsively with no Service Worker, offline mode, or install-prompt feature requirements.

## Deferred technical choices (not deferred product features)

Worker hosting, exact SQL RLS policies, PDF generation tooling, API error catalog, QA test framework, analytics provider, threshold calibration, notification provider, support review SLA, beta traffic sizing and production cost require design/experiments. These are **decisions to make during development**, not excuses to omit approved features from launch.

**Next concrete step:** approve architecture boundary and use B001–B004 as initial Codex tickets before implementing feature logic.
