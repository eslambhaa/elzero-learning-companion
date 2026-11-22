# Shared prototype CSS — exact reference evidence

The body below is the checked-in `prototype/styles.css` (SHA-256 `60d8986c498165a8717562325fe0eb7bbed9e792bad08add592635aa20feef23`). On 22 November 2026 its declarations matched the hosted prototype stylesheet after comments were stripped. This is an evidence snapshot, not production code, not a component to import, and not proof that all hosted scripts match the local files. It includes demonstration toolbar, demo controls and known prototype defects: do not ship these. Approved design-system refinements take precedence for the dashboard hierarchy, accessibility and non-obstructive companion.

Units are CSS units: `rem` depends on the root font size; `clamp()`, `fr`, `%`, viewport units and media queries must remain responsive rather than being replaced by one measured desktop width. Colors resolve through theme variables; inspect light/dark and Arabic/English. The hosted reference's visible sample data and counts do not establish real learner state or current inventory.

<details>
<summary>Expand the complete reference stylesheet</summary>

```css
/* ==========================================================================
   Elzero Learning Companion — Material Design 3 (M3) Complete Redesign
   Seed Palette: Academy Blue (#005AC1) + Warm Amber Tertiary (#924C00)
   Supports: M3 Tonal Surface Ladder, Light & Dark Themes, AR/RTL & EN/LTR,
   M3 Navigation Drawer <-> Rail, Flaticon UIcons, WCAG 2.2 AA, Reduced Motion
   ========================================================================== */

:root {
  color-scheme: light;

  /* Material Design 3 Color Roles — Light (Academy Blue & Amber) */
  --md-sys-color-primary: #005ac1;
  --md-sys-color-on-primary: #ffffff;
  --md-sys-color-primary-container: #d8e2ff;
  --md-sys-color-on-primary-container: #001a41;

  --md-sys-color-secondary: #535e78;
  --md-sys-color-on-secondary: #ffffff;
  --md-sys-color-secondary-container: #dbe2f9;
  --md-sys-color-on-secondary-container: #141b2c;

  --md-sys-color-tertiary: #924c00;
  --md-sys-color-on-tertiary: #ffffff;
  --md-sys-color-tertiary-container: #ffdcbe;
  --md-sys-color-on-tertiary-container: #2f1500;

  --md-sys-color-error: #ba1a1a;
  --md-sys-color-on-error: #ffffff;
  --md-sys-color-error-container: #ffdad6;
  --md-sys-color-on-error-container: #410002;

  /* M3 Tonal Surface Container Ladder */
  --md-sys-color-surface: #faf9fd;
  --md-sys-color-surface-container-lowest: #ffffff;
  --md-sys-color-surface-container-low: #f3f4fa;
  --md-sys-color-surface-container: #edeff7;
  --md-sys-color-surface-container-high: #e7e9f2;
  --md-sys-color-surface-container-highest: #e1e3ec;

  --md-sys-color-on-surface: #1a1b20;
  --md-sys-color-on-surface-variant: #44474f;
  --md-sys-color-outline: #74777f;
  --md-sys-color-outline-variant: #c4c6d0;

  /* Compatibility Semantic Aliases */
  --bg: var(--md-sys-color-surface);
  --bg-elevated: var(--md-sys-color-surface-container-highest);
  --surface: var(--md-sys-color-surface-container-lowest);
  --surface-hover: var(--md-sys-color-surface-container-low);
  --surface-subtle: var(--md-sys-color-surface-container-low);
  --text: var(--md-sys-color-on-surface);
  --text-secondary: var(--md-sys-color-on-surface-variant);
  --muted: #5c5f68;
  --border: var(--md-sys-color-outline-variant);
  --border-strong: var(--md-sys-color-outline);

  --accent: var(--md-sys-color-primary);
  --accent-hover: #004799;
  --accent-soft: var(--md-sys-color-primary-container);
  --accent-text: var(--md-sys-color-on-primary-container);
  --accent-contrast: var(--md-sys-color-on-primary);

  --success: #146c2e;
  --success-soft: #c4eed0;
  --warning: var(--md-sys-color-tertiary);
  --warning-soft: var(--md-sys-color-tertiary-container);
  --danger: var(--md-sys-color-error);
  --danger-soft: var(--md-sys-color-error-container);
  --info: #00639b;
  --info-soft: #cee5ff;
  --purple: #6750a4;
  --purple-soft: #eaddff;

  /* Per-Skill Tokens (F40) */
  --skill-html: #d9481f;
  --skill-css: #2349d1;
  --skill-js: #b88200;
  --skill-cli: #475569;
  --skill-react: #006b82;
  --skill-jest: #99425b;
  --skill-ts: #2968b3;
  --skill-sass: #b84b83;

  /* M3 Elevation Levels */
  --md-elev-1: 0 1px 2px rgba(0, 0, 0, 0.08), 0 1px 3px 1px rgba(0, 0, 0, 0.05);
  --md-elev-2: 0 1px 2px rgba(0, 0, 0, 0.1), 0 2px 6px 2px rgba(0, 0, 0, 0.06);
  --md-elev-3: 0 4px 8px 3px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.12);
  --focus: var(--md-sys-color-primary);

  /* M3 Shape Scale */
  --md-shape-xs: 4px;
  --md-shape-sm: 8px;
  --md-shape-md: 12px;
  --md-shape-lg: 16px;
  --md-shape-xl: 28px;
  --md-shape-full: 9999px;

  /* M3 Motion (Emphasized Easing) */
  --md-ease: cubic-bezier(0.2, 0, 0, 1);

  /* Layout */
  --sidebar-w: 268px;
  --rail-w: 80px;
  --topbar-h: 64px;
  --font-ar: 'Cairo', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --font-en: 'Plus Jakarta Sans', 'Roboto', system-ui, -apple-system, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
}

/* Material Design 3 Color Roles — Dark */
html[data-theme='dark'] {
  color-scheme: dark;

  --md-sys-color-primary: #adc6ff;
  --md-sys-color-on-primary: #002e69;
  --md-sys-color-primary-container: #004494;
  --md-sys-color-on-primary-container: #d8e2ff;

  --md-sys-color-secondary: #bfc6dc;
  --md-sys-color-on-secondary: #293041;
  --md-sys-color-secondary-container: #3e4759;
  --md-sys-color-on-secondary-container: #dbe2f9;

  --md-sys-color-tertiary: #ffb870;
  --md-sys-color-on-tertiary: #4e2600;
  --md-sys-color-tertiary-container: #6f3800;
  --md-sys-color-on-tertiary-container: #ffdcbe;

  --md-sys-color-error: #ffb4ab;
  --md-sys-color-on-error: #690005;
  --md-sys-color-error-container: #93000a;
  --md-sys-color-on-error-container: #ffdad6;

  --md-sys-color-surface: #111318;
  --md-sys-color-surface-container-lowest: #0c0e13;
  --md-sys-color-surface-container-low: #191c22;
  --md-sys-color-surface-container: #1d2026;
  --md-sys-color-surface-container-high: #282a31;
  --md-sys-color-surface-container-highest: #33353c;

  --md-sys-color-on-surface: #e2e2e9;
  --md-sys-color-on-surface-variant: #c4c6d0;
  --md-sys-color-outline: #8e9099;
  --md-sys-color-outline-variant: #44474f;

  --surface: var(--md-sys-color-surface-container-low);
  --surface-hover: var(--md-sys-color-surface-container-high);
  --surface-subtle: var(--md-sys-color-surface-container);
  --muted: #9da1ad;
  --accent-hover: #c5d6ff;

  --success: #6dd58c;
  --success-soft: #0f5223;
  --info: #96ccff;
  --info-soft: #004a77;
  --purple: #d0bcff;
  --purple-soft: #4f378b;

  --skill-html: #ff8a65;
  --skill-css: #82aaff;
  --skill-js: #ffd54f;
  --skill-cli: #94a3b8;
  --skill-react: #4dd0e1;
  --skill-jest: #f48fb1;
  --skill-ts: #64b5f6;
  --skill-sass: #f06292;

  --md-elev-1: 0 1px 3px rgba(0, 0, 0, 0.35), 0 1px 2px rgba(0, 0, 0, 0.45);
  --md-elev-2: 0 2px 6px 2px rgba(0, 0, 0, 0.35), 0 1px 2px rgba(0, 0, 0, 0.45);
  --md-elev-3: 0 6px 14px 4px rgba(0, 0, 0, 0.45), 0 2px 4px rgba(0, 0, 0, 0.5);
}

/* Optional Alternate Seed Palettes (M3 Tonalized) */
html[data-palette='emerald'] {
  --md-sys-color-primary: #006c4c;
  --md-sys-color-primary-container: #89f8c7;
  --md-sys-color-on-primary-container: #002114;
  --md-sys-color-secondary-container: #cfe9d9;
  --md-sys-color-on-secondary-container: #092016;
  --accent-hover: #00543a;
}
html[data-palette='emerald'][data-theme='dark'] {
  --md-sys-color-primary: #6cdbac;
  --md-sys-color-on-primary: #003826;
  --md-sys-color-primary-container: #005138;
  --md-sys-color-on-primary-container: #89f8c7;
  --md-sys-color-secondary-container: #354b40;
  --md-sys-color-on-secondary-container: #cfe9d9;
}
html[data-palette='indigo'] {
  --md-sys-color-primary: #3955c6;
  --md-sys-color-primary-container: #dce1ff;
  --md-sys-color-on-primary-container: #001552;
  --md-sys-color-secondary-container: #dfe1f9;
  --md-sys-color-on-secondary-container: #171b2c;
}
html[data-palette='indigo'][data-theme='dark'] {
  --md-sys-color-primary: #b6c4ff;
  --md-sys-color-on-primary: #002682;
  --md-sys-color-primary-container: #1c3cad;
  --md-sys-color-on-primary-container: #dce1ff;
  --md-sys-color-secondary-container: #424659;
  --md-sys-color-on-secondary-container: #dfe1f9;
}

/* Reduced Motion */
html[data-reduced-motion='true'] *,
html[data-reduced-motion='true'] *::before,
html[data-reduced-motion='true'] *::after {
  animation-duration: 0.001ms !important;
  transition-duration: 0.001ms !important;
  scroll-behavior: auto !important;
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    transition-duration: 0.001ms !important;
  }
}

/* Reset & M3 Base Typography */
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; min-height: 100%; }

body {
  background: var(--md-sys-color-surface);
  color: var(--md-sys-color-on-surface);
  font-family: var(--font-ar);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}
html[dir='ltr'] body { font-family: var(--font-en); }
code, pre, .mono { font-family: var(--font-mono); }

a { color: var(--md-sys-color-primary); text-decoration: none; }
a:hover { text-decoration: underline; }

:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
  border-radius: var(--md-shape-sm);
}

.skip-link {
  position: fixed;
  inset-block-start: 0.75rem;
  inset-inline-start: 0.75rem;
  z-index: 9999;
  padding: 0.65rem 1.25rem;
  background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
  font-weight: 700;
  border-radius: var(--md-shape-full);
  transform: translateY(-220%);
  transition: transform 0.2s var(--md-ease);
}
.skip-link:focus { transform: translateY(0); }

/* Material Symbols Rounded Icon Sizing */
.md-icon {
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
  display: inline-block;
  vertical-align: middle;
}
.md-icon-sm {
  width: 18px;
  height: 18px;
}
.course-icon-svg {
  width: 30px;
  height: 30px;
  stroke-width: 1.85;
}
.nav-item.active .md-icon {
  stroke-width: 2.25;
}
.app-shell.sidebar-collapsed .sidebar-collapse-btn .md-icon {
  transform: rotate(180deg);
}

/* Prototype Navigator Bar (M3 Inverse Surface) */
.proto-bar {
  position: sticky;
  top: 0;
  z-index: 60;
  background: #1b1e26;
  color: #e2e2e9;
  border-bottom: 1px solid #333742;
  padding: 0.45rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  font-size: 0.79rem;
}
.proto-bar-group { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
.proto-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  background: #004494;
  color: #d8e2ff;
  padding: 0.22rem 0.75rem;
  border-radius: var(--md-shape-full);
  font-weight: 700;
  font-size: 0.72rem;
  letter-spacing: 0.03em;
}
.proto-select, .proto-btn {
  background: #282c36;
  color: #e2e2e9;
  border: 1px solid #44474f;
  border-radius: var(--md-shape-full);
  padding: 0.28rem 0.78rem;
  font: inherit;
  font-size: 0.77rem;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  transition: background 0.18s var(--md-ease), border-color 0.18s var(--md-ease);
}
.proto-btn:hover { background: #343946; border-color: #adc6ff; }
.proto-btn.active { background: #adc6ff; color: #002e69; border-color: #adc6ff; }

/* App Shell */
.app-shell {
  display: flex;
  min-height: calc(100vh - 44px);
}
.app-shell.public-mode .sidebar { display: none; }
.app-shell.focus-mode .sidebar,
.app-shell.focus-mode .topbar { display: none; }

/* M3 Navigation Drawer <-> M3 Navigation Rail */
.sidebar {
  width: var(--sidebar-w);
  flex-shrink: 0;
  background: var(--md-sys-color-surface-container-low);
  border-inline-end: 1px solid var(--md-sys-color-outline-variant);
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 44px;
  height: calc(100vh - 44px);
  overflow-y: auto;
  z-index: 30;
  transition: width 0.28s var(--md-ease), transform 0.28s var(--md-ease);
}

.sidebar-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 0.9rem;
  gap: 0.5rem;
}

.sidebar-brand {
  display: inline-flex;
  align-items: center;
  gap: 0.75rem;
  cursor: pointer;
  min-width: 0;
  flex: 1;
}

.brand-mark {
  width: 40px;
  height: 40px;
  border-radius: var(--md-shape-md);
  background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 1.15rem;
  flex-shrink: 0;
  box-shadow: var(--md-elev-1);
}

.brand-text { display: flex; flex-direction: column; line-height: 1.2; }
.brand-text strong { font-size: 1rem; font-weight: 800; color: var(--md-sys-color-on-surface); }
.brand-text span { font-size: 0.72rem; color: var(--md-sys-color-on-surface-variant); }

.sidebar-collapse-btn {
  width: 40px;
  height: 40px;
  border-radius: var(--md-shape-full);
  border: none;
  background: transparent;
  color: var(--md-sys-color-on-surface-variant);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.18s var(--md-ease), color 0.18s var(--md-ease);
}
.sidebar-collapse-btn:hover {
  background: var(--md-sys-color-surface-container-highest);
  color: var(--md-sys-color-on-surface);
}

.sidebar-nav {
  padding: 0.25rem 0.75rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1;
}

.nav-section-label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--md-sys-color-on-surface-variant);
  padding: 0.9rem 1rem 0.35rem;
  letter-spacing: 0.02em;
}

/* M3 Navigation Drawer Item with Full Pill Active Indicator */
.nav-item {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  height: 48px;
  padding: 0 1rem;
  border-radius: var(--md-shape-full);
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.88rem;
  font-weight: 600;
  border: none;
  background: transparent;
  width: 100%;
  text-align: start;
  cursor: pointer;
  transition: background 0.2s var(--md-ease), color 0.2s var(--md-ease);
}
.nav-item:hover {
  background: var(--md-sys-color-surface-container-high);
  color: var(--md-sys-color-on-surface);
}
.nav-item.active {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  font-weight: 700;
}
.nav-item .nav-badge {
  margin-inline-start: auto;
  font-size: 0.72rem;
  padding: 0.12rem 0.55rem;
  border-radius: var(--md-shape-full);
  background: var(--md-sys-color-surface-container-highest);
  color: var(--md-sys-color-on-surface-variant);
  font-weight: 700;
}
.nav-item.active .nav-badge {
  background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
}

.sidebar-footer {
  padding: 0.75rem;
  border-top: 1px solid var(--md-sys-color-outline-variant);
}

.mini-profile {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  cursor: pointer;
  padding: 0.5rem 0.65rem;
  border-radius: var(--md-shape-full);
  transition: background 0.18s var(--md-ease);
}
.mini-profile:hover { background: var(--md-sys-color-surface-container-high); }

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

/* M3 Collapsed Navigation Rail (80px) */
.app-shell.sidebar-collapsed .sidebar { width: var(--rail-w); }
.app-shell.sidebar-collapsed .sidebar-header-row {
  flex-direction: column;
  padding: 0.9rem 0.5rem;
  gap: 0.6rem;
}
.app-shell.sidebar-collapsed .brand-text,
.app-shell.sidebar-collapsed .nav-section-label,
.app-shell.sidebar-collapsed .nav-label,
.app-shell.sidebar-collapsed .nav-badge,
.app-shell.sidebar-collapsed .mini-profile-info,
.app-shell.sidebar-collapsed .mini-profile-lv {
  display: none;
}
.app-shell.sidebar-collapsed .sidebar-nav {
  align-items: center;
  padding: 0.5rem 0.4rem;
  gap: 0.45rem;
}
.app-shell.sidebar-collapsed .nav-item {
  width: 56px;
  height: 36px;
  padding: 0;
  justify-content: center;
}
.app-shell.sidebar-collapsed .mini-profile {
  justify-content: center;
  padding: 0.25rem;
}

/* Main Column & M3 Top App Bar */
.main-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }

.topbar {
  height: var(--topbar-h);
  background: var(--md-sys-color-surface);
  padding: 0 1.5rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  position: sticky;
  top: 44px;
  z-index: 25;
  border-bottom: 1px solid var(--md-sys-color-outline-variant);
}

.topbar-left { display: flex; align-items: center; gap: 0.65rem; min-width: 0; }
.topbar-right { display: flex; align-items: center; gap: 0.5rem; }

.mobile-menu-btn {
  display: none;
  width: 40px;
  height: 40px;
  border-radius: var(--md-shape-full);
  background: transparent;
  border: none;
  color: var(--md-sys-color-on-surface);
  cursor: pointer;
}
.mobile-menu-btn:hover { background: var(--md-sys-color-surface-container-high); }

/* M3 Search Bar (Filled Tonal Pill, 0 Border) */
.search-trigger {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  height: 44px;
  background: var(--md-sys-color-surface-container-high);
  border: none;
  border-radius: var(--md-shape-full);
  padding: 0 1.1rem;
  color: var(--md-sys-color-on-surface-variant);
  font: inherit;
  font-size: 0.86rem;
  min-width: 280px;
  cursor: pointer;
  transition: background 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease);
}
.search-trigger:hover {
  background: var(--md-sys-color-surface-container-highest);
  color: var(--md-sys-color-on-surface);
}
.search-kbd {
  margin-inline-start: auto;
  font-size: 0.7rem;
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface-variant);
  padding: 0.1rem 0.45rem;
  border-radius: var(--md-shape-xs);
  font-family: var(--font-mono);
}

/* M3 Assist Chips (8px Shape) */
.stat-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  height: 34px;
  padding: 0 0.85rem;
  border-radius: var(--md-shape-sm);
  font: inherit;
  font-size: 0.8rem;
  font-weight: 700;
  border: 1px solid var(--md-sys-color-outline-variant);
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  cursor: pointer;
  transition: background 0.18s var(--md-ease);
}
.stat-chip.streak {
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
  border-color: transparent;
}
.stat-chip.xp {
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  border-color: transparent;
}

/* M3 Standard Icon Button (40x40 Circle) */
.icon-btn {
  width: 40px;
  height: 40px;
  border-radius: var(--md-shape-full);
  background: transparent;
  border: none;
  color: var(--md-sys-color-on-surface-variant);
  display: grid;
  place-items: center;
  cursor: pointer;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 700;
  transition: background 0.18s var(--md-ease), color 0.18s var(--md-ease);
}
.icon-btn:hover {
  background: var(--md-sys-color-surface-container-high);
  color: var(--md-sys-color-on-surface);
}

/* Main Content */
.main-content {
  flex: 1;
  padding: 1.75rem clamp(1rem, 3vw, 2.25rem) 5rem;
  max-width: 1320px;
  width: 100%;
  margin-inline: auto;
}
.main-content.full-bleed { max-width: 100%; padding: 0; }

/* M3 Display & Headline Scale */
.page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.5rem;
}
.page-header h1 {
  margin: 0.25rem 0 0.3rem;
  font-size: clamp(1.5rem, 2.6vw, 2rem);
  font-weight: 800;
  letter-spacing: -0.015em;
  line-height: 1.25;
}
.page-header p {
  margin: 0;
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.94rem;
  max-width: 64ch;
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
.eyebrow-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--md-sys-color-primary); }

/* M3 Cards (Elevated Surface Container Lowest, Soft Elevation, Minimal Border) */
.card {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid var(--md-sys-color-outline-variant);
  border-radius: var(--md-shape-lg);
  padding: 1.35rem;
  box-shadow: var(--md-elev-1);
  transition: box-shadow 0.22s var(--md-ease), transform 0.22s var(--md-ease), border-color 0.22s var(--md-ease);
}
html[data-theme='dark'] .card {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.22);
}
.card-hover:hover {
  transform: translateY(-2px);
  box-shadow: var(--md-elev-2);
  border-color: var(--md-sys-color-primary);
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 1rem;
}
.card-title { margin: 0; font-size: 1.05rem; font-weight: 700; display: flex; align-items: center; gap: 0.5rem; }
.card-subtitle { margin: 0.2rem 0 0; font-size: 0.83rem; color: var(--md-sys-color-on-surface-variant); }

.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1.15rem; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.15rem; }
.grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1rem; }
.grid-main-side { display: grid; grid-template-columns: minmax(0, 1.85fr) minmax(300px, 1fr); gap: 1.25rem; align-items: start; }

/* M3 Buttons (All Pill-Shaped 9999px: Filled, Tonal, Outlined, Error) */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  height: 40px;
  padding: 0 1.25rem;
  border-radius: var(--md-shape-full);
  font: inherit;
  font-size: 0.86rem;
  font-weight: 700;
  cursor: pointer;
  border: 1px solid var(--md-sys-color-outline);
  background: transparent;
  color: var(--md-sys-color-primary);
  transition: background 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease), transform 0.12s var(--md-ease);
  text-decoration: none;
}
.btn:hover {
  background: var(--md-sys-color-surface-container-high);
  text-decoration: none;
}
.btn:active { transform: scale(0.98); }

.btn-primary {
  background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
  border-color: transparent;
  box-shadow: var(--md-elev-1);
}
.btn-primary:hover {
  background: var(--accent-hover);
  color: var(--md-sys-color-on-primary);
  box-shadow: var(--md-elev-2);
}

/* M3 Filled Tonal Button */
.btn-soft {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
  border-color: transparent;
}
.btn-soft:hover {
  box-shadow: var(--md-elev-1);
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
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

.btn-sm { height: 32px; padding: 0 0.85rem; font-size: 0.78rem; }
.btn-lg { height: 48px; padding: 0 1.6rem; font-size: 0.94rem; }

/* M3 Chips / Status Badges (8px Shape) */
.badge {
  display: inline-flex;
  align-items: center;
  gap: 0.32rem;
  padding: 0.24rem 0.68rem;
  border-radius: var(--md-shape-sm);
  font-size: 0.74rem;
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
}
.badge-accent { background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); }
.badge-success { background: var(--success-soft); color: var(--success); }
.badge-warning { background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container); }
.badge-danger { background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); }
.badge-info { background: var(--info-soft); color: var(--info); }
.badge-purple { background: var(--purple-soft); color: var(--purple); }
.badge-neutral { background: var(--md-sys-color-surface-container-high); color: var(--md-sys-color-on-surface-variant); }

/* M3 Tonal Banners */
.banner {
  padding: 1rem 1.2rem;
  border-radius: var(--md-shape-lg);
  border: none;
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.banner.warning {
  background: var(--md-sys-color-tertiary-container);
  color: var(--md-sys-color-on-tertiary-container);
}
.banner.info {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}
.banner.danger {
  background: var(--md-sys-color-error-container);
  color: var(--md-sys-color-on-error-container);
}

/* M3 Linear Progress Indicator */
.progress-track {
  width: 100%;
  height: 6px;
  background: var(--md-sys-color-surface-container-highest);
  border-radius: var(--md-shape-full);
  overflow: hidden;
}
.progress-track.lg { height: 10px; }
.progress-fill {
  height: 100%;
  background: var(--md-sys-color-primary);
  border-radius: var(--md-shape-full);
  transition: width 0.35s var(--md-ease);
}

/* M3 Segmented Buttons */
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
.tab-btn:last-child { border-inline-end: none; }
.tab-btn:hover { background: var(--md-sys-color-surface-container-high); }
.tab-btn.active {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-on-secondary-container);
}

/* M3 Data Tables */
.table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--md-sys-color-outline-variant);
  border-radius: var(--md-shape-md);
}
table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
th, td {
  padding: 0.8rem 1rem;
  text-align: start;
  border-bottom: 1px solid var(--md-sys-color-outline-variant);
}
th {
  background: var(--md-sys-color-surface-container);
  font-weight: 700;
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.78rem;
}
tr:last-child td { border-bottom: none; }
tr:hover td { background: var(--md-sys-color-surface-container-low); }

/* M3 Outlined Text Fields */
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
.textarea { min-height: 110px; resize: vertical; line-height: 1.55; }
.field-label { display: block; font-size: 0.82rem; font-weight: 700; margin-bottom: 0.4rem; color: var(--md-sys-color-on-surface-variant); }

/* Authentic M3 Switch (52x32) */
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

/* Landing / Hero */
.landing-nav {
  background: var(--md-sys-color-surface-container-low);
  border-bottom: 1px solid var(--md-sys-color-outline-variant);
  padding: 0.9rem clamp(1rem, 4vw, 3rem);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.hero-section {
  background: var(--md-sys-color-surface-container-low);
  padding: clamp(2.5rem, 6vw, 4.5rem) clamp(1rem, 4vw, 3rem);
  border-bottom: 1px solid var(--md-sys-color-outline-variant);
}
.hero-inner {
  max-width: 1200px;
  margin-inline: auto;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.95fr);
  gap: 2.5rem;
  align-items: center;
}
.hero-title { font-size: clamp(2rem, 4.2vw, 3.1rem); font-weight: 800; line-height: 1.18; margin: 0.75rem 0 1rem; }
.hero-desc { font-size: 1.04rem; color: var(--md-sys-color-on-surface-variant); margin: 0 0 1.5rem; max-width: 54ch; }

/* M3 Primary Container Hero Card (28px XL Shape) */
.continue-hero {
  background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
  border-radius: var(--md-shape-xl);
  padding: 1.75rem;
  position: relative;
  overflow: hidden;
  box-shadow: var(--md-elev-2);
}
.continue-hero p, .continue-hero .muted-light { color: var(--md-sys-color-on-primary); opacity: 0.88; }

/* Progress Ring */
.ring-wrap { position: relative; width: 78px; height: 78px; flex-shrink: 0; }
.ring-wrap svg { transform: rotate(-90deg); }
.ring-label { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 800; font-size: 0.88rem; }

/* DAG Skill Tree */
.dag-canvas {
  background: var(--md-sys-color-surface-container-low);
  border-radius: var(--md-shape-xl);
  padding: 1.5rem;
  overflow-x: auto;
}
.dag-grid { display: grid; grid-template-columns: repeat(4, minmax(210px, 1fr)); gap: 1.15rem; }
.dag-node {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid var(--md-sys-color-outline-variant);
  border-radius: var(--md-shape-lg);
  padding: 1.1rem;
  cursor: pointer;
  box-shadow: var(--md-elev-1);
  transition: transform 0.2s var(--md-ease), box-shadow 0.2s var(--md-ease);
}
.dag-node:hover { transform: translateY(-2px); box-shadow: var(--md-elev-2); }
.dag-node.locked { opacity: 0.78; border-style: dashed; }
.dag-node.completed { border: 2px solid var(--success); }
.dag-node.in-progress { border: 2px solid var(--md-sys-color-primary); }

/* Lesson Workspace */
.workspace-grid { display: grid; grid-template-columns: 270px minmax(0, 1fr) 320px; gap: 1.1rem; align-items: start; }
.workspace-grid.focus-active { grid-template-columns: minmax(0, 1.5fr) 360px; }
.workspace-grid.focus-active .ws-outline { display: none; }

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

/* Code Editor */
.code-editor-shell {
  border-radius: var(--md-shape-lg);
  overflow: hidden;
  background: #13161c;
  color: #e2e2e9;
  box-shadow: var(--md-elev-2);
}
.code-editor-bar {
  background: #1b1f27;
  padding: 0.6rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.code-textarea {
  width: 100%;
  min-height: 220px;
  background: #13161c;
  color: #d8e2ff;
  border: none;
  padding: 1rem;
  font-family: var(--font-mono);
  font-size: 0.84rem;
  line-height: 1.6;
  resize: vertical;
  direction: ltr;
  text-align: left;
}

/* M3 Certificate Frame */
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

/* Optional Mascot Card */
.mascot-widget {
  position: fixed;
  inset-block-end: 1.25rem;
  inset-inline-end: 1.25rem;
  z-index: 45;
  background: var(--md-sys-color-surface-container-high);
  border-radius: var(--md-shape-xl);
  padding: 0.9rem 1.05rem;
  max-width: 290px;
  box-shadow: var(--md-elev-3);
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
}
.mascot-avatar {
  width: 42px;
  height: 42px;
  border-radius: var(--md-shape-md);
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  display: grid;
  place-items: center;
  font-size: 1.35rem;
  flex-shrink: 0;
}

/* M3 Dialog (28px XL Corners, Surface Container High, Level 3 Elevation) */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(17, 19, 24, 0.52);
  z-index: 100;
  display: none;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}
.modal-backdrop.open { display: flex; }
.modal-dialog {
  background: var(--md-sys-color-surface-container-high);
  border-radius: var(--md-shape-xl);
  width: min(100%, 580px);
  max-height: 88vh;
  overflow-y: auto;
  padding: 1.5rem;
  box-shadow: var(--md-elev-3);
}

/* M3 Guided Journey Sheet */
.tour-bar {
  position: fixed;
  inset-block-end: 1.15rem;
  inset-inline: 1rem;
  max-width: 760px;
  margin-inline: auto;
  z-index: 95;
  background: var(--md-sys-color-surface-container-high);
  border: 2px solid var(--md-sys-color-primary);
  border-radius: var(--md-shape-xl);
  padding: 1rem 1.25rem;
  box-shadow: var(--md-elev-3);
  display: none;
  flex-direction: column;
  gap: 0.7rem;
}
.tour-bar.open { display: flex; }
.tour-progress { display: flex; gap: 4px; }
.tour-dot { flex: 1; height: 4px; border-radius: var(--md-shape-full); background: var(--md-sys-color-outline-variant); }
.tour-dot.done { background: var(--md-sys-color-primary); }
.tour-dot.active { background: var(--md-sys-color-tertiary); }

/* M3 Snackbar / Toast */
.toast-stack {
  position: fixed;
  inset-block-end: 1.25rem;
  inset-inline-start: 1.25rem;
  z-index: 120;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.toast {
  background: #2f3036;
  color: #f2f0f4;
  padding: 0.78rem 1.15rem;
  border-radius: var(--md-shape-xs);
  font-size: 0.85rem;
  font-weight: 600;
  box-shadow: var(--md-elev-3);
  display: flex;
  align-items: center;
  gap: 0.55rem;
}

/* Diff Badges */
.diff-add { background: var(--success-soft); color: var(--success); padding: 0.3rem 0.65rem; border-radius: var(--md-shape-sm); font-family: var(--font-mono); font-size: 0.8rem; }
.diff-del { background: var(--danger-soft); color: var(--danger); padding: 0.3rem 0.65rem; border-radius: var(--md-shape-sm); font-family: var(--font-mono); font-size: 0.8rem; }
.diff-mod { background: var(--warning-soft); color: var(--warning); padding: 0.3rem 0.65rem; border-radius: var(--md-shape-sm); font-family: var(--font-mono); font-size: 0.8rem; }

/* Utility Classes */
.flex { display: flex; }
.flex-between { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; }
.flex-center { display: flex; align-items: center; gap: 0.5rem; }
.stack-sm { display: flex; flex-direction: column; gap: 0.5rem; }
.stack-md { display: flex; flex-direction: column; gap: 1rem; }
.stack-lg { display: flex; flex-direction: column; gap: 1.5rem; }
.muted { color: var(--muted); }
.text-sm { font-size: 0.84rem; }
.text-xs { font-size: 0.75rem; }
.fw-bold { font-weight: 700; }
.divider { height: 1px; background: var(--md-sys-color-outline-variant); margin: 0.9rem 0; }

/* Responsive Breakpoints (Desktop-First down to 320px) */
@media (max-width: 1120px) {
  .workspace-grid { grid-template-columns: minmax(0, 1fr) 300px; }
  .ws-outline { grid-column: 1 / -1; order: 3; }
  .dag-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 920px) {
  .sidebar {
    position: fixed;
    inset-block: 44px 0;
    inset-inline-start: 0;
    transform: translateX(-110%);
    box-shadow: var(--md-elev-3);
  }
  html[dir='rtl'] .sidebar { transform: translateX(110%); }
  .sidebar.mobile-open { transform: translateX(0) !important; }
  .mobile-menu-btn { display: grid; place-items: center; }
  .grid-main-side, .hero-inner, .workspace-grid, .workspace-grid.focus-active { grid-template-columns: 1fr; }
  .grid-4, .grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .search-trigger { min-width: auto; }
  .search-trigger span.search-placeholder, .search-kbd { display: none; }
}

@media (max-width: 600px) {
  .grid-2, .grid-3, .grid-4, .dag-grid { grid-template-columns: 1fr; }
  .topbar { padding: 0 0.85rem; }
  .mascot-widget { max-width: calc(100vw - 2rem); }
}

/* ==========================================================================
   Minimal Sidebar Rail (68px) <-> Expanded (236px) + Filled/Stroke Icon State
   ========================================================================== */
.md-icon-filled {
  fill: currentColor;
  stroke: none;
  fill-rule: evenodd;
}

.sidebar {
  width: 236px;
  transition: width 0.24s var(--md-ease), transform 0.24s var(--md-ease);
}

.sidebar-header-row {
  padding: 0.85rem 0.8rem 0.55rem;
}

.brand-mark {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  box-shadow: none;
}

.sidebar-collapse-btn {
  width: 36px;
  height: 36px;
  border-radius: 10px;
}

.sidebar-nav {
  padding: 0.35rem 0.65rem 1rem;
  gap: 0.3rem;
}

.nav-divider {
  height: 1px;
  background: var(--md-sys-color-outline-variant);
  opacity: 0.6;
  margin: 0.45rem 0.55rem;
}

.nav-item {
  height: 42px;
  padding: 0 0.75rem;
  border-radius: 12px;
  gap: 0.75rem;
}

.nav-item.active {
  background: var(--md-sys-color-surface-container-highest);
  color: var(--md-sys-color-on-surface);
}
html[data-theme='light'] .nav-item.active {
  background: var(--md-sys-color-secondary-container);
  color: var(--md-sys-color-primary);
}

.app-shell.sidebar-collapsed .sidebar {
  width: 68px;
}
.app-shell.sidebar-collapsed .sidebar-header-row {
  flex-direction: column;
  padding: 0.8rem 0.4rem 0.45rem;
  gap: 0.45rem;
}
.app-shell.sidebar-collapsed .sidebar-nav {
  align-items: center;
  padding: 0.4rem;
  gap: 0.4rem;
}
.app-shell.sidebar-collapsed .nav-divider {
  width: 24px;
  margin: 0.35rem auto;
}
.app-shell.sidebar-collapsed .nav-item {
  width: 42px;
  height: 42px;
  padding: 0;
  justify-content: center;
  border-radius: 12px;
}
.app-shell.sidebar-collapsed .mini-profile {
  justify-content: center;
  padding: 0.25rem;
}

/* ==========================================================================
   Inset Rounded Canvas Shell (Fixed Chrome + Inner-Scrollable Rounded Sheet)
   ========================================================================== */
.app-shell:not(.public-mode) {
  background: var(--md-sys-color-surface-container-low);
  height: calc(100vh - 44px);
  overflow: hidden;
}

.app-shell:not(.public-mode) .sidebar {
  background: transparent;
  border-inline-end: none;
  height: 100%;
  top: 0;
}

.app-shell:not(.public-mode) .sidebar-footer {
  border-top: none;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  padding: 0.5rem 0.65rem 0.75rem;
}
.sidebar-bottom-nav {
  display: flex;
  flex-direction: column;
}
.app-shell.sidebar-collapsed .sidebar-footer {
  align-items: center;
  padding: 0.5rem 0.4rem 0.75rem;
}
.app-shell.sidebar-collapsed .sidebar-bottom-nav {
  align-items: center;
}

.app-shell:not(.public-mode) .topbar {
  background: var(--md-sys-color-surface-container-low);
  border-bottom: none;
  padding-inline: 0.75rem 1.25rem;
  height: 58px;
  flex-shrink: 0;
  position: sticky;
  top: 0;
}

.app-shell:not(.public-mode) .brand-mark {
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-primary);
  border: 1px solid rgba(196, 198, 208, 0.55);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
  border-radius: 12px;
}
html[data-theme='dark'] .app-shell:not(.public-mode) .brand-mark {
  background: var(--md-sys-color-surface-container-high);
  border-color: rgba(142, 144, 153, 0.25);
}

.app-shell:not(.public-mode) .main-col {
  padding-inline-end: 12px;
  padding-block-end: 12px;
  height: 100%;
  overflow: hidden;
}

.app-shell:not(.public-mode) .main-content {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 20px;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.04);
  max-width: 100%;
  margin-inline: 0;
  padding: 1.75rem clamp(1.1rem, 2.8vw, 2.25rem) 4.5rem;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  scrollbar-color: rgba(116, 119, 127, 0.35) transparent;
}
html[data-theme='dark'] .app-shell:not(.public-mode) .main-content {
  background: var(--md-sys-color-surface);
  border-color: rgba(142, 144, 153, 0.18);
  scrollbar-color: rgba(142, 144, 153, 0.38) transparent;
}

/* Inset Rounded Scrollbars — Never Touch or Exit the 20px Rounded Frame */
.app-shell:not(.public-mode) .main-content::-webkit-scrollbar,
.sidebar::-webkit-scrollbar,
.modal-dialog::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}
.app-shell:not(.public-mode) .main-content::-webkit-scrollbar-track {
  background: transparent;
  margin-block: 16px;
}
.sidebar::-webkit-scrollbar-track,
.modal-dialog::-webkit-scrollbar-track {
  background: transparent;
  margin-block: 12px;
}
.app-shell:not(.public-mode) .main-content::-webkit-scrollbar-thumb,
.sidebar::-webkit-scrollbar-thumb,
.modal-dialog::-webkit-scrollbar-thumb {
  background: rgba(116, 119, 127, 0.32);
  border-radius: 9999px;
  border: 3px solid transparent;
  background-clip: content-box;
}
.app-shell:not(.public-mode) .main-content::-webkit-scrollbar-thumb:hover,
.sidebar::-webkit-scrollbar-thumb:hover,
.modal-dialog::-webkit-scrollbar-thumb:hover {
  background: rgba(116, 119, 127, 0.55);
  border: 3px solid transparent;
  background-clip: content-box;
}
html[data-theme='dark'] .app-shell:not(.public-mode) .main-content::-webkit-scrollbar-thumb,
html[data-theme='dark'] .sidebar::-webkit-scrollbar-thumb,
html[data-theme='dark'] .modal-dialog::-webkit-scrollbar-thumb {
  background: rgba(142, 144, 153, 0.36);
  border: 3px solid transparent;
  background-clip: content-box;
}

/* Updated M3 Quick Search Modal */
.search-modal-bar {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid var(--md-sys-color-outline-variant);
  border-radius: 9999px;
  padding: 0.35rem 0.5rem 0.35rem 0.9rem;
  margin-bottom: 1rem;
  transition: border-color 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease);
}
html[data-theme='dark'] .search-modal-bar {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.25);
}
.search-modal-bar:focus-within {
  border-color: var(--md-sys-color-primary);
  box-shadow: 0 0 0 2px rgba(0, 90, 193, 0.18);
}
.search-modal-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--md-sys-color-on-surface);
  font: inherit;
  font-size: 0.92rem;
  outline: none;
  padding: 0.35rem 0;
}
.search-modal-group-label {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--md-sys-color-on-surface-variant);
  padding: 0.25rem 0.4rem 0.4rem;
}
.search-result-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  width: 100%;
  text-align: start;
  padding: 0.65rem 0.85rem;
  border-radius: 14px;
  border: 1px solid transparent;
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  cursor: pointer;
  transition: background 0.16s var(--md-ease), border-color 0.16s var(--md-ease);
}
html[data-theme='dark'] .search-result-item {
  background: var(--md-sys-color-surface-container-low);
}
.search-result-item:hover {
  background: var(--md-sys-color-secondary-container);
  border-color: rgba(0, 90, 193, 0.22);
}

.app-shell:not(.public-mode) .search-trigger {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  height: 38px;
}
html[data-theme='dark'] .app-shell:not(.public-mode) .search-trigger {
  background: var(--md-sys-color-surface-container);
  border-color: rgba(142, 144, 153, 0.2);
}

@media (max-width: 920px) {
  .app-shell:not(.public-mode) {
    height: auto;
    min-height: calc(100vh - 44px);
    overflow: visible;
  }
  .app-shell:not(.public-mode) .sidebar {
    background: var(--md-sys-color-surface-container-low);
    height: calc(100vh - 44px);
  }
  .app-shell:not(.public-mode) .main-col {
    padding-inline: 8px;
    height: auto;
    overflow: visible;
  }
  .app-shell:not(.public-mode) .topbar {
    top: 44px;
  }
  .app-shell:not(.public-mode) .main-content {
    border-radius: 16px;
    overflow-y: visible;
  }
}

/* ==========================================================================
   Enhanced M3 Split-Canvas Login Screen
   ========================================================================== */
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

/* ==========================================================================
   Enhanced M3 Inset Rounded Welcome / Landing Screen
   ========================================================================== */
.welcome-shell {
  max-width: 1220px;
  margin: 0 auto;
  padding: 1.15rem clamp(1rem, 3vw, 2rem) 4rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
.welcome-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  padding: 0.65rem 1rem;
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 20px;
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .welcome-nav {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.2);
}
.welcome-hero-card {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 28px;
  padding: clamp(1.4rem, 3.2vw, 2.5rem);
  box-shadow: var(--md-elev-2);
}
html[data-theme='dark'] .welcome-hero-card {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.2);
}
.welcome-hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
  gap: clamp(1.5rem, 3vw, 2.5rem);
  align-items: center;
}
.welcome-eyebrow-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.35rem 0.85rem;
  border-radius: 9999px;
  background: var(--md-sys-color-primary-container);
  color: var(--md-sys-color-on-primary-container);
  font-size: 0.78rem;
  font-weight: 700;
  margin-bottom: 1rem;
}
.welcome-title {
  margin: 0 0 0.85rem;
  font-size: clamp(1.85rem, 3.6vw, 2.75rem);
  font-weight: 800;
  line-height: 1.22;
  letter-spacing: -0.015em;
}
.welcome-desc {
  margin: 0 0 1.4rem;
  font-size: 1rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.68;
  max-width: 54ch;
}
.welcome-disclaimer {
  display: flex;
  align-items: flex-start;
  gap: 0.55rem;
  padding: 0.75rem 0.95rem;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-low);
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.78rem;
  line-height: 1.55;
}
html[data-theme='dark'] .welcome-disclaimer {
  background: var(--md-sys-color-surface-container);
}
.welcome-track-card {
  background: var(--md-sys-color-surface-container-low);
  border-radius: 22px;
  padding: 1.15rem;
  border: 1px solid rgba(196, 198, 208, 0.45);
}
html[data-theme='dark'] .welcome-track-card {
  background: var(--md-sys-color-surface-container);
  border-color: rgba(142, 144, 153, 0.18);
}
.welcome-course-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  width: 100%;
  padding: 0.6rem 0.75rem;
  border-radius: 16px;
  border: 1px solid transparent;
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  cursor: pointer;
  transition: transform 0.16s var(--md-ease), border-color 0.16s var(--md-ease), box-shadow 0.16s var(--md-ease);
}
html[data-theme='dark'] .welcome-course-row {
  background: var(--md-sys-color-surface-container-low);
}
.welcome-course-row:hover {
  transform: translateY(-1px);
  border-color: var(--md-sys-color-primary);
  box-shadow: var(--md-elev-1);
}
.welcome-course-tile {
  width: 44px;
  height: 44px;
  border-radius: 13px;
  color: #fff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.welcome-extra-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-top: 0.85rem;
  padding: 0.6rem 0.75rem;
  border-radius: 14px;
  background: var(--md-sys-color-surface-container-lowest);
}
html[data-theme='dark'] .welcome-extra-strip {
  background: var(--md-sys-color-surface-container-low);
}
.welcome-mini-tile {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  color: #fff;
  display: grid;
  place-items: center;
}
.welcome-mini-tile .course-icon-svg {
  width: 18px;
  height: 18px;
}
.welcome-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1rem;
}
.welcome-stat-card {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 20px;
  padding: 1.15rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .welcome-stat-card {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.18);
}
.welcome-stat-card strong {
  font-size: 1.65rem;
  font-weight: 800;
  color: var(--md-sys-color-primary);
  line-height: 1.2;
}
.welcome-stat-card span {
  font-size: 0.8rem;
  color: var(--md-sys-color-on-surface-variant);
}
.welcome-feature-card {
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.55);
  border-radius: 22px;
  padding: 1.4rem;
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .welcome-feature-card {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.18);
}
.welcome-feature-icon {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  margin-bottom: 0.9rem;
}
.welcome-feature-card h3 {
  margin: 0 0 0.45rem;
  font-size: 1.05rem;
  font-weight: 800;
}
.welcome-feature-card p {
  margin: 0;
  font-size: 0.86rem;
  color: var(--md-sys-color-on-surface-variant);
  line-height: 1.6;
}
.welcome-cta-banner {
  background: linear-gradient(145deg, #005ac1 0%, #003e8a 100%);
  color: #fff;
  border-radius: 24px;
  padding: clamp(1.35rem, 3vw, 2rem);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.25rem;
  flex-wrap: wrap;
  box-shadow: var(--md-elev-2);
}
html[data-theme='dark'] .welcome-cta-banner {
  background: linear-gradient(145deg, #0b3c7d 0%, #062552 100%);
}

@media (max-width: 960px) {
  .welcome-hero-grid {
    grid-template-columns: 1fr;
  }
  .welcome-stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 560px) {
  .welcome-stats-grid {
    grid-template-columns: 1fr;
  }
}

/* ==========================================================================
   Enhanced M3 Centered Onboarding Wizard (3 Steps)
   ========================================================================== */
.ob-shell {
  max-width: 780px;
  width: 100%;
  min-height: calc(100vh - 110px);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}
.ob-card {
  margin-block: auto;
  background: var(--md-sys-color-surface-container-lowest);
  border: 1px solid rgba(196, 198, 208, 0.58);
  border-radius: 28px;
  padding: clamp(1.35rem, 3vw, 2.15rem);
  box-shadow: var(--md-elev-2);
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}
html[data-theme='dark'] .ob-card {
  background: var(--md-sys-color-surface-container-low);
  border-color: rgba(142, 144, 153, 0.22);
}
.ob-stepper {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.65rem;
  padding: 0.45rem;
  border-radius: 18px;
  background: var(--md-sys-color-surface-container-low);
}
html[data-theme='dark'] .ob-stepper {
  background: var(--md-sys-color-surface-container);
}
.ob-step {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  padding: 0.55rem 0.75rem;
  border-radius: 14px;
  color: var(--md-sys-color-on-surface-variant);
  font-size: 0.82rem;
  font-weight: 700;
  transition: background 0.18s var(--md-ease), color 0.18s var(--md-ease);
}
.ob-step.active {
  background: var(--md-sys-color-surface-container-lowest);
  color: var(--md-sys-color-primary);
  box-shadow: var(--md-elev-1);
}
html[data-theme='dark'] .ob-step.active {
  background: var(--md-sys-color-surface-container-high);
}
.ob-step.done {
  color: var(--success);
}
.ob-step-num {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--md-sys-color-surface-container-highest);
  display: grid;
  place-items: center;
  font-size: 0.78rem;
  font-weight: 800;
  flex-shrink: 0;
}
.ob-step.active .ob-step-num {
  background: var(--md-sys-color-primary);
  color: var(--md-sys-color-on-primary);
}
.ob-step.done .ob-step-num {
  background: var(--success-soft);
  color: var(--success);
}
.ob-heading h1 {
  margin: 0 0 0.35rem;
  font-size: clamp(1.35rem, 2.4vw, 1.65rem);
  font-weight: 800;
}
.ob-heading p {
  margin: 0 0 1.25rem;
  font-size: 0.9rem;
  color: var(--md-sys-color-on-surface-variant);
}
.ob-field-box {
  background: var(--md-sys-color-surface-container-low);
  border-radius: 18px;
  padding: 1rem 1.1rem;
}
html[data-theme='dark'] .ob-field-box {
  background: var(--md-sys-color-surface-container);
}
.ob-mini-icon {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.ob-choice-card {
  display: flex;
  align-items: flex-start;
  gap: 0.85rem;
  width: 100%;
  padding: 1rem 1.1rem;
  border-radius: 18px;
  border: 2px solid transparent;
  background: var(--md-sys-color-surface-container-low);
  color: var(--md-sys-color-on-surface);
  font: inherit;
  cursor: pointer;
  transition: border-color 0.18s var(--md-ease), background 0.18s var(--md-ease), box-shadow 0.18s var(--md-ease);
}
html[data-theme='dark'] .ob-choice-card {
  background: var(--md-sys-color-surface-container);
}
.ob-choice-card:hover {
  border-color: var(--md-sys-color-outline-variant);
}
.ob-choice-card.selected {
  border-color: var(--md-sys-color-primary);
  background: color-mix(in srgb, var(--md-sys-color-primary-container) 35%, var(--md-sys-color-surface-container-lowest));
  box-shadow: var(--md-elev-1);
}
.ob-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
  padding-top: 1rem;
  border-top: 1px solid rgba(196, 198, 208, 0.45);
}

@media (max-width: 640px) {
  .ob-stepper {
    grid-template-columns: 1fr;
  }
}
```

</details>
