import type { ProjectFile } from './project-files';
import {
  reactScripts,
  type ReactBuild,
  type ReactServer,
} from './project-react';

// The closed frame of a placement project (#41): one page of the learner's
// site with its style.css and script.js put in place, for the preview and for
// the checks that need a browser's layout. The page runs in a sandboxed
// srcdoc frame with an opaque origin and a CSP without any network, held by a
// second frame whose CSP lets the page go nowhere else. Scripts run only in a
// project that has a script.js or a .jsx file, and there only once somebody asks.

/**
 * What the frames of `projectDocument` may do. Without allow-forms a browser
 * fires no submit event, which a project with a script listens to; the page's
 * CSP (form-action 'none') still sends no form anywhere.
 */
export const projectSandbox = (files: readonly ProjectFile[]) =>
  runsScript(files) ? 'allow-scripts allow-forms' : 'allow-scripts';

export type FrameTask =
  | { do: 'preview' }
  // The checks of one page at one width, or one play, as data.
  | { do: 'check'; checks: readonly unknown[] };

// Runs first in the page. In a preview it only reports a press on a link; in
// a check it waits for the task, runs it once the page has loaded and posts
// the results. `task` comes by message, not in the markup, and before the
// learner's own listeners, so a learner's script does not get to read it.
const frameScript = String.raw`(function () {
  'use strict';
  var d = document, home = parent.parent, task = null, loaded = false, done = false, left = false;
  var react = null;
  // Where the focus was asked to go last. A browser may keep it out of a frame
  // that nobody has pressed in, so activeElement alone does not tell.
  var focus = null, moveFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (options) { focus = this; return moveFocus.call(this, options); };
  addEventListener('focusin', function (event) { focus = event.target; });
  var css = function (e) { return getComputedStyle(e); };
  var later = window.setTimeout.bind(window);
  function send(message) { home.postMessage(message, '*'); }
  function all(at) { return Array.prototype.slice.call(d.querySelectorAll(at)); }
  // The page as it is now, without the code that made it.
  function markup() {
    var copy = d.documentElement.cloneNode(true);
    Array.prototype.forEach.call(copy.querySelectorAll('script, style, link'), function (e) { e.remove(); });
    return copy.outerHTML.slice(0, 400000);
  }
  // As a visitor's typing does it: React follows its own "value" on a field.
  function type(e, v) {
    var own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value');
    if (own && own.set) own.set.call(e, v); else e.value = v;
  }
  function norm(v) {
    return String(v == null ? '' : v)
      .replace(/[\u0660-\u0669]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48); })
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function px(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }

  // Every style rule that applies at this width, nested ones included.
  function rules() {
    var out = [];
    function walk(list, up) {
      Array.prototype.forEach.call(list, function (r) {
        if (r.media && !matchMedia(r.media.mediaText).matches) return;
        if (window.CSSSupportsRule && r instanceof CSSSupportsRule && !CSS.supports(r.conditionText)) return;
        var here = up;
        if (r.selectorText !== undefined) {
          here = r.selectorText;
          if (up) here = here.indexOf('&') >= 0 ? here.replace(/&/g, ':is(' + up + ')') : ':is(' + up + ') ' + here;
          out.push({ selector: here, style: r.style });
        } else if (r.style && up && !(r.type === 5)) out.push({ selector: up, style: r.style });
        if (r.cssRules) walk(r.cssRules, here);
      });
    }
    Array.prototype.forEach.call(d.styleSheets, function (s) {
      if (s.media && s.media.mediaText && !matchMedia(s.media.mediaText).matches) return;
      try { walk(s.cssRules, ''); } catch (e) {}
    });
    return out;
  }
  // "a, b:is(c, d)" at its own commas only.
  function parts(selector) {
    var out = [], depth = 0, from = 0;
    for (var i = 0; i < selector.length; i++) {
      var c = selector[i];
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      else if (c === ',' && depth === 0) { out.push(selector.slice(from, i)); from = i + 1; }
    }
    out.push(selector.slice(from));
    return out;
  }
  // The styles that rules with this state (":hover") give the element.
  function inState(e, state) {
    var pseudo = new RegExp(':' + state + '(-visible|-within)?(?![\\w-])', 'g');
    var alone = new RegExp('(^|[\\s>+~,(]):' + state + '(-visible|-within)?(?![\\w-])', 'g');
    var out = [];
    rules().forEach(function (r) {
      parts(r.selector).forEach(function (one) {
        pseudo.lastIndex = 0;
        if (one.indexOf('::') >= 0 || !pseudo.test(one)) return;
        try { if (e.matches(one.trim().replace(alone, '$1*').replace(pseudo, ''))) out.push(r.style); } catch (x) {}
      });
    });
    return out;
  }
  function rect(e) { return e.getBoundingClientRect(); }
  function owner(e, box) { return e.closest(box); }
  // Where the element's words are, whatever box holds them.
  function words(e) {
    var range = d.createRange(), left = Infinity, right = -Infinity;
    range.selectNodeContents(e);
    Array.prototype.forEach.call(range.getClientRects(), function (r) {
      if (r.width > 0) { left = Math.min(left, r.left); right = Math.max(right, r.right); }
    });
    return (left + right) / 2;
  }
  function shown(e) {
    if (e.checkVisibility && !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    var r = rect(e), s = css(e);
    return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0;
  }
  // The elements of the first line, and whether an element starts a new one.
  function firstLine(r) {
    var top = Math.min.apply(null, r.map(function (x) { return x.top; }));
    return r.filter(function (x) { return Math.abs(x.top - top) <= 2; })
      .sort(function (a, b) { return a.left - b.left; });
  }
  function value(e, property) { return css(e).getPropertyValue(property).trim(); }
  function finish() {
    try { d.getAnimations().forEach(function (a) { try { a.finish(); } catch (e) {} }); } catch (e) {}
  }
  // What a visitor can press: a radio or a checkbox may be drawn by its label.
  function reached(e) {
    return shown(e) || (/^(radio|checkbox)$/.test(e.type) && Array.prototype.some.call(e.labels || [], shown));
  }

  var before = new Map();
  function look(c) {
    var e = all(c.at)[0];
    return e ? c.properties.map(function (p) { return value(e, p); }) : null;
  }
  var kinds = {
    any: function (c) { return c.of.some(one); },
    count: function (c) { var n = all(c.at).length; return n >= (c.min || 0) && n <= (c.max === undefined ? 1e9 : c.max); },
    text: function (c) {
      var els = all(c.at);
      return els.length > 0 && els.every(function (e) {
        var t = norm(e.textContent);
        return (c.is !== undefined ? t === norm(c.is) : t !== '') &&
          (c.contains === undefined || t.indexOf(norm(c.contains)) >= 0) &&
          (c.not === undefined || t.indexOf(norm(c.not)) < 0);
      });
    },
    attr: function (c) {
      var els = all(c.at);
      return els.length > 0 && els.every(function (e) {
        var v = norm(e.getAttribute(c.name));
        return c.is === undefined ? v !== '' : v === norm(c.is);
      });
    },
    value: function (c) { var e = all(c.at)[0]; return !!e && norm(e.value) === norm(c.is); },
    visible: function (c) {
      var els = all(c.at);
      return c.is === false ? !els.some(shown) : els.length > 0 && els.every(shown);
    },
    // The visible matches, in page order: as many as the texts, one text each.
    list: function (c) {
      var els = all(c.at).filter(shown);
      return els.length === c.contains.length && els.every(function (e, i) {
        return norm(e.textContent).indexOf(norm(c.contains[i])) >= 0;
      });
    },
    // Each of these styles is another one than before the actions of "after".
    restyled: function (c) {
      var was = before.get(c), now = look(c);
      return !!was && !!now && now.every(function (v, i) { return v !== was[i]; });
    },
    changed: function (c) { return norm(all(c.at).map(function (e) { return e.textContent; }).join('|')) !== before.get(c.at); },
    style: function (c) {
      var els = all(c.at);
      return els.length > 0 && els.every(function (e) {
        var v = value(e, c.property);
        if (c.property === 'transition-duration') v = Math.max.apply(null, v.split(',').map(px)) + 's';
        return (!c.is || c.is.indexOf(v) >= 0) && (!c.not || c.not.indexOf(v) < 0) &&
          (c.min === undefined || px(v) >= c.min);
      });
    },
    variable: function (c) {
      var names = {}, css = rules().map(function (r) { return r.style.cssText; }).join(';');
      rules().forEach(function (r) {
        if (!parts(r.selector).some(function (s) { return /^(:root|html)$/.test(s.trim()); })) return;
        Array.prototype.forEach.call(r.style, function (p) {
          if (p.slice(0, 2) === '--' && CSS.supports('color', value(d.documentElement, p))) names[p] = true;
        });
      });
      return Object.keys(names).some(function (n) {
        return css.split(new RegExp('var\\(\\s*' + n.replace(/[^\w-]/g, '\\$&') + '(?![\\w-])')).length - 1 >= c.uses;
      });
    },
    reading: function (c) {
      var e = all(c.at)[0];
      if (!e) return false;
      var font = e.style.fontFamily || rules().some(function (r) {
        try { return r.style.getPropertyValue('font-family') !== '' && e.matches(r.selector); } catch (x) { return false; }
      });
      return !!font && px(value(e, 'line-height')) >= c.min * px(value(e, 'font-size')) - 0.1;
    },
    nodots: function (c) {
      var els = all(c.at);
      return els.length > 0 && els.every(function (e) {
        return value(e, 'display').indexOf('list-item') < 0 || value(e, 'list-style-type') === 'none';
      });
    },
    hover: function (c) {
      var els = all(c.at), up = /^-[\d.]*[1-9]/, some = /^[\d.]*[1-9]/;
      return els.length > 0 && els.every(function (e) {
        return inState(e, 'hover').some(function (s) {
          var g = function (p) { return s.getPropertyValue(p).trim(); };
          var t = /translate(?:Y\(|3d\([^,]*,|\([^,]*,)\s*([^,)]+)/i.exec(g('transform'));
          return (!!t && up.test(t[1])) || up.test(g('translate').split(/\s+/)[1] || '') ||
            up.test(g('top')) || up.test(g('margin-top')) || some.test(g('bottom'));
        });
      });
    },
    state: function (c) {
      var els = all(c.at);
      return els.length > 0 && els.every(function (e) {
        return inState(e, c.state).some(function (s) {
          return c.properties.some(function (p) {
            return s.getPropertyValue(p) !== '' || Array.prototype.some.call(s, function (x) { return x.indexOf(p + '-') === 0; });
          });
        });
      });
    },
    differs: function (c) {
      var els = all(c.at), others = all(c.from);
      return els.length > 0 && els.every(function (a) {
        return others.every(function (b) {
          return c.properties.some(function (p) { return value(a, p) !== value(b, p); });
        });
      });
    },
    row: function (c) {
      var els = all(c.at).map(rect), r = els.length ? firstLine(els) : [];
      return els.length >= c.count && r.length === c.count && r.every(function (x, i) {
        return Math.abs(x.width - r[0].width) <= 2 &&
          (i === 0 || c.gap === undefined || Math.abs(x.left - r[i - 1].right - c.gap) <= 1);
      });
    },
    columns: function (c) {
      var r = all(c.at).map(rect);
      return r.length > 0 && firstLine(r).length === c.count;
    },
    column: function (c) {
      var r = all(c.at).map(rect);
      return r.length > 1 && r.every(function (x, i) { return i === 0 || x.top >= r[i - 1].bottom - 1; });
    },
    ends: function (c) {
      var box = all(c.box)[0], first = all(c.first)[0], rest = all(c.rest).map(rect);
      if (!box || !first || !rest.length) return false;
      var b = rect(box), f = rect(first), s = {
        left: Math.min.apply(null, rest.map(function (x) { return x.left; })),
        right: Math.max.apply(null, rest.map(function (x) { return x.right; })),
        top: Math.min.apply(null, rest.map(function (x) { return x.top; })),
        bottom: Math.max.apply(null, rest.map(function (x) { return x.bottom; }))
      };
      var one = f.left <= s.left ? f : s, two = one === f ? s : f, edge = 0.12 * innerWidth;
      return one.left - b.left <= edge && b.right - two.right <= edge && two.left - one.right > 100 &&
        Math.abs((one.top + one.bottom) / 2 - (two.top + two.bottom) / 2) <= 4 &&
        rest.every(function (x) { return Math.abs((x.top + x.bottom) - (rest[0].top + rest[0].bottom)) <= 8; });
    },
    beside: function (c) {
      var a = all(c.first)[0], b = all(c.second)[0];
      if (!a || !b) return false;
      a = rect(a); b = rect(b);
      return a.width > 0 && b.width > 0 && (a.right <= b.left + 1 || b.right <= a.left + 1) &&
        a.top < b.bottom - 1 && b.top < a.bottom - 1;
    },
    below: function (c) {
      var a = all(c.first)[0], b = all(c.second)[0];
      return !!a && !!b && rect(b).top >= rect(a).bottom - 1;
    },
    centered: function (c) {
      var box = all(c.in)[0], els = all(c.at);
      if (!box || !els.length) return false;
      var b = rect(box);
      return els.every(function (e) { return Math.abs(words(e) - (b.left + b.right) / 2) <= 6; });
    },
    corner: function (c) {
      var els = all(c.at);
      return els.length > 0 && els.every(function (e) {
        var box = owner(e, c.in);
        if (!box) return false;
        var a = rect(e), b = rect(box);
        return Math.abs(a.top - b.top) <= 40 && Math.min(Math.abs(a.left - b.left), Math.abs(b.right - a.right)) <= 40 &&
          a.width < 0.7 * b.width;
      });
    },
    size: function (c) {
      var els = all(c.at).map(rect);
      return els.length > 0 && els.every(function (r) {
        return (c.minHeight === undefined || r.height >= c.minHeight - 1) &&
          (c.maxWidth === undefined || r.width <= c.maxWidth + 1);
      });
    },
    fills: function (c) {
      var els = all(c.at).filter(function (e) {
        return !/^(submit|button|reset|hidden|checkbox|radio)$/.test(e.getAttribute('type') || '');
      });
      return els.length > 0 && els.every(function (e) {
        var box = owner(e, c.in);
        if (!box) return false;
        var s = css(box), inside = box.clientWidth - px(s.paddingLeft) - px(s.paddingRight);
        return Math.abs(rect(e).width - inside) <= 0.06 * inside;
      });
    },
    focused: function (c) { return !!focus && focus.isConnected && focus.matches(c.at); },
    // What a React project sent to its server: the last request that fits.
    sent: function (c) {
      return (react ? react.sent : []).some(function (r) {
        return (c.method === undefined || r.method === c.method) && (c.to === undefined || r.url.indexOf(c.to) >= 0) &&
          Object.keys(c.has || {}).every(function (k) { return !!r.body && norm(r.body[k]) === norm(c.has[k]); });
      });
    },
    fits: function () {
      var root = d.scrollingElement || d.documentElement;
      // A page that hides its overflow still has it.
      return root.scrollWidth <= innerWidth + 1 && d.body.scrollWidth <= innerWidth + 1;
    }
  };
  function one(c) {
    var kind = Object.prototype.hasOwnProperty.call(kinds, c.kind) ? kinds[c.kind] : null;
    if (!kind) return false;
    try { return kind(c) === true; } catch (e) { return false; }
  }
  // The markup goes back as text, for the checks that read a page's code.
  function result(c) { return c.kind === 'html' ? markup() : one(c); }

  // What a visitor does. An action without an element to see fails the play; a
  // press on a disabled button does nothing.
  function act(a) {
    var at = a.click || a.in || a.submit;
    // A refresh, or another address typed in the browser (a React project).
    if (a.reload || a.open) {
      if (!react) return false;
      if (a.open) react.visit(a.open);
      react.reload();
      return true;
    }
    if (!at) return a.wait !== undefined;
    var e = all(at).filter(function (x) {
      return (x === d.body || reached(x)) && (a.has === undefined || norm(x.textContent).indexOf(norm(a.has)) >= 0);
    })[(a.nth || 1) - 1];
    if (!e) return false;
    if (a.click) { if (e.focus) e.focus(); e.click(); }
    else if (a.submit) {
      var form = e.matches('form') ? e : e.form || e.closest('form');
      if (!form) return false;
      var button = Array.prototype.filter.call(form.elements, function (x) { return x.type === 'submit'; })[0];
      if (button) button.click(); else form.requestSubmit();
    } else if (a.key) {
      e.focus();
      ['keydown', 'keyup'].forEach(function (type) {
        e.dispatchEvent(new KeyboardEvent(type, { key: a.key, code: a.key, bubbles: true, cancelable: true }));
      });
    } else {
      if (e.type === 'checkbox' || e.type === 'radio' || e.disabled || e.readOnly) return false;
      e.focus();
      type(e, String(a.type));
      if (e.localName === 'select' && e.value !== String(a.type)) return false;
      e.dispatchEvent(new InputEvent('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }
  // Goes on once the page is still: a React project may ask for its data
  // again after a press, so the requests on their way are waited for, and on
  // a slow device React draws late, so the page has to look the same three
  // times in a row. A page that never rests (a clock) is let go in the end.
  function idle(next, tries, seen, same) {
    if (!react) return later(function () { later(next, 0); }, 60);
    later(function () {
      var busy = react.pending() > 0, now = busy ? '' : d.documentElement.outerHTML;
      same = !busy && now === seen ? (same || 0) + 1 : 0;
      if (same < 2 && (tries || 0) < 30) idle(next, (tries || 0) + 1, now, same);
      else later(next, 0);
    }, 40);
  }
  // Does the actions one after the other, then says whether all could be done.
  function perform(steps, end) {
    var i = 0;
    (function next() {
      if (left) return end(false);
      if (i === steps.length) { finish(); return later(function () { end(!left); }, 30); }
      var a = steps[i++], ok = false;
      try { ok = act(a); } catch (e) {}
      if (!ok) return end(false);
      if (a.wait) later(next, Math.min(a.wait, 2000));
      else idle(next);
    })();
  }
  function play(c, end) {
    c.then.forEach(function (t) {
      if (t.kind === 'changed') before.set(t.at, norm(all(t.at).map(function (e) { return e.textContent; }).join('|')));
    });
    perform(c.do || [], function (ok) { end(ok && c.then.every(one)); });
  }
  // A play has a frame of its own; the other checks of a frame share "after".
  function run() {
    if (!task || !loaded || done) return;
    done = true;
    finish();
    var checks = task.checks, first = checks[0] || {};
    function answer(results) { send({ type: 'elzero-project', run: task.run, results: results }); }
    if (first.kind === 'play' || first.kind === 'load')
      return play(first, function (ok) { answer([ok === true]); });
    if (!first.after) return answer(checks.map(result));
    checks.forEach(function (c) { if (c.kind === 'restyled') before.set(c, look(c)); });
    perform(first.after, function (ok) {
      answer(checks.map(function (c) { return c.kind === 'html' ? (ok ? markup() : '') : ok && one(c); }));
    });
  }
  addEventListener('message', function (event) {
    if (event.source !== home || !event.data || event.data.type !== 'elzero-project-task') return;
    event.stopImmediatePropagation();
    if (task) return;
    task = event.data;
    if (task.do === 'check') run();
    else if (task.scroll) scrollTo(0, task.scroll);
  });
  addEventListener('load', function () { react = window.__elzeroReact || null;
    // React draws, asks for its data and draws again before a check looks.
    function begin() { loaded = true; run(); }
    later(react ? function () { idle(begin); } : begin, react ? 200 : 50); });

  // A form that nobody stops would load the page again and lose what the
  // script did, so the play that sent it does not count.
  addEventListener('submit', function (event) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    left = true;
  });
  // A link opens the project's file of that name in the preview.
  addEventListener('click', function (event) {
    var link = event.target && event.target.closest && event.target.closest('a[href], area[href]');
    if (!link) return;
    var href = link.getAttribute('href').trim(), own = event.defaultPrevented;
    event.preventDefault();
    if (own || task && task.do === 'check') return;
    if (href.charAt(0) === '#') {
      var to = href.length > 1 ? d.getElementById(decodeURIComponent(href.slice(1))) : d.documentElement;
      if (to) to.scrollIntoView();
      return;
    }
    send({ type: 'elzero-project-open', href: href.slice(0, 200) });
  });
  send({ type: 'elzero-project-ready' });
})();`;

const policy = (scripts: string) =>
  [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src ${scripts}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
const closed = (text: string, tag: 'style' | 'script') =>
  text.replace(new RegExp(`</(?=${tag})`, 'gi'), '<\\/');
const attribute = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

const tagPattern = (name: string) =>
  new RegExp(`<${name}(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>`, 'gi');
const attributeValue = (tag: string, name: string) => {
  const found = new RegExp(
    `[\\s"'/]${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    'i',
  ).exec(tag);
  return (found?.[1] ?? found?.[2] ?? found?.[3] ?? '').trim();
};
const sameFile = (address: string, name: string) =>
  address.replace(/^\.\//, '') === name;

/** The page of a project a link leads to, if it is one of its own. */
export const linkedPage = (href: string, names: readonly string[]) =>
  names.find((name) => sameFile(href.replace(/[?#].*$/, ''), name)) ?? null;

/** Whether this project runs the learner's script (script.js, or JSX). */
export const runsScript = (files: readonly ProjectFile[]) =>
  files.some(({ name }) => /\.jsx?$/.test(name));

// The page as the browser would load it from a folder. The style and the
// script are put in only where the page asks for them, so a page without its
// link stays bare. A meta element could send the frame elsewhere, so each one
// becomes a link that does nothing; frames and plugins become text.
function pageOf(
  files: readonly ProjectFile[],
  name: string,
  react?: ReactBuild,
  server?: ReactServer,
) {
  let started = false;
  const html = files.find((file) => file.name === name)?.text ?? '';
  return html
    .replace(/<meta(?=[\s/>])/gi, '<link data-was="meta"')
    .replace(
      /<(\/?)(iframe|frame|frameset|object|embed)(?=[\s/>])/gi,
      '&lt;$1$2',
    )
    .replace(tagPattern('link'), (tag) => {
      const file = files.find(
        ({ name: css }) =>
          css.endsWith('.css') && sameFile(attributeValue(tag, 'href'), css),
      );
      const rel = attributeValue(tag, 'rel').toLowerCase().split(/\s+/);
      if (!file || !rel.includes('stylesheet') || /data-was=/.test(tag))
        return tag;
      const media = attributeValue(tag, 'media');
      return `<style${media ? ` media="${attribute(media)}"` : ''}>${closed(file.text, 'style')}</style>`;
    })
    .replace(tagPattern('script'), (tag) => {
      const src = attributeValue(tag, 'src');
      if (react) {
        // As in a Vite project, where the page asks for /src/main.jsx.
        const entry = files.find(
          ({ name: js }) =>
            /\.jsx?$/.test(js) && src.replace(/^(\.?\/)?(src\/)?/, '') === js,
        );
        if (!entry || started) return tag;
        started = true;
        return reactScripts(react, entry.name, server);
      }
      const file = files.find(
        ({ name: js }) => js.endsWith('.js') && sameFile(src, js),
      );
      if (!file) return tag;
      return tag.replace(
        /([\s"'/])src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+)/i,
        (_, space: string) =>
          `${space}src="data:text/javascript;charset=utf-8,${encodeURIComponent(file.text).replace(/'/g, '%27')}"`,
      );
    });
}

/** The srcdoc for one page of the project. */
export function projectDocument(
  files: readonly ProjectFile[],
  name: string,
  nonce: string,
  // What a React project needs: its files, read by buildReact, and how its
  // server answers.
  react?: ReactBuild,
  server?: ReactServer,
): string {
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new Error('Invalid nonce.');
  const scripts = runsScript(files);
  const html = pageOf(files, name, react, server);
  const doctype = /^\s*(?:<!--(?:(?!-->)[^])*-->\s*)*<!doctype[^>]*>/i.exec(
    html,
  );
  const page = [
    // Kept first, since it decides how the browser lays the page out.
    doctype?.[0] ?? '',
    `<meta http-equiv="Content-Security-Policy" content="${policy(
      scripts ? "'unsafe-inline' data:" : `'nonce-${nonce}'`,
    )}">`,
    '<style>html{scrollbar-width:none}</style>',
    `<script nonce="${nonce}">${frameScript}</script>`,
    html.slice(doctype?.[0].length ?? 0),
  ].join('');
  return [
    '<!doctype html>',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline' data:; frame-src 'none'">`,
    '<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0}body{overflow:hidden}</style>',
    // The page inherits this policy on top of its own, stricter one.
    `<iframe sandbox="${projectSandbox(files)}" srcdoc="${attribute(page)}"></iframe>`,
  ].join('');
}
