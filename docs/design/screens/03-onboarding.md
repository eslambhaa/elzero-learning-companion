# Onboarding / الإعداد الأولي

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-8576); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `onboarding`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/onboarding`. **Related issue:** 79.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

A minimal public header sits above a centered white 780px maximum-width wizard card with 28px corners. Inside, a pale horizontal three-part stepper has numbered circles and a raised white active segment. Each step has a small step badge, prominent title, concise helper copy, tonal field panels and a footer separated by a hairline. Footer places back at one end and next/skip actions at the other. In RTL step 1 is on the right. On mobile stack fields, maintain readable step labels and avoid clipping.

Step 1 uses side-by-side tonal boxes with segmented pill choices for Arabic/English and light/dark, plus a full-width timezone selector. Step 2 collects a dual daily target (time and tasks) using the actual supported controls. Step 3 presents selectable starting-path cards and a final action; inspect each step in the hosted prototype.

## Behavior, data and boundaries

- Next/back preserve entered values; selected segments expose their state and keyboard behavior. Validate before advancing and show associated inline errors.
- Load existing preferences and use the existing server action/API contract for persistence. Show loading, signed-out, save failure, retry and confirmation honestly. Do not fabricate an authenticated session.
- Skip never creates progress, XP or verified mastery. A prior-experience or placement choice must not unlock content without the real verified backend flow.

## States to account for

Three steps; signed-out; preference load failure; invalid input; saving and retry; saved state after reload; skip; unsupported entry paths. Verify authenticated behavior separately from a visual fixture.

## Acceptance and verification

1. Compare the rendered screen with `onboarding` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.ob-shell` width 780px; `.ob-card` 780×576px, 34.4px padding, 24px gap, 28px radius; step-1 grid 2 × 345.4px with 18.4px gap; field boxes have 16px vertical/17.6px horizontal padding and 18px radius.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.badge-warning {
background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);
}
.badge-purple {
background: var(--purple-soft); color: var(--purple);
}
.input, .textarea, .select {
width: 100%;
  padding: 0.72rem 0.95rem;
  border-radius: var(--md-shape-xs);
  border: 1px solid var(--md-sys-color-outline);
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  font-size: 0.88rem;
  transition: border-color 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease);
}
.input:focus, .textarea:focus, .select:focus {
border-color: var(--md-sys-color-primary);
  box-shadow: 0 0 0 2px var(--md-sys-color-primary);
  outline: none;
}
.field-label {
display: block; font-size: 0.82rem; font-weight: 700; margin-bottom: 0.4rem; color: var(--md-sys-color-on-surface-variant);
}
.auth-topbar {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.auth-brand-link {
display: inline-flex;
  align-items: center;
  gap: 0.7rem;
  background: transparent;
  border: none;
  padding: 0.25rem;
  cursor: pointer;
  color: inherit;
  font: inherit;
  text-align: start;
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
.ob-shell {
max-width: 780px;
  width: 100%;
  min-height: calc(100vh - 110px);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}
.ob-card {
margin-block: auto;
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.58);
  border-radius: 28px;
  padding: clamp(1.35rem, 3vw, 2.15rem);
  box-shadow: var(--md-elev-2);
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
html[data-theme='dark'] .ob-card {
background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.22);
}
.ob-stepper {
display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.65rem;
  padding: 0.45rem;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low);
}
html[data-theme='dark'] .ob-stepper {
background: var(--md-sys-color-surface-container);
}
.ob-step {
display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.55rem 0.75rem;
  border-radius: 14px;
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.82rem;
  font-weight: 700;
  transition: background 0.18s var(--md-ease), color 0.18s var(--md-ease);
}
.ob-step.active {
background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-primary);
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .ob-step.active {
background: var(--md-sys-color-surface-container-high);
}
.ob-step.done {
color: var(--success);
}
.ob-step-num {
width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--md-sys-color-surface-container-highest);
  display: grid;
  place-items: center;
  font-size: 0.78rem;
  font-weight: 800;
  flex-shrink: 0;
}
.ob-step.active .ob-step-num {
background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
}
.ob-step.done .ob-step-num {
background: var(--success-soft);
  color: var(--success);
}
.ob-heading h1 {
margin: 0 0 0.35rem;
  font-size: clamp(1.35rem, 2.4vw, 1.65rem);
  font-weight: 800;
}
.ob-heading p {
margin: 0 0 1.25rem;
  font-size: 0.9rem;
  color: var(--md-sys-color-on-surface-variant);
}
.ob-field-box {
background: var(--md-sys-color-surface-container-low);
  border-radius: 18px;
  padding: 1rem 1.1rem;
}
html[data-theme='dark'] .ob-field-box {
background: var(--md-sys-color-surface-container);
}
.ob-mini-icon {
width: 38px;
  height: 38px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.ob-choice-card {
display: flex;
  align-items: flex-start;
  gap: 0.85rem;
  width: 100%;
  padding: 1rem 1.1rem;
  border-radius: 18px;
  border: 2px solid transparent;
  background: var(--md-sys-color-surface-container-low);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  cursor: pointer;
  transition: border-color 0.18s var(--md-ease), background 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease);
}
html[data-theme='dark'] .ob-choice-card {
background: var(--md-sys-color-surface-container);
}
.ob-choice-card:hover {
border-color: var(--md-sys-color-outline-variant);
}
.ob-choice-card.selected {
border-color: var(--md-sys-color-primary);
  background: color-mix(in srgb, var(--md-sys-color-primary-container) 35%, var(--md-sys-color-surface-container-lowest));
  box-shadow: var(--md-elev-1);
}
.ob-footer {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding-top: 1rem;
  border-top: 1px solid rgba(196, 198, 208, 0.45);
}
@media (max-width: 640px) {
.ob-stepper {
grid-template-columns: 1fr;
}
}

```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 248; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderOnboarding() {
    const ar = isAr();
    const step = STATE.onboardingStep;
    const stepsMeta = [
      { n: 1, ar: 'التفضيلات والوقت', en: 'Preferences & Timezone' },
      { n: 2, ar: 'الهدف اليومي', en: 'Daily Goal' },
      { n: 3, ar: 'نقطة البداية', en: 'Starting Path' }
    ];

    return `
      <div class="ob-shell">
        <div class="auth-topbar">
          <button type="button" class="auth-brand-link" data-nav="welcome">
            <div class="brand-mark">E</div>
            <div class="brand-text">
              <strong>Elzero</strong>
              <span>Learning Companion</span>
            </div>
          </button>
          <div class="flex-center">
            <button type="button" class="btn btn-sm" data-action="toggle-lang">${isAr() ? 'English' : 'العربية'}</button>
            <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${ar ? 'تغيير المظهر' : 'Toggle Theme'}">${STATE.theme === 'light' ? IC('moon', true) : IC('sun', true)}</button>
          </div>
        </div>

        <div class="ob-card">
          <div class="ob-stepper" role="list" aria-label="${ar ? 'خطوات الإعداد' : 'Onboarding Steps'}">
            ${stepsMeta.map((s) => `
              <div class="ob-step ${step === s.n ? 'active' : step > s.n ? 'done' : ''}" role="listitem">
                <span class="ob-step-num">${step > s.n ? IC('check', true) : s.n}</span>
                <span class="ob-step-label">${ar ? s.ar : s.en}</span>
              </div>
            `).join('')}
          </div>

          <div class="ob-body">
            ${step === 1 ? `
              <div class="ob-heading">
                <span class="badge badge-accent" style="margin-bottom:0.55rem;">${ar ? 'الخطوة 1 من 3' : 'Step 1 of 3'}</span>
                <h1>${ar ? 'اضبط لغتك ومظهرك ومنطقتك الزمنية' : 'Set Your Language, Theme & Timezone'}</h1>
                <p>${ar ? 'نستخدم منطقتك الزمنية لحساب السلسلة اليومية (Streak) وفترة السماح 12 ساعة بدقة.' : 'Your timezone powers accurate Daily Streak & 12-hour grace period tracking.'}</p>
              </div>

              <div class="grid-2" style="margin-bottom:1.15rem;">
                <div class="ob-field-box">
                  <label class="field-label">${IC('globe', true)} ${ar ? 'اللغة والاتجاه' : 'Language & Direction'}</label>
                  <div class="flex-center" style="gap:0.5rem;">
                    <button type="button" class="btn ${isAr() ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-lang" data-val="ar">العربية (RTL)</button>
                    <button type="button" class="btn ${!isAr() ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-lang" data-val="en">English (LTR)</button>
                  </div>
                </div>
                <div class="ob-field-box">
                  <label class="field-label">${IC('palette', true)} ${ar ? 'المظهر' : 'Appearance'}</label>
                  <div class="flex-center" style="gap:0.5rem;">
                    <button type="button" class="btn ${STATE.theme === 'light' ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-theme" data-val="light">${IC('sun', true)} ${ar ? 'فاتح' : 'Light'}</button>
                    <button type="button" class="btn ${STATE.theme === 'dark' ? 'btn-primary' : 'btn-soft'}" style="flex:1;" data-action="set-theme" data-val="dark">${IC('moon', true)} ${ar ? 'داكن' : 'Dark'}</button>
                  </div>
                </div>
              </div>

              <div class="ob-field-box">
                <label class="field-label" for="ob-tz">${IC('planner', true)} ${ar ? 'المنطقة الزمنية' : 'Timezone'}</label>
                <select id="ob-tz" class="select" style="border-radius:12px;">
                  <option selected>Africa/Cairo (UTC+02:00)</option>
                  <option>Asia/Riyadh (UTC+03:00)</option>
                  <option>Europe/London (UTC+00:00)</option>
                  <option>America/New_York (UTC-05:00)</option>
                </select>
              </div>
            ` : step === 2 ? `
              <div class="ob-heading">
                <span class="badge badge-accent" style="margin-bottom:0.55rem;">${ar ? 'الخطوة 2 من 3' : 'Step 2 of 3'}</span>
                <h1>${ar ? 'حدد هدفك اليومي المزدوج (وقت + مهام)' : 'Set Your Dual Daily Goal (Time + Tasks)'}</h1>
                <p>${ar ? 'نحسب وقت المذاكرة النشط والمهام العملية بشكل مستقل حتى تبني عادة تعلّم ثابتة بدون ضغط.' : 'We track active study time and completed practical tasks independently to build a steady habit.'}</p>
              </div>

              <div class="grid-2" style="margin-bottom:1.1rem;">
                <div class="ob-field-box">
                  <div class="flex-center" style="margin-bottom:0.65rem;">
                    <span class="ob-mini-icon" style="background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);">${IC('planner', true)}</span>
                    <strong class="text-sm">${ar ? 'وقت المذاكرة النشط يوميًا' : 'Daily Active Study Time'}</strong>
                  </div>
                  <select class="select" style="border-radius:12px;">
                    <option>30 ${ar ? 'دقيقة / يوم' : 'mins / day'}</option>
                    <option selected>60 ${ar ? 'دقيقة / يوم (موصى به)' : 'mins / day (Recommended)'}</option>
                    <option>90 ${ar ? 'دقيقة / يوم' : 'mins / day'}</option>
                    <option>120 ${ar ? 'دقيقة / يوم' : 'mins / day'}</option>
                  </select>
                </div>

                <div class="ob-field-box">
                  <div class="flex-center" style="margin-bottom:0.65rem;">
                    <span class="ob-mini-icon" style="background:var(--md-sys-color-tertiary-container);color:var(--md-sys-color-on-tertiary-container);">${IC('check', true)}</span>
                    <strong class="text-sm">${ar ? 'هدف المهام والتكليفات اليومية' : 'Daily Practical Tasks Goal'}</strong>
                  </div>
                  <select class="select" style="border-radius:12px;">
                    <option>1 ${ar ? 'مهمة / يوم' : 'task / day'}</option>
                    <option selected>2 ${ar ? 'مهمتان / يوم (متوازن)' : 'tasks / day (Balanced)'}</option>
                    <option>3 ${ar ? 'مهام / يوم' : 'tasks / day'}</option>
                  </select>
                </div>
              </div>

              <div class="welcome-disclaimer">
                ${IC('flame', true)}
                <span>${ar ? 'السلسلة اليومية (Streak) تتضمن فترة سماح 12 ساعة، وانقطاعها لا يخصم أي نقاط XP أبدًا.' : 'Daily Streak includes a 12-hour grace window, and breaking it never deducts XP.'}</span>
              </div>
            ` : `
              <div class="ob-heading">
                <span class="badge badge-accent" style="margin-bottom:0.55rem;">${ar ? 'الخطوة 3 من 3' : 'Step 3 of 3'}</span>
                <h1>${ar ? 'من أين تفضّل أن تبدأ رحلتك؟' : 'Where Would You Like to Start?'}</h1>
                <p>${ar ? 'اختر المسار الأنسب لمستواك الحالي — ويمكنك التقدم لاختبار Placement لأي مرحلة لاحقًا.' : 'Pick the entry point that matches your experience — you can take Placement for any stage later.'}</p>
              </div>

              <div class="stack-sm">
                <button type="button" class="ob-choice-card ${STATE.onboardingPath === 'fresh' ? 'selected' : ''}" data-action="set-ob-path" data-val="fresh">
                  <span class="ob-mini-icon" style="background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);">${IC('rocket', true)}</span>
                  <div style="flex:1;min-width:0;text-align:start;">
                    <div class="flex-between">
                      <strong>${ar ? 'البدء من الصفر (مرحلة HTML)' : 'Start Fresh from HTML'}</strong>
                      <span class="badge badge-accent">${ar ? 'للمبتدئين' : 'Beginners'}</span>
                    </div>
                    <p class="text-xs muted" style="margin:0.3rem 0 0;">${ar ? 'اتبع الترتيب الرسمي المراجع خطوة بخطوة مع خطة يومية واضحة.' : 'Follow the official audited roadmap step by step with a clear daily plan.'}</p>
                  </div>
                </button>

                <button type="button" class="ob-choice-card ${STATE.onboardingPath === 'placement' ? 'selected' : ''}" data-action="set-ob-path" data-val="placement">
                  <span class="ob-mini-icon" style="background:var(--purple-soft);color:var(--purple);">${IC('shield', true)}</span>
                  <div style="flex:1;min-width:0;text-align:start;">
                    <div class="flex-between">
                      <strong>${ar ? 'أعرف بعض المراحل — اختبار Placement' : 'I Know Some Stages — Take Placement'}</strong>
                      <span class="badge badge-purple">${ar ? 'يفتح المرحلة التالية' : 'Unlocks Next Stage'}</span>
                    </div>
                    <p class="text-xs muted" style="margin:0.3rem 0 0;">${ar ? 'اختبار نظري وعملي (≥80% إجمالي) يمنحك دليل مهارة موثق ويفتح المرحلة التالية فورًا.' : 'Theory + Practical exam (≥80% total) grants verified evidence & unlocks the next stage.'}</p>
                  </div>
                </button>

                <button type="button" class="ob-choice-card ${STATE.onboardingPath === 'import' ? 'selected' : ''}" data-action="set-ob-path" data-val="import">
                  <span class="ob-mini-icon" style="background:var(--md-sys-color-tertiary-container);color:var(--md-sys-color-on-tertiary-container);">${IC('note', true)}</span>
                  <div style="flex:1;min-width:0;text-align:start;">
                    <div class="flex-between">
                      <strong>${ar ? 'تسجيل تعلم سابق (إقرار شخصي فقط)' : 'Log Prior Learning (Self-Reported Only)'}</strong>
                      <span class="badge badge-warning">${ar ? 'لا يفتح مراحل ولا XP' : 'No Unlock / No XP'}</span>
                    </div>
                    <p class="text-xs muted" style="margin:0.3rem 0 0;">${ar ? 'يظهر في سجلك الشخصي لتنظيم المراجعة فقط. فتح المراحل المقفولة يتطلب Placement ناجحًا.' : 'Displayed in your personal log for reference only. Stage unlocks require Placement.'}</p>
                  </div>
                </button>
              </div>
            `}
          </div>

          <div class="ob-footer">
            <button type="button" class="btn" ${step === 1 ? 'disabled style="opacity:0.45;"' : ''} data-action="ob-prev">${ar ? 'السابق' : 'Back'}</button>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.5rem;">
              <button type="button" class="btn btn-sm" data-nav="dashboard">${ar ? 'تخطي (بدون تقدم)' : 'Skip (No progress)'}</button>
              ${step < 3
                ? `<button type="button" class="btn btn-primary" data-action="ob-next">${ar ? 'التالي ←' : 'Next →'}</button>`
                : `<button type="button" class="btn btn-primary" data-action="ob-finish">${ar ? 'بدء التعلم ✓' : 'Finish & Start ✓'}</button>`}
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
