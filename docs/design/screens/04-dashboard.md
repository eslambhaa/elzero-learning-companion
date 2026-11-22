# Dashboard / لوحة التحكم

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-8663); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `dashboard`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/dashboard`. **Related issue:** 82.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Use the authenticated inset shell. Heading block has an eyebrow and greeting; a quiet update banner may follow. In the main wide column place the strongest blue Continue Learning card with a clear primary action, followed by distinct Core and Full progress and a suggested-next-tasks list. A narrower side column holds the daily dual-goal rings and supporting challenge and placement cards. The prototype also displays a state switcher and floating companion; these are demonstrations, not production controls. The documented dashboard refinement makes next step and daily goal more prominent than the rest.

## Behavior, data and boundaries

- The main action follows actual learner state: first step for new users, continue for active users and a suitable return action after a break. Show real task and update destinations only.
- Keep Core and Full denominators and evidence separate. A content update opens a real compare-and-decide flow and never silently changes progress.
- The optional companion is dismissible and must not obscure controls, text or focus; respect stored preference and reduced motion.

## States to account for

New, active, returning, no content, loading, API failure, absent goals and available update. Demo percentages, streaks and XP are not live data.

## Acceptance and verification

1. Compare the rendered screen with `dashboard` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px, columns 963.3px / 520.7px, gap 20px; primary blue card 963×211px with 28px padding/radius; standard card padding 21.6px and radius 16px; nested two-column cards 449.9px each, gap 18.4px.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
.eyebrow {
display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--md-sys-color-primary);
  letter-spacing: 0.03em;
}
.eyebrow-dot {
width: 7px; height: 7px; border-radius: 50%; background: var(--md-sys-color-primary);
}
.card-header {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1rem;
}
.card-title {
margin: 0; font-size: 1.05rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem;
}
.card-subtitle {
margin: 0.2rem 0 0; font-size: 0.83rem; color: var(--md-sys-color-on-surface-variant);
}
.badge-success {
background: var(--success-soft); color: var(--success);
}
.badge-purple {
background: var(--purple-soft); color: var(--purple);
}
.banner.warning {
background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
}
.banner.info {
background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}
.progress-track {
width: 100%;
  height: 6px;
  background: var(--md-sys-color-surface-container-highest);
  border-radius: var(--md-shape-full);
  overflow: hidden;
}
.progress-track.lg {
height: 10px;
}
.progress-fill {
height: 100%;
  background: var(--md-sys-color-primary);
  border-radius: var(--md-shape-full);
  transition: width 0.35s var(--md-ease);
}
.tabs {
display: inline-flex;
  align-items: center;
  background: transparent;
  border: 1px solid var(--md-sys-color-outline);
  border-radius: var(--md-shape-full);
  overflow: hidden;
  padding: 0;
  flex-wrap: wrap;
}
.tab-btn {
height: 38px;
  padding: 0 1.05rem;
  border: none;
  border-inline-end: 1px solid var(--md-sys-color-outline-variant);
  background: transparent;
  color: var(--md-sys-color-on-surface);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.18s var(--md-ease), color 0.18s var(--md-ease);
}
.tab-btn:last-child {
border-inline-end: none;
}
.tab-btn:hover {
background: var(--md-sys-color-surface-container-high);
}
.tab-btn.active {
background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}
.continue-hero {
background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
  border-radius: var(--md-shape-xl);
  padding: 1.75rem;
  position: relative;
  overflow: hidden;
  box-shadow: var(--md-elev-2);
}
.continue-hero p, .continue-hero .muted-light {
color: var(--md-sys-color-on-primary); opacity: 0.88;
}
.fw-bold {
font-weight: 700;
}
.divider {
height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 413; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderDashboard() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'لوحة التحكم اليومية' : 'Daily Learning Hub'}</div>
          <h1>${ar ? 'أهلًا إسلام — جاهز لخطوتك التالية؟' : 'Welcome back, Eslam — Ready for your next step?'}</h1>
        </div>
        <div class="tabs" role="tablist" aria-label="Dashboard State">
          <button type="button" class="tab-btn ${STATE.dashboardMode === 'active' ? 'active' : ''}" data-action="dash-mode" data-val="active">${ar ? 'طالب نشط' : 'Active'}</button>
          <button type="button" class="tab-btn ${STATE.dashboardMode === 'new' ? 'active' : ''}" data-action="dash-mode" data-val="new">${ar ? 'مستخدم جديد' : 'New User'}</button>
          <button type="button" class="tab-btn ${STATE.dashboardMode === 'returning' ? 'active' : ''}" data-action="dash-mode" data-val="returning">${ar ? 'عائد بعد انقطاع' : 'Returning'}</button>
        </div>
      </div>

      ${STATE.dashboardMode === 'returning' ? `
        <div class="banner warning" style="margin-bottom:1.25rem;">
          <div>
            <strong>${IC("sparkle", true)} ${ar ? 'مرحبًا بعودتك بعد 6 أيام انقطاع — تقدمك التاريخي وXP محفوظان بالكامل!' : 'Welcome back after 6 days — Your historical progress & XP are 100% intact!'}</strong>
            <div class="text-sm" style="margin-top:0.2rem;">${ar ? 'جهّزنا لك خطة عودة خفيفة (15 دقيقة مراجعة DOM + تكليف واحد) لاستعادة الإيقاع بدون ضغط.' : 'We prepared a light 15-min DOM refresh + 1 practical task to ease back in.'}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-nav="planner">${ar ? 'بدء خطة العودة' : 'Start Recovery Plan'}</button>
        </div>
      ` : ''}

      <div class="banner info" style="margin-bottom:1.25rem;">
        <div>
          <strong>${IC("sync", true)} ${ar ? 'تحديث محتوى متاح (v1.2 → v1.3):' : 'Content Update Available (v1.2 → v1.3):'}</strong>
          <span class="text-sm">${ar ? 'تمت إضافة درسين في Reactjs وتحديث رابط تكليفات HTML. تقدمك الحالي لم يتغير.' : '2 lessons added to Reactjs & 1 HTML assignment link updated. Your progress is unchanged.'}</span>
        </div>
        <button type="button" class="btn btn-sm" data-action="open-migration-modal">${ar ? 'مراجعة الفروق والقرار' : 'Review Diff & Decide'}</button>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="continue-hero">
            <div class="flex-between" style="margin-bottom:0.75rem;">
              <span class="badge" style="background:rgba(255,255,255,0.18);color:#fff;">
                ${STATE.dashboardMode === 'new' ? (ar ? 'أول خطوة مقترحة' : 'Suggested First Step') : (ar ? 'كمّل التعلم • JavaScript' : 'Continue Learning • JavaScript')}
              </span>
              <span class="text-xs muted-light">${ar ? 'نسخة المسار v1.2' : 'Track v1.2'}</span>
            </div>
            <h2 style="margin:0 0 0.4rem;font-size:1.35rem;">
              ${STATE.dashboardMode === 'new'
                ? (ar ? 'HTML #01 — مقدمة وبنية صفحة الويب' : 'HTML #01 — Intro & Document Structure')
                : (ar ? 'الدرس #88 — التعامل مع الأحداث DOM Events + تكليفات (86–93)' : 'Lesson #88 — DOM Events & Listeners + Assignments (86–93)')}
            </h2>
            <p class="text-sm" style="margin:0 0 1.2rem;">
              ${STATE.dashboardMode === 'new'
                ? (ar ? 'ابدأ بأول 5 دروس ثم حل 4 تكليفات عملية لتثبيت الأساس.' : 'Start with lessons 1–5 followed by 4 practical assignments.')
                : (ar ? 'تبقّى لك تكليفان عمليان لإنهاء مجموعة DOM والانتقال إلى BOM & LocalStorage.' : '2 practical tasks left to finish the DOM group and move to BOM & LocalStorage.')}
            </p>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.65rem;">
              <button type="button" class="btn" style="background:#fff;color:#0f4f39;border:none;" data-nav="lesson">${IC("play", true)} ${ar ? 'فتح مساحة الدرس' : 'Open Lesson Workspace'}</button>
              <button type="button" class="btn" style="background:rgba(255,255,255,0.15);color:#fff;border-color:rgba(255,255,255,0.3);" data-nav="assignment">${IC("code", true)} ${ar ? 'الانتقال مباشرة للتكليف' : 'Jump to Assignment'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${IC("progress", true)} ${ar ? 'تقدم المسار (الأساسي مقابل الكامل)' : 'Track Progress (Core vs Full Track)'}</h3>
                <p class="card-subtitle">${ar ? 'يُعرض كل مسار منفصلًا — لا تُمنح شهادة Full Track إلا بعد إكمال المهارات الإضافية أيضًا.' : 'Tracked separately — Full Track certificate requires all Main & Extra skills.'}</p>
              </div>
              <button type="button" class="btn btn-sm" data-nav="progress">${ar ? 'التفاصيل والأدلة' : 'Full Analytics'}</button>
            </div>
            <div class="grid-2">
              <div class="card" style="background:var(--surface-subtle);padding:1rem;">
                <div class="flex-between" style="margin-bottom:0.45rem;">
                  <strong class="text-sm">${ar ? 'Core Track (المهارات الأساسية)' : 'Core Track (Main Skills)'}</strong>
                  <strong style="color:var(--accent);">${STATE.dashboardMode === 'new' ? '0%' : '68%'}</strong>
                </div>
                <div class="progress-track lg"><div class="progress-fill" style="width:${STATE.dashboardMode === 'new' ? '0' : '68'}%;"></div></div>
                <div class="text-xs muted" style="margin-top:0.45rem;">HTML ✓ • CSS (Placement) • JS 60% • React ${IC("lock", true)}</div>
              </div>
              <div class="card" style="background:var(--surface-subtle);padding:1rem;">
                <div class="flex-between" style="margin-bottom:0.45rem;">
                  <strong class="text-sm">${ar ? 'Full Track (الأساسية + الإضافية)' : 'Full Track (Main + Extra)'}</strong>
                  <strong style="color:var(--info);">${STATE.dashboardMode === 'new' ? '0%' : '54%'}</strong>
                </div>
                <div class="progress-track lg"><div class="progress-fill" style="width:${STATE.dashboardMode === 'new' ? '0' : '54'}%;background:var(--info);"></div></div>
                <div class="text-xs muted" style="margin-top:0.45rem;">${ar ? 'تجاوزت 50% ← مؤهل لدعوة المجتمع الاختيارية' : 'Passed 50% → Eligible for opt-in Community'}</div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("note", true)} ${ar ? 'المهام التالية المقترحة' : 'Next Up Tasks'}</h3>
              <button type="button" class="btn btn-sm" data-nav="stage">${ar ? 'عرض المرحلة' : 'View Stage'}</button>
            </div>
            <div class="stack-sm">
              <div class="flex-between" style="padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:10px;">
                <div>
                  <div class="fw-bold text-sm">${IC("code", true)} ${ar ? 'تكليف JS #88 — إنشاء عناصر DOM ديناميكيًا' : 'JS Assignment #88 — Dynamic DOM Creation'}</div>
                  <div class="text-xs muted">${ar ? 'فحص آلي مدعوم • +20 XP عند الاجتياز • متوسط' : 'Auto-graded • +20 XP on pass • Medium'}</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-nav="assignment">${ar ? 'ابدأ الحل' : 'Solve'}</button>
              </div>
              <div class="flex-between" style="padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:10px;">
                <div>
                  <div class="fw-bold text-sm">${IC("sync", true)} ${ar ? 'مراجعة دورية: Higher Order Functions (reduce)' : 'Spaced Review: Higher Order Functions (reduce)'}</div>
                  <div class="text-xs muted">${ar ? 'مجدولة لليوم • 10 دقائق' : 'Due today • 10 mins'}</div>
                </div>
                <button type="button" class="btn btn-sm" data-nav="planner">${ar ? 'مراجعة' : 'Review'}</button>
              </div>
              <div class="flex-between" style="padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:10px;">
                <div>
                  <div class="fw-bold text-sm">${IC("palette", true)} ${ar ? 'SASS — مجموعة Mixins & Functions (7–19)' : 'SASS — Mixins & Functions (7–19)'}</div>
                  <div class="text-xs muted">${ar ? 'مهارة إضافية مرنة الترتيب' : 'Extra skill — flexible order'}</div>
                </div>
                <button type="button" class="btn btn-sm" data-nav="roadmap">${ar ? 'فتح' : 'Open'}</button>
              </div>
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("target", true)} ${ar ? 'هدف اليوم المزدوج' : 'Dual Daily Goal'}</h3>
              <span class="badge badge-success">${ar ? 'على المسار' : 'On Track'}</span>
            </div>
            <div class="flex-between" style="justify-content:space-around;padding:0.5rem 0;">
              <div style="text-align:center;">
                ${svgRing(STATE.dashboardMode === 'new' ? 0 : 75, 'var(--accent)', STATE.dashboardMode === 'new' ? '0/60' : '45/60')}
                <div class="text-xs fw-bold" style="margin-top:0.35rem;">${ar ? 'دقيقة نشطة' : 'Active Mins'}</div>
              </div>
              <div style="text-align:center;">
                ${svgRing(STATE.dashboardMode === 'new' ? 0 : 50, 'var(--info)', STATE.dashboardMode === 'new' ? '0/2' : '1/2')}
                <div class="text-xs fw-bold" style="margin-top:0.35rem;">${ar ? 'مهام حقيقية' : 'Real Tasks'}</div>
              </div>
            </div>
            <div class="divider"></div>
            <div class="flex-between text-xs muted">
              <span>${IC("flame", true)} ${ar ? 'سلسلة 9 أيام (سماح 12 ساعة)' : '9-day Streak (12h grace)'}</span>
              <button type="button" class="btn btn-sm" data-nav="planner">${IC("planner", true)} ${ar ? 'تشغيل المؤقت' : 'Start Timer'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("bolt", true)} ${ar ? 'تحدي الأسبوع #47' : 'Weekly Challenge #47'}</h3>
              <span class="badge badge-purple">+40 XP</span>
            </div>
            <p class="text-sm muted" style="margin:0 0 0.75rem;">${ar ? 'اجتز 3 تكليفات DOM بفحص ناجح معتمد (تُمنح XP بعد التحقق فقط).' : 'Pass 3 verified DOM assignments (XP awarded only upon verified pass).'}</p>
            <div class="flex-between text-xs fw-bold" style="margin-bottom:0.35rem;">
              <span>${ar ? 'التقدم المتحقق' : 'Verified Progress'}</span>
              <span>2 / 3</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:66%;background:var(--purple);"></div></div>
          </div>

          <div class="card" style="background:var(--surface-subtle);">
            <strong class="text-sm">${IC("shield", true)} ${ar ? 'هل تتقن JavaScript بالفعل؟' : 'Already proficient in JavaScript?'}</strong>
            <p class="text-xs muted" style="margin:0.35rem 0 0.75rem;">${ar ? 'تقدّم لاختبار Placement النظري والعملي لفتح Reactjs مباشرة دون إعادة الدروس الأساسية.' : 'Take the Theory + Practical Placement exam to unlock Reactjs directly.'}</p>
            <button type="button" class="btn btn-soft btn-sm" style="width:100%;" data-nav="placement">${ar ? 'استعراض شروط Placement' : 'View Placement Rules'}</button>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
