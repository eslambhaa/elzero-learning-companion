# Placement / اختبار تحديد المستوى

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-9785); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `placement`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/placement/[stage]`. **Related issue:** 83.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Intro has an eyebrow, large stage-specific heading, explanatory copy and three equal summary cards for total, theory and practical thresholds. A full-width policy card explains attempt and cooldown, with a blue primary start action. The prototype also demonstrates exam and result screens through segmented steps. During the exam show clear time, question/progress hierarchy and theory/practical sections; result design distinguishes pass, partial failure and manual review.

## Behavior, data and boundaries

- Communicate the approved 80% overall, 60% theory and 70% practical thresholds and 24-hour cooldown accurately, while server remains authoritative for eligibility, versioned attempts and unlock.
- Do not treat client-side timer or a self-report as verification; do not grant progress or XP before verified outcome. Show pending review and service errors without implying failure.
- Do not run submitted code in API/developer machine; isolated grading requires separate approved architecture.

## States to account for

Intro, ineligible/cooldown, in-progress, submission, pass, fail, pending review, infrastructure error and retry. No demonstration tabs or invented question bank in production.

## Acceptance and verification

1. Compare the rendered screen with `placement` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-3` 1504px, three 489.1px threshold cards separated by 18.4px; threshold cards 132px tall; policy card 1504×214px; card padding 21.6px and radius 16px.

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
.badge-danger {
background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container);
}
.badge-info {
background: var(--info-soft); color: var(--info);
}
.badge-purple {
background: var(--purple-soft); color: var(--purple);
}
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
}
.banner.warning {
background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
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
.fw-bold {
font-weight: 700;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 1053; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderPlacement() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'اختبار إثبات المستوى من تأليف المنصة (PRD §22.1)' : 'Platform-Authored Placement Exam (PRD §22.1)'}</div>
          <h1>${ar ? 'اختبار Placement — مرحلة JavaScript' : 'Placement Exam — JavaScript Stage'}</h1>
          <p>${ar ? 'اجتز النظري والعملي لفتح مرحلة Reactjs مباشرة بدليل platform_verified دون الحاجة لمشاهدة الدروس السابقة.' : 'Pass Theory & Practical to unlock Reactjs atomically with platform_verified evidence.'}</p>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${STATE.placementTab === 'intro' ? 'active' : ''}" data-action="pl-tab" data-val="intro">1. ${ar ? 'الشروط والحدود' : 'Rules & Scope'}</button>
          <button type="button" class="tab-btn ${STATE.placementTab === 'exam' ? 'active' : ''}" data-action="pl-tab" data-val="exam">2. ${ar ? 'واجهة الاختبار' : 'Live Exam'}</button>
          <button type="button" class="tab-btn ${STATE.placementTab === 'result' ? 'active' : ''}" data-action="pl-tab" data-val="result">3. ${ar ? 'النتائج والانتظار' : 'Results & Cooldown'}</button>
        </div>
      </div>

      ${STATE.placementTab === 'intro' ? `
        <div class="grid-3" style="margin-bottom:1.25rem;">
          <div class="card" style="text-align:center;">
            <div class="text-xs muted">${ar ? 'الحد الإجمالي المعتمد' : 'Required Overall'}</div>
            <div style="font-size:2rem;font-weight:900;color:var(--accent);">≥ 80%</div>
            <div class="text-xs muted">${ar ? 'أوزان مبدئية 40% نظري / 60% عملي' : 'Candidate weights 40/60'}</div>
          </div>
          <div class="card" style="text-align:center;">
            <div class="text-xs muted">${ar ? 'الحد الأدنى للنظري' : 'Minimum Theory'}</div>
            <div style="font-size:2rem;font-weight:900;color:var(--info);">≥ 60%</div>
            <div class="text-xs muted">${ar ? 'شرط مستقل — لا يُعوّض بالعملي' : 'Independent floor'}</div>
          </div>
          <div class="card" style="text-align:center;">
            <div class="text-xs muted">${ar ? 'الحد الأدنى للعملي' : 'Minimum Practical'}</div>
            <div style="font-size:2rem;font-weight:900;color:var(--purple);">≥ 70%</div>
            <div class="text-xs muted">${ar ? 'فحص آلي + Rubric ومراجعة عند الحاجة' : 'Auto + Rubric + Human escalation'}</div>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("note", true)} ${ar ? 'سياسة المحاولة والنزاهة' : 'Attempt & Integrity Policy'}</h3>
          <ul class="text-sm muted" style="margin:0 0 1.25rem;padding-inline-start:1.25rem;">
            <li>${ar ? 'عند الرسوب: تُعرض نقاط الضعف وتُفتح إعادة المحاولة بعد 24 ساعة (محسوبة على الخادم).' : 'On fail: Review hints are shown and retry opens after 24 hours (server-enforced).'}</li>
            <li>${ar ? 'النجاح يمنح +30 XP للاختبار فقط ويفتح المرحلة التالية ذريًا، ولا يعلّم الدروس المتجاوزة كمكتملة.' : 'Passing awards +30 XP for the exam only & unlocks next stage without marking skipped lessons done.'}</li>
            <li>${ar ? 'الأعطال التقنية في الفاحص لا تُحتسب كرسوب وتتيح الاستئناف الآمن.' : 'Technical grader outages never count as a learner failure.'}</li>
          </ul>
          <button type="button" class="btn btn-primary btn-lg" data-action="pl-tab" data-val="exam">${IC("shield", true)} ${ar ? 'بدء محاولة Placement الآن (45 دقيقة)' : 'Start Placement Attempt (45 mins)'}</button>
        </div>
      ` : STATE.placementTab === 'exam' ? `
        <div class="grid-2">
          <div class="card">
            <div class="flex-between" style="margin-bottom:0.75rem;">
              <span class="badge badge-info">${ar ? 'القسم النظري (40%)' : 'Theory Section (40%)'}</span>
              <span class="mono text-sm fw-bold">${IC("planner", true)} 41:18</span>
            </div>
            <p class="fw-bold">${ar ? 'س1: ما ترتيب تنفيذ Microtasks مقابل Macrotasks في JavaScript Event Loop؟' : 'Q1: What is the execution order of Microtasks vs Macrotasks in JS Event Loop?'}</p>
            <div class="stack-sm" style="margin-top:0.85rem;">
              <label class="card" style="padding:0.65rem;cursor:pointer;"><input type="radio" name="q1" /> Sync → Macrotask → Microtask</label>
              <label class="card" style="padding:0.65rem;cursor:pointer;border-color:var(--accent);background:var(--accent-soft);"><input type="radio" name="q1" checked /> Sync → Microtask (Promise) → Macrotask (Timer)</label>
              <label class="card" style="padding:0.65rem;cursor:pointer;"><input type="radio" name="q1" /> Macrotask → Sync → Microtask</label>
            </div>
          </div>

          <div class="card">
            <div class="flex-between" style="margin-bottom:0.75rem;">
              <span class="badge badge-purple">${ar ? 'القسم العملي (60%)' : 'Practical Challenge (60%)'}</span>
              <span class="badge badge-neutral">Isolated Grader</span>
            </div>
            <p class="text-sm fw-bold" style="margin:0 0 0.65rem;">${ar ? 'اكتب دالة groupBy(items, key) تجمّع مصفوفة كائنات حسب مفتاح محدد بدون تعديل المصفوفة الأصلية.' : 'Implement groupBy(items, key) without mutating the original array.'}</p>
            <textarea class="code-textarea" style="min-height:165px;border-radius:10px;">function groupBy(items, key) {\n  return items.reduce((acc, item) => {\n    const k = item[key];\n    (acc[k] = acc[k] || []).push(item);\n    return acc;\n  }, {});\n}</textarea>
            <div class="flex-between" style="margin-top:0.9rem;">
              <span class="text-xs muted">${ar ? 'نسخة الاختبار المثبتة: js-pl-v1.2' : 'Pinned version: js-pl-v1.2'}</span>
              <button type="button" class="btn btn-primary" data-action="pl-tab" data-val="result">${ar ? 'تسليم الاختبار وعرض النتيجة' : 'Submit & View Result'}</button>
            </div>
          </div>
        </div>
      ` : `
        <div class="card" style="margin-bottom:1rem;">
          <div class="flex-between" style="margin-bottom:1rem;">
            <strong>${ar ? 'محاكاة حالات النتيجة (PRD AC-18, AC-19, AC-20):' : 'Simulate Result States (AC-18, AC-19, AC-20):'}</strong>
            <div class="tabs">
              <button type="button" class="tab-btn ${STATE.placementResultMode === 'pass' ? 'active' : ''}" data-action="pl-res" data-val="pass">${ar ? 'نجاح وفتح المرحلة' : 'Pass & Unlock'}</button>
              <button type="button" class="tab-btn ${STATE.placementResultMode === 'partial_fail' ? 'active' : ''}" data-action="pl-res" data-val="partial_fail">${ar ? 'رسوب جزئي (85% لكن نظري 55%)' : 'Partial Fail (85% / Theory 55%)'}</button>
              <button type="button" class="tab-btn ${STATE.placementResultMode === 'pending' ? 'active' : ''}" data-action="pl-res" data-val="pending">${ar ? 'انتظار مراجعة بشرية' : 'Pending Review'}</button>
            </div>
          </div>

          ${STATE.placementResultMode === 'pass' ? `
            <div class="banner" style="margin-bottom:1rem;">
              <div>
                <strong>${IC("award", true)} ${ar ? 'تهانينا! اجتزت Placement بنجاح — تم فتح مرحلة Reactjs ذريًا' : 'Passed! Reactjs Stage Unlocked Atomically'}</strong>
                <div class="text-xs" style="margin-top:0.25rem;">${ar ? 'الإجمالي: 87% • النظري: 82% (≥60%) • العملي: 90% (≥70%) • +30 XP للاختبار فقط • دليل: platform_verified' : 'Total: 87% • Theory: 82% • Practical: 90% • +30 XP • Evidence: platform_verified'}</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" data-nav="roadmap">${ar ? 'الانتقال إلى Reactjs' : 'Go to Reactjs'}</button>
            </div>
          ` : STATE.placementResultMode === 'partial_fail' ? `
            <div class="banner danger" style="margin-bottom:1rem;">
              <div>
                <strong>✕ ${ar ? 'لم يتحقق شرط النجاح المركب (AC-19)' : 'Composite Pass Floor Not Met (AC-19)'}</strong>
                <div class="text-xs" style="margin-top:0.25rem;">${ar ? 'الإجمالي: 85% (ناجح) • العملي: 95% (ناجح) • النظري: 55% (أقل من الحد الأدنى 60%) — لا تُفتح المرحلة.' : 'Total: 85% • Practical: 95% • Theory: 55% (Below 60% floor) — Stage stays locked.'}</div>
              </div>
              <span class="badge badge-danger mono">${IC("planner", true)} ${ar ? 'إعادة المحاولة بعد: 23:58:14' : 'Retry in: 23:58:14'}</span>
            </div>
            <div class="card" style="background:var(--surface-subtle);">
              <strong class="text-sm">${IC("bookmark", true)} ${ar ? 'توصيات المراجعة (بدون كشف بنك الأسئلة):' : 'Review Hints (No answer bank leaked):'}</strong>
              <ul class="text-xs muted" style="margin:0.4rem 0 0;padding-inline-start:1.2rem;">
                <li>${ar ? 'راجع الـ Event Loop وترتيب Microtasks مقابل Macrotasks (الدروس 169–175).' : 'Review Event Loop Microtasks vs Macrotasks (Lessons 169–175).'}</li>
                <li>${ar ? 'راجع سياق this وClosures (الدروس 64–70).' : 'Review this binding & Closures (Lessons 64–70).'}</li>
              </ul>
            </div>
          ` : `
            <div class="banner warning">
              <div>
                <strong>${IC("planner", true)} ${ar ? 'القسم العملي بانتظار مراجعة بشرية (pending_review — AC-20)' : 'Practical Pending Human Review (AC-20)'}</strong>
                <div class="text-xs" style="margin-top:0.25rem;">${ar ? 'النظري: 84% ✓ — العملي يحتاج تأكيد مراجع للـ Rubric. لن تُفتح المرحلة أو تُمنح الشارة قبل اعتماد المراجعة.' : 'Theory: 84% ✓ — Practical escalated for Rubric review. No unlock until approved.'}</div>
              </div>
            </div>
          `}
        </div>
      `}
    `;
  }
```

</details>
