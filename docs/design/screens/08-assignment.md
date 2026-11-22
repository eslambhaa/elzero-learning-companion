# Assignment and code editor / الواجب ومحرر الكود

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-9540); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `assignment`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/assignments/[id]`. **Related issue:** 83.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

A small metadata row (lesson range, difficulty, reward when verified) precedes a bold assignment title and status badge. Two-column desktop layout: wide work area at RTL start and a narrower rubric/status area opposite. The work area has segmented editor versus GitHub/manual submission tabs; the editor mock is a dark monospace panel with toolbar, followed by preview/result space. The rubric is a white card with weighted criteria and status. On small screens stack editor, rubric and feedback in a readable order.

## Behavior, data and boundaries

- Map real draft, submitted, checking, passed, failed, manual pending, self-reported and grader-unavailable states to clear text and badges. Submission alone is not a pass; outage is not failure.
- Validate submission URLs on the server and communicate that a GitHub link is not proof of quality. Preserve user work on errors.
- An editor is UI only until an independently approved isolated grading worker exists; never execute untrusted learner code in the API or on developer machines. Do not copy mock preview execution.

## States to account for

Draft, unsupported editor, submitted, checking, passed, failed, awaiting human review, self-reported, service outage, invalid URL and retry. Prototype status selector is not production UI.

## Acceptance and verification

1. Compare the rendered screen with `assignment` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns, gap 20px; code editor approximately 963×455px and radius 16px; editor text area 220px tall with 16px padding; sidebar rubric card 521×199px.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
code, pre, .mono {
font-family: var(--font-mono);
}
.nav-item.active .md-icon {
stroke-width: 2.25;
}
.proto-select, .proto-btn {
background: #282c36;
  color: #e2e2e9;
  border: 1px solid #44474f;
  border-radius: var(--md-shape-full);
  padding: 0.28rem 0.78rem;
  font: inherit;
  font-size: 0.77rem;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  transition: background 0.18s var(--md-ease), border-color 0.18s var(--md-ease);
}
.proto-btn:hover {
background: #343946; border-color: #adc6ff;
}
.proto-btn.active {
background: #adc6ff; color: #002e69; border-color: #adc6ff;
}
.nav-item.active {
background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-weight: 700;
}
.nav-item.active .nav-badge {
background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
}
.card-title {
margin: 0; font-size: 1.05rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem;
}
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.badge-success {
background: var(--success-soft); color: var(--success);
}
.badge-warning {
background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);
}
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
}
.banner.danger {
background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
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
.code-editor-shell {
border-radius: var(--md-shape-lg);
  overflow: hidden;
  background: #13161c;
  color: #e2e2e9;
  box-shadow: var(--md-elev-2);
}
.code-editor-bar {
background: #1b1f27;
  padding: 0.6rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.code-textarea {
width: 100%;
  min-height: 220px;
  background: #13161c;
  color: #d8e2ff;
  border: none;
  padding: 1rem;
  font-family: var(--font-mono);
  font-size: 0.84rem;
  line-height: 1.6;
  resize: vertical;
  direction: ltr;
  text-align: left;
}
.tour-dot.active {
background: var(--md-sys-color-tertiary);
}
.fw-bold {
font-weight: 700;
}
.nav-item.active {
background: var(--md-sys-color-surface-container-highest);
  color: var(--md-sys-color-on-surface);
}
html[data-theme='light'] .nav-item.active {
background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-primary);
}
.ob-step.active {
background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-primary);
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .ob-step.active {
background: var(--md-sys-color-surface-container-high);
}
.ob-step.active .ob-step-num {
background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 895; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderAssignment() {
    const ar = isAr();
    const sampleCode = [
      '// Solution: Dynamic DOM Card',
      'function verifyCard(cardEl) {',
      '  cardEl.dataset.verified = "true";',
      '  return "DOM Event Verified";',
      '}'
    ].join('\n');

    return `
      <div class="page-header">
        <div>
          <div class="flex-center" style="margin-bottom:0.3rem;">
            <span class="badge badge-neutral mono">JS Lessons 86–93</span>
            <span class="badge badge-warning">${ar ? 'متوسط' : 'Medium'}</span>
            <span class="badge badge-accent">+20 XP (${ar ? 'عند النجاح المعتمد' : 'On Verified Pass'})</span>
          </div>
          <h1>${ar ? 'تكليف #88 — توليد عناصر DOM والتفاعل مع الأحداث' : 'Assignment #88 — Dynamic DOM & Event Handling'}</h1>
        </div>
        ${statusBadge(STATE.assignmentStatus)}
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="tabs">
            <button type="button" class="tab-btn ${STATE.assignmentTab === 'editor' ? 'active' : ''}" data-action="assign-tab" data-val="editor">' + IC('code', true) + ' ${ar ? 'محرر الكود داخل المتصفح (Sandbox)' : 'In-Browser Code Editor (Sandbox)'}</button>
            <button type="button" class="tab-btn ${STATE.assignmentTab === 'github' ? 'active' : ''}" data-action="assign-tab" data-val="github">' + IC('link', true) + ' ${ar ? 'تسليم رابط GitHub / يدوي' : 'GitHub Repo / Manual Submission'}</button>
          </div>

          ${STATE.assignmentTab === 'editor' ? `
            <div class="code-editor-shell">
              <div class="code-editor-bar">
                <span class="mono text-xs">solution.js (Isolated Sandbox Worker)</span>
                <div class="flex-center">
                  <button type="button" class="proto-btn" data-action="toggle-preview-sim">▶ ${ar ? 'معاينة التفاعل' : 'Test Interaction'}</button>
                  <button type="button" class="proto-btn active" data-action="run-grader">✓ ${ar ? 'تشغيل الفحص الآلي المعزول' : 'Run Isolated Auto-Grader'}</button>
                </div>
              </div>
              <textarea id="code-editor-area" class="code-textarea" spellcheck="false">${sampleCode}</textarea>
              <div style="background:#0c1411;padding:0.45rem 0.9rem;font-size:0.75rem;color:#93aba0;border-top:1px solid #243930;">
                ${ar ? 'المعاينة الحية المعزولة (بدون أسرار أو شبكة):' : 'Live Isolated Preview (No secrets / No network):'}
              </div>
              <div style="background:#ffffff;color:#13221d;padding:1.25rem;">
                <div style="border:2px solid #146348;border-radius:12px;padding:1rem;max-width:360px;">
                  <h3 style="margin:0 0 0.5rem;">${STATE.previewClicked ? 'DOM Event Verified ✓' : 'Elzero DOM Task #88'}</h3>
                  <button type="button" class="btn btn-primary btn-sm" data-action="toggle-preview-sim">${ar ? 'اختبر الحدث (Click)' : 'Trigger Click Event'}</button>
                </div>
              </div>
            </div>
          ` : `
            <div class="card">
              <h3 class="card-title" style="margin-bottom:0.5rem;">${IC("link", true)} ${ar ? 'تسليم رابط مستودع GitHub' : 'Submit GitHub Repository URL'}</h3>
              <p class="text-sm muted" style="margin:0 0 1rem;">${ar ? 'تذكير مهم (PRD §2): رفع رابط GitHub يُسجّل الحالة كـ Submitted فقط وليس Passed أو Verified حتى اجتياز الفحص أو المراجعة البشرية.' : 'Important (PRD §2): Submitting a GitHub link sets status to Submitted, not Passed or Verified, until checked or reviewed.'}</p>
              <label class="field-label">${ar ? 'رابط المستودع (SSRF-Protected)' : 'Repository URL (SSRF-Protected)'}</label>
              <input type="text" class="input mono" value="repo/elzero-js-dom-88" />
              <div class="flex-between" style="margin-top:1rem;">
                <span class="text-xs muted">${ar ? 'مهلة المراجعة اليدوية المتوقعة: 24–48 ساعة' : 'Expected manual review SLA: 24–48h'}</span>
                <button type="button" class="btn btn-primary" data-action="submit-github">${ar ? 'إرسال للمراجعة' : 'Submit for Review'}</button>
              </div>
            </div>
          `}

          ${STATE.assignmentStatus === 'passed' ? `
            <div class="banner">
              <div>
                <strong>${IC("check", true)} ${ar ? 'اجتاز الحل جميع الاختبارات الحتمية (4/4)!' : 'Passed all 4/4 deterministic checks!'}</strong>
                <div class="text-xs" style="margin-top:0.2rem;">${ar ? 'تم تسجيل +20 XP مرة واحدة في سجل XP Ledger وتحديث تقدم مرحلة JavaScript.' : '+20 XP recorded once in XP Ledger and JavaScript stage progress updated.'}</div>
              </div>
            </div>
          ` : STATE.assignmentStatus === 'failed' ? `
            <div class="banner danger">
              <div>
                <strong>✕ ${ar ? 'فشل الاختبار #3: لم يتغير نص العنصر عند الضغط على الزر' : 'Test #3 Failed: Element text did not update on click'}</strong>
                <div class="text-xs" style="margin-top:0.2rem;">${ar ? 'تلميح: تحقق من ربط الحدث ثم أعد المحاولة.' : 'Hint: Verify event binding and retry.'}</div>
              </div>
            </div>
          ` : ''}
        </div>

        <div class="stack-md">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'معايير التقييم (Rubric)' : 'Grading Rubric'}</h3>
            <div class="stack-sm text-sm">
              <div class="flex-between"><span>1. ${ar ? 'بنية DOM دلالية صحيحة' : 'Valid Semantic DOM'}</span><span class="badge badge-success">25%</span></div>
              <div class="flex-between"><span>2. ${ar ? 'معالجة الحدث بدون أخطاء Console' : 'Error-free Event Handler'}</span><span class="badge badge-success">35%</span></div>
              <div class="flex-between"><span>3. ${ar ? 'فصل الكود عن HTML' : 'Clean JS Separation'}</span><span class="badge badge-neutral">20%</span></div>
              <div class="flex-between"><span>4. ${ar ? 'حالات الحافة والإتاحة' : 'Edge Cases & A11y'}</span><span class="badge badge-neutral">20%</span></div>
            </div>
          </div>

          <div class="card">
            <div class="text-xs fw-bold muted" style="margin-bottom:0.5rem;">${ar ? 'محاكاة جميع حالات التسليم (PRD §4):' : 'Simulate All Submission States:'}</div>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.35rem;">
              ${['draft', 'checking', 'passed', 'failed', 'manual_pending', 'self_reported'].map((st) => `
                <button type="button" class="btn btn-sm ${STATE.assignmentStatus === st ? 'btn-primary' : ''}" data-action="assign-status" data-val="${st}">${st}</button>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
