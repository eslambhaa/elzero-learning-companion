// The page of a JavaScript exercise about the DOM or the browser (a check
// definition with page: true). The learner's code still runs only in the
// check frame's blob Worker (js-check.ts): the Worker gets a document of its
// own, built from the exercise's HTML by linkedom (sandbox/
// dom-runtime.generated.ts, loaded only when such a check runs), and
// stand-ins for the parts of the browser the lessons use. Nothing here
// reaches this page, the network, real storage or a real dialog:
// - prompt answers 'Sara', confirm answers true; both and alert print a
//   line in the console output.
// - localStorage and sessionStorage live in the Worker and end with it.
// - location is a fixed address of example.com.
// - fetch and XMLHttpRequest know one address, articles.json, and answer
//   with the fixed list below; every other address fails.
// - The CSS is not applied: a style check reads the style attribute.

// What articles.json holds.
export const jsPageArticles = [
  { id: 1, title: 'Learn HTML', author: 'Mona', likes: 12 },
  { id: 2, title: 'Learn CSS', author: 'Omar', likes: 30 },
  { id: 3, title: 'Learn JavaScript', author: 'Hana', likes: 45 },
] as const;

// Runs in the Worker after the DOM runtime. Every name starts with __elzero
// (the catalog refuses such names).
const pageSetup = String.raw`
var __elzeroDocument = null;
var __elzeroActive = null;
function __elzeroDefine(target, name, descriptor) {
  try {
    descriptor.configurable = true;
    Object.defineProperty(target, name, descriptor);
  } catch (e) {}
}
function __elzeroGlobal(name, value) {
  __elzeroDefine(self, name, { value: value, writable: true, enumerable: true });
}
function __elzeroStorage() {
  var items = Object.create(null);
  return {
    getItem: function (k) { return String(k) in items ? items[String(k)] : null; },
    setItem: function (k, v) { items[String(k)] = String(v); },
    removeItem: function (k) { delete items[String(k)]; },
    clear: function () { items = Object.create(null); },
    key: function (i) { return Object.keys(items)[i] === undefined ? null : Object.keys(items)[i]; },
    get length() { return Object.keys(items).length; }
  };
}
// localStorage.name works like getItem and setItem.
function __elzeroStorageProxy() {
  var store = __elzeroStorage();
  return new Proxy(store, {
    get: function (t, k) {
      if (typeof k === 'symbol' || k in t) return t[k];
      var v = t.getItem(k);
      return v === null ? undefined : v;
    },
    set: function (t, k, v) { t.setItem(k, v); return true; },
    deleteProperty: function (t, k) { t.removeItem(k); return true; }
  });
}
var __elzeroArticles = ARTICLES;
function __elzeroFile(url) {
  return /(^|\/)articles\.json$/.test(String(url)) ? JSON.stringify(__elzeroArticles) : null;
}
function __elzeroFetch(url) {
  return new Promise(function (resolve, reject) {
    __elzeroAddTimer(false)(function () {
      var text = __elzeroFile(url);
      if (text === null) return reject(new TypeError('Failed to fetch'));
      resolve({
        ok: true, status: 200, statusText: 'OK', url: String(url),
        text: function () { return Promise.resolve(text); },
        json: function () { return Promise.resolve(JSON.parse(text)); }
      });
    }, 10);
  });
}
function __elzeroXhr() {
  this.readyState = 0;
  this.status = 0;
  this.responseText = '';
  this.response = '';
  this.onreadystatechange = this.onload = this.onerror = null;
  this.listeners = {};
}
__elzeroXhr.prototype = {
  constructor: __elzeroXhr,
  open: function (method, url) { this.url = url; this.move(1); },
  setRequestHeader: function () {},
  addEventListener: function (type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  },
  fire: function (type) {
    var event = { type: type, target: this, currentTarget: this };
    var self = this;
    if (typeof this['on' + type] === 'function') this['on' + type](event);
    (this.listeners[type] || []).forEach(function (fn) { fn.call(self, event); });
  },
  move: function (state) { this.readyState = state; this.fire('readystatechange'); },
  send: function () {
    var self = this;
    __elzeroAddTimer(false)(function () {
      var text = __elzeroFile(self.url);
      if (text === null) { self.move(4); return self.fire('error'); }
      self.status = 200;
      self.move(2);
      self.move(3);
      self.responseText = self.response = text;
      self.move(4);
      self.fire('load');
    }, 10);
  }
};
function __elzeroDispatch(target, type, more) {
  var event = new __elzeroDom.Event(type, { bubbles: type !== 'focus' && type !== 'blur', cancelable: true });
  Object.keys(more || {}).forEach(function (k) {
    __elzeroDefine(event, k, { value: more[k], enumerable: true });
  });
  target.dispatchEvent(event);
  return event;
}
// What the DOM runtime leaves out and the lessons use.
function __elzeroFillGaps(doc, win) {
  [['forms', 'form'], ['images', 'img'], ['links', 'a[href], area[href]'], ['scripts', 'script']]
    .forEach(function (pair) {
      __elzeroDefine(doc, pair[0], { get: function () { return doc.querySelectorAll(pair[1]); } });
    });
  __elzeroDefine(doc, 'activeElement', { get: function () { return __elzeroActive || doc.body; } });
  __elzeroDefine(doc, 'write', { value: function () {
    doc.body.insertAdjacentHTML('beforeend', Array.prototype.join.call(arguments, ''));
  } });
  __elzeroDefine(doc, 'writeln', { value: function () {
    doc.body.insertAdjacentHTML('beforeend', Array.prototype.join.call(arguments, '') + '\n');
  } });
  var element = win.HTMLElement.prototype;
  __elzeroDefine(element, 'focus', { value: function () {
    if (__elzeroActive === this) return;
    if (__elzeroActive) __elzeroActive.blur();
    __elzeroActive = this;
    __elzeroDispatch(this, 'focus');
  } });
  __elzeroDefine(element, 'blur', { value: function () {
    if (__elzeroActive !== this) return;
    __elzeroActive = null;
    __elzeroDispatch(this, 'blur');
  } });
  // A real browser turns any value into text here: innerHTML = 5.
  ['innerHTML', 'outerHTML'].forEach(function (name) {
    var own = Object.getOwnPropertyDescriptor(win.Element.prototype, name);
    if (own && own.set) __elzeroDefine(win.Element.prototype, name, {
      get: own.get, set: function (v) { own.set.call(this, v === null ? '' : String(v)); }
    });
  });
  __elzeroDefine(win.Element.prototype, 'innerText', {
    get: function () { return this.textContent; }, set: function (v) { this.textContent = v; }
  });
  __elzeroDefine(element, 'scrollIntoView', { value: function () {} });
  // A form has no class of its own in the DOM runtime.
  __elzeroDefine(element, 'elements', { get: function () {
    if (this.localName !== 'form') return undefined;
    var list = this.querySelectorAll('input, select, textarea, button');
    Array.prototype.forEach.call(list, function (el) {
      var name = el.getAttribute('name') || el.id;
      if (name && !(name in list)) list[name] = el;
    });
    return list;
  } });
  __elzeroDefine(element, 'requestSubmit', { value: function () { __elzeroDispatch(this, 'submit'); } });
  __elzeroDefine(element, 'submit', { value: function () {} });
  __elzeroDefine(element, 'reset', { value: function () {
    Array.prototype.forEach.call(this.querySelectorAll('input, textarea'), function (el) { el.value = ''; });
  } });
  var select = win.HTMLSelectElement.prototype;
  function chosen(el) {
    return el.__elzeroChosen || el.querySelector('option[selected]') || el.querySelector('option');
  }
  __elzeroDefine(select, 'value', {
    get: function () {
      var option = chosen(this);
      if (!option) return '';
      return option.hasAttribute('value') ? option.getAttribute('value') : __elzeroClean(option.textContent);
    },
    set: function (v) {
      this.__elzeroChosen = Array.prototype.filter.call(this.querySelectorAll('option'), function (option) {
        return (option.hasAttribute('value') ? option.getAttribute('value') : __elzeroClean(option.textContent)) === String(v);
      })[0];
    }
  });
  __elzeroDefine(select, 'selectedIndex', { get: function () {
    return Array.prototype.indexOf.call(this.querySelectorAll('option'), chosen(this));
  } });
  __elzeroDefine(win.HTMLInputElement.prototype, 'checked', {
    get: function () {
      return this.__elzeroChecked === undefined ? this.hasAttribute('checked') : this.__elzeroChecked;
    },
    set: function (v) { this.__elzeroChecked = !!v; }
  });
}
// What a real click does after the page's own listeners.
function __elzeroClickDefault(event) {
  if (event.defaultPrevented || !event.target || !event.target.closest) return;
  var box = event.target.closest('input[type=checkbox], input[type=radio]');
  if (box) {
    box.checked = box.getAttribute('type') === 'radio' ? true : !box.checked;
    __elzeroDispatch(box, 'change');
    return;
  }
  var button = event.target.closest('button, input[type=submit]');
  var form = button && button.closest('form');
  if (form && !/^(button|reset)$/.test(button.getAttribute('type') || ''))
    __elzeroDispatch(form, 'submit');
}
function __elzeroOpenPage(html) {
  var whole = /<html[\s>]/i.test(html) ? html
    : '<!doctype html><html lang="en"><head><title>Page</title></head><body>' + html + '</body></html>';
  var opened = __elzeroDom.parseHTML(whole);
  var doc = opened.document;
  var win = opened.window;
  __elzeroDocument = doc;
  __elzeroFillGaps(doc, win);
  __elzeroGlobal('window', self);
  __elzeroGlobal('document', doc);
  ['addEventListener', 'removeEventListener', 'dispatchEvent'].forEach(function (name) {
    __elzeroGlobal(name, win[name].bind(win));
  });
  ['HTMLElement', 'HTMLInputElement', 'HTMLFormElement', 'Element', 'Node', 'NodeList', 'Image']
    .forEach(function (name) { if (win[name]) __elzeroGlobal(name, win[name]); });
  __elzeroGlobal('Event', __elzeroDom.Event);
  __elzeroGlobal('CustomEvent', __elzeroDom.CustomEvent);
  __elzeroGlobal('MouseEvent', __elzeroDom.Event);
  __elzeroGlobal('KeyboardEvent', __elzeroDom.Event);
  __elzeroGlobal('alert', function (m) {
    __elzeroAdd('[alert] ' + __elzeroFormat(m === undefined ? '' : m, 0));
  });
  __elzeroGlobal('confirm', function (m) {
    __elzeroAdd('[confirm] ' + __elzeroFormat(m === undefined ? '' : m, 0) + ' → true');
    return true;
  });
  __elzeroGlobal('prompt', function (m) {
    __elzeroAdd('[prompt] ' + __elzeroFormat(m === undefined ? '' : m, 0) + ' → Sara');
    return 'Sara';
  });
  __elzeroGlobal('localStorage', __elzeroStorageProxy());
  __elzeroGlobal('sessionStorage', __elzeroStorageProxy());
  __elzeroGlobal('location', {
    href: 'https://example.com/courses/js?lesson=5#top',
    protocol: 'https:', host: 'example.com', hostname: 'example.com', port: '',
    origin: 'https://example.com', pathname: '/courses/js', search: '?lesson=5', hash: '#top',
    reload: function () {}, replace: function () {}, assign: function () {},
    toString: function () { return this.href; }
  });
  __elzeroDefine(doc, 'location', { get: function () { return self.location; } });
  __elzeroGlobal('history', { length: 1, back: function () {}, forward: function () {}, go: function () {} });
  __elzeroGlobal('scrollX', 0);
  __elzeroGlobal('scrollY', 0);
  __elzeroGlobal('innerWidth', 1280);
  __elzeroGlobal('innerHeight', 720);
  function scrolled() {
    var event = __elzeroDispatch(doc, 'scroll');
    if (typeof self.onscroll === 'function') self.onscroll(event);
  }
  function scrollBy(x, y) {
    var to = x !== null && typeof x === 'object' ? x : { left: x, top: y };
    __elzeroGlobal('scrollX', Math.max(0, self.scrollX + (Number(to.left) || 0)));
    __elzeroGlobal('scrollY', Math.max(0, self.scrollY + (Number(to.top) || 0)));
    scrolled();
  }
  function scrollTo(x, y) {
    var to = x !== null && typeof x === 'object' ? x : { left: x, top: y };
    __elzeroGlobal('scrollX', Math.max(0, Number(to.left) || 0));
    __elzeroGlobal('scrollY', Math.max(0, Number(to.top) || 0));
    scrolled();
  }
  __elzeroGlobal('scrollBy', scrollBy);
  __elzeroGlobal('scrollTo', scrollTo);
  __elzeroGlobal('scroll', scrollTo);
  ['close', 'print', 'stop', 'focus', 'blur'].forEach(function (name) {
    __elzeroGlobal(name, function () {});
  });
  __elzeroGlobal('open', function () { return { close: function () {}, focus: function () {} }; });
  __elzeroGlobal('getComputedStyle', function (el) { return el.style; });
  __elzeroGlobal('fetch', __elzeroFetch);
  __elzeroGlobal('XMLHttpRequest', __elzeroXhr);
}
// The program has run: the page is loaded, then real clicks get their
// default action after every listener of the program.
function __elzeroPageReady() {
  __elzeroDispatch(__elzeroDocument, 'DOMContentLoaded');
  var load = __elzeroDispatch(self, 'load');
  if (typeof self.onload === 'function') self.onload(load);
  self.addEventListener('click', __elzeroClickDefault);
}
function __elzeroTargets(c) {
  var found = Array.prototype.filter.call(
    __elzeroDocument.querySelectorAll(typeof c.tag === 'string' ? c.tag : '*'),
    function (el) {
      if (typeof c['class'] === 'string' && !el.classList.contains(c['class'])) return false;
      return typeof c.id !== 'string' || el.getAttribute('id') === c.id;
    });
  if (typeof c.nth !== 'number') return found;
  return found[c.nth - 1] ? [found[c.nth - 1]] : [];
}
function __elzeroClean(v) {
  return String(v === null || v === undefined ? '' : v).trim().replace(/\s+/g, ' ');
}
function __elzeroPageEvent(event) {
  var el = __elzeroTargets(event)[0];
  if (!el) return false;
  if (typeof event.value === 'string') el.value = event.value;
  if (event.type === 'click') el.click();
  else if (event.type === 'focus') el.focus();
  else __elzeroDispatch(el, event.type, /^key/.test(event.type) ? { key: String(event.value || '').slice(-1) } : null);
  return true;
}
function __elzeroPageCase(check) {
  var miss = function (what) {
    return { passed: false, reason: 'pageDiffers', detail: String(what).slice(0, 300) };
  };
  var events = check.events || [];
  for (var i = 0; i < events.length; i++)
    if (!__elzeroPageEvent(events[i]))
      return miss('no ' + (events[i].id ? '#' + events[i].id : events[i]['class'] ? '.' + events[i]['class'] : events[i].tag));
  var els = __elzeroTargets(check);
  if (typeof check.count === 'number') {
    if (els.length !== check.count) return miss(els.length + ' × ' + (check.tag || '.' + check['class']));
    if (check.count === 0) return { passed: true };
  }
  if (els.length === 0) return miss('nothing');
  for (i = 0; i < els.length; i++) {
    var el = els[i];
    if (typeof check.text === 'string' && __elzeroClean(el.textContent) !== __elzeroClean(check.text))
      return miss(__elzeroClean(el.textContent) || '(empty)');
    if (typeof check.style === 'string') {
      var style = __elzeroClean(el.style.getPropertyValue(check.style)).toLowerCase();
      if (style !== check.value.toLowerCase()) return miss(check.style + ': ' + (style || '(not set)'));
    }
    if (typeof check.attribute === 'string') {
      var own = check.attribute === 'value' && 'value' in el ? el.value : el.getAttribute(check.attribute);
      if (own === null || own === undefined) return miss('no ' + check.attribute);
      if (typeof check.value === 'string' && (check.attribute === 'class'
        ? !check.value.split(' ').every(function (name) { return el.classList.contains(name); })
        : __elzeroClean(own) !== __elzeroClean(check.value)))
        return miss(check.attribute + '="' + own + '"');
    }
  }
  return { passed: true };
}
function __elzeroPageMarkup() {
  var markup = __elzeroDocument.documentElement.outerHTML;
  return markup.length > 65536 ? undefined : markup;
}
`.replace('ARTICLES', () => JSON.stringify(jsPageArticles));

/** The page runtime of one run: the DOM runtime, then the stand-ins. */
export async function loadPageRuntime(
  load: () => Promise<{ domRuntime: string }> = () =>
    import('./sandbox/dom-runtime.generated'),
): Promise<string | null> {
  try {
    return `${(await load()).domRuntime}\n${pageSetup}`;
  } catch {
    // A lost chunk, offline: the run is "unsupported" (pending), not a fail.
    return null;
  }
}

export const jsPageText = {
  en: {
    note: 'Your code gets a copy of the page in index.html. The dialogs, the storage and the timers are stand-ins: prompt answers "Sara", confirm answers true, and timers run at once.',
    preview:
      'Shows the page as your script left it at the last check. Clicks do nothing here.',
  },
  ar: {
    note: 'يعمل كودك على نسخة من صفحة index.html. أثناء الفحص، prompt يُرجع دائمًا "Sara"، وconfirm يُرجع دائمًا true، والـ timers تعمل فورًا، والـ localStorage للتجربة فقط.',
    preview:
      'تعرض الصفحة كما أصبحت بعد آخر فحص. الضغط على أي شيء هنا لا يشغّل الكود.',
  },
} as const;
