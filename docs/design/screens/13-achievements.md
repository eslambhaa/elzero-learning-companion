# Achievements and XP / الإنجازات والنقاط

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-7087); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `achievements`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/achievements`. **Related issue:** 84.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Heading carries the learner's real XP and level badge. Wide column contains a milestone/badge grid with icon tile, name, description and earned date or locked label, followed by an XP ledger table. Narrow side column contains a streak card and explanation of the quiet rewards model. Rows identify event, date, amount and reversal where applicable; use a clear responsive alternative for the table.

## Behavior, data and boundaries

- Show badges and 10/25/50/100 milestones only from authoritative achievements; distinguish earned versus locked using labels and icons.
- Ledger corrections are explicit reversal entries, not overwritten history; do not award twice or show playback as rewarded.
- Explain 12-hour grace and that a broken streak does not deduct XP; time attribution is server-authoritative and timezone aware.

## States to account for

No achievements, locked/earned badges, no ledger entries, negative reversal, 0-XP event, streak grace, loading/error and reduced motion.

## Acceptance and verification

1. Compare the rendered screen with `achievements` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns and 20px gap; badge panel 963×453px; inner three-column grid about 293.8px per badge with 18.4px gap; badge cards about 174px tall.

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
.card-subtitle {
margin: 0.2rem 0 0; font-size: 0.83rem; color: var(--md-sys-color-on-surface-variant);
}
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.badge-warning {
background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container);
}
.fw-bold {
font-weight: 700;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 165; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderAchievements() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'التحفيز المتوازن بدون تلاعب (PRD §8 & §22.2)' : 'Balanced Gamification (PRD §8 & §22.2)'}</div>
          <h1>${ar ? 'الإنجازات وسجل XP والشارات' : 'Achievements, XP Ledger & Badges'}</h1>
        </div>
        <span class="badge badge-accent" style="font-size:0.9rem;padding:0.4rem 0.9rem;">${IC("bolt", true)} 1,240 XP • ${ar ? 'المستوى 7' : 'Level 7'}</span>
      </div>

      <div class="grid-main-side">
        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("award", true)} ${ar ? 'الشارات ومعالم المسار (10 / 25 / 50 / 100%)' : 'Badges & Milestones (10/25/50/100%)'}</h3>
              <span class="text-xs muted">${ar ? '5 من 6 مكتسبة' : '5 of 6 Earned'}</span>
            </div>
            <div class="grid-3">
              ${DATA.badges.map((b) => `
                <div class="card" style="text-align:center;opacity:${b.earned ? 1 : 0.55};background:${b.earned ? 'var(--surface-subtle)' : 'var(--bg)'};">
                  <div style="margin:0 auto 0.5rem;width:44px;height:44px;border-radius:12px;background:var(--md-sys-color-primary-container);color:var(--md-sys-color-on-primary-container);display:grid;place-items:center;">${IC(b.icon)}</div>
                  <strong class="text-sm" style="display:block;">${L(b.name)}</strong>
                  <div class="text-xs muted" style="margin:0.25rem 0 0.5rem;">${L(b.desc)}</div>
                  <span class="badge ${b.earned ? 'badge-success' : 'badge-neutral'}">${b.earned ? b.date : (ar ? 'مقفولة' : 'Locked')}</span>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${IC("book", true)} ${ar ? 'سجل XP غير القابل للتعديل (Immutable Ledger)' : 'Immutable XP Ledger'}</h3>
                <p class="card-subtitle">${ar ? 'كل مكافأة مرتبطة بحدث فريد ونسخة؛ التصحيح يتم بقيد عكسي شفاف.' : 'Every award is idempotent & versioned; corrections appear as transparent reversals.'}</p>
              </div>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr><th>ID</th><th>${ar ? 'الحدث' : 'Event'}</th><th>${ar ? 'التاريخ' : 'Date'}</th><th>XP</th></tr>
                </thead>
                <tbody>
                  ${DATA.xpLedger.map((row) => `
                    <tr>
                      <td class="mono text-xs">${row.id}</td>
                      <td>
                        <div class="fw-bold text-sm">${L(row.event)}</div>
                        <div class="text-xs mono muted">${row.source} • ${row.version}</div>
                      </td>
                      <td class="text-xs muted">${row.date}</td>
                      <td>
                        <span class="badge ${row.amount > 0 ? 'badge-success' : row.amount < 0 ? 'badge-danger' : 'badge-neutral'}">
                          ${row.amount > 0 ? `+${row.amount}` : row.amount} XP
                        </span>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">${IC("flame", true)} ${ar ? 'سلسلة الأيام (Streak)' : 'Daily Streak'}</h3>
              <span class="badge badge-warning">9 ${ar ? 'أيام' : 'Days'}</span>
            </div>
            <p class="text-xs muted" style="margin:0 0 0.85rem;">${ar ? 'سماح 12 ساعة (00:00–11:59 بتوقيت Africa/Cairo): يمكنك إسناد نشاط مؤهل واحد لليوم السابق الناقص دون مضاعفته، وانقطاع السلسلة لا يخصم XP أبدًا.' : '12-hour grace (00:00–11:59 Africa/Cairo): Attribute one qualifying activity to a missed yesterday without double-counting. Breaking streak never deducts XP.'}</p>
            <button type="button" class="btn btn-soft btn-sm" style="width:100%;" data-action="toast" data-msg="${ar ? 'مثال السماح: تم توثيق آلية إسناد نشاط 01:00 لليوم السابق (يوم واحد فقط)' : 'Grace demo: 01:00 activity attributed to prior day (single-day rule)'}">' + IC('planner', true) + ' ${ar ? 'معاينة قاعدة سماح 12 ساعة' : 'Preview 12h Grace Rule'}</button>
          </div>

          <div class="card" style="background:var(--surface-subtle);">
            <strong class="text-sm">${IC("bookmark", true)} ${ar ? 'لماذا لا توجد عملات أو متجر؟' : 'Why No Coins or Store?'}</strong>
            <p class="text-xs muted" style="margin:0.35rem 0 0;">${ar ? 'تلتزم المنصة بقرار PRD (F51): XP والشارات فقط لتحفيز التعلم الحقيقي دون تشتيت.' : 'Per PRD (F51): XP and Badges only — keeping focus on real learning.'}</p>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
