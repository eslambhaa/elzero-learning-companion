import type { Page } from '@playwright/test';
import { statePath } from '../support/env';
import { expect, setPreferences, test } from '../support/test';
import { open, publicPages, signedInPages } from './pages';

// #40 40c: scripted checks for WCAG 2.2 criteria axe does not test.
// - 2.5.8 Target Size (Minimum): every pointer target is at least 24 x 24
//   CSS px, unless it is an inline link in a sentence or the 24 px spacing
//   exception applies; on phones (360 px) our own rule is stricter: buttons
//   are at least 44 x 44 and text fields at least 44 px tall. A target is
//   the element's box, grown by an absolutely positioned ::before/::after
//   hit area when it has one.
// - 2.4.11 Focus Not Obscured (Minimum): each keyboard focus stop is inside
//   the viewport and not entirely hidden under a sticky or fixed bar that
//   is painted over it.
// - Reduced motion: with the in-app choice (data-reduced-motion="true") or
//   the system setting, nothing keeps animating.
// Each test lists every problem it finds on the page, then fails once.

const viewports = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 360, height: 780 },
} as const;

type Box = { x: number; y: number; w: number; h: number };

async function targetSizeProblems(page: Page, phone: boolean) {
  return page.evaluate((phone) => {
    const selector = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'select',
      'textarea',
      'summary',
      '[role="button"]',
      '[role="link"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      '[role="tab"]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');
    const name = (el: Element) => {
      const text = (
        el.getAttribute('aria-label') ||
        el.textContent ||
        el.getAttribute('title') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40);
      const cls = el.getAttribute('class')?.split(/\s+/)[0];
      return `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}> "${text}"`;
    };
    const shown = (el: Element) => {
      if (el.closest('[inert],[aria-hidden="true"],[hidden]')) return false;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none')
        return false;
      if ((el as HTMLButtonElement).disabled) return false;
      const r = el.getBoundingClientRect();
      // 1 px boxes are the visually-hidden pattern (focusable text for
      // screen readers, a native radio under its styled label).
      return r.width > 1 && r.height > 1;
    };
    // A positioned element can take presses on an absolutely positioned
    // ::before or ::after that reaches past its own box (a larger hit area
    // with no change to how it looks): the target is the union of the two.
    const withHitArea = (el: Element, r: DOMRect) => {
      const own = getComputedStyle(el);
      if (own.position === 'static') return r;
      const pad = {
        left: r.left + parseFloat(own.borderLeftWidth),
        right: r.right - parseFloat(own.borderRightWidth),
        top: r.top + parseFloat(own.borderTopWidth),
        bottom: r.bottom - parseFloat(own.borderBottomWidth),
      };
      let { left, right, top, bottom } = r;
      for (const pseudo of ['::before', '::after']) {
        const p = getComputedStyle(el, pseudo);
        if (p.content === 'none' || p.content === 'normal') continue;
        if (p.display === 'none' || p.pointerEvents === 'none') continue;
        if (p.position !== 'absolute') continue;
        const inset = [p.left, p.right, p.top, p.bottom].map(parseFloat);
        if (inset.some((v) => Number.isNaN(v))) continue;
        const [l, rt, t, b] = inset as [number, number, number, number];
        left = Math.min(left, pad.left + l);
        right = Math.max(right, pad.right - rt);
        top = Math.min(top, pad.top + t);
        bottom = Math.max(bottom, pad.bottom - b);
      }
      return new DOMRect(left, top, right - left, bottom - top);
    };
    const boxOf = (el: Element) => {
      // A native checkbox or radio is operated through its label.
      if (
        el instanceof HTMLInputElement &&
        (el.type === 'checkbox' || el.type === 'radio')
      ) {
        const label =
          el.closest('label') ??
          (el.id
            ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
            : null);
        if (label) return label.getBoundingClientRect();
      }
      return withHitArea(el, el.getBoundingClientRect());
    };
    // Inline exception: a link inside a sentence, sized by the line.
    const inline = (el: Element) => {
      if (getComputedStyle(el).display !== 'inline') return false;
      const parent = el.parentElement;
      if (!parent) return false;
      const own = (el.textContent ?? '').trim().length;
      return (parent.textContent ?? '').trim().length > own + 2;
    };
    const all = [...document.querySelectorAll(selector)];
    const targets = all
      .filter(shown)
      // A target inside another target is part of it.
      .filter(
        (el) =>
          !all.some(
            (other) => other !== el && other.contains(el) && shown(other),
          ),
      )
      .map((el) => {
        const r = boxOf(el);
        return {
          el,
          box: { x: r.left, y: r.top, w: r.width, h: r.height } as Box,
        };
      });
    const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    const distanceToBox = (p: { x: number; y: number }, b: Box) => {
      const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.w));
      const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.h));
      return Math.hypot(dx, dy);
    };
    const small = targets.filter(
      ({ el, box }) => (box.w < 24 || box.h < 24) && !inline(el),
    );
    const problems: string[] = [];
    for (const t of small) {
      const c = center(t.box);
      // Spacing exception: a 24 px circle on the target touches no other
      // target, and no other undersized target's circle.
      const crowded = targets.some(
        (o) =>
          o !== t &&
          (distanceToBox(c, o.box) < 12 ||
            (small.includes(o) &&
              Math.hypot(c.x - center(o.box).x, c.y - center(o.box).y) < 24)),
      );
      if (crowded)
        problems.push(
          `2.5.8: ${name(t.el)} is ${Math.round(t.box.w)}x${Math.round(t.box.h)} px and crowded`,
        );
    }
    if (phone) {
      const field =
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]),select,textarea';
      for (const { el, box } of targets) {
        if (inline(el)) continue;
        const button =
          el.matches('button,[role="button"],a.button,a.ui-button') ||
          (el instanceof HTMLInputElement &&
            ['submit', 'button', 'reset'].includes(el.type));
        if (button && (box.w < 44 || box.h < 44))
          problems.push(
            `phone 44: ${name(el)} is ${Math.round(box.w)}x${Math.round(box.h)} px`,
          );
        else if (!button && el.matches(field) && box.h < 44)
          problems.push(
            `phone 44: ${name(el)} is ${Math.round(box.h)} px tall`,
          );
      }
    }
    return problems;
  }, phone);
}

// The focused element, and whether it is outside the viewport or entirely
// covered there (2.4.11). Run in the page; null when nothing is focused.
function focusStop() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const label = (
    el.getAttribute('aria-label') ||
    el.textContent ||
    el.getAttribute('href') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  const id = `<${el.tagName.toLowerCase()}> "${label}"`;
  let r = el.getBoundingClientRect();
  if (
    el instanceof HTMLInputElement &&
    (el.type === 'checkbox' || el.type === 'radio') &&
    el.closest('label')
  )
    r = el.closest('label')!.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x1 = Math.max(r.left, 0);
  const y1 = Math.max(r.top, 0);
  const x2 = Math.min(r.right, vw);
  const y2 = Math.min(r.bottom, vh);
  if (x2 <= x1 || y2 <= y1) return { id, problem: 'is outside the viewport' };
  // A sticky or fixed bar that is not the focused element's own
  // container, that covers all of its visible part, and that is painted
  // over it there (the topmost element at the middle of that part is the
  // bar's, not the focused element's: a bar painted under it hides
  // nothing).
  const top = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2);
  for (const bar of document.querySelectorAll('body *')) {
    const style = getComputedStyle(bar);
    if (style.position !== 'sticky' && style.position !== 'fixed') continue;
    if (bar.contains(el) || el.contains(bar)) continue;
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    const b = bar.getBoundingClientRect();
    if (b.width === 0 || b.height === 0) continue;
    if (top && el.contains(top)) continue;
    if (b.left <= x1 && b.top <= y1 && b.right >= x2 && b.bottom >= y2)
      return {
        id,
        problem: `is hidden under <${bar.tagName.toLowerCase()}.${bar.classList[0] ?? ''}>`,
      };
  }
  return { id, problem: null };
}

// Presses key (Tab or Shift+Tab) until focus comes back to the first stop,
// at most `most` stops, and checks each stop.
async function focusPass(page: Page, key: string, label: string, most: number) {
  const problems: string[] = [];
  let first: string | null = null;
  let stops = 0;
  for (let i = 0; i < most + 10 && stops < most; i += 1) {
    await page.keyboard.press(key);
    const stop = await page.evaluate(focusStop);
    if (!stop) continue;
    if (stop.id === first) break;
    first ??= stop.id;
    stops += 1;
    if (stop.problem)
      problems.push(`${label}: focus stop ${stops} ${stop.id} ${stop.problem}`);
  }
  return { stops, problems };
}

// Tabs forward from the top of the page (the first 60 stops), then back with
// Shift+Tab over as many stops. Forward, the browser scrolls a stop into view
// from the bottom edge; backward, from the top edge, where the sticky phone
// top bar can cover it.
async function focusProblems(page: Page) {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  const forward = await focusPass(page, 'Tab', '2.4.11', 60);
  const back = await focusPass(
    page,
    'Shift+Tab',
    '2.4.11 (back)',
    forward.stops,
  );
  return [...forward.problems, ...back.problems];
}

async function runningAnimations(page: Page) {
  await page.waitForTimeout(400);
  return page.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => {
        if (a.playState !== 'running') return false;
        const timing = a.effect?.getComputedTiming();
        if (!timing) return false;
        return (
          timing.iterations === Infinity ||
          Number(timing.duration ?? 0) > 1 ||
          timing.duration === Infinity
        );
      })
      .map((a) => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        const name =
          (a as CSSAnimation).animationName ??
          (a as CSSTransition).transitionProperty ??
          a.id;
        return `${name} on <${target?.tagName.toLowerCase()}.${target?.classList[0] ?? ''}>`;
      }),
  );
}

for (const [group, pages, state] of [
  ['signed in', signedInPages, statePath('LEARNER_A')],
  ['signed out', publicPages, undefined],
] as const)
  test.describe(`WCAG 2.2 scripted, ${group}`, () => {
    test.use({ storageState: state ?? { cookies: [], origins: [] } });
    for (const path of pages) {
      for (const [device, viewport] of Object.entries(viewports)) {
        test(`2.5.8 target size ${path} ${device}`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await open(page, path);
          expect(await targetSizeProblems(page, device === 'phone')).toEqual(
            [],
          );
        });
        test(`2.4.11 focus not obscured ${path} ${device}`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          await open(page, path);
          expect(await focusProblems(page)).toEqual([]);
        });
      }
      test(`reduced motion ${path}`, async ({ page, context, baseURL }) => {
        // The in-app choice, with the system setting left as is.
        await setPreferences(context, baseURL!, { motion: 'reduce' });
        await open(page, path);
        await expect(page.locator('html')).toHaveAttribute(
          'data-reduced-motion',
          'true',
        );
        expect(await runningAnimations(page)).toEqual([]);
        // The system setting alone.
        await context.clearCookies({ name: 'elzero-motion' });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page, path);
        expect(await runningAnimations(page)).toEqual([]);
      });
    }
  });
