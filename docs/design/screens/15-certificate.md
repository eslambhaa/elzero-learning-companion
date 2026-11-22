# Certificate and verification / الشهادة والتحقق

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-7555); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `certificate`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/certificate and /certificates/verify/[token]`. **Related issue:** 85.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

In the eligible demonstration, a large formal certificate occupies the wide column: double blue rounded border, circular E emblem, title, learner name, edition, issue date and identifier, ending with a conspicuous unofficial disclaimer. A narrower side column contains download and optional verification-link controls, plus a muted public-verification preview with status, display name and edition. In the locked state clearly explain remaining Full Track requirements.

## Behavior, data and boundaries

- A certificate requires actual 100% Full Track completion, not merely Core completion. Server controls eligibility, issuance and revocation.
- State in Arabic and English that the certificate is unofficial and not issued by Elzero Web School. PDF download and public-link toggle only operate if the approved service exists.
- Public verification discloses only allowed fields; no email, detailed scores or XP. Handle disabled, invalid and revoked links safely.

## States to account for

Locked, eligible, issued, download failure, sharing off/on, public valid/invalid/revoked and no service. Demo identity and certificate number are samples.

## Acceptance and verification

1. Compare the rendered screen with `certificate` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns, gap 20px; certificate frame 963×473px, padding 48px, radius 28px; side cards roughly 521×176px and 521×221px with 16px gap.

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
.badge-success {
background: var(--success-soft); color: var(--success);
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
.cert-frame {
background: var(--md-sys-color-surface-container-lowest);
  color: #1a1b20;
  border: 6px double #005ac1;
  border-radius: var(--md-shape-xl);
  padding: clamp(1.5rem, 4vw, 3rem);
  box-shadow: var(--md-elev-2);
  text-align: center;
}
.cert-seal {
width: 72px;
  height: 72px;
  border-radius: 50%;
  background: #005ac1;
  color: #fff;
  display: grid;
  place-items: center;
  margin: 0 auto 1rem;
  font-weight: 900;
  font-size: 1.4rem;
  box-shadow: 0 0 0 8px #d8e2ff;
}
.fw-bold {
font-weight: 700;
}
.divider {
height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 362; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderCertificate() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'شهادة واحدة لنهاية Full Track فقط (PRD §22.3)' : 'Single Full-Track Certificate Only (PRD §22.3)'}</div>
          <h1>${ar ? 'الشهادة الداخلية وصفحة التحقق العامة' : 'Internal Certificate & Public Verifier'}</h1>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${!STATE.certUnlockedPreview ? 'active' : ''}" data-action="cert-mode" data-val="false">${ar ? 'حالة غير مكتمل (Core فقط)' : 'Locked (Core Only)'}</button>
          <button type="button" class="tab-btn ${STATE.certUnlockedPreview ? 'active' : ''}" data-action="cert-mode" data-val="true">${ar ? 'معاينة بعد 100% Full Track' : '100% Full Track Preview'}</button>
        </div>
      </div>

      ${!STATE.certUnlockedPreview ? `
        <div class="card" style="max-width:600px;margin:1.5rem auto;text-align:center;padding:2rem;">
          <div style="font-size:2.4rem;margin-bottom:0.5rem;">${IC("lock", true)}</div>
          <h2 style="margin:0 0 0.4rem;">${ar ? 'الشهادة تتطلب إتمام Full Track بالكامل (AC-23)' : 'Certificate Requires 100% Full Track (AC-23)'}</h2>
          <p class="text-sm muted">${ar ? 'إتمام Core Track وحده لا يصدر شهادة Full Track. أكمل المهارات الإضافية (Jest, TypeScript, SASS) لإصدار شهادتك.' : 'Finishing Core Track alone does not issue a certificate. Complete all Extra skills to unlock.'}</p>
        </div>
      ` : `
        <div class="grid-main-side">
          <div class="cert-frame">
            <div class="cert-seal">E</div>
            <div style="font-size:0.8rem;font-weight:800;letter-spacing:0.1em;color:#146348;text-transform:uppercase;">ELZERO LEARNING COMPANION</div>
            <h2 style="margin:0.5rem 0 0.25rem;font-size:1.7rem;">${ar ? 'شهادة إتمام المسار الكامل (Full Track)' : 'Full Track Completion Certificate'}</h2>
            <p style="margin:0 0 1.25rem;color:#475b53;font-size:0.9rem;">${ar ? 'يُشهد بأن المتعلم أتم جميع متطلبات مسار Front-End (الأساسية والإضافية) — الإصدار v1.2' : 'This certifies that the learner completed all Front-End Main & Extra Track requirements — Edition v1.2'}</p>
            <div style="font-size:1.85rem;font-weight:900;color:#13221d;margin-bottom:1.1rem;border-bottom:2px solid #c8d2cc;display:inline-block;padding:0 1.5rem 0.35rem;">Eslam Bahaa</div>
            <div class="flex-between" style="max-width:460px;margin:1rem auto;font-size:0.8rem;color:#475b53;">
              <span><strong>${ar ? 'تاريخ الإصدار:' : 'Issued:'}</strong> 2026-11-20</span>
              <span class="mono"><strong>ID:</strong> ELC-9F4A-72B1-88C0</span>
            </div>
            <div style="margin-top:1rem;padding:0.6rem 0.9rem;background:#fef3dc;color:#7c4705;border-radius:8px;font-size:0.76rem;font-weight:700;">
              ⓘ شهادة إكمال غير رسمية، وليست صادرة من أكاديمية الزيرو — Unofficial Completion Certificate, Not Issued by Elzero Web School
            </div>
          </div>

          <div class="stack-md">
            <div class="card">
              <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("download", true)} ${ar ? 'التنزيل والمشاركة الاختيارية' : 'Download & Optional Sharing'}</h3>
              <button type="button" class="btn btn-primary" style="width:100%;margin-bottom:0.85rem;" data-action="toast" data-msg="${ar ? 'جارٍ تنزيل ملف PDF واحد فريد للشهادة (محاكاة)' : 'Downloading unique PDF certificate (simulated)'}">' + IC('note', true) + ' ${ar ? 'تنزيل الشهادة PDF' : 'Download PDF Certificate'}</button>
              <div class="flex-between">
                <div>
                  <div class="text-sm fw-bold">${ar ? 'تفعيل رابط التحقق العام' : 'Enable Public Verify Link'}</div>
                  <div class="text-xs muted">${ar ? 'يمكنك إيقافه في أي وقت' : 'Revocable anytime'}</div>
                </div>
                <button type="button" class="switch" role="switch" aria-checked="${STATE.certPublicLink}" data-action="toggle-cert-link"><span class="switch-thumb"></span></button>
              </div>
            </div>

            <div class="card" style="background:var(--surface-subtle);">
              <h3 class="card-title" style="margin-bottom:0.5rem;">${IC("search", true)} ${ar ? 'معاينة صفحة التحقق العامة' : 'Public Verifier Preview'}</h3>
              ${STATE.certPublicLink ? `
                <div class="stack-sm text-xs">
                  <div class="flex-between"><span>${ar ? 'الحالة:' : 'Status:'}</span><span class="badge badge-success">${ar ? 'صالحة ✓' : 'Valid ✓'}</span></div>
                  <div class="flex-between"><span>${ar ? 'الاسم المعروض:' : 'Display Name:'}</span><strong>Eslam Bahaa</strong></div>
                  <div class="flex-between"><span>${ar ? 'الإصدار:' : 'Edition:'}</span><strong>Front-End Full Track v1.2</strong></div>
                  <div class="divider"></div>
                  <div class="muted">${IC("lock", true)} ${ar ? 'خصوصية محمية: لا تظهر الصفحة البريد الإلكتروني أو الدرجات التفصيلية أو إجمالي XP.' : 'Privacy-safe: Never exposes email, detailed grades, or total XP.'}</div>
                </div>
              ` : `<p class="text-xs muted" style="margin:0;">${ar ? 'رابط التحقق العام معطّل حاليًا.' : 'Public verification link is currently disabled.'}</p>`}
            </div>
          </div>
        </div>
      `}
    `;
  }
```

</details>
