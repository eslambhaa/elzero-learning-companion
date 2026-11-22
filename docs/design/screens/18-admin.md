# Admin workspace / لوحة الإدارة

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-7927); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `admin`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/admin`. **Related issue:** 86.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Within the authenticated shell, page title and role badge lead to two desktop cards: proposed content-version diff with colored added/changed rows and publish/rollback actions, and a concise audit log. A full-width manual-review queue follows with semantic table columns for ID, pseudonym, type, automated check, status and action. Preserve existing production import/review/publish/rollback flows even if the prototype omits them. Use status text in addition to colored rows.

## Behavior, data and boundaries

- Enforce role, permission and ownership on the server and database, not by hiding buttons. Preserve validation, audit entries and existing safe publish/rollback workflow.
- Review actions must show actual server state and handle denied, conflict and error responses. Do not fabricate approvals or review records.
- Do not add grading execution or weaken existing isolation; coordinate future queue work with its own issue.

## States to account for

Authorized and forbidden, empty/importing/reviewed/published/rollback, failed validation, concurrency conflict, audit loading/error and pending/decided review. Prototype action controls are demonstrations.

## Acceptance and verification

1. Compare the rendered screen with `admin` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-2` 1504px with two 742.8px top cards and 18.4px gap; cards are about 239px tall, padding 21.6px, radius 16px; full-width queue card 1504×310px, table wrapper 12px radius.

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
.badge-purple {
background: var(--purple-soft); color: var(--purple);
}
.diff-add {
background: var(--success-soft); color: var(--success); padding: 0.3rem 0.65rem; border-radius: var(--md-shape-sm); font-family: var(--font-mono); font-size: 0.8rem;
}
.diff-mod {
background: var(--warning-soft); color: var(--warning); padding: 0.3rem 0.65rem; border-radius: var(--md-shape-sm); font-family: var(--font-mono); font-size: 0.8rem;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 555; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderAdmin() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'لوحة الإدارة والصلاحيات (Role-Gated • PRD §9.2 & §10)' : 'Role-Gated Admin Console (PRD §9.2 & §10)'}</div>
          <h1>${ar ? 'إدارة نسخ المحتوى وقائمة المراجعة البشرية' : 'Content Versioning & Manual Review Queue'}</h1>
        </div>
        <span class="badge badge-purple">${IC("lock", true)} Role: Publisher & Reviewer</span>
      </div>

      <div class="grid-2" style="margin-bottom:1.25rem;">
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${IC("folder", true)} ${ar ? 'مقترح إصدار محتوى v1.3 (Diff Review)' : 'Draft Content Release v1.3 (Diff Review)'}</h3>
            <span class="badge badge-warning">${ar ? 'بانتظار اعتماد الناشر' : 'Awaiting Publisher'}</span>
          </div>
          <div class="stack-sm" style="margin-bottom:1rem;">
            <div class="diff-add">+ [Reactjs] Lesson #15: Custom Hooks & Data Fetching (Verified Link ✓)</div>
            <div class="diff-add">+ [Reactjs] Lesson #16: React Router Basics (Verified Link ✓)</div>
            <div class="diff-mod">~ [HTML] Assignments 1–5 source URL canonicalized (Copyright Checked ✓)</div>
          </div>
          <div class="flex-between">
            <button type="button" class="btn btn-primary btn-sm" data-action="toast" data-msg="${ar ? 'تم نشر v1.3 مع تسجيل Audit Event دون تعديل تقدم الطلاب صامتًا' : 'Published v1.3 with Audit Event; learner progress preserved'}">' + IC('rocket', true) + ' ${ar ? 'اعتماد ونشر v1.3' : 'Approve & Publish v1.3'}</button>
            <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تفعيل التراجع الآمن كنسخة جديدة v1.2.1' : 'Safe Rollback triggered as new version v1.2.1'}">↺ ${ar ? 'تراجع آمن Rollback' : 'Safe Rollback'}</button>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">${IC("note", true)} ${ar ? 'سجل التدقيق (Audit Log)' : 'Privileged Audit Log'}</h3>
          </div>
          <div class="stack-sm text-xs mono">
            <div class="card" style="padding:0.6rem;background:var(--surface-subtle);">2026-11-20 14:02 • content.diff.reviewed • by editor_01</div>
            <div class="card" style="padding:0.6rem;background:var(--surface-subtle);">2026-11-18 16:05 • submission.rubric.approved • SUB-410</div>
            <div class="card" style="padding:0.6rem;background:var(--surface-subtle);">2026-11-17 11:20 • xp.ledger.reversal • XP-901</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${IC("user", true)} ${ar ? 'قائمة المراجعة البشرية (Submissions & Placement Practicals)' : 'Manual Review Queue (Submissions & Placement Practicals)'}</h3>
          <span class="badge badge-info">SLA: 24h</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>ID</th><th>${ar ? 'المتعلم (مستعار)' : 'Learner (Alias)'}</th><th>${ar ? 'النوع' : 'Type'}</th><th>${ar ? 'نتيجة الفحص الآلي' : 'Auto Check'}</th><th>${ar ? 'الحالة' : 'Status'}</th><th>${ar ? 'إجراء' : 'Action'}</th></tr>
            </thead>
            <tbody>
              ${DATA.adminQueue.map((q) => `
                <tr>
                  <td class="mono text-xs">${q.id}</td>
                  <td class="mono">${q.alias}</td>
                  <td>${q.type}</td>
                  <td class="text-xs">${q.autoScore}</td>
                  <td>${statusBadge(q.status)}</td>
                  <td>
                    <button type="button" class="btn btn-primary btn-sm" data-action="toast" data-msg="${ar ? `تم اعتماد ${q.id} وتسجيل النتيجة ذريًا` : `Approved ${q.id} atomically`}">${ar ? 'اعتماد' : 'Approve'}</button>
                  </td>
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
