# Prototype screens — agent implementation index

**Primary visual reference:** [Owner-designated Figma file](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=0-1). The [hosted prototype](https://prototype.miora.workers.dev/) and its measurements are historical supporting references; when visual details differ, Figma takes precedence. The earlier prototype has **18 product views plus the UI Kit**, 19 selector entries in total. Open the corresponding Figma frame and its language/theme variants; do not infer the layout from these notes alone. Descriptions reflect a review of the hosted prototype on 22 November 2026, primarily its default Arabic/light desktop views; the documented product states are not a claim that all combinations were tested.

## How to use these files

1. Read `AGENTS.md`, the PRD and Technical Design for product/security rules, then [design tokens](../design-tokens.json), [design system](../design-system.md), [screen specification](../screens-spec.md) and [agent handoff](../agent-handoff.md). A screen file supplements these sources; it does not approve new product rules, APIs, or missing functionality.
2. The owner-designated Figma file is the primary visual reference; the earlier hosted prototype is historical supporting evidence. The approved written refinements in design-system §6 and screen specs correct demonstrable defects and presentation issues. If the hosted and checked-in prototypes or the approved documents materially conflict beyond those refinements, record the conflict and request owner direction.
3. Do not import `prototype/` assets or code into the application. Rebuild the appearance with production components and approved tokens. Do not ship its top toolbar, demo state toggles, sample identities, scores, progress, outdated counts or broken literal icon expressions.
4. Public screens use their own shell. Authenticated screens share the inset canvas: 58px topbar, 68px collapsed / 236px expanded rail, 20px rounded inner canvas and drawer below 920px. The companion must never obscure essential content. The UI Kit is a reference, not automatically a product route.
5. Review each rendered screen at desktop and 320px in Arabic/RTL and English/LTR, light and dark. Record material visual mismatches and unavailable states. Test focus, keyboard, contrast, reflow and reduced motion. Never invent server state, simulate success, weaken authorization, or execute learner code in the API or on developer machines.

## Detailed reference evidence

Each screen file includes measured desktop geometry, selected exact CSS declarations and an expandable copy of its local reference renderer. See [the complete shared CSS snapshot](reference-css.md) for global selectors, theme overrides and breakpoints. Measurements are in CSS pixels at the specified viewport; the hosted and local JavaScript files have not been verified byte-for-byte. Dynamic content and prototype-only controls remain examples, not production data or functionality.

## Screen files

- [Welcome / الصفحة الترحيبية](01-welcome.md) — `welcome` · / · #79
- [Sign in / تسجيل الدخول](02-login.md) — `login` · /login · #79
- [Onboarding / الإعداد الأولي](03-onboarding.md) — `onboarding` · /onboarding · #79
- [Dashboard / لوحة التحكم](04-dashboard.md) — `dashboard` · /dashboard · #82
- [Roadmap / خريطة المسار](05-roadmap.md) — `roadmap` · /roadmap · #80
- [Stage details / تفاصيل المرحلة](06-stage.md) — `stage` · /roadmap/[stage] · #80
- [Lesson workspace / مساحة الدرس](07-lesson.md) — `lesson` · /learn/[lesson] · #81
- [Assignment and code editor / الواجب ومحرر الكود](08-assignment.md) — `assignment` · /assignments/[id] · #83
- [Official assessment / اختبار الزيرو الرسمي](09-assessment.md) — `assessment` · /assessments/[id] · #83
- [Placement / اختبار تحديد المستوى](10-placement.md) — `placement` · /placement/[stage] · #83
- [Planner and timer / المخطط والمؤقت](11-planner.md) — `planner` · /planner · #84
- [Progress and evidence / التقدم والأدلة](12-progress.md) — `progress` · /progress · #82
- [Achievements and XP / الإنجازات والنقاط](13-achievements.md) — `achievements` · /achievements · #84
- [Community / المجتمع الاختياري](14-community.md) — `community` · /community · #85
- [Certificate and verification / الشهادة والتحقق](15-certificate.md) — `certificate` · /certificate and /certificates/verify/[token] · #85
- [Private profile / الملف الشخصي](16-profile.md) — `profile` · /profile · #85
- [Settings / الإعدادات](17-settings.md) — `settings` · /settings · #85
- [Admin workspace / لوحة الإدارة](18-admin.md) — `admin` · /admin · #86
- [Design system UI kit / نظام التصميم](19-ui-kit.md) — `designSystem` · Design reference only; no production route required · #79–86
