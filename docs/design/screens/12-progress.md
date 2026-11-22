# Progress and evidence / التقدم والأدلة

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-6869); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `progress`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/progress`. **Related issue:** 82.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Header identifies the progress/evidence view and content version. A four-card summary row shows Core, Full, weighted and separate prior self-report; the order follows reading direction. Below is a large evidence matrix in a white card, with columns for course, classification, status, evidence level and score/scope. Status badges are color coded and labeled. Provide an accessible mobile table strategy that retains column associations.

## Behavior, data and boundaries

- Core and Full use their actual distinct denominators; weighted and simple progress must not be conflated. A zero or unknown denominator is unavailable rather than an invented percentage.
- Distinguish learned completion, alternative completion, platform-verified placement and unverified prior self-report. Preserve content-version history and migration choice.
- Present no implied verified mastery without evidence and no static sample learner values.

## States to account for

No data, zero denominator, loading/error, each evidence type, differing content versions and mobile overflow. Make headings and table semantics available to screen readers.

## Acceptance and verification

1. Compare the rendered screen with `progress` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-4` 1504px with four 364px summary cards, gap 16px, height 126px; evidence card 1504×531px, padding 21.6px; table wrapper 1459px wide with 12px radius.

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
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 97; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderProgress() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'الشفافية والأدلة المنفصلة (PRD §6 & §17)' : 'Transparent Progress & Evidence (PRD §6 & §17)'}</div>
          <h1>${ar ? 'تحليل التقدم وأدلة المهارات' : 'Progress Analytics & Skill Evidence'}</h1>
          <p>${ar ? 'نميّز بوضوح بين التقدم البسيط والمرجح، وبين التعلم المكتمل والإكمال البديل وتجاوز Placement والإقرار الذاتي.' : 'Clear separation between simple vs weighted completion, learned vs alternative vs placement bypass vs self-reported.'}</p>
        </div>
        <span class="badge badge-neutral">${ar ? `النسخة النشطة: ${STATE.contentVersion}` : `Active Version: ${STATE.contentVersion}`}</span>
      </div>

      <div class="grid-4" style="margin-bottom:1.25rem;">
        <div class="card">
          <div class="text-xs muted">${ar ? 'Core Track (الأساسية)' : 'Core Track (Main)'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--accent);">68%</div>
          <div class="text-xs muted">237 / 327 ${ar ? 'عنصرًا' : 'items'}</div>
        </div>
        <div class="card">
          <div class="text-xs muted">${ar ? 'Full Track (الكامل)' : 'Full Track (All 8)'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--info);">54%</div>
          <div class="text-xs muted">272 / 431 ${ar ? 'درسًا' : 'lessons'}</div>
        </div>
        <div class="card">
          <div class="text-xs muted">${ar ? 'التقدم المرجّح Weighted' : 'Weighted Progress'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--purple);">61%</div>
          <div class="text-xs muted">${ar ? 'أوزان المشاريع أعلى' : 'Projects weighted higher'}</div>
        </div>
        <div class="card">
          <div class="text-xs muted">${ar ? 'إقرار تعلم سابق (منفصل)' : 'Prior Self-Reported'}</div>
          <div style="font-size:1.75rem;font-weight:900;color:var(--muted);">14</div>
          <div class="text-xs muted">${ar ? 'لا يُضاف للمعتمد' : 'Excluded from verified'}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${IC("shield", true)} ${ar ? 'مصفوفة أدلة المهارات لكل مرحلة' : 'Per-Stage Skill Evidence Matrix'}</h3>
          <span class="text-xs muted">${ar ? 'لا نعرض نسبة إتقان مزعومة بلا أدلة كافية' : 'No mastery score claimed without verified evidence'}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${ar ? 'الكورس' : 'Course'}</th>
                <th>${ar ? 'التصنيف' : 'Type'}</th>
                <th>${ar ? 'الحالة' : 'Status'}</th>
                <th>${ar ? 'مستوى الدليل' : 'Evidence Level'}</th>
                <th>${ar ? 'الدرجة / النطاق' : 'Score / Scope'}</th>
              </tr>
            </thead>
            <tbody>
              ${DATA.courses.map((c) => `
                <tr>
                  <td><strong>${L(c.name)}</strong></td>
                  <td><span class="badge ${c.classification === 'main' ? 'badge-accent' : 'badge-neutral'}">${c.classification === 'main' ? 'Main' : 'Extra'}</span></td>
                  <td>${statusBadge(c.status)}</td>
                  <td class="text-xs mono">${c.evidence}</td>
                  <td class="text-xs">${c.placementScore ? `${c.placementScore.total}% (T:${c.placementScore.theory} / P:${c.placementScore.practical})` : `${c.passedAssignments}/${c.assignments} ${ar ? 'تكليف' : 'tasks'}`}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
```

</details>
