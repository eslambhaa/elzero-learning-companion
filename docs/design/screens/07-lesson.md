# Lesson workspace / مساحة الدرس

- **Primary visual reference:** [Figma Arabic/light frame](https://www.figma.com/design/zfiOYRdrXO45eCx3QWgnYj/Elzero-Learning-Companion---76-Screens---Arabic-English---Light-Dark?node-id=2-9382); inspect other language/theme variants in the same file. Earlier prototype measurements and source excerpts below are historical supporting evidence, not visual authority if they differ from Figma.
- **Earlier prototype:** [Hosted historical reference](https://prototype.miora.workers.dev/) → screen selector `lesson`. Inspect the Figma frame and its other language/theme variants before building; inspect this earlier prototype only as supplemental context.
- **Route:** `/learn/[lesson]`. **Related issue:** 81.
- **Context:** [Screen index and common contract](README.md) · [screen specifications](../screens-spec.md) · [design system](../design-system.md) · [tokens](../design-tokens.json) · [agent handoff](../agent-handoff.md).
- **Status:** This is an implementation handoff based on the prototype and existing approved documentation, not proof that a backend feature or screen has shipped. Example data is illustrative.

## Purpose and visual composition

Desktop presents a three-pane workspace beneath breadcrumb and lesson title: RTL-start course outline with current lesson highlighted, large central official player, and opposite-side private notes card. Under the player is an action bar for completion, review later, previous/next and a clear 0-XP notice. Notes include a labeled editor and sync status. Group-assignment CTA belongs with the outline. The reference mock player and artificial sync-state buttons are illustrative only.

## Behavior, data and boundaries

- Use the real official embed and original-source fallback if embedding is unavailable. Playback and self-reported lesson completion earn 0 XP and never establish mastery.
- Focus mode hides the outer shell and outline while preserving the player, actions and private notes; provide an obvious exit and restore focus.
- Support save/saving/offline/conflict only when backed by the notes feature. Preserve drafts and make two-device conflicts explicit. Correct the literal bookmark icon expression seen in the prototype.

## States to account for

Normal/focus, player error, previous/next boundaries, private note saved/saving/offline/conflict, narrow reflow and long code. Do not ship demo simulation buttons.

## Acceptance and verification

1. Compare the rendered screen with `lesson` in Figma side by side: hierarchy, layout, relative sizing, spacing, icons, typography, colors and interactions. Document any material differences and missing evidence.
2. Check desktop and 320px, Arabic/RTL and English/LTR, light and dark; test keyboard access, visible focus, accessible labels, zoom and reduced motion where relevant. Preserve reading order and prevent horizontal clipping.
3. Use real server-authoritative state for access, progress and eligibility. Preserve working behavior and security; provide honest loading, empty, unavailable and failure states. Do not ship prototype controls, simulated outcomes or learner samples as production data.
4. Follow the shared source hierarchy and design refinements in [README](README.md), and run the repository's required checks for the implementation. Report what was not verified rather than claiming success.

## Pixel-level observation from the hosted prototype

Measured from the hosted page on 22 November 2026 at a **1658 × 978 CSS-pixel viewport, device pixel ratio 2, Arabic/RTL, light mode, Academy Blue & Amber**, with the prototype toolbar present. Widths and heights below are observations at this viewport, not fixed cross-device requirements; content, browser fonts and responsive breakpoints change them. **These are CSS pixels, not physical millimetres.**

`.workspace-grid` 1504px with 270px outline / 878.8px video / 320px notes, gap 17.6px; video approximately 879×494px with 28px radius; outline and notes cards radius 16px; example notes textarea 275×175px.

The default Arabic font computed as `Cairo, system-ui, -apple-system, "Segoe UI", sans-serif`; base `16px`, `line-height: 24.8px`. Preserve the actual font files/fallbacks and compare wrapping. For complete global tokens, grid/button/badge rules, dark overrides, shell and breakpoints, consult [design tokens](../design-tokens.json), [design system](../design-system.md), and [shared measured CSS](reference-css.md).

### Screen-specific CSS rules from the checked-in reference

The hosted stylesheet and `prototype/styles.css` were compared on 22 November 2026: CSS text is identical **after stripping comments**; the raw hashes differ because a few comment characters were decoded differently. The rules below are selected by class names present in this renderer. They are source evidence, not a substitute for testing all cascading rules or an instruction to import prototype code. Dynamic classes and shared selectors may not be captured; consult the shared reference.

```css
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
.banner.danger {
background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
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
.textarea {
min-height: 110px; resize: vertical; line-height: 1.55;
}
.workspace-grid {
display: grid; grid-template-columns: 270px minmax(0, 1fr) 320px; gap: 1.1rem; align-items: start;
}
.workspace-grid.focus-active {
grid-template-columns: minmax(0, 1.5fr) 360px;
}
.workspace-grid.focus-active .ws-outline {
display: none;
}
.video-stage {
position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #111318;
  border-radius: var(--md-shape-xl);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: #fff;
  box-shadow: var(--md-elev-2);
}
.video-play-btn {
width: 68px;
  height: 68px;
  border-radius: 50%;
  background: #d93025;
  color: #fff;
  border: 3px solid rgba(255, 255, 255, 0.9);
  display: grid;
  place-items: center;
  margin: auto;
  cursor: pointer;
  box-shadow: var(--md-elev-3);
}
.fw-bold {
font-weight: 700;
}
.divider {
height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0;
}
@media (max-width: 1120px) {
.workspace-grid {
grid-template-columns: minmax(0, 1fr) 300px;
}
}

@media (max-width: 1120px) {
.ws-outline {
grid-column: 1 / -1; order: 3;
}
}

@media (max-width: 920px) {
.grid-main-side, .hero-inner, .workspace-grid, .workspace-grid.focus-active {
grid-template-columns: 1fr;
}
}

```

### Exact reference structure and inline values

The following is the relevant checked-in prototype renderer (`prototype/views-learning.js`, starting line 768; SHA-256 `facf44f9f1722205b59642dfc8fca171fd77b87a07d8322a1d0a9aafc52b4fc1`). It documents element order, original Arabic/English strings, icon names, dynamic branches, inline values, interactions and examples. It has **not** been verified byte-for-byte against the hosted JavaScript. Treat it as inspectable reference material only: do not import or run it in the product, do not ship demo controls/sample user data, and apply the corrections and safety rules above. When it disagrees with the hosted page or approved refinements, record the discrepancy.

<details>
<summary>Expand exact reference renderer</summary>

```javascript
function renderLesson() {
    const ar = isAr();
    const noteStatusLabels = {
      saved: { cls: 'badge-success', text: ar ? '✓ محفوظ سحابيًا' : '✓ Saved to Cloud' },
      saving: { cls: 'badge-info', text: ar ? '⟳ جارٍ الحفظ...' : '⟳ Saving...' },
      offline: { cls: 'badge-warning', text: ar ? '⚠ مسودة محلية (لا اتصال)' : '⚠ Local Draft (Offline)' },
      conflict: { cls: 'badge-danger', text: ar ? '' + IC('bolt', true) + ' تعارض بين جهازين!' : '' + IC('bolt', true) + ' 2-Device Sync Conflict!' }
    };
    const ns = noteStatusLabels[STATE.noteStatus];

    return `
      <div class="flex-between" style="margin-bottom:1rem;">
        <div>
          <div class="text-xs muted">Roadmap / JavaScript (v1.2) / ${ar ? 'مجموعة DOM (86–93)' : 'DOM Group (86–93)'}</div>
          <h1 style="margin:0.15rem 0 0;font-size:1.35rem;">${ar ? 'الدرس #88 — التحقق من السمات وأحداث DOM' : 'Lesson #88 — Check Attributes & DOM Events'}</h1>
        </div>
        <div class="flex-center" style="flex-wrap:wrap;">
          <button type="button" class="btn btn-sm ${STATE.focusMode ? 'btn-primary' : ''}" data-action="toggle-focus">
            ${STATE.focusMode ? (ar ? '✕ إنهاء وضع التركيز' : '✕ Exit Focus Mode') : (ar ? '' + IC('focus', true) + ' وضع التركيز Focus Mode' : '' + IC('focus', true) + ' Focus Mode')}
          </button>
          <button type="button" class="btn btn-sm" data-action="toggle-embed">
            ${STATE.embedUnavailable ? (ar ? 'إظهار المشغل' : 'Show Player') : (ar ? 'محاكاة تعذر التضمين' : 'Simulate Embed Error')}
          </button>
        </div>
      </div>

      <div class="workspace-grid ${STATE.focusMode ? 'focus-active' : ''}">
        <div class="card ws-outline" style="padding:1rem;">
          <div class="flex-between" style="margin-bottom:0.75rem;">
            <strong class="text-sm">${ar ? 'محتوى المجموعة (86–93)' : 'Group Outline (86–93)'}</strong>
            <span class="badge badge-accent">3/8</span>
          </div>
          <div class="stack-sm">
            ${[
              { n: 86, t: ar ? 'مقدمة DOM واختيار العناصر' : 'What is DOM & Selectors', done: true },
              { n: 87, t: ar ? 'جلب وتعديل المحتوى والسمات' : 'Get/Set Elements & Attributes', done: true },
              { n: 88, t: ar ? 'التحقق من السمات وأحداث DOM' : 'Check Attributes & Events', current: true },
              { n: 89, t: ar ? 'إنشاء وإضافة العناصر CreateElement' : 'Create & Append Elements', done: false },
              { n: 90, t: ar ? 'التدريب العملي: بطاقات المنتجات' : 'Product Cards Practice', done: false }
            ].map((l) => `
              <div style="padding:0.55rem 0.65rem;border-radius:8px;border:1px solid ${l.current ? 'var(--accent)' : 'var(--border)'};background:${l.current ? 'var(--accent-soft)' : 'var(--surface-subtle)'};font-size:0.82rem;cursor:pointer;" data-action="toast" data-msg="${ar ? `تم الانتقال إلى الدرس #${l.n}` : `Switched to Lesson #${l.n}`}">
                <div class="flex-between">
                  <span class="fw-bold">#${l.n}</span>
                  <span>${l.done ? '' + IC('check', true) + '' : l.current ? '' + IC('play', true) + '' : '○'}</span>
                </div>
                <div style="margin-top:0.15rem;">${l.t}</div>
              </div>
            `).join('')}
          </div>
          <div class="divider"></div>
          <button type="button" class="btn btn-soft btn-sm" style="width:100%;" data-nav="assignment">${IC("code", true)} ${ar ? 'تكليفات الدروس 86–93 (6 مهام)' : 'Assignments 86–93 (6 tasks)'}</button>
        </div>

        <div class="stack-md">
          ${STATE.embedUnavailable ? `
            <div class="video-stage" style="padding:2rem;text-align:center;justify-content:center;align-items:center;gap:0.8rem;">
              <div style="font-size:2.4rem;">${IC("tv", true)}</div>
              <h3 style="margin:0;">${ar ? 'تعذر تضمين مشغل YouTube حاليًا' : 'YouTube Embed Unavailable'}</h3>
              <p class="text-sm" style="color:rgba(255,255,255,0.78);max-width:44ch;margin:0;">${ar ? 'يمكنك مشاهدة الدرس مباشرة من مصدره الرسمي على YouTube ثم العودة لتسجيل ملاحظاتك وحل التكليف.' : 'Watch directly on the official YouTube source, then return here for notes and practice.'}</p>
              <button type="button" class="btn btn-primary" data-action="toast" data-msg="${ar ? 'فتح رابط المصدر الأصلي على YouTube (محاكاة)' : 'Opening original YouTube link (simulated)'}">↗ ${ar ? 'فتح الفيديو على YouTube الأصلي' : 'Open Original Video on YouTube'}</button>
            </div>
          ` : `
            <div class="video-stage">
              <div class="flex-between" style="padding:0.85rem 1.1rem;background:linear-gradient(to bottom,rgba(0,0,0,0.72),transparent);">
                <span class="badge" style="background:rgba(255,255,255,0.16);color:#fff;">YouTube Official Player</span>
                <span class="text-xs" style="opacity:0.85;">Elzero Web School • 14:22</span>
              </div>
              <button type="button" class="video-play-btn" aria-label="Play Video" data-action="toast" data-msg="${ar ? 'تشغيل الفيديو الرسمي (لا تُمنح XP للمشاهدة التزامًا بسياسة YouTube)' : 'Playing official video (0 XP for watching per YouTube policy)'}">▶</button>
              <div class="flex-between" style="padding:0.85rem 1.1rem;background:linear-gradient(to top,rgba(0,0,0,0.78),transparent);font-size:0.78rem;">
                <span>04:12 / 14:22</span>
                <span>CC • 1080p • ⚙️ • ⛶</span>
              </div>
            </div>
          `}

          <div class="card">
            <div class="flex-between" style="margin-bottom:0.85rem;">
              <div class="flex-center" style="flex-wrap:wrap;">
                <button type="button" class="btn ${STATE.lessonCompleted ? 'btn-primary' : ''}" data-action="toggle-lesson-done">
                  ${STATE.lessonCompleted ? (ar ? '✓ مُعلن كمكتمل (إقرار ذاتي)' : '✓ Marked Complete (Self-Reported)') : (ar ? '○ إعلان إكمال الدرس (0 XP)' : '○ Mark Lesson Complete (0 XP)')}
                </button>
                <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'تمت إضافة الدرس لقائمة المراجعة الدورية' : 'Added to Spaced Review Queue'}">' + IC('bookmark', true) + ' ${ar ? 'مراجعة لاحقًا' : 'Review Later'}</button>
              </div>
              <div class="flex-center">
                <button type="button" class="btn btn-sm" data-action="toast" data-msg="${ar ? 'الدرس السابق #87' : 'Previous Lesson #87'}">${ar ? '→ السابق' : '← Prev'}</button>
                <button type="button" class="btn btn-soft btn-sm" data-action="toast" data-msg="${ar ? 'الدرس التالي #89' : 'Next Lesson #89'}">${ar ? 'التالي ←' : 'Next →'}</button>
              </div>
            </div>
            <div class="text-xs muted">
              ⓘ ${ar ? 'سياسة YouTube والنزاهة التعليمية: تشغيل الفيديو أو إعلان إكمال الدرس إشارة تنظيمية فقط (0 XP) ولا يثبت الفهم؛ تحصل على النقاط والتحقق عبر التكليفات والمشاريع.' : 'YouTube Policy & Integrity: Watching or marking a lesson complete yields 0 XP and is self-reported; earn XP & evidence via assignments & projects.'}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="flex-between" style="margin-bottom:0.65rem;">
            <strong class="text-sm">${IC("note", true)} ${ar ? 'ملاحظاتك الخاصة' : 'Private Notes'}</strong>
            <span class="badge ${ns.cls}">${ns.text}</span>
          </div>
          <textarea class="textarea" id="lesson-note-input" aria-label="ملاحظات الدرس" style="min-height:175px;">${STATE.noteText}</textarea>

          ${STATE.noteStatus === 'conflict' ? `
            <div class="banner danger" style="margin-top:0.75rem;padding:0.7rem;">
              <div class="text-xs">
                <strong>${ar ? 'تم اكتشاف نسخة أحدث من جهاز آخر (iPhone):' : 'Newer revision detected from another device:'}</strong>
                <div style="margin:0.35rem 0;font-style:italic;">"تذكر الفرق بين e.target و e.currentTarget داخل Event Bubbling"</div>
                <div class="flex-center" style="margin-top:0.45rem;">
                  <button type="button" class="btn btn-sm btn-primary" data-action="resolve-conflict">${ar ? 'دمج النسختين' : 'Merge Both'}</button>
                  <button type="button" class="btn btn-sm" data-action="resolve-conflict">${ar ? 'الاحتفاظ بنسختي' : 'Keep Mine'}</button>
                </div>
              </div>
            </div>
          ` : ''}

          <div class="divider"></div>
          <div class="text-xs muted" style="margin-bottom:0.45rem;">${ar ? 'محاكاة حالات الحفظ (PRD §4):' : 'Simulate Save States (PRD §4):'}</div>
          <div class="flex-center" style="flex-wrap:wrap;gap:0.35rem;">
            <button type="button" class="btn btn-sm" data-action="note-state" data-val="saved">${ar ? 'محفوظ' : 'Saved'}</button>
            <button type="button" class="btn btn-sm" data-action="note-state" data-val="saving">${ar ? 'جارٍ الحفظ' : 'Saving'}</button>
            <button type="button" class="btn btn-sm" data-action="note-state" data-val="offline">${ar ? 'بدون نت' : 'Offline'}</button>
            <button type="button" class="btn btn-sm btn-danger" data-action="note-state" data-val="conflict">${ar ? 'تعارض جهازين' : 'Conflict'}</button>
          </div>
        </div>
      </div>
    `;
  }
```

</details>
