# Sign in / تسجيل الدخول

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-8476); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `login`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/login`. **Related issue:** 79.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Minimal public header with E brand on the right in RTL and theme/language controls opposite. Center a white, rounded 980px maximum-width split card both vertically and horizontally. In RTL the right pane is the sign-in form and the left pane is an inset deep-blue showcase. The sign-in pane has an unofficial badge, title and explanatory text, two full-width outlined Google and GitHub pill buttons with recognizable provider icons, an “or explore first” divider, a tonal guest button and a pale privacy box. The blue pane contains a small version pill, bold white headline, brief description, four colored course pills and three benefit rows with icon tiles. Below 860px stack the panes while retaining the primary form first.

## Behavior, data and boundaries

- Use the existing OAuth flow and preserve redirect validation, provider errors and safe return paths; never implement new credentials handling merely to match a mockup.
- Guest browsing must lead to a real supported route or truthful fallback. Show provider configuration failures and retry without presenting a failed sign-in as success.
- Keep privacy copy truthful to actual data practices; do not claim an unavailable synchronization feature exists.

## States to account for

Idle, provider loading/disabled, provider unavailable, canceled or failed sign-in, valid return, guest path and long translated copy. Never copy the prototype's simulated login.

## Acceptance and verification

1. Compare the rendered screen with `login` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.auth-shell` width 980px; `.auth-split-card` 980×570px, 12px padding/gap, 28px radius; 494.5px form and 447.4px blue showcase; each pane 36px padding; privacy box 423×85px.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.auth-shell {
max-width: 980px;
  width: 100%;
  min-height: calc(100vh - 110px);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}
.auth-topbar {
display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.auth-brand-link {
display: inline-flex;
  align-items: center;
  gap: 0.7rem;
  background: transparent;
  border: none;
  padding: 0.25rem;
  cursor: pointer;
  color: inherit;
  font: inherit;
  text-align: start;
}
.auth-split-card {
margin-block: auto;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.6);
  border-radius: 28px;
  padding: 12px;
  box-shadow: var(--md-elev-2);
  gap: 12px;
}
html[data-theme='dark'] .auth-split-card {
background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.22);
}
.auth-form-pane {
padding: clamp(1.35rem, 3vw, 2.25rem);
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.auth-oauth-btn {
display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.7rem;
  width: 100%;
  height: 48px;
  padding: 0 1.25rem;
  border-radius: 9999px;
  border: 1px solid var(--md-sys-color-outline-variant);
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  font-size: 0.92rem;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease), transform 0.12s var(--md-ease), border-color 0.18s var(--md-ease);
}
html[data-theme='dark'] .auth-oauth-btn {
background: var(--md-sys-color-surface-container);
  border-color: rgba(142, 144, 153, 0.3);
}
.auth-oauth-btn:hover {
background: var(--md-sys-color-surface-container-low);
  border-color: var(--md-sys-color-primary);
  box-shadow: var(--md-elev-1);
}
.auth-oauth-btn:active {
transform: scale(0.985);
}
.auth-oauth-primary {
box-shadow: var(--md-elev-1);
}
.auth-or-divider {
display: flex;
  align-items: center;
  gap: 0.75rem;
  margin: 0.9rem 0;
  color: var(--muted);
  font-size: 0.78rem;
  font-weight: 600;
}
.auth-or-divider::before,
.auth-or-divider::after {
content: '';
  flex: 1;
  height: 1px;
  background: var(--md-sys-color-outline-variant);
  opacity: 0.7;
}
.auth-privacy-box {
display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 0.85rem 1rem;
  border-radius: 16px;
  background: var(--md-sys-color-surface-container-low);
}
html[data-theme='dark'] .auth-privacy-box {
background: var(--md-sys-color-surface-container);
}
.auth-privacy-icon {
width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.auth-showcase-pane {
background: linear-gradient(155deg, #005ac1 0%, #003e8a 100%);
  color: #ffffff;
  border-radius: 20px;
  padding: clamp(1.5rem, 3vw, 2.25rem);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1.5rem;
}
html[data-theme='dark'] .auth-showcase-pane {
background: linear-gradient(155deg, #0b3c7d 0%, #062552 100%);
}
.auth-showcase-pill {
display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.3rem 0.8rem;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.14);
  font-size: 0.76rem;
  font-weight: 700;
}
.auth-course-pills {
display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.auth-course-chip {
display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.3rem 0.75rem 0.3rem 0.35rem;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.13);
  font-size: 0.8rem;
  font-weight: 700;
}
.auth-course-dot {
width: 28px;
  height: 28px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
}
.auth-course-dot .course-icon-svg {
width: 17px;
  height: 17px;
}
.auth-feature-list {
display: flex;
  flex-direction: column;
  gap: 0.85rem;
  padding-top: 1.15rem;
  border-top: 1px solid rgba(255, 255, 255, 0.16);
}
.auth-feature-row {
display: flex;
  align-items: flex-start;
  gap: 0.75rem;
}
.auth-feature-ic {
width: 32px;
  height: 32px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.14);
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.auth-feature-row strong {
display: block;
  font-size: 0.86rem;
  margin-bottom: 0.12rem;
}
.auth-feature-row span {
display: block;
  font-size: 0.76rem;
  opacity: 0.84;
  line-height: 1.45;
}
@media (max-width: 860px) {
.auth-split-card {
grid-template-columns: 1fr;
}
}

```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 147; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderLogin() {
    const ar = isAr();
    const googleSvg = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.5z"/><path fill="#34A853" d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10.2 10.2 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.28 13.74a6.12 6.12 0 0 1 0-3.48V7.62H2.87a10.2 10.2 0 0 0 0 8.76l3.41-2.64z"/><path fill="#EA4335" d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2A10.2 10.2 0 0 0 2.87 7.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05z"/></svg>';
    const githubSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5a9.5 9.5 0 0 0-3 18.51c.48.09.65-.21.65-.46v-1.6c-2.65.58-3.21-1.12-3.21-1.12-.43-1.1-1.06-1.39-1.06-1.39-.86-.59.07-.58.07-.58.95.07 1.46.98 1.46.98.85 1.45 2.22 1.03 2.76.79.09-.61.33-1.03.6-1.27-2.12-.24-4.35-1.06-4.35-4.72 0-1.04.37-1.9.98-2.56-.1-.24-.43-1.21.09-2.53 0 0 .8-.26 2.62.98a9.1 9.1 0 0 1 4.78 0c1.82-1.24 2.62-.98 2.62-.98.52 1.32.19 2.29.09 2.53.61.66.98 1.52.98 2.56 0 3.67-2.23 4.48-4.36 4.71.34.3.65.88.65 1.78v2.64c0 .26.17.56.66.46A9.5 9.5 0 0 0 12 2.5z"/></svg>';

    return `
      <div class="auth-shell">
        <div class="auth-topbar">
          <button type="button" class="auth-brand-link" data-nav="welcome">
            <div class="brand-mark">E</div>
            <div class="brand-text">
              <strong>Elzero</strong>
              <span>Learning Companion</span>
            </div>
          </button>
          <div class="flex-center">
            <button type="button" class="btn btn-sm" data-action="toggle-lang">${isAr() ? 'English' : 'العربية'}</button>
            <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="${ar ? 'تغيير المظهر' : 'Toggle Theme'}">${STATE.theme === 'light' ? IC('moon', true) : IC('sun', true)}</button>
          </div>
        </div>

        <div class="auth-split-card">
          <div class="auth-form-pane">
            <div style="margin-bottom:1.5rem;">
              <span class="badge badge-accent" style="margin-bottom:0.85rem;">${T().unofficialTag}</span>
              <h1 style="margin:0 0 0.45rem;font-size:1.75rem;font-weight:800;line-height:1.25;">${ar ? 'مرحبًا بعودتك إلى مسارك' : 'Welcome Back to Your Track'}</h1>
              <p class="text-sm muted" style="margin:0;line-height:1.6;">${ar ? 'سجّل دخولك لحفظ تقدمك وملاحظاتك ومزامنتها بأمان عبر جميع أجهزتك بدون أي إعلانات أو رسوم.' : 'Sign in to sync your verified progress and private notes across devices — completely free and ad-free.'}</p>
            </div>

            <div class="stack-sm" style="margin-bottom:1.15rem;">
              <button type="button" class="auth-oauth-btn auth-oauth-primary" data-action="mock-login" data-provider="Google">
                ${googleSvg}
                <span>${ar ? 'المتابعة باستخدام Google' : 'Continue with Google'}</span>
              </button>
              <button type="button" class="auth-oauth-btn" data-action="mock-login" data-provider="GitHub">
                ${githubSvg}
                <span>${ar ? 'المتابعة باستخدام GitHub' : 'Continue with GitHub'}</span>
              </button>
            </div>

            <div class="auth-or-divider"><span>${ar ? 'أو استكشف أولًا' : 'or explore first'}</span></div>

            <button type="button" class="btn btn-soft btn-lg" style="width:100%;margin-bottom:1.25rem;" data-nav="roadmap">
              ${IC('compass', true)}
              <span>${ar ? 'تصفح الخارطة كزائر (بدون حفظ سحابي)' : 'Browse Roadmap as Guest (No Cloud Sync)'}</span>
            </button>

            <div class="auth-privacy-box">
              <div class="auth-privacy-icon">${IC('shield', true)}</div>
              <div class="text-xs" style="line-height:1.55;">
                <strong style="display:block;margin-bottom:0.15rem;color:var(--md-sys-color-on-surface);">${ar ? 'خصوصية افتراضية 100%' : '100% Private by Default'}</strong>
                <span class="muted">${ar ? 'لن يُنشر اسمك الحقيقي أو بريدك من Google/GitHub في أي قائمة عامة أو لوحة ترتيب أبدًا.' : 'Your OAuth name and email are never published on any public profile or leaderboard.'}</span>
              </div>
            </div>
          </div>

          <div class="auth-showcase-pane">
            <div>
              <div class="auth-showcase-pill">${IC('sparkle', true)} ${ar ? 'مسار Front-End المراجع • v1.2' : 'Audited Front-End Track • v1.2'}</div>
              <h2 style="margin:0.85rem 0 0.5rem;font-size:1.45rem;font-weight:800;line-height:1.3;">${ar ? 'تعلّم بالتطبيق الحقيقي لا مجرد المشاهدة' : 'Learn Through Real Practice, Not Just Watching'}</h2>
              <p class="text-sm" style="margin:0 0 1.35rem;opacity:0.88;line-height:1.6;">${ar ? '8 كورسات منظمة، 431 درسًا، و461 تكليفًا مع تتبع دقيق للوقت النشط والأدلة الموثقة.' : '8 structured courses, 431 lessons, and 461 assignments with honest progress evidence.'}</p>

              <div class="auth-course-pills">
                ${DATA.courses.slice(0, 4).map((c) => `
                  <div class="auth-course-chip">
                    <span class="auth-course-dot" style="background:${c.color};">${c.icon}</span>
                    <span>${L(c.name)}</span>
                  </div>
                `).join('')}
              </div>
            </div>

            <div class="auth-feature-list">
              <div class="auth-feature-row">
                <span class="auth-feature-ic">${IC('sync', true)}</span>
                <div>
                  <strong>${ar ? 'مزامنة تلقائية بين أجهزتك' : 'Seamless Cross-Device Sync'}</strong>
                  <span>${ar ? 'ملاحظاتك الخاصة وتقدمك محفوظان مع حل آمن لأي تعارض.' : 'Private notes & progress synced safely with conflict resolution.'}</span>
                </div>
              </div>
              <div class="auth-feature-row">
                <span class="auth-feature-ic">${IC('shield', true)}</span>
                <div>
                  <strong>${ar ? 'اختبار Placement عادل لتجاوز ما تعرفه' : 'Fair Placement to Bypass Known Stages'}</strong>
                  <span>${ar ? 'افتح المراحل المتقدمة بدليل موثق دون إعادة الأساسيات.' : 'Unlock advanced stages with verified evidence without repeating basics.'}</span>
                </div>
              </div>
              <div class="auth-feature-row">
                <span class="auth-feature-ic">${IC('lock', true)}</span>
                <div>
                  <strong>${ar ? 'مجتمع اختياري باسم مستعار فقط' : 'Opt-In Pseudonymous Community'}</strong>
                  <span>${ar ? 'تعلّم بهدوء تام — الدعوة تظهر فقط بعد 50% من المسار الكامل.' : 'Calm learning first — community invite appears only at 50% Full Track.'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
