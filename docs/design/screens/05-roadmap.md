# Roadmap / خريطة المسار

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-8887); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `roadmap`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/roadmap`. **Related issue:** 80.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Title and concise explanation sit above segmented Main/Extra/All filters and List/Skill Tree view controls. The list shows a two-column grid of broad white course cards on desktop, one column on mobile. Each card has a course-colored inline edge, rounded icon tile, ordinal and name, short description, category and status badges, progress bar, prerequisite and an open or locked-preview action. Main courses precede the four extras. Skill-tree mode should communicate real dependencies rather than a decorative chain.

## Behavior, data and boundaries

- Filter without changing learner progress; maintain visible selected and keyboard states. Render server-authoritative course states and prerequisites.
- A locked card can open an informative preview, but must not permit completion or unlock. Preserve guest behavior and existing authorization.
- Do not reproduce visible literal icon expressions found in the prototype; replace with accessible icons.

## States to account for

List and tree; all/main/extra; available, in progress, completed, placement-bypassed and locked preview; empty/error and keyboard-accessible dialog. Unknown percentages are not zero.

## Acceptance and verification

1. Compare the rendered screen with `roadmap` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-2` 1504px with two 742.8px columns and 18.4px gap; each example course card approximately 743×173–174px, padding 21.6px, radius 16px.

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
.card-hover:hover {
transform: translateY(-2px);
  box-shadow: var(--md-elev-2);
  border-color: var(--md-sys-color-primary);
}
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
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
.dag-canvas {
background: var(--md-sys-color-surface-container-low);
  border-radius: var(--md-shape-xl);
  padding: 1.5rem;
  overflow-x: auto;
}
.dag-grid {
display: grid; grid-template-columns: repeat(4, minmax(210px, 1fr)); gap: 1.15rem;
}
.dag-node {
background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid var(--md-sys-color-outline-variant);
  border-radius: var(--md-shape-lg);
  padding: 1.1rem;
  cursor: pointer;
  box-shadow: var(--md-elev-1);
  transition: transform 0.2s var(--md-ease), box-shadow 0.2s var(--md-ease);
}
.dag-node:hover {
transform: translateY(-2px); box-shadow: var(--md-elev-2);
}
.dag-node.locked {
opacity: 0.78; border-style: dashed;
}
.dag-node.completed {
border: 2px solid var(--success);
}
.dag-node.in-progress {
border: 2px solid var(--md-sys-color-primary);
}
.fw-bold {
font-weight: 700;
}
@media (max-width: 1120px) {
.dag-grid {
grid-template-columns: repeat(2, minmax(0, 1fr));
}
}

@media (max-width: 600px) {
.grid-2, .grid-3, .grid-4, .dag-grid {
grid-template-columns: 1fr;
}
}

```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 576; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderRoadmap() {
    const ar = isAr();
    const filtered = DATA.courses.filter((c) => STATE.roadmapFilter === 'all' || c.classification === STATE.roadmapFilter);

    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'خارطة Front-End الرسمية • نسخة v1.2' : 'Official Front-End Roadmap • v1.2'}</div>
          <h1>${ar ? 'مسار التعلم الكامل (8 كورسات)' : 'Complete Learning Roadmap (8 Courses)'}</h1>
          <p>${ar ? 'المهارات الأساسية (Main) تُفتح حسب التبعيات الحقيقية، بينما المهارات الإضافية (Extra) مرنة الترتيب. اضغط على أي مرحلة مقفولة لمعاينتها.' : 'Main skills unlock via real DAG prerequisites; Extra skills are flexible. Click any locked stage for a read-only preview.'}</p>
        </div>
        <div class="flex-center" style="flex-wrap:wrap;">
          <div class="tabs">
            <button type="button" class="tab-btn ${STATE.roadmapFilter === 'all' ? 'active' : ''}" data-action="rm-filter" data-val="all">${ar ? 'الكل (8)' : 'All (8)'}</button>
            <button type="button" class="tab-btn ${STATE.roadmapFilter === 'main' ? 'active' : ''}" data-action="rm-filter" data-val="main">${ar ? 'أساسية Main (4)' : 'Main (4)'}</button>
            <button type="button" class="tab-btn ${STATE.roadmapFilter === 'extra' ? 'active' : ''}" data-action="rm-filter" data-val="extra">${ar ? 'إضافية Extra (4)' : 'Extra (4)'}</button>
          </div>
          <div class="tabs">
            <button type="button" class="tab-btn ${STATE.roadmapView === 'list' ? 'active' : ''}" data-action="rm-view" data-val="list">☰ ${ar ? 'قائمة' : 'List'}</button>
            <button type="button" class="tab-btn ${STATE.roadmapView === 'map' ? 'active' : ''}" data-action="rm-view" data-val="map">' + IC('tree', true) + ' ${ar ? 'خريطة المهارات' : 'Skill Tree'}</button>
          </div>
        </div>
      </div>

      ${STATE.roadmapView === 'list' ? `
        <div class="grid-2">
          ${filtered.map((c) => {
            const pct = Math.round((c.completedLessons / c.lessons) * 100);
            const isLocked = c.status === 'locked';
            return `
              <div class="card card-hover" style="border-inline-start:5px solid ${c.color};cursor:pointer;" data-action="${isLocked ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                <div class="flex-between" style="margin-bottom:0.75rem;">
                  <div class="flex-center" style="gap:0.65rem;">
                    <span style="width:52px;height:52px;border-radius:14px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                    <div>
                      <div class="flex-center">
                        <strong style="font-size:1.05rem;">${c.order}. ${L(c.name)}</strong>
                        <span class="badge ${c.classification === 'main' ? 'badge-accent' : 'badge-neutral'}">${c.classification === 'main' ? (ar ? 'أساسية' : 'Main') : (ar ? 'إضافية' : 'Extra')}</span>
                      </div>
                      <div class="text-xs muted">${L(c.subtitle)}</div>
                    </div>
                  </div>
                  ${statusBadge(c.status)}
                </div>

                <div class="flex-between text-xs muted" style="margin-bottom:0.4rem;">
                  <span>${IC("book", true)} ${c.lessons} ${ar ? 'درس' : 'lessons'} • ' + IC('code', true) + ' ${c.assignments} ${ar ? 'تكليف' : 'assignments'}</span>
                  <span class="fw-bold" style="color:var(--text);">${c.status === 'bypassed_placement' ? (ar ? 'تجاوز 87%' : 'Bypassed 87%') : `${pct}%`}</span>
                </div>
                <div class="progress-track" style="margin-bottom:0.85rem;">
                  <div class="progress-fill" style="width:${c.status === 'bypassed_placement' ? 100 : pct}%;background:${c.color};"></div>
                </div>

                <div class="flex-between text-xs">
                  <span class="muted">${c.prerequisites.length ? `${ar ? 'المتطلب السابق:' : 'Requires:'} ${c.prerequisites.join(', ').toUpperCase()}` : (ar ? 'لا يوجد متطلب سابق' : 'No prerequisites')}</span>
                  <span class="fw-bold" style="color:var(--accent);">${isLocked ? (ar ? '' + IC('eye', true) + ' معاينة المقفول' : '' + IC('eye', true) + ' Locked Preview') : (ar ? 'فتح المرحلة ←' : 'Open Stage →')}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="dag-canvas">
          <div class="flex-between" style="margin-bottom:1.1rem;">
            <div>
              <strong>${IC("tree", true)} ${ar ? 'خريطة التبعيات الحقيقية (DAG Skill Tree)' : 'Real Dependency Graph (DAG Skill Tree)'}</strong>
              <div class="text-xs muted">${ar ? 'التبعيات الفعلية فقط — المهارات الإضافية لا تقفل المهارات الأساسية.' : 'True dependencies only — Extra skills never block Main progression.'}</div>
            </div>
            <span class="badge badge-neutral">431 ${ar ? 'درس' : 'lessons'} • 461 ${ar ? 'تكليف' : 'tasks'}</span>
          </div>
          <div class="dag-grid">
            ${filtered.map((c) => {
              const isLocked = c.status === 'locked';
              const nodeCls = isLocked ? 'locked' : (c.status.startsWith('completed') || c.status === 'bypassed_placement' ? 'completed' : (c.status === 'in_progress' ? 'in-progress' : ''));
              return `
                <div class="dag-node ${nodeCls}" data-action="${isLocked ? 'preview-locked' : 'open-stage'}" data-id="${c.id}">
                  <div class="flex-between" style="margin-bottom:0.6rem;">
                    <span style="width:46px;height:46px;border-radius:13px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                    <span class="badge ${c.classification === 'main' ? 'badge-accent' : 'badge-neutral'}">${c.classification === 'main' ? 'Main' : 'Extra'}</span>
                  </div>
                  <strong style="display:block;margin-bottom:0.25rem;">${L(c.name)}</strong>
                  <div class="text-xs muted" style="margin-bottom:0.6rem;">${c.lessons}L / ${c.assignments}A</div>
                  ${statusBadge(c.status)}
                  <div class="text-xs muted" style="margin-top:0.6rem;padding-top:0.5rem;border-top:1px dashed var(--border);">
                    ${c.prerequisites.length ? `↑ ${ar ? 'يعتمد على:' : 'Prereq:'} ${c.prerequisites.join(' + ').toUpperCase()}` : `★ ${ar ? 'نقطة بداية مفتوحة' : 'Open Entry Node'}`}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `}
    `;
  }
```

</details>
