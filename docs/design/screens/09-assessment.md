# Official assessment / اختبار الزيرو الرسمي

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-9674); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `assessment`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/assessments/[id]`. **Related issue:** 83.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

A page eyebrow, large title and clear explanatory paragraph introduce a two-column pair of white cards. RTL-start card describes the external official source, with a muted URL panel and tonal external-link button. The other card contains a labeled percentage field, a prominent self-report explanation and filled save action. Prototype state tabs at the top switch available, unavailable/alternative and self-reported examples; production derives these states from real data.

## Behavior, data and boundaries

- Open the verified official source; never copy its questions or ask for Elzero credentials. Describe the external result as self-reported unless actual authoritative verification exists.
- If an official assessment is unavailable, show the approved alternative policy and evidence category rather than pretending a result was verified.
- Validate and save only via existing supported contract; disclose errors and do not invent an endpoint.

## States to account for

Official link available/unavailable, alternative policy, invalid percentage, self-reported result, verified only with genuine evidence, save failure and empty state.

## Acceptance and verification

1. Compare the rendered screen with `assessment` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-2` 1504px, 742.8px per column, gap 18.4px; two outer cards approximately 743×278px, 21.6px padding and 16px radius.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
code, pre, .mono {
font-family: var(--font-mono);
}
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
.card-title {
margin: 0; font-size: 1.05rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem;
}
.banner.warning {
background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
}
.banner.info {
background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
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
.fw-bold {
font-weight: 700;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 999; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderAssessment() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'اختبار التعلم الرسمي (المصدر: الزيرو)' : 'Official Learning Assessment (Source: Elzero)'}</div>
          <h1>${ar ? 'توثيق الاختبار الرسمي لمرحلة HTML / CSS' : 'Official Assessment Record — HTML / CSS'}</h1>
          <p>${ar ? 'المنصة لا تنسخ أسئلة الزيرو ولا تطلب بيانات دخولك؛ بل تربطك بالمصدر الرسمي وتوضح مستوى الثقة في النتيجة بصدق.' : 'We never scrape Elzero questions or ask for credentials; we link to the official source and honestly display verification trust levels.'}</p>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${STATE.assessmentState === 'available' ? 'active' : ''}" data-action="assess-state" data-val="available">${ar ? 'متاح' : 'Available'}</button>
          <button type="button" class="tab-btn ${STATE.assessmentState === 'unavailable' ? 'active' : ''}" data-action="assess-state" data-val="unavailable">${ar ? 'غير متوفر (بديل)' : 'Unavailable (Alt)'}</button>
          <button type="button" class="tab-btn ${STATE.assessmentState === 'self_reported' ? 'active' : ''}" data-action="assess-state" data-val="self_reported">${ar ? 'إقرار ذاتي' : 'Self-Reported'}</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="flex-between" style="margin-bottom:0.85rem;">
            <h3 class="card-title">${IC("link", true)} ${ar ? 'المصدر الرسمي للاختبار' : 'Official Assessment Source'}</h3>
            <span class="badge ${STATE.assessmentState === 'unavailable' ? 'badge-warning' : 'badge-info'}">
              ${STATE.assessmentState === 'unavailable' ? (ar ? 'لا يوجد اختبار رسمي' : 'No Official Test') : (ar ? 'خارجي — بدون API' : 'External — No API')}
            </span>
          </div>
          ${STATE.assessmentState === 'unavailable' ? `
            <div class="banner warning">
              <div class="text-sm">
                <strong>${ar ? 'تطبيق سياسة الإكمال البديل:' : 'Alternative Completion Policy Active:'}</strong>
                ${ar ? 'لعدم توفر اختبار رسمي لهذه المرحلة، يمكنك إكمالها عبر اجتياز التكليفات المطلوبة + المشروع المصغر المحدد في صفحة المرحلة.' : 'Because no official test is published for this stage, complete the required assignments + mini-project to unlock the next stage.'}
              </div>
            </div>
          ` : `
            <p class="text-sm muted">${ar ? 'أدّ الاختبار مباشرة على موقع أكاديمية الزيرو ثم وثّق نتيجتك هنا كإقرار ذاتي لتنظيم تقدمك.' : 'Take the assessment on Elzero Web School, then record your score here as self-reported.'}</p>
            <div class="card" style="background:var(--surface-subtle);margin:0.85rem 0;">
              <div class="text-xs muted">${ar ? 'المرجع الرسمي:' : 'Official Reference:'}</div>
              <div class="mono text-sm fw-bold">elzero.org/study/html-2021-study-plan</div>
            </div>
            <button type="button" class="btn btn-soft" data-action="toast" data-msg="${ar ? 'فتح صفحة الاختبار الرسمي للزيرو (محاكاة)' : 'Opening official Elzero assessment page (simulated)'}">↗ ${ar ? 'فتح الاختبار في المصدر الأصلي' : 'Open Official Source'}</button>
          `}
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'توثيق النتيجة الخارجية' : 'Record External Result'}</h3>
          <label class="field-label">${ar ? 'الدرجة التي حصلت عليها (%)' : 'Your Score (%)'}</label>
          <input type="number" class="input" value="92" min="0" max="100" style="margin-bottom:0.85rem;" />
          <div class="banner info" style="margin-bottom:1rem;font-size:0.8rem;">
            <div>${ar ? 'تُسجل هذه النتيجة بحالة Self-Reported (إقرار ذاتي) ولا تُسمى Verified إلا بوجود تكامل رسمي أو اختبار Placement من المنصة.' : 'Recorded strictly as Self-Reported — never labeled Verified without official integration or platform Placement.'}</div>
          </div>
          <button type="button" class="btn btn-primary" data-action="assess-state" data-val="self_reported">${ar ? 'حفظ كإقرار ذاتي' : 'Save as Self-Reported'}</button>
        </div>
      </div>
    `;
  }
```

</details>
