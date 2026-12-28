import {
  genericCheckCriteria,
  gradingLimits,
  type CheckCriterion,
  type CheckJobStatus,
} from '@elzero/shared';

// Browser HTML/CSS checks (ADR-T03). The learner's code runs only in a
// sandboxed iframe in their own browser: scripts allowed for the checker,
// no allow-same-origin (opaque origin, no access to this page or its
// cookies) and a CSP with no network. The result is unverified feedback and
// never a pass.
export const checkSandbox = 'allow-scripts';

// The generic set; an assignment with its own definition replaces it
// (checksFor in @elzero/shared, #109).
export const checkCriteria = genericCheckCriteria;
export type CheckResult = { id: string; passed: boolean };

// A local run gives up well before the server's wall limit, so the job is
// reported as an error (pending, retryable) and never as failed.
export const checkTimeoutMs = Math.min(
  10_000,
  gradingLimits.job.wallSeconds * 1000,
);

// The size a check counts: HTML, CSS and the script of a JS exercise (#125),
// in UTF-8 bytes.
export const contentBytes = (html: string, css: string, script = '') =>
  new TextEncoder().encode(html).length +
  new TextEncoder().encode(css).length +
  new TextEncoder().encode(script).length;

// Runs inside the iframe after the learner's markup is parsed. One fixed
// interpreter for the closed set of check kinds (#109): the criteria are
// data, read from the JSON literal at the end, never code. It reads the DOM
// through getElementsByTagName, attributes, textContent, childNodes (to count
// comments) and the CSSOM only,
// builds no selector and writes no markup, and posts { id, passed } per
// criterion, in criteria order, to the parent.
const interpreterScript = `(function (criteria) {
  var d = document;
  function tags(root, tag) { return root.getElementsByTagName(tag); }
  function inRange(n, c) {
    if (typeof c.min === 'number' && n < c.min) return false;
    if (typeof c.max === 'number' && n > c.max) return false;
    return true;
  }
  function trimmed(v) { return String(v == null ? '' : v).trim(); }
  function norm(v) { return trimmed(v).toLowerCase().replace(/\\s+/g, ' '); }
  function elementCount(c) {
    if (typeof c.within !== 'string') return inRange(tags(d, c.tag).length, c);
    var boxes = tags(d, c.within);
    for (var i = 0; i < boxes.length; i++)
      if (inRange(tags(boxes[i], c.tag).length, c)) return true;
    return false;
  }
  function elementText(c) {
    var els = tags(d, c.tag);
    var n = c.match === 'first' ? Math.min(els.length, 1) : els.length;
    for (var i = 0; i < n; i++)
      if (trimmed(els[i].textContent)) return true;
    return false;
  }
  function attribute(c) {
    var els = tags(d, c.tag);
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var has = el.hasAttribute(c.attribute) &&
        (!c.nonEmpty || trimmed(el.getAttribute(c.attribute)) !== '');
      if (c.every && !has) return false;
      if (!c.every && has) return true;
    }
    return !!c.every;
  }
  function sameValue(c, v) {
    if (c.attribute !== 'class') return norm(v) === norm(c.value);
    var have = norm(v).split(' ');
    return norm(c.value).split(' ').every(function (name) {
      return have.indexOf(name) >= 0;
    });
  }
  function attributeValue(c) {
    var els = tags(d, c.tag);
    var need = typeof c.min === 'number' ? c.min : 1;
    var n = 0;
    for (var i = 0; i < els.length; i++)
      if (els[i].hasAttribute(c.attribute) &&
        sameValue(c, els[i].getAttribute(c.attribute))) n++;
    return n >= need;
  }
  function namedFields(c) {
    var forms = tags(d, 'form');
    var buttons = ['submit', 'button', 'reset', 'image'];
    for (var f = 0; f < forms.length; f++) {
      var named = 0;
      var unnamed = 0;
      ['input', 'select', 'textarea'].forEach(function (tag) {
        var els = tags(forms[f], tag);
        for (var i = 0; i < els.length; i++) {
          if (tag === 'input' &&
            buttons.indexOf(norm(els[i].getAttribute('type'))) >= 0) continue;
          if (trimmed(els[i].getAttribute('name'))) named++;
          else unnamed++;
        }
      });
      if (unnamed === 0 && named >= c.min) return true;
    }
    return false;
  }
  function comments(node, depth) {
    var n = 0;
    var kids = node.childNodes || [];
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k && k.nodeType === 8) n++;
      else if (k && k.nodeType === 1 && depth < 200) n += comments(k, depth + 1);
    }
    return n;
  }
  function commentCount(c) { return inRange(comments(d, 0), c); }
  function anyElement(c) {
    for (var i = 0; i < c.tags.length; i++)
      if (tags(d, c.tags[i]).length > 0) return true;
    return false;
  }
  function sheetRules(each) {
    for (var s = 0; s < d.styleSheets.length; s++) {
      var rules = null;
      try { rules = d.styleSheets[s].cssRules; } catch (e) {}
      if (rules) each(rules);
    }
  }
  function cssRuleCount(c) {
    var n = 0;
    sheetRules(function (rules) { n += rules.length; });
    return n >= c.min;
  }
  function cssProperty(c) {
    var found = false;
    function walk(rules, depth) {
      for (var i = 0; i < rules.length && !found; i++) {
        var rule = rules[i];
        if (rule.type === 1 && rule.style) {
          var v = norm(rule.style.getPropertyValue(c.property));
          if (v && (typeof c.value !== 'string' || v === norm(c.value)))
            found = true;
        } else if ((rule.type === 4 || rule.type === 12) && rule.cssRules &&
          depth < 3) {
          walk(rule.cssRules, depth + 1);
        }
      }
    }
    sheetRules(function (rules) { walk(rules, 0); });
    return found;
  }
  function clean(v) { return norm(v).replace(/["']/g, ''); }
  function targets(c) {
    var els = tags(d, typeof c.tag === 'string' ? c.tag : '*');
    var found = [];
    for (var i = 0; i < els.length; i++) {
      var names = trimmed(els[i].getAttribute('class')).split(/\\s+/);
      if (typeof c['class'] === 'string' && names.indexOf(c['class']) < 0) continue;
      if (typeof c.id === 'string' && els[i].getAttribute('id') !== c.id) continue;
      found.push(els[i]);
    }
    if (typeof c.nth !== 'number') return found;
    return found[c.nth - 1] ? [found[c.nth - 1]] : [];
  }
  function trackCount(v) {
    if (!v || v === 'none') return 0;
    return v.replace(/\\[[^\\]]*\\]/g, ' ').replace(/\\([^()]*\\)/g, '')
      .trim().split(/\\s+/).length;
  }
  function has(list, v) {
    return list.some(function (one) { return clean(one) === v; });
  }
  function cssComputed(c) {
    var els = targets(c);
    if (!els.length) return false;
    return els.every(function (el) {
      var style = getComputedStyle(el, c.pseudo ? '::' + c.pseudo : null);
      var v = clean(style.getPropertyValue(c.property));
      var n = parseFloat(v);
      if (c.values && !has(c.values, v)) return false;
      if (c.not && has(c.not, v)) return false;
      if (typeof c.contains === 'string' && v.indexOf(clean(c.contains)) < 0) return false;
      if (typeof c.min === 'number' && !(n >= c.min)) return false;
      if (typeof c.max === 'number' && !(n <= c.max)) return false;
      if (typeof c.tracks === 'number' && trackCount(v) !== c.tracks) return false;
      return true;
    });
  }
  function styleRules() {
    var found = [];
    function walk(rules, depth, media) {
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        if (rule.type === 1 && rule.style)
          found.push({ selector: String(rule.selectorText), style: rule.style, media: media });
        if (rule.type !== 7 && rule.cssRules && depth < 6)
          walk(rule.cssRules, depth + 1,
            rule.type === 4 ? media + ' ' + norm(rule.media && rule.media.mediaText) : media);
      }
    }
    sheetRules(function (rules) { walk(rules, 0, ''); });
    return found;
  }
  function selectorUses(selector, use) {
    var bare = selector.replace(/"[^"]*"|'[^']*'/g, '');
    if (use === 'attribute') return bare.indexOf('[') >= 0;
    bare = bare.replace(/\\[[^\\]]*\\]/g, '[]').replace(/\\([^()]*\\)/g, '');
    if (use === 'group') return bare.indexOf(',') >= 0;
    if (use === 'child') return bare.indexOf('>') >= 0;
    if (use === 'adjacent') return bare.indexOf('+') >= 0;
    if (use === 'sibling') return bare.indexOf('~') >= 0;
    if (use === 'universal') return bare.indexOf('*') >= 0;
    if (use === 'descendant')
      return bare.split(',').some(function (one) {
        return /[^\\s>+~]\\s+[^\\s>+~]/.test(one.trim());
      });
    return false;
  }
  function selectorState(selector, state) {
    var at = selector.indexOf(':' + state);
    while (at >= 0) {
      if (!/[\\w-]/.test(selector.charAt(at + state.length + 1))) return true;
      at = selector.indexOf(':' + state, at + 1);
    }
    return false;
  }
  function cssRule(c) {
    return styleRules().some(function (rule) {
      if (c.state && !selectorState(rule.selector.toLowerCase(), c.state)) return false;
      if (c.uses && !selectorUses(rule.selector, c.uses)) return false;
      if (!c.property) return true;
      var v = clean(rule.style.getPropertyValue(c.property));
      if (!v) return false;
      if (c.contains && v.indexOf(clean(c.contains)) < 0) return false;
      return !c.important || rule.style.getPropertyPriority(c.property) === 'important';
    });
  }
  function cssMedia(c) {
    // The range form, (width <= 600px) or (600px >= width), counts too.
    var range = {
      'max-width': /width *<|>=? *width/,
      'min-width': /width *>|<=? *width/
    }[c.feature];
    return styleRules().some(function (rule) {
      if (!rule.media) return false;
      if (rule.media.indexOf(c.feature) < 0 && !(range && range.test(rule.media))) return false;
      return !c.property || clean(rule.style.getPropertyValue(c.property)) !== '';
    });
  }
  function keyframes() {
    var found = [];
    function walk(rules, depth) {
      for (var i = 0; i < rules.length; i++) {
        if (rules[i].type === 7) found.push(rules[i]);
        else if (rules[i].cssRules && depth < 6) walk(rules[i].cssRules, depth + 1);
      }
    }
    sheetRules(function (rules) { walk(rules, 0); });
    return found;
  }
  function cssKeyframes(c) {
    return keyframes().some(function (rule) {
      var steps = 0;
      var declared = !c.property;
      for (var i = 0; i < rule.cssRules.length; i++) {
        steps += String(rule.cssRules[i].keyText).split(',').length;
        if (c.property && clean(rule.cssRules[i].style.getPropertyValue(c.property))) declared = true;
      }
      return declared && steps >= (c.steps || 1);
    });
  }
  function cssAnimated(c) {
    var names = keyframes().map(function (rule) { return rule.name; });
    var els = targets(c);
    return els.length > 0 && els.every(function (el) {
      return getComputedStyle(el).getPropertyValue('animation-name').split(',')
        .some(function (name) { return names.indexOf(name.trim().replace(/["']/g, '')) >= 0; });
    });
  }
  function cssVariables(c) {
    var declared = [];
    var used = '';
    styleRules().forEach(function (rule) {
      for (var i = 0; i < rule.style.length; i++) {
        var name = rule.style[i];
        if (name.slice(0, 2) === '--' && declared.indexOf(name) < 0) declared.push(name);
      }
      used += ' ' + rule.style.cssText;
    });
    return declared.filter(function (name) {
      return new RegExp('var\\\\(\\\\s*' + name + '(?![\\\\w-])').test(used);
    }).length >= c.min;
  }
  function check(c) {
    switch (c && c.kind) {
      case 'css-computed': return cssComputed(c);
      case 'css-rule': return cssRule(c);
      case 'css-media': return cssMedia(c);
      case 'css-keyframes': return cssKeyframes(c);
      case 'css-animated': return cssAnimated(c);
      case 'css-variables': return cssVariables(c);
      case 'element-count': return elementCount(c);
      case 'element-text': return elementText(c);
      case 'attribute': return attribute(c);
      case 'any-element': return anyElement(c);
      case 'attribute-value': return attributeValue(c);
      case 'comment-count': return commentCount(c);
      case 'named-fields': return namedFields(c);
      case 'tags-closed': return c.closed === true;
      case 'css-rule-count': return cssRuleCount(c);
      case 'css-property': return cssProperty(c);
      default: return false;
    }
  }
  function run() {
    var r = [];
    for (var i = 0; i < criteria.length; i++) {
      var passed = false;
      try { passed = check(criteria[i].check) === true; } catch (e) {}
      r.push({ id: criteria[i].id, passed: passed });
    }
    parent.postMessage({ type: 'elzero-check', results: r }, '*');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
})(`;

const voidTags = new Set(
  'area base br col embed hr img input link meta source track wbr'.split(' '),
);
const rawTextTags = new Set(['script', 'style', 'title', 'textarea']);

// Whether every element in the markup as typed has its closing tag, in the
// right order (the tags-closed check). The parsed DOM cannot tell: the
// browser closes what the learner left open. One pass over the text. A
// closing tag with no opening one is ignored, as the browser does.
export function tagsClosed(html: string): boolean {
  const open: string[] = [];
  let i = html.indexOf('<');
  while (i >= 0) {
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 2);
      if (end < 0) return false;
      i = html.indexOf('<', end + 3);
      continue;
    }
    const closing = html[i + 1] === '/';
    const start = i + (closing ? 2 : 1);
    if (!/[a-z]/i.test(html[start] ?? '')) {
      // A doctype, or a < that is text.
      i = html.indexOf('<', i + 1);
      continue;
    }
    let at = start;
    while (at < html.length && !/[\s/>]/.test(html[at]!)) at += 1;
    const name = html.slice(start, at).toLowerCase();
    // The tag's own >, not one inside a quoted attribute value.
    let quote = '';
    let last = '';
    for (; at < html.length; at += 1) {
      const char = html[at]!;
      if (quote) {
        if (char === quote) quote = '';
      } else if (char === '>') break;
      else if ((char === '"' || char === "'") && last === '=') quote = char;
      if (char.trim()) last = char;
    }
    if (at >= html.length) return false;
    let next = at + 1;
    if (closing) {
      if (open.includes(name) && open.pop() !== name) return false;
    } else if (rawTextTags.has(name)) {
      const end = html.slice(next).search(new RegExp(`</${name}[\\s/>]`, 'i'));
      if (end < 0) return false;
      open.push(name);
      next += end;
    } else if (
      !voidTags.has(name) &&
      // <path/> closes itself inside an svg only.
      !(last === '/' && (name === 'svg' || open.includes('svg')))
    )
      open.push(name);
    i = html.indexOf('<', next);
  }
  return open.length === 0;
}

// The criteria as JSON data for the script: only ids and checks, never the
// labels, plus the tags-closed answer for this markup. Characters that could end the script element or the JS literal
// are escaped, so no criterion text can become markup or code.
function criteriaData(criteria: readonly CheckCriterion[], html: string) {
  return JSON.stringify(
    criteria.map(({ id, check }) => ({
      id,
      check:
        check.kind === 'tags-closed'
          ? { ...check, closed: tagsClosed(html) }
          : check,
    })),
  )
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

// A meta refresh could navigate the frame away from the CSP. Tag names are
// never entity-decoded, so escaping every literal "<meta" means the parser
// cannot build any meta element from the markup, whatever its attributes
// (entities, quoted '>'). This needs no DOMParser, so it also runs in tests.
// Nested frames, objects and embeds are escaped the same way (an iframe
// srcdoc attribute is entity-decoded and could hold its own meta refresh).
// Nothing else in the markup can reach the network under the CSP below.
const blockedTag = /<(meta|iframe|frame|object|embed)(?=[\s/>]|$)/gi;

// One document builder for the check and the preview: the same CSP, apart
// from script-src, and the same escaping. Every fetch, image, font, frame
// and form target is 'none'; the learner's own scripts and inline handlers
// never run.
function sandboxDocument(
  html: string,
  css: string,
  scriptSrc: string,
  script: string | null,
) {
  const policy = [
    "default-src 'none'",
    "style-src 'unsafe-inline'",
    `script-src ${scriptSrc}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
  const style = css.replace(/<\/style/gi, '<\\/style');
  return [
    '<!doctype html>',
    `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
    ...(script === null ? [] : [script]),
    `<style>${style}</style>`,
    html.replace(blockedTag, '&lt;$1'),
  ].join('\n');
}

// The srcdoc for one run. Only the nonce'd checker script may run; it
// checks the run's criteria (the generic set by default).
export function checkDocument(
  html: string,
  css: string,
  nonce: string,
  criteria: readonly CheckCriterion[] = genericCheckCriteria,
) {
  if (!/^[A-Za-z0-9]{16,64}$/.test(nonce)) throw new Error('Invalid nonce.');
  return sandboxDocument(
    html,
    css,
    `'nonce-${nonce}'`,
    `<script nonce="${nonce}">${interpreterScript}${criteriaData(criteria, html)});</script>`,
  );
}

// The srcdoc of the live preview (#35): no script at all, so it posts no
// message and makes no request. It never grants XP, streak or progress.
export function previewDocument(html: string, css: string) {
  return sandboxDocument(html, css, "'none'", null);
}

export function newNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Accepts only the checker's message shape with exactly the run's criteria
// ids, each once. The results come back in criteria order.
export function readCheckMessage(
  data: unknown,
  criteria: readonly CheckCriterion[] = genericCheckCriteria,
): CheckResult[] | null {
  if (!data || typeof data !== 'object') return null;
  const { type, results } = data as { type?: unknown; results?: unknown };
  if (type !== 'elzero-check' || !Array.isArray(results)) return null;
  if (results.length !== criteria.length) return null;
  const ids = new Set<string>(criteria.map((c) => c.id));
  const found = new Map<string, boolean>();
  for (const item of results) {
    const { id, passed } = (item ?? {}) as { id?: unknown; passed?: unknown };
    if (typeof id !== 'string' || !ids.has(id) || found.has(id)) return null;
    if (typeof passed !== 'boolean') return null;
    found.set(id, passed);
  }
  return criteria.map(({ id }) => ({ id, passed: found.get(id) === true }));
}

// One row of the result list. A criterion of the run shows its own label in
// the page locale; any other id (one that left the catalog since the job was
// stored) still shows, with the server's stored label, else its id.
export type CheckRow = { id: string; label: string; passed: boolean };
export function checkRows(
  rows: readonly { id: string; passed: boolean; label?: string }[],
  criteria: readonly CheckCriterion[],
  locale: 'en' | 'ar',
): CheckRow[] {
  const byId = new Map(criteria.map((c) => [c.id, c]));
  return rows.map(({ id, passed, label }) => ({
    id,
    label: byId.get(id)?.[locale] ?? label ?? id,
    passed,
  }));
}

export type CheckView =
  'idle' | 'running' | 'passed' | 'failed' | 'pending' | 'needs_review';

// What the learner sees for a job status. An error is pending and will be
// retried; it never shows as failed (AC-10).
export function checkView(status: CheckJobStatus): CheckView {
  switch (status) {
    case 'queued':
    case 'running':
      return 'running';
    case 'passed':
    case 'failed':
    case 'pending':
    case 'needs_review':
      return status;
  }
}

// Runs a server action and turns a rejection (offline, network error) into
// the given result, so a run always settles and never stays "Checking…".
export async function settleAction<T>(
  call: () => Promise<T>,
  offline: T,
): Promise<T> {
  try {
    return await call();
  } catch {
    return offline;
  }
}
