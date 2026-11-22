# Private profile / الملف الشخصي

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-7680); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `profile`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/profile`. **Related issue:** 85.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Page heading and a private-status chip lead to a broad identity card with avatar, name, privacy explanation, optional pseudonym/level chips and settings action. A portfolio card below shows project tiles with title, technology and verification badge. A narrower evidence card lists earned evidence with source, status and date. On mobile stack identity, evidence and portfolio without losing label associations.

## Behavior, data and boundaries

- Profile is private by default; use only authenticated owner-authorized data. A pseudonym appears only when the user has actually chosen one.
- Distinguish reviewed portfolio projects from self-reported GitHub submissions; a link alone does not prove quality.
- Use truthful empty and unavailable states for missing rewards, portfolio or evidence.

## States to account for

Private profile, no alias, empty projects, reviewed and self-reported evidence, unauthenticated/denied and data errors. Do not expose sample personal identity.

## Acceptance and verification

1. Compare the rendered screen with `profile` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns, gap 20px; profile card about 963×133px; portfolio panel 963×180px with two 449.9px tiles and 18.4px gap; cards 16px radius.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
code, pre, .mono {
font-family: var(--font-mono);
}
.avatar {
width: 38px;
  height: 38px;
  border-radius: 50%;
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 0.85rem;
  flex-shrink: 0;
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
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.badge-success {
background: var(--success-soft); color: var(--success);
}
.badge-purple {
background: var(--purple-soft); color: var(--purple);
}
.badge-neutral {
background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant);
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 430; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderProfile() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'ملف خاص افتراضيًا (PRD §10 & F07)' : 'Private by Default (PRD §10 & F07)'}</div>
          <h1>${ar ? 'الملف الشخصي وأدلة المهارات' : 'Private Profile & Portfolio'}</h1>
        </div>
        <span class="badge badge-success">${IC("lock", true)} ${ar ? 'البروفايل خاص' : 'Profile Private'}</span>
      </div>
      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card flex-between">
            <div class="flex-center" style="gap:1rem;">
              <div class="avatar" style="width:62px;height:62px;font-size:1.4rem;">إب</div>
              <div>
                <h2 style="margin:0;">${ar ? 'إسلام بهاء' : 'Eslam Bahaa'}</h2>
                <div class="text-sm muted">${ar ? 'حساب OAuth خاص — البريد مخفي ولا يُنشر أبدًا' : 'Private OAuth Account — Email hidden & never published'}</div>
                <div class="flex-center" style="margin-top:0.4rem;">
                  <span class="badge badge-accent">Level 7 • 1,240 XP</span>
                  <span class="badge badge-neutral mono">Alias: ${STATE.pseudonym}</span>
                </div>
              </div>
            </div>
            <button type="button" class="btn btn-sm" data-nav="settings">${ar ? 'تعديل الإعدادات' : 'Edit Settings'}</button>
          </div>

          <div class="card">
            <h3 class="card-title" style="margin-bottom:0.85rem;">${IC("briefcase", true)} ${ar ? 'مشاريع الـ Portfolio' : 'Portfolio Projects'}</h3>
            <div class="grid-2">
              <div class="card" style="background:var(--surface-subtle);">
                <div class="flex-between" style="margin-bottom:0.4rem;">
                  <strong>HTML/CSS Responsive Store</strong>
                  ${statusBadge('reviewed_passed')}
                </div>
                <p class="text-xs muted" style="margin:0;">${ar ? 'تمت المراجعة وفق Rubric معتمد • +60 XP' : 'Reviewed against official Rubric • +60 XP'}</p>
              </div>
              <div class="card" style="background:var(--surface-subtle);">
                <div class="flex-between" style="margin-bottom:0.4rem;">
                  <strong>JS DOM Expense Tracker</strong>
                  ${statusBadge('self_reported')}
                </div>
                <p class="text-xs muted" style="margin:0;">${ar ? 'رابط GitHub مسلّم (الرابط وحده لا يثبت الجودة)' : 'GitHub link submitted (Link alone does not verify quality)'}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("shield", true)} ${ar ? 'الأدلة الموثقة' : 'Verified Evidence'}</h3>
          <div class="stack-sm text-sm">
            <div class="card" style="background:var(--surface-subtle);padding:0.8rem;">
              <div class="flex-between"><strong>CSS Placement</strong><span class="badge badge-purple">platform_verified</span></div>
              <div class="text-xs muted" style="margin-top:0.25rem;">87% (T:82% / P:90%) • 2026-11-12</div>
            </div>
            <div class="card" style="background:var(--surface-subtle);padding:0.8rem;">
              <div class="flex-between"><strong>HTML Stage</strong><span class="badge badge-success">learned_completed</span></div>
              <div class="text-xs muted" style="margin-top:0.25rem;">37/37 Lessons • 47/47 Tasks</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
