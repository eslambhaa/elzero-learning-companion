# Design system UI kit / نظام التصميم

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-8106); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `designSystem`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `Design reference only; no production route required`. **Related issue:** 79–86.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

The prototype's nineteenth screen is a design-system specimen, not a learner-facing route requirement. It shows a grid of eight skill tiles with course icon and category, an inventory of semantic status chips and a compact set of primary, tonal, outlined and danger buttons. Use it to inspect visual language, component proportions, labels and status distinctions alongside the JSON tokens and design-system documentation.

## Behavior, data and boundaries

- Build reusable production components and semantic tokens rather than importing prototype files. Keep course icons soft-rounded and readable; show statuses with text and not color alone.
- Academy Blue & Amber is the approved palette; alternate prototype palette switches are demonstrations, not automatically product features.
- Inspect responsive and theme variants against the actual reference, and follow approved refinements where the prototype has broken icon strings or overlapping companion.

## States to account for

Light/dark, RTL/LTR, keyboard focus, disabled/loading, long labels, 320px reflow and contrast. UI Kit examples and toolbar must not appear as product navigation.

## Acceptance and verification

1. Compare the rendered screen with `designSystem` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

UI Kit outer card 1504×255px at this viewport; nested `.grid-4` 1459px with four 352.7px columns and 16px gap; skill specimen tiles approximately 353×77px, padding 13.6px and 16px radius.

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
.card-title {
margin: 0; font-size: 1.05rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem;
}
.btn-danger {
background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
  border-color: transparent;
}
.btn-danger:hover {
background: var(--md-sys-color-error);
  color: var(--md-sys-color-on-error);
}
.fw-bold {
font-weight: 700;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 625; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderDesignSystem() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> Design System & UI Kit</div>
          <h1>${ar ? 'نظام التصميم الكامل — Elzero Learning Companion' : 'Complete Design System — Elzero Learning Companion'}</h1>
          <p>${ar ? 'مرجع الألوان والخطوط والشارات وحالات التفاعل المبني على هوية Emerald Forest في المستودع الحالي مع دعم RTL/LTR وLight/Dark وWCAG 2.2 AA.' : 'Color tokens, typography, per-skill badges, status pills & components built on the repo’s Emerald Forest palette.'}</p>
        </div>
      </div>

      <div class="stack-md">
        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("palette", true)} ${ar ? 'ألوان المهارات الثمانية (F40 — مع أيقونة وتسمية نصية)' : '8 Per-Skill Color & Icon Tokens (F40)'}</h3>
          <div class="grid-4">
            ${DATA.courses.map((c) => `
              <div class="card" style="padding:0.85rem;display:flex;align-items:center;gap:0.65rem;">
                <span style="width:48px;height:48px;border-radius:14px;background:${c.color};color:#fff;display:grid;place-items:center;flex-shrink:0;">${c.icon}</span>
                <div>
                  <div class="fw-bold text-sm">${L(c.name)}</div>
                  <div class="text-xs muted">${c.classification.toUpperCase()} • ${c.lessons}L/${c.assignments}A</div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("bookmark", true)} ${ar ? 'شارات الحالات الدلالية' : 'Semantic Status Badges'}</h3>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.5rem;">
              ${statusBadge('completed_learning')}
              ${statusBadge('completed_alternative')}
              ${statusBadge('bypassed_placement')}
              ${statusBadge('in_progress')}
              ${statusBadge('available')}
              ${statusBadge('locked')}
              ${statusBadge('manual_pending')}
              ${statusBadge('self_reported')}
              ${statusBadge('failed')}
            </div>
          </div>

          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("focus", true)} ${ar ? 'الأزرار والتفاعل' : 'Buttons & Interactive Controls'}</h3>
            <div class="flex-center" style="flex-wrap:wrap;gap:0.5rem;">
              <button type="button" class="btn btn-primary">${ar ? 'زر أساسي Primary' : 'Primary Action'}</button>
              <button type="button" class="btn btn-soft">${ar ? 'زر ناعم Soft' : 'Soft Accent'}</button>
              <button type="button" class="btn">${ar ? 'زر ثانوي Default' : 'Secondary'}</button>
              <button type="button" class="btn btn-danger">${ar ? 'إجراء خطر Danger' : 'Danger'}</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
