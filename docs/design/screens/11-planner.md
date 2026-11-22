# Planner and timer / المخطط والمؤقت

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-6668); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `planner`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/planner`. **Related issue:** 84.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Under a page title and estimated completion chip, desktop uses a wide primary column with a centered timer card and weekly plan card, plus a narrower column with review queue and weekly summary. The timer shows a large monospace time, status label, primary start/pause and outlined reset. Weekly day tiles wrap as needed and distinguish today and completed states with labels as well as color. Review cards show due timing, subject and an action.

## Behavior, data and boundaries

- A study session begins explicitly; never count time merely for opening the page. Follow approved idle/hidden-tab handling and avoid counting overlapping sessions.
- Estimates must be marked as estimates; plan changes and review entries reflect actual service state. Do not silently create time or completion.
- Make timer updates accessible without announcing every second; support reduced motion.

## States to account for

No plan, stopped, running, paused, hidden/idle, completed goal, missing review, service failure and no estimate. The sample 25:00 and dates are demonstration values.

## Acceptance and verification

1. Compare the rendered screen with `planner` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns and 20px gap; timer card approximately 963×269px, padding 28px; weekly calendar uses four 217.5px columns with 16px gap; standard cards 16px radius.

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
.badge-warning {
background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);
}
.badge-info {
background: var(--info-soft); color: var(--info);
}
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
}
.fw-bold {
font-weight: 700;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 10; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderPlanner() {
    const ar = isAr();
    const mins = String(Math.floor(STATE.timerSeconds / 60)).padStart(2, '0');
    const secs = String(STATE.timerSeconds % 60).padStart(2, '0');

    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'الاستمرارية والوقت النشط (PRD §6.2 & F30)' : 'Habits & Active Study Time (PRD §6.2 & F30)'}</div>
          <h1>${ar ? 'مخطط المذاكرة ومؤقت التركيز' : 'Study Planner & Focus Timer'}</h1>
          <p>${ar ? 'الوقت لا يُحسب بمجرد فتح الصفحة — ابدأ جلسة صريحة وتوقف مؤقتًا عند الحاجة.' : 'Time is never counted passively — start an explicit session and pause anytime.'}</p>
        </div>
        <span class="badge badge-info">${IC("calendar", true)} ${ar ? 'تاريخ الانتهاء التقديري: 14 مارس 2027 (تقديري)' : 'Est. Completion: Mar 14, 2027 (Estimate)'}</span>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card" style="text-align:center;padding:1.75rem;">
            <span class="badge ${STATE.timerRunning ? 'badge-success' : 'badge-neutral'}">${STATE.timerRunning ? (ar ? '● جلسة نشطة قيد التسجيل' : '● Active Session Recording') : (ar ? 'متوقف مؤقتًا' : 'Paused / Idle')}</span>
            <div class="mono" id="timer-display" style="font-size:3.25rem;font-weight:900;margin:0.65rem 0;letter-spacing:0.04em;color:var(--accent);">${mins}:${secs}</div>
            <div class="text-xs muted" style="margin-bottom:1.1rem;">${ar ? 'تتوقف الجلسة تلقائيًا بعد دقيقة من إخفاء الصفحة وتُخصم الفترات المتداخلة.' : 'Auto-pauses after 1 min hidden; overlapping intervals are deduplicated.'}</div>
            <div class="flex-center" style="justify-content:center;gap:0.65rem;">
              <button type="button" class="btn btn-primary btn-lg" data-action="timer-toggle">${STATE.timerRunning ? (ar ? '⏸ إيقاف مؤقت' : '⏸ Pause') : (ar ? '▶ بدء جلسة تركيز' : '▶ Start Focus Session')}</button>
              <button type="button" class="btn btn-lg" data-action="timer-reset">↺ ${ar ? 'إعادة ضبط 25د' : 'Reset 25m'}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("calendar", true)} ${ar ? 'خطة الأسبوع الحالي (توزيع قابل للتعديل)' : 'This Week Schedule (Flexible)'}</h3>
              <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تمت إعادة توزيع المهام المتأخرة تلقائيًا دون فقد أي إنجاز' : 'Rebalanced behind tasks without losing any progress'}">${ar ? 'إعادة توزيع الخطة' : 'Rebalance Plan'}</button>
            </div>
            <div class="grid-4">
              ${[
                { d: ar ? 'الأحد' : 'Sun', st: 'done', t: '65m • 2 tasks' },
                { d: ar ? 'الإثنين' : 'Mon', st: 'done', t: '50m • 2 tasks' },
                { d: ar ? 'الثلاثاء' : 'Tue', st: 'done', t: '70m • 3 tasks' },
                { d: ar ? 'الأربعاء' : 'Wed', st: 'grace', t: '12h Grace ✓' },
                { d: ar ? 'الخميس' : 'Thu', st: 'done', t: '60m • 2 tasks' },
                { d: ar ? 'الجمعة' : 'Fri', st: 'today', t: '45/60m • 1/2' },
                { d: ar ? 'السبت' : 'Sat', st: 'plan', t: ar ? 'مخطط: 60د' : 'Planned: 60m' }
              ].map((day) => `
                <div class="card" style="padding:0.75rem;background:${day.st === 'today' ? 'var(--accent-soft)' : 'var(--surface-subtle)'};border-color:${day.st === 'today' ? 'var(--accent)' : 'var(--border)'};">
                  <div class="flex-between">
                    <strong class="text-sm">${day.d}</strong>
                    <span>${day.st === 'done' ? '' + IC('check', true) + '' : day.st === 'grace' ? '' + IC('planner', true) + '' : day.st === 'today' ? '' + IC('target', true) + '' : '○'}</span>
                  </div>
                  <div class="text-xs muted" style="margin-top:0.35rem;">${day.t}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("sync", true)} ${ar ? 'قائمة المراجعة الدورية (F29)' : 'Spaced Review Queue (F29)'}</h3>
              <span class="badge badge-warning">${DATA.reviewQueue.length}</span>
            </div>
            <div class="stack-sm">
              ${DATA.reviewQueue.map((r) => `
                <div class="card" style="padding:0.75rem;background:var(--surface-subtle);">
                  <div class="flex-between">
                    <span class="badge badge-neutral">${r.course}</span>
                    <span class="text-xs fw-bold" style="color:var(--warning);">${L(r.due)}</span>
                  </div>
                  <div class="text-sm fw-bold" style="margin:0.35rem 0;">${r.lesson}</div>
                  <button type="button" class="btn btn-sm" data-nav="lesson">${ar ? 'مراجعة سريعة' : 'Quick Review'}</button>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.5rem;">${IC("progress", true)} ${ar ? 'ملخص الأسبوع الماضي' : 'Last Week Summary'}</h3>
            <div class="stack-sm text-sm">
              <div class="flex-between"><span>${ar ? 'الوقت النشط المسجل' : 'Active Study Time'}</span><strong>5h 40m</strong></div>
              <div class="flex-between"><span>${ar ? 'التكليفات المجتازة (متحقق)' : 'Verified Tasks Passed'}</span><strong>11</strong></div>
              <div class="flex-between"><span>${ar ? 'دروس مُعلنة (إقرار ذاتي)' : 'Self-Reported Lessons'}</span><strong>16</strong></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
