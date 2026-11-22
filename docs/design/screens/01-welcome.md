# Welcome / الصفحة الترحيبية

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-8304); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `welcome`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/`. **Related issue:** 79.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

**Desktop:** a centered, wide public layout on a pale surface. A floating 20px rounded navigation holds the E mark and independent/unofficial badge at the RTL start and theme, language, sign-in and primary start controls at the other end. Below, a large white 28px hero is split into two balanced columns: the RTL text and actions at the right, and a pale tonal roadmap preview panel at the left. Stack these regions on narrow screens without changing their order of importance.

The text column contains a small blue informational pill, a large multiline bold headline, supporting paragraph, primary filled start button, tonal placement button, outlined guest button, and a discreet attribution strip. The preview contains a heading, version chip, four white course rows with colored icon tiles, counts and status badges, followed by four extra-course icons and a full-width roadmap action. Below the hero are four compact statistic cards, three feature cards and a final blue call-to-action band.

## Behavior, data and boundaries

- Start opens the supported onboarding path; sign-in opens login; guest access opens a real guest-accessible roadmap or an honest available preview. Placement entry must reflect actual availability.
- Course order is HTML, CSS, JavaScript, Reactjs, then Command Line, Jest, TypeScript, SASS. Counts and progress badges in the prototype are sample data; use a trustworthy published source and date or omit the numbers.
- Clearly identify the companion as free, independent and unofficial. Do not make personalized completion claims for a visitor.

## States to account for

Guest; signed-in entry; missing/stale inventory; unavailable placement or roadmap; narrow wrapping of three actions. Avoid demo learner statuses for visitors.

## Acceptance and verification

1. Compare the rendered screen with `welcome` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.welcome-shell` 1220px wide; `.welcome-hero-card` 1156×596.8px with 40px padding and 28px radius; inner grid 1074px with 579.0px text / 455.0px track columns and 40px gap; `.welcome-track-card` 455×488.1px, 18.4px padding, 22px radius. Main course tile 44×44px/13px radius; extra tile 30×30px/9px radius; title 44px/800/53.68px line height; four stat cards 277px wide with 16px gaps.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
.eyebrow-dot {
width: 7px; height: 7px; border-radius: 50%; background: var(--md-sys-color-primary);
}
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.badge-success {
background: var(--success-soft); color: var(--success);
}
.fw-bold {
font-weight: 700;
}
.welcome-shell {
max-width: 1220px;
  margin: 0 auto;
  padding: 1.15rem clamp(1rem, 3vw, 2rem) 4rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
.welcome-nav {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 0.65rem 1rem;
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 20px;
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .welcome-nav {
background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.2);
}
.welcome-hero-card {
background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 28px;
  padding: clamp(1.4rem, 3.2vw, 2.5rem);
  box-shadow: var(--md-elev-2);
}
html[data-theme='dark'] .welcome-hero-card {
background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.2);
}
.welcome-hero-grid {
display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
  gap: clamp(1.5rem, 3vw, 2.5rem);
  align-items: center;
}
.welcome-eyebrow-pill {
display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.35rem 0.85rem;
  border-radius: 9999px;
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  font-size: 0.78rem;
  font-weight: 700;
  margin-bottom: 1rem;
}
.welcome-title {
margin: 0 0 0.85rem;
  font-size: clamp(1.85rem, 3.6vw, 2.75rem);
  font-weight: 800;
  line-height: 1.22;
  letter-spacing: -0.015em;
}
.welcome-desc {
margin: 0 0 1.4rem;
  font-size: 1rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.68;
  max-width: 54ch;
}
.welcome-disclaimer {
display: flex;
  align-items: flex-start;
  gap: 0.55rem;
  padding: 0.75rem 0.95rem;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low);
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.78rem;
  line-height: 1.55;
}
html[data-theme='dark'] .welcome-disclaimer {
background: var(--md-sys-color-surface-container);
}
.welcome-track-card {
background: var(--md-sys-color-surface-container-low);
  border-radius: 22px;
  padding: 1.15rem;
  border: 1px solid rgba(196, 198, 208, 0.45);
}
html[data-theme='dark'] .welcome-track-card {
background: var(--md-sys-color-surface-container);
  border-color: rgba(142, 144, 153, 0.18);
}
.welcome-course-row {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  width: 100%;
  padding: 0.6rem 0.75rem;
  border-radius: 16px;
  border: 1px solid transparent;
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  cursor: pointer;
  transition: transform 0.16s var(--md-ease), border-color 0.16s var(--md-ease), box-shadow 0.16s var(--md-ease);
}
html[data-theme='dark'] .welcome-course-row {
background: var(--md-sys-color-surface-container-low);
}
.welcome-course-row:hover {
transform: translateY(-1px);
  border-color: var(--md-sys-color-primary);
  box-shadow: var(--md-elev-1);
}
.welcome-course-tile {
width: 44px;
  height: 44px;
  border-radius: 13px;
  color: #fff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.welcome-extra-strip {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-top: 0.85rem;
  padding: 0.6rem 0.75rem;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-lowest);
}
html[data-theme='dark'] .welcome-extra-strip {
background: var(--md-sys-color-surface-container-low);
}
.welcome-mini-tile {
width: 30px;
  height: 30px;
  border-radius: 9px;
  color: #fff;
  display: grid;
  place-items: center;
}
.welcome-mini-tile .course-icon-svg {
width: 18px;
  height: 18px;
}
.welcome-stats-grid {
display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}
.welcome-stat-card {
background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 20px;
  padding: 1.15rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .welcome-stat-card {
background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.18);
}
.welcome-stat-card strong {
font-size: 1.65rem;
  font-weight: 800;
  color: var(--md-sys-color-primary);
  line-height: 1.2;
}
.welcome-stat-card span {
font-size: 0.8rem;
  color: var(--md-sys-color-on-surface-variant);
}
.welcome-feature-card {
background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 22px;
  padding: 1.4rem;
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .welcome-feature-card {
background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.18);
}
.welcome-feature-icon {
width: 48px;
  height: 48px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  margin-bottom: 0.9rem;
}
.welcome-feature-card h3 {
margin: 0 0 0.45rem;
  font-size: 1.05rem;
  font-weight: 800;
}
.welcome-feature-card p {
margin: 0;
  font-size: 0.86rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.6;
}
.welcome-cta-banner {
background: linear-gradient(145deg, #005ac1 0%, #003e8a 100%);
  color: #fff;
  border-radius: 24px;
  padding: clamp(1.35rem, 3vw, 2rem);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
  box-shadow: var(--md-elev-2);
}
html[data-theme='dark'] .welcome-cta-banner {
background: linear-gradient(145deg, #0b3c7d 0%, #062552 100%);
}
@media (max-width: 960px) {
.welcome-hero-grid {
grid-template-columns: 1fr;
}
}

@media (max-width: 960px) {
.welcome-stats-grid {
grid-template-columns: repeat(2, minmax(0, 1fr));
}
}

@media (max-width: 560px) {
.welcome-stats-grid {
grid-template-columns: 1fr;
}
}

```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 10; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderWelcome() {
    const ar = isAr();
    const mainCourses = DATA.courses.filter((c) => c.classification === 'main');
    const extraCourses = DATA.courses.filter((c) => c.classification === 'extra');

    return `
      <div class="welcome-shell">
        <header class="welcome-nav">
          <div class="flex-center" style="gap:0.75rem;flex-wrap:wrap;">
            <div class="brand-mark">E</div>
            <div class="brand-text">
              <strong>Elzero</strong>
              <span>Learning Companion</span>
            </div>
            <span class="badge badge-accent">${T().unofficialTag}</span>
          </div>
          <div class="flex-center" style="flex-wrap:wrap;gap:0.45rem;">
            <button type="button" class="icon-btn" data-action="toggle-lang" title="${ar ? 'تغيير اللغة' : 'Toggle Language'}">${isAr() ? 'EN' : 'ع'}</button>
            <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${ar ? 'تغيير المظهر' : 'Toggle Theme'}">${STATE.theme === 'light' ? IC('moon', true) : IC('sun', true)}</button>
            <button type="button" class="btn btn-sm" data-nav="login">${ar ? 'تسجيل الدخول' : 'Sign In'}</button>
            <button type="button" class="btn btn-primary btn-sm" data-nav="onboarding">${ar ? 'ابدأ مجانًا' : 'Start Free'}</button>
          </div>
        </header>

        <section class="welcome-hero-card">
          <div class="welcome-hero-grid">
            <div class="welcome-hero-copy">
              <div class="welcome-eyebrow-pill">
                <span class="eyebrow-dot"></span>
                <span>${ar ? 'مسار Front-End كامل • 8 كورسات • 431 درسًا • 461 تكليفًا' : 'Full Front-End Track • 8 Courses • 431 Lessons • 461 Assignments'}</span>
              </div>
              <h1 class="welcome-title">${ar ? 'رتّب رحلة تعلّمك مع أكاديمية الزيرو — بالتطبيق الحقيقي لا مجرد المشاهدة' : 'Structure Your Elzero Front-End Journey — With Real Practice, Not Just Watching'}</h1>
              <p class="welcome-desc">${ar
                ? 'منصة ويب تعليمية مجانية ومستقلة تساعدك تعرف خطوتك التالية، تحل التكليفات المجمّعة، تثبت خبرتك السابقة باختبار Placement عادل، وتتابع تقدمك بخصوصية كاملة بين أجهزتك.'
                : 'A free, independent web companion that clarifies your next step, organizes grouped assignments, verifies prior skills via fair Placement exams, and syncs progress privately across devices.'}</p>

              <div class="flex-center" style="flex-wrap:wrap;gap:0.65rem;margin-bottom:1.35rem;">
                <button type="button" class="btn btn-primary btn-lg" data-nav="onboarding">${IC('rocket', true)} ${ar ? 'ابدأ رحلتك الآن' : 'Start Your Journey'}</button>
                <button type="button" class="btn btn-soft btn-lg" data-nav="placement">${IC('shield', true)} ${ar ? 'عندي خبرة سابقة (Placement)' : 'Prior Experience? (Placement)'}</button>
                <button type="button" class="btn btn-lg" data-nav="roadmap">${IC('compass', true)} ${ar ? 'تصفح كزائر' : 'Browse as Guest'}</button>
              </div>

              <div class="welcome-disclaimer">
                ${IC('shield', true)}
                <span>${ar ? 'مشروع مستقل مجاني وغير رسمي وغير تابع لأكاديمية الزيرو — جميع الدروس والتكليفات تُنسب وترتبط بمصدرها الأصلي بالكامل.' : 'Independent, free, unofficial companion not affiliated with Elzero Web School — all lessons & assignments link directly to original sources.'}</span>
              </div>
            </div>

            <div class="welcome-track-card">
              <div class="flex-between" style="margin-bottom:0.9rem;">
                <div>
                  <strong style="font-size:0.98rem;">${ar ? 'خريطة المسار الأساسي (Main)' : 'Core Main Track (v1.2)'}</strong>
                  <div class="text-xs muted">${ar ? 'تُفتح المراحل بتبعيات حقيقية DAG' : 'Unlocked via real DAG prerequisites'}</div>
                </div>
                <span class="badge badge-success">v1.2</span>
              </div>

              <div class="stack-sm">
                ${mainCourses.map((c) => `
                  <button type="button" class="welcome-course-row" data-action="${c.status === 'locked' ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                    <div class="flex-center" style="gap:0.75rem;min-width:0;">
                      <span class="welcome-course-tile" style="background:${c.color};">${c.icon}</span>
                      <div style="min-width:0;text-align:start;">
                        <div class="fw-bold text-sm">${c.order}. ${L(c.name)}</div>
                        <div class="text-xs muted">${c.lessons} ${ar ? 'درس' : 'lessons'} • ${c.assignments} ${ar ? 'تكليف' : 'tasks'}</div>
                      </div>
                    </div>
                    ${statusBadge(c.status)}
                  </button>
                `).join('')}
              </div>

              <div class="welcome-extra-strip">
                <span class="text-xs fw-bold muted">${ar ? '+ 4 مهارات إضافية مرنة:' : '+ 4 Flexible Extra Skills:'}</span>
                <div class="flex-center" style="gap:0.35rem;">
                  ${extraCourses.map((c) => `
                    <span class="welcome-mini-tile" style="background:${c.color};" title="${L(c.name)}">${c.icon}</span>
                  `).join('')}
                </div>
              </div>

              <button type="button" class="btn btn-soft btn-sm" style="width:100%;margin-top:0.75rem;" data-nav="roadmap">${ar ? 'استعراض جميع الكورسات الثمانية ←' : 'Explore All 8 Courses →'}</button>
            </div>
          </div>
        </section>

        <section class="welcome-stats-grid">
          <div class="welcome-stat-card">
            <strong>8</strong>
            <span>${ar ? 'كورسات (4 أساسية + 4 إضافية)' : 'Courses (4 Main + 4 Extra)'}</span>
          </div>
          <div class="welcome-stat-card">
            <strong>431</strong>
            <span>${ar ? 'درسًا مرتبطًا بالمصدر الأصلي' : 'Lessons Linked to Source'}</span>
          </div>
          <div class="welcome-stat-card">
            <strong>461</strong>
            <span>${ar ? 'تكليفًا مجمّعًا حسب نطاق الدروس' : 'Grouped Practical Tasks'}</span>
          </div>
          <div class="welcome-stat-card">
            <strong>100%</strong>
            <span>${ar ? 'مجاني وخاص بدون إعلانات' : 'Free, Private & Ad-Free'}</span>
          </div>
        </section>

        <section class="grid-3">
          <div class="welcome-feature-card">
            <div class="welcome-feature-icon" style="background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);">${IC('target')}</div>
            <h3>${ar ? 'تمييز صادق بين المشاهدة والإتقان' : 'Honest Distinction: Watching vs Mastery'}</h3>
            <p>${ar ? '0 XP على تشغيل الفيديوهات التزامًا بسياسة YouTube. النقاط والتقدم المعتمد مرتبطان فقط بحل التكليفات والمشاريع.' : '0 XP for passive video playback per YouTube policy. Rewards and verified evidence come strictly from real practice.'}</p>
          </div>
          <div class="welcome-feature-card">
            <div class="welcome-feature-icon" style="background:var(--md-sys-color-tertiary-container);color:var(--md-sys-color-on-tertiary-container);">${IC('shield')}</div>
            <h3>${ar ? 'تجاوز عادل عبر اختبار Placement' : 'Fair Placement Bypass'}</h3>
            <p>${ar ? 'تعرف HTML أو CSS مسبقًا؟ اجتز اختبارًا نظريًا وعمليًا (80% إجمالي، 60% نظري، 70% عملي) لتفتح المرحلة التالية فورًا.' : 'Already know HTML or CSS? Pass our Theory + Practical exam (80/60/70) to unlock the next stage cleanly.'}</p>
          </div>
          <div class="welcome-feature-card">
            <div class="welcome-feature-icon" style="background:var(--md-sys-color-secondary-container);color:var(--md-sys-color-on-secondary-container);">${IC('lock')}</div>
            <h3>${ar ? 'خصوصية افتراضية ومجتمع اختياري' : 'Private by Default, Opt-In Community'}</h3>
            <p>${ar ? 'ملفك وملاحظاتك خاصة تمامًا. دعوة لوحة الترتيب لا تظهر إلا بعد إتمام 50% من المسار الكامل وباسم مستعار فقط.' : 'Your profile and notes stay private. Leaderboard invitations only appear at 50% Full Track with a pseudonym.'}</p>
          </div>
        </section>

        <section class="welcome-cta-banner">
          <div>
            <h2 style="margin:0 0 0.35rem;font-size:1.35rem;">${ar ? 'جاهز تبدأ مسار Front-End بخطة واضحة؟' : 'Ready to Start Front-End with a Clear Plan?'}</h2>
            <p class="text-sm" style="margin:0;opacity:0.88;">${ar ? 'اضبط هدفك اليومي في دقيقة واحدة، أو استعرض لوحة التحكم التفاعلية مباشرة.' : 'Set your daily goal in one minute, or preview the interactive dashboard right away.'}</p>
          </div>
          <div class="flex-center" style="flex-wrap:wrap;gap:0.6rem;">
            <button type="button" class="btn btn-lg" style="background:#fff;color:#005ac1;border:none;" data-nav="onboarding">${ar ? 'ابدأ الإعداد الأولي' : 'Start Onboarding'}</button>
            <button type="button" class="btn btn-lg" style="background:rgba(255,255,255,0.16);color:#fff;border-color:rgba(255,255,255,0.32);" data-nav="dashboard">${ar ? 'معاينة لوحة التحكم' : 'Preview Dashboard'}</button>
          </div>
        </section>
      </div>
    `;
  }
```

</details>
