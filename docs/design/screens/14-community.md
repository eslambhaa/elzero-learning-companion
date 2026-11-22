# Community / المجتمع الاختياري

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-7333); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `community`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/community`. **Related issue:** 85.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Title explains the optional community. After consent the desktop layout has a wide leaderboard table and project-showcase cards, plus a smaller friends/request card. A tonal participation banner displays the pseudonym and withdrawal action. Rows show rank, pseudonym, level, Full Track progress and XP; the current user may be highlighted. Showcase cards distinguish reviewed and self-reported projects. Prototype before/after-50% toggle is a demonstration.

## Behavior, data and boundaries

- The server enforces the Full Track 50% eligibility gate; before eligibility do not show an invitation. Consent is explicit, optional and pseudonym-based.
- Withdrawal and removal from public visibility must use the real supported flow; never expose OAuth name/email or private notes. Friends, reports and publishing require real supported services.
- Make project verification status explicit; show unavailable or empty states rather than generated people or ranks.

## States to account for

Below threshold, eligible but not opted in, consent, active, withdrawn, empty leaderboard, friends request/block and report errors. No prototype switches in production.

## Acceptance and verification

1. Compare the rendered screen with `community` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.grid-main-side` 1504px with 963.3px / 520.7px columns, gap 20px; leaderboard card 963×376px; table wrapper about 918×288px, radius 12px; showcase uses three 293.8px cards with 18.4px gaps.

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
.btn-danger {
background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
  border-color: transparent;
}
.btn-danger:hover {
background: var(--md-sys-color-error);
  color: var(--md-sys-color-on-error);
}
.badge-accent {
background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container);
}
.badge-success {
background: var(--success-soft); color: var(--success);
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
.input, .textarea, .select {
width: 100%;
  padding: 0.72rem 0.95rem;
  border-radius: var(--md-shape-xs);
  border: 1px solid var(--md-sys-color-outline);
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  font-size: 0.88rem;
  transition: border-color 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease);
}
.input:focus, .textarea:focus, .select:focus {
border-color: var(--md-sys-color-primary);
  box-shadow: 0 0 0 2px var(--md-sys-color-primary);
  outline: none;
}
.field-label {
display: block; font-size: 0.82rem; font-weight: 700; margin-bottom: 0.4rem; color: var(--md-sys-color-on-surface-variant);
}
.fw-bold {
font-weight: 700;
}
.divider {
height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0;
}
```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-hub.js`, starting line 248; SHA-256 `d6d9da3f070c21b5a9e0391021512a5e568a9592e6ed0437f458b2f335a5509d`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderCommunity() {
    const ar = isAr();
    return `
      <div class="page-header">
        <div>
          <div class="eyebrow"><span class="eyebrow-dot"></span> ${ar ? 'المجتمع الاختياري بالاسم المستعار (PRD §22.3 & AC-22)' : 'Opt-In Pseudonymous Community (PRD §22.3 & AC-22)'}</div>
          <h1>${ar ? 'المجتمع ولوحة الترتيب ومعرض المشاريع' : 'Community, Leaderboard & Project Showcase'}</h1>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${!STATE.communityEligible ? 'active' : ''}" data-action="comm-gate" data-val="false">${ar ? 'قبل 50% (49.9%)' : 'Before 50% (49.9%)'}</button>
          <button type="button" class="tab-btn ${STATE.communityEligible ? 'active' : ''}" data-action="comm-gate" data-val="true">${ar ? 'بعد 50% (54%)' : 'After 50% (54%)'}</button>
        </div>
      </div>

      ${!STATE.communityEligible ? `
        <div class="card" style="max-width:640px;margin:2rem auto;text-align:center;padding:2.25rem;">
          <div style="font-size:2.5rem;margin-bottom:0.65rem;">${IC("sparkle", true)}</div>
          <h2 style="margin:0 0 0.45rem;">${ar ? 'مساحة تعلم هادئة بدون ضغط منافسة' : 'Calm Learning Space — No Competitive Pressure'}</h2>
          <p class="text-sm muted" style="margin:0 0 1.25rem;">${ar ? 'تقدمك في Full Track حاليًا 49.9%. وفق سياسة المنصة (AC-22)، لا تظهر دعوة الاشتراك في لوحة الترتيب قبل إتمام 50% من المسار الكامل.' : 'Your Full Track completion is 49.9%. Per AC-22, leaderboard invitations only appear once you reach 50% Full Track completion.'}</p>
          <div class="progress-track lg" style="max-width:360px;margin:0 auto 1rem;"><div class="progress-fill" style="width:49.9%;"></div></div>
          <button type="button" class="btn btn-primary" data-nav="roadmap">${ar ? 'إكمال 0.1% المتبقية' : 'Complete Remaining 0.1%'}</button>
        </div>
      ` : !STATE.communityOptedIn ? `
        <div class="card" style="max-width:620px;margin:1.5rem auto;padding:1.75rem;">
          <span class="badge badge-success" style="margin-bottom:0.5rem;">${IC("target", true)} ${ar ? 'مؤهل (54% Full Track)' : 'Eligible (54% Full Track)'}</span>
          <h2 style="margin:0 0 0.4rem;">${ar ? 'دعوة اختيارية للانضمام إلى المجتمع' : 'Optional Invitation to Join Community'}</h2>
          <p class="text-sm muted" style="margin:0 0 1rem;">${ar ? 'الانضمام اختياري بالكامل وباسم مستعار فقط. لا يظهر اسمك الحقيقي أو بريدك أبدًا، ويمكنك الانسحاب في أي لحظة.' : 'Joining is 100% optional using a pseudonym. Your real name & email stay hidden, and you can withdraw anytime.'}</p>
          <label class="field-label">${ar ? 'اختر اسمًا مستعارًا فريدًا' : 'Choose a Unique Pseudonym'}</label>
          <input type="text" class="input mono" id="pseudo-input" value="${STATE.pseudonym}" style="margin-bottom:1rem;" />
          <button type="button" class="btn btn-primary" data-action="comm-optin">${ar ? 'أوافق وأريد الانضمام باسم مستعار' : 'Consent & Join with Pseudonym'}</button>
        </div>
      ` : `
        <div class="banner" style="margin-bottom:1.25rem;">
          <div class="text-sm">
            <strong>${IC("user", true)} ${ar ? `أنت مشارك بالاسم المستعار: ${STATE.pseudonym}` : `Participating as Pseudonym: ${STATE.pseudonym}`}</strong>
            <span class="muted"> — ${ar ? 'بيانات Google/GitHub مخفية بالكامل' : 'OAuth identity completely hidden'}</span>
          </div>
          <button type="button" class="btn btn-danger btn-sm" data-action="comm-withdraw">${ar ? 'انسحاب وإخفاء ظهوري فورًا' : 'Withdraw & Hide Profile'}</button>
        </div>

        <div class="grid-main-side">
          <div class="stack-md">
            <div class="card">
              <div class="card-header">
                <h3 class="card-title">${IC("achievements", true)} ${ar ? 'لوحة الترتيب (أسماء مستعارة فقط)' : 'Opt-In Leaderboard (Pseudonyms Only)'}</h3>
                <span class="badge badge-neutral">≥ 50% Full Track</span>
              </div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr><th>#</th><th>${ar ? 'الاسم المستعار' : 'Alias'}</th><th>Level</th><th>Full Track</th><th>XP</th></tr>
                  </thead>
                  <tbody>
                    ${DATA.leaderboard.map((u) => `
                      <tr style="${u.isMe ? 'background:var(--accent-soft);font-weight:700;' : ''}">
                        <td>#${u.rank}</td>
                        <td class="mono">${u.alias} ${u.isMe ? `<span class="badge badge-accent">${ar ? 'أنت' : 'You'}</span>` : ''}</td>
                        <td>Lv.${u.level}</td>
                        <td>${u.fullPct}%</td>
                        <td class="fw-bold">${u.xp.toLocaleString()} XP</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <h3 class="card-title">${IC("folder", true)} ${ar ? 'معرض مشاريع الطلاب (نشر اختياري)' : 'Student Project Showcase (Opt-In)'}</h3>
                <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'فتح نموذج نشر مشروع جديد من ملفك' : 'Opened publish project dialog'}">+ ${ar ? 'نشر مشروع' : 'Share Project'}</button>
              </div>
              <div class="grid-3">
                ${DATA.showcase.map((p) => `
                  <div class="card" style="background:var(--surface-subtle);padding:0.9rem;">
                    <div class="flex-between" style="margin-bottom:0.4rem;">
                      <span class="mono text-xs muted">@${p.alias}</span>
                      ${statusBadge(p.status)}
                    </div>
                    <strong class="text-sm" style="display:block;margin-bottom:0.45rem;">${L(p.title)}</strong>
                    <div class="flex-between text-xs">
                      <span>${p.skills.join(' • ')}</span>
                      <button type="button" class="btn btn-sm" style="padding:0.15rem 0.45rem;" data-action="toast" data-msg="${ar ? 'تم تسجيل البلاغ لمراجعة المشرف' : 'Report sent to community moderator'}">${IC("flag", true)}</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="stack-md">
            <div class="card">
              <h3 class="card-title" style="margin-bottom:0.75rem;">${IC("community", true)} ${ar ? 'الأصدقاء (بطلب وقبول)' : 'Friends (Request & Accept)'}</h3>
              <div class="stack-sm">
                <div class="flex-between" style="padding:0.6rem;border:1px solid var(--border);border-radius:10px;">
                  <div>
                    <div class="mono text-sm fw-bold">cairo_gridder</div>
                    <div class="text-xs muted">${ar ? 'طلب صداقة جديد' : 'Incoming request'}</div>
                  </div>
                  <div class="flex-center">
                    <button type="button" class="btn btn-primary btn-sm" data-action="toast" data-msg="${ar ? 'تم قبول طلب الصداقة' : 'Friend request accepted'}">✓</button>
                    <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تم حظر المستخدم' : 'User blocked'}">${IC("block", true)}</button>
                  </div>
                </div>
              </div>
              <div class="divider"></div>
              <div class="text-xs muted">ⓘ ${ar ? 'لا توجد مجموعات مذاكرة أو تعليقات داخل الدروس وفق نطاق المنتج (F35).' : 'No study groups or lesson comments per product scope (F35).'}</div>
            </div>
          </div>
        </div>
      `}
    `;
  }
```

</details>
