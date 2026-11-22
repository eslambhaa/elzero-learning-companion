# Settings / الإعدادات

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-7805); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `settings`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/settings`. **Related issue:** 85.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Below the heading, two equal white cards on desktop: display and accessibility settings at RTL start, and content/data/privacy at the opposite side. Present labeled rows for language/direction, theme, reduced motion and optional companion, each with its control and explanatory text. The second card groups current content version and compare action, export, and a visually distinct deletion request. Stack cards on narrow screens.

## Behavior, data and boundaries

- Preferences must persist through existing supported account mechanisms and reflect actual saved state; show save errors and avoid claiming persistence while offline.
- Content migration is opt-in after reviewing actual differences and never silently changes progress. Export and delete must invoke real existing flows and confirmation appropriate to the implementation.
- Respect system reduced motion and ensure hiding the companion actually persists where supported.

## States to account for

Preference save pending/failure, content update available/unavailable, migration canceled/confirmed, export unavailable, account-deletion confirmation and errors. Never simulate destructive success.

## Acceptance and verification

1. Compare the rendered screen with `settings` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-2` 1504px with two 742.8px columns and 18.4px gap; each settings card approximately 743×309px, padding 21.6px, radius 16px and 16px vertical row gap.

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
.switch {
position: relative;
  display: inline-flex;
  align-items: center;
  width: 52px;
  height: 32px;
  border-radius: var(--md-shape-full);
  background: var(--md-sys-color-surface-container-highest);
  border: 2px solid var(--md-sys-color-outline);
  cursor: pointer;
  transition: background 0.2s var(--md-ease), border-color 0.2s var(--md-ease);
  padding: 0;
  flex-shrink: 0;
}
.switch[aria-checked='true'] {
background: var(--md-sys-color-primary);
  border-color: var(--md-sys-color-primary);
}
.switch-thumb {
width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--md-sys-color-outline);
  position: absolute;
  inset-inline-start: 6px;
  transition: transform 0.2s var(--md-ease), width 0.2s var(--md-ease), height 0.2s var(--md-ease), background 0.2s var(--md-ease);
}
.switch[aria-checked='true'] .switch-thumb {
width: 24px;
  height: 24px;
  background: var(--md-sys-color-on-primary);
  transform: translateX(18px);
}
html[dir='rtl'] .switch[aria-checked='true'] .switch-thumb {
transform: translateX(-18px);
}
.divider {
height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 495; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderSettings() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'التفضيلات والخصوصية وإدارة النسخ' : 'Preferences, Privacy & Content Versions'}</div>
          <h1>${ar ? 'الإعدادات' : 'Settings'}</h1>
        </div>
      </div>

      <div class="grid-2">
        <div class="card stack-md">
          <h3 class="card-title">${IC("palette", true)} ${ar ? 'العرض والوصولية (WCAG 2.2 AA)' : 'Display & Accessibility (WCAG 2.2 AA)'}</h3>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'اللغة والاتجاه' : 'Language & Direction'}</strong><div class="text-xs muted">RTL / LTR</div></div>
            <button type="button" class="btn btn-sm" data-action="toggle-lang">${isAr() ? 'التبديل إلى English (LTR)' : 'Switch to العربية (RTL)'}</button>
          </div>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'المظهر (فاتح / داكن)' : 'Theme (Light / Dark)'}</strong><div class="text-xs muted">${ar ? 'يحفظ بين الجلسات' : 'Persists across sessions'}</div></div>
            <button type="button" class="btn btn-sm" data-action="toggle-theme">${STATE.theme === 'light' ? '' + IC('moon', true) + ' Dark' : '' + IC('sun', true) + ' Light'}</button>
          </div>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'تقليل الحركة (Reduced Motion)' : 'Reduced Motion'}</strong><div class="text-xs muted">${ar ? 'إيقاف الانتقالات والـ Confetti' : 'Disables animations & confetti'}</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${STATE.reducedMotion}" data-action="toggle-motion"><span class="switch-thumb"></span></button>
          </div>
          <div class="flex-between">
            <div><strong class="text-sm">${ar ? 'إظهار رفيق التعلم (Mascot)' : 'Show Learning Mascot (F41)'}</strong><div class="text-xs muted">${ar ? 'اختياري ويمكن إخفاؤه بالكامل' : 'Optional & completely hideable'}</div></div>
            <button type="button" class="switch" role="switch" aria-checked="${STATE.showMascot}" data-action="toggle-mascot"><span class="switch-thumb"></span></button>
          </div>
        </div>

        <div class="card stack-md">
          <h3 class="card-title">${IC("lock", true)} ${ar ? 'نسخة المحتوى والبيانات والخصوصية' : 'Content Version & Data Privacy'}</h3>
          <div class="flex-between">
            <div>
              <strong class="text-sm">${ar ? `نسخة المسار الحالية: ${STATE.contentVersion}` : `Active Track Version: ${STATE.contentVersion}`}</strong>
              <div class="text-xs muted">${ar ? 'الانتقال للنسخة الجديدة اختياري بموافقتك (AC-26)' : 'Migration is opt-in with full Diff preview (AC-26)'}</div>
            </div>
            <button type="button" class="btn btn-soft btn-sm" data-action="open-migration-modal">${ar ? 'فحص التحديث v1.3' : 'Inspect v1.3 Diff'}</button>
          </div>
          <div class="divider"></div>
          <div class="flex-between">
            <div>
              <strong class="text-sm">${ar ? 'تصدير بياناتك' : 'Export Your Data'}</strong>
              <div class="text-xs muted">${ar ? 'ملف JSON قابل للقراءة (تقدم، ملاحظات، XP)' : 'Readable JSON export (progress, notes, XP)'}</div>
            </div>
            <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تم تجهيز ملف تصدير بياناتك (elzero-export.json)' : 'Prepared your data export (elzero-export.json)'}">⬇ JSON</button>
          </div>
          <div class="flex-between">
            <div>
              <strong class="text-sm" style="color:var(--danger);">${ar ? 'حذف الحساب نهائيًا' : 'Delete Account Permanently'}</strong>
              <div class="text-xs muted">${ar ? 'يزيل بيانات الحساب والملاحظات والظهور المجتمعي' : 'Removes account, notes & community visibility'}</div>
            </div>
            <button type="button" class="btn btn-danger btn-sm" data-action="open-delete-modal">${ar ? 'طلب الحذف' : 'Delete'}</button>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
