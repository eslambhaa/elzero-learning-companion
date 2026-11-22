# Stage details / تفاصيل المرحلة

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-9152); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `stage`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/roadmap/[stage]`. **Related issue:** 80.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

At the top show back-to-roadmap, version and status chips, a large course-colored icon and course title. A stage selector and placement action sit opposite the heading where space permits. Desktop uses a large lesson-group card at RTL start and a smaller completion-requirements card at the other side. Each nested tonal lesson group has a range, title, status, counts and separate lesson/assignment actions. The side panel shows real lesson and assignment progress, project and assessment requirements, and a tonal alternative-completion notice.

## Behavior, data and boundaries

- Distinguish source lessons/assignments from platform-added requirements; link back to the original source.
- Reflect actual stage availability and prerequisite state; a locked stage is preview-only. Placement and alternative completion have distinct evidence labels.
- Do not fabricate group counts or copy sample JavaScript progress. A broken `IC(...)` string in the reference is a defect, not UI.

## States to account for

Available, in progress, learned, alternative completion, verified placement, locked, unavailable source and missing requirements. Handle empty groups and errors without false completion.

## Acceptance and verification

1. Compare the rendered screen with `stage` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns and 20px gap; main stage card approximately 963×630px, padding 21.6px; grouped rows approximately 918×97px, padding 15.2px 16.8px and 8px vertical gap.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
code, pre, .mono {
font-family: var(--font-mono);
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
.badge-warning {
background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);
}
.badge-info {
background: var(--info-soft); color: var(--info);
}
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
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
.divider {
height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 671; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderStage() {
    const ar = isAr();
    const c = DATA.courses.find((x) => x.id === STATE.selectedStageId) || DATA.courses[2];
    const pct = Math.round((c.completedLessons / c.lessons) * 100);

    return `
      <div class="page-header">
        <div>
          <div class="flex-center" style="margin-bottom:0.35rem;">
            <button type="button" class="btn btn-sm" data-nav="roadmap">← ${ar ? 'العودة للخارطة' : 'Back to Roadmap'}</button>
            <span class="badge badge-neutral">${ar ? `إصدار المحتوى ${c.version}` : `Content ${c.version}`}</span>
            ${statusBadge(c.status)}
          </div>
          <h1 style="display:flex;align-items:center;gap:0.65rem;">
            <span style="width:54px;height:54px;border-radius:15px;background:${c.color};color:#fff;display:inline-grid;place-items:center;flex-shrink:0;">${c.icon}</span>
            ${L(c.name)} — ${L(c.subtitle)}
          </h1>
        </div>
        <div class="flex-center">
          <select class="select" style="width:auto;" data-action="switch-stage" aria-label="اختر مرحلة">
            ${DATA.courses.map((item) => `<option value="${item.id}" ${item.id === c.id ? 'selected' : ''}>${item.order}. ${L(item.name)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-soft" data-nav="placement">${IC("shield", true)} ${ar ? 'اختبار Placement للتجاوز' : 'Placement Bypass'}</button>
        </div>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${IC("folder", true)} ${ar ? 'مجموعات الدروس والتكليفات المرتبطة' : 'Lesson Groups & Grouped Assignments'}</h3>
                <p class="card-subtitle">${ar ? 'التكليفات مجمّعة بنطاق دروسها الحقيقي تمامًا كما في موقع أكاديمية الزيرو.' : 'Assignments are grouped by their real lesson ranges as published on Elzero.'}</p>
              </div>
              <span class="text-xs mono muted">${c.sourceLabel}</span>
            </div>
            <div class="stack-sm">
              ${c.groups.map((g) => `
                <div class="card" style="background:var(--surface-subtle);padding:0.95rem 1.05rem;">
                  <div class="flex-between" style="margin-bottom:0.45rem;">
                    <div>
                      <span class="badge badge-neutral mono" style="margin-inline-end:0.4rem;">${ar ? `الدروس ${g.range}` : `Lessons ${g.range}`}</span>
                      <strong>${L(g.title)}</strong>
                    </div>
                    ${statusBadge(g.status)}
                  </div>
                  <div class="flex-between text-xs muted">
                    <span>${IC("book", true)} ${g.lessons} ${ar ? 'دروس' : 'lessons'} • ' + IC('code', true) + ' ${g.assignments} ${ar ? 'تكليفات' : 'assignments'}</span>
                    <div class="flex-center">
                      <button type="button" class="btn btn-sm" data-nav="lesson">${IC("play", true)} ${ar ? 'الدروس' : 'Lessons'}</button>
                      <button type="button" class="btn btn-primary btn-sm" data-nav="assignment">${IC("code", true)} ${ar ? 'التكليفات' : 'Tasks'}</button>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'شروط إكمال المرحلة' : 'Stage Completion Requirements'}</h3>
            <div class="stack-sm text-sm">
              <div class="flex-between">
                <span>${ar ? 'الدروس المطلوبة (المصدر: الزيرو)' : 'Required Lessons (Source: Elzero)'}</span>
                <strong>${c.completedLessons} / ${c.lessons}</strong>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${c.color};"></div></div>
              <div class="flex-between" style="margin-top:0.5rem;">
                <span>${ar ? 'التكليفات المطلوبة (المصدر: الزيرو)' : 'Required Assignments (Elzero)'}</span>
                <strong>${c.passedAssignments} / ${c.assignments}</strong>
              </div>
              <div class="divider"></div>
              <div class="flex-between">
                <span>${ar ? 'مشروع مصغر (إضافة المنصة)' : 'Mini-Project (Platform Addition)'}</span>
                <span class="badge badge-warning">${ar ? 'مطلوب للبديل' : 'Required'}</span>
              </div>
              <div class="flex-between">
                <span>${ar ? 'اختبار الزيرو الرسمي' : 'Official Elzero Test'}</span>
                ${c.hasOfficialTest
                  ? `<button type="button" class="btn btn-sm" data-nav="assessment">${ar ? 'متاح ←' : 'Available →'}</button>`
                  : `<span class="badge badge-info">${ar ? 'غير متوفر ← سياسة بديلة' : 'Unavailable → Alternative'}</span>`}
              </div>
            </div>
          </div>

          <div class="banner info">
            <div class="text-xs">
              <strong>${ar ? 'سياسة الإكمال البديل:' : 'Alternative Completion Policy:'}</strong>
              ${ar ? 'عند عدم توفر اختبار رسمي للزيرو، تُكمل المرحلة عبر التكليفات والمشروع المطلوب بحالة Alternative Completion دون الادعاء بـ Verified Mastery.' : 'When no official Elzero test exists, completing required tasks & project grants Alternative Completion without claiming Verified Mastery.'}
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
