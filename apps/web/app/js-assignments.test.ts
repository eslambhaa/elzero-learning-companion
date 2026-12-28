import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  assignmentTaskCatalog,
  checksFor,
  hasPage,
  wroteCode,
  type CheckCriterion,
} from '@elzero/shared';
import {
  bareCode,
  codeUses,
  jsHarnessScript,
  jsRunMessage,
  jsWorkerBuilder,
} from './js-check';
import { loadPageRuntime } from './js-page';
import { jsAssignmentSolutions } from '../test-fixtures/js-assignment-solutions';

// The JavaScript exercises and the check kinds they brought, on the real
// worker source (as the harness builds it) in node:vm. The same solutions
// run in a real browser frame in e2e/exercises/js-assignments.spec.ts.
const tasks = assignmentTaskCatalog.tasks.filter((t) =>
  t.assignmentKey.startsWith('javascript.'),
);
const pageRuntime = loadPageRuntime();
const builder = vm.runInNewContext(`(${jsWorkerBuilder})`) as (
  code: string,
  cases: unknown[],
  runtime?: string,
  page?: string,
) => string;

type Case = { id: string; passed: boolean; reason?: string; detail?: string };
type Posted = { results: Case[]; output: string[]; preview?: string };
async function run(
  code: string,
  criteria: readonly CheckCriterion[],
  page?: string,
) {
  const message = jsRunMessage(
    code,
    criteria,
    page === undefined ? undefined : (await pageRuntime)!,
    page,
  );
  return new Promise<Posted>((resolve, reject) => {
    const context = vm.createContext({
      postMessage: (posted: Posted) => resolve(structuredClone(posted)),
      structuredClone,
      setTimeout,
      atob,
    });
    (context as { self?: unknown }).self = context;
    try {
      vm.runInContext(
        builder(message.code, message.cases, message.runtime, message.page),
        context,
        { timeout: 4000 },
      );
    } catch (error) {
      reject(error as Error);
    }
  });
}
const missed = ({ results, output }: Posted) =>
  results.filter((r) => !r.passed).map((r) => ({ ...r, output }));

const one = (check: Record<string, unknown>, id = 'js-case') =>
  ({ id, en: id, ar: id, check }) as unknown as CheckCriterion;
const check = async (
  code: string,
  given: Record<string, unknown>,
  page?: string,
) => (await run(code, [one(given)], page)).results[0]!;

test('every JavaScript assignment of the inventory has an exercise and a solution', () => {
  assert.equal(tasks.length, 119);
  assert.deepEqual(
    Object.keys(jsAssignmentSolutions).sort(),
    tasks.map((t) => t.assignmentKey).sort(),
  );
});

for (const { assignmentKey, starter } of tasks) {
  const page = hasPage(assignmentKey) ? starter.html : undefined;
  const criteria = checksFor(assignmentKey);
  test(`${assignmentKey}: the solution meets every criterion, the starter does not`, async () => {
    const solution = jsAssignmentSolutions[assignmentKey]!;
    assert.deepEqual(missed(await run(solution, criteria, page)), []);
    assert.notEqual(
      missed(await run(starter.script, criteria, page)).length,
      0,
      'the starter alone passes',
    );
    assert.equal(wroteCode(starter, starter), false);
    assert.equal(wroteCode(starter, { ...starter, script: solution }), true);
    assert.ok(page !== undefined || starter.html === '');
  });
}

// Other right answers, written the way the lessons may show them.
const others: [number, string, string][] = [
  [4, 'write once', 'document.write("<h1>Hello JavaScript</h1><p>Hi</p>")'],
  [
    44,
    'innerHTML and forEach',
    'const products = ["Keyboard", "Mouse", "Screen"]; products.forEach((p) => { document.body.innerHTML += `<div class="product">${p}</div>`; });',
  ],
  [
    65,
    'after the load event, by class name',
    'window.onload = function () { document.getElementsByClassName("item")[0].innerHTML = "Wake up"; document.querySelector("h1").innerText = "My tasks"; };',
  ],
  [
    66,
    'properties',
    'const b = document.createElement("b"); b.append("Bold"); document.querySelector(".box").prepend(b); document.links[0].href = "https://example.com";',
  ],
  [
    67,
    'document.images',
    'for (let i = 0; i < document.images.length; i++) { const img = document.images[i]; if (img.getAttribute("alt") === null) img.alt = "No description"; }',
  ],
  [
    70,
    'children and removeChild',
    'const list = document.querySelector("ul"); list.removeChild(list.children[list.children.length - 1]); list.firstElementChild.innerHTML = "First";',
  ],
  [
    71,
    'a variable',
    'let n = 0; document.querySelector("button").addEventListener("click", () => { n++; document.querySelector(".count").innerHTML = n; });',
  ],
  [
    72,
    'a submit listener and form fields',
    'const form = document.querySelector("form"); form.addEventListener("submit", (e) => { e.preventDefault(); const m = document.querySelector(".message"); if (form.elements.username.value.length === 0) m.innerHTML = "Name is required"; else m.innerHTML = "Sent"; });',
  ],
  [
    72,
    'by the field name',
    'document.addEventListener("submit", function (e) { e.preventDefault(); document.querySelector(".message").textContent = document.querySelector("[name=\'username\']").value ? "Sent" : "Name is required"; });',
  ],
  [
    74,
    'contains, add and remove',
    'const card = document.querySelector(".card"); document.querySelector(".note").style.cssText = "color: red"; card.onclick = () => card.classList.contains("active") ? card.classList.remove("active") : card.classList.add("active");',
  ],
  [
    75,
    'one listener on the document',
    'document.addEventListener("click", function (e) { if (e.target.tagName === "BUTTON") e.target.parentNode.remove(); });',
  ],
  [
    75,
    'this',
    'let all = document.querySelectorAll("li button"); for (let i = 0; i < all.length; i++) { all[i].onclick = function () { this.closest("li").remove(); }; }',
  ],
  [
    78,
    'a named function',
    'let div = document.querySelector(".counter"); function countdown() { div.innerHTML -= 1; if (div.innerHTML === "0") { clearInterval(counter); document.querySelector(".message").innerHTML = "Done"; } } let counter = setInterval(countdown, 1000);',
  ],
  [
    80,
    'a scroll listener and scroll()',
    'document.querySelector(".down").onclick = () => window.scrollBy(0, 700); const up = document.querySelector(".up"); window.addEventListener("scroll", () => { if (window.scrollY >= 600) up.style.display = "block"; else up.style.display = "none"; }); up.addEventListener("click", () => { window.scroll(0, 0); });',
  ],
  [
    81,
    'localStorage as an object',
    'document.querySelector(".save").addEventListener("click", () => { window.localStorage.name = document.querySelector("input").value; document.querySelector(".saved").innerHTML = window.localStorage["name"]; }); function savedName() { return localStorage.getItem("name"); }',
  ],
  [
    101,
    'a constructor function',
    'function Student(name, age) { this.name = name; this.age = age; }',
  ],
  [
    116,
    'a load listener',
    'const r = new XMLHttpRequest(); r.open("GET", "articles.json"); r.addEventListener("load", function () { JSON.parse(r.response).forEach((a) => console.log(a.title)); }); r.send();',
  ],
  [
    117,
    'fetch and then',
    'fetch("articles.json").then((r) => r.json()).then((list) => { for (const a of list) document.body.insertAdjacentHTML("beforeend", `<div class="article"><h2>${a.title}</h2><p>${a.author}</p></div>`); });',
  ],
  [
    118,
    'an async function',
    'async function checkStock(n) { if (n <= 0) throw new Error("no"); return "Ready"; }',
  ],
];
for (const [n, how, code] of others)
  test(`javascript.assignment-${n} also accepts: ${how}`, async () => {
    const key = `javascript.assignment-${String(n).padStart(3, '0')}`;
    const task = tasks.find((t) => t.assignmentKey === key)!;
    const page = hasPage(key) ? task.starter.html : undefined;
    assert.deepEqual(missed(await run(code, checksFor(key), page)), []);
  });

test('js-value reads a top-level variable; a missing or a different one says so', async () => {
  const same = { kind: 'js-value', name: 'total', expect: [1, { a: 2 }] };
  assert.equal((await check('let total = [1, { a: 2 }];', same)).passed, true);
  assert.equal((await check('var total = [1, { a: 2 }];', same)).passed, true);
  assert.equal((await check('const other = 1;', same)).reason, 'missing');
  const wrong = await check('const total = [1];', same);
  assert.deepEqual([wrong.reason, wrong.detail], ['valueDiffers', '[1]']);
});

test('js-instance builds an object, calls its methods in order and reads a property', async () => {
  const code =
    'class Box { constructor(n) { this.n = n; } add(x) { this.n += x; return this.n; } }';
  const box = { kind: 'js-instance', name: 'Box', args: [1] };
  const twice = [
    { method: 'add', args: [2] },
    { method: 'add', args: [3] },
  ];
  assert.equal(
    (await check(code, { ...box, calls: twice, expect: 6 })).passed,
    true,
  );
  assert.equal(
    (await check(code, { ...box, calls: twice, property: 'n', expect: 6 }))
      .passed,
    true,
  );
  const wrong = await check(code, {
    ...box,
    calls: [],
    property: 'n',
    expect: 9,
  });
  assert.deepEqual([wrong.reason, wrong.detail], ['returned', '1']);
  const none = { ...box, calls: [{ method: 'drop', args: [] }], expect: 1 };
  assert.equal((await check(code, none)).reason, 'threw');
  assert.equal((await check('', none)).reason, 'missing');
});

test('js-resolves and js-rejects wait for the promise; one that never settles ends', async () => {
  const load = { name: 'load', args: [2] };
  const resolves = { kind: 'js-resolves', ...load, expect: 4 };
  const rejects = { kind: 'js-rejects', ...load };
  const good =
    'const load = (n) => new Promise((ok) => setTimeout(() => ok(n * 2), 60000));';
  const bad = 'async function load() { throw new Error("offline"); }';
  assert.equal((await check(good, resolves)).passed, true);
  assert.equal((await check(good, rejects)).reason, 'didNotReject');
  assert.equal((await check(bad, rejects)).passed, true);
  const refused = await check(bad, resolves);
  assert.deepEqual([refused.reason, refused.detail], ['rejected', 'offline']);
  assert.equal(
    (await check('const load = () => new Promise(() => {});', resolves)).reason,
    'notSettled',
  );
});

test('timers run in the order of their clock, an endless interval ends, and an error in one is shown', async () => {
  const wait = one({
    kind: 'js-console',
    expectLines: ['c', 'a', 'b'],
    match: 'exact',
  });
  const code =
    'setTimeout(() => console.log("b"), 5000); setTimeout(() => console.log("a"), 1000); console.log("c");';
  assert.equal((await run(code, [wait])).results[0]!.passed, true);
  const endless = await run('setInterval(() => console.log("x"), 1000);', [
    wait,
  ]);
  assert.equal(endless.results[0]!.reason, 'outputDiffers');
  assert.ok(endless.output.length <= 201);
  const thrown = await run(
    'setTimeout(() => { throw new Error("late"); }, 1);',
    [wait],
  );
  assert.deepEqual(thrown.output, ['Uncaught late']);
});

test('js-uses reads the code, never its comments or the text of its strings', async () => {
  assert.equal(codeUses('for (const a of b) {}', 'for'), true);
  assert.equal(
    codeUses('// for\n/* for */ const formal = "for"; `for`', 'for'),
    false,
  );
  assert.equal(codeUses('list.map((x) => x)', '.map'), true);
  assert.equal(codeUses('list\n  .map((x) => x)', '.map'), true);
  assert.equal(codeUses('list.mapped', '.map'), false);
  assert.equal(codeUses('class A { #x }', '#'), true);
  assert.equal(codeUses('const colour = "#fff";', '#'), false);
  assert.equal(codeUses('`${a ? 1 : 2}`', '?'), true);
  assert.equal(bareCode('a("it\'s"); // b'), 'a("");  ');
  const uses = { kind: 'js-uses', words: ['for', 'while'] };
  assert.equal((await check('while (false) {}', uses)).passed, true);
  assert.equal((await check('let x = 1;', uses)).reason, 'notUsed');
  // It is about the code itself, so an error elsewhere does not hide it.
  assert.equal((await check('for (;;) break; nothing();', uses)).passed, true);
});

test('a page criterion says what the page holds instead', async () => {
  const html =
    '<p class="a">One</p><p class="b" style="color: red">Two</p><input>';
  const on = async (given: Record<string, unknown>, code = '') => {
    const { passed, detail } = await check(
      code,
      { kind: 'js-page', ...given },
      html,
    );
    return passed || detail;
  };
  assert.equal(await on({ tag: 'p', count: 2 }), true);
  assert.equal(await on({ tag: 'p', count: 3 }), '2 × p');
  assert.equal(await on({ class: 'a', text: 'One' }), true);
  assert.equal(await on({ class: 'a', text: 'Two' }), 'One');
  assert.equal(await on({ class: 'z', text: 'Two' }), 'nothing');
  assert.equal(await on({ class: 'z', count: 0 }), true);
  assert.equal(await on({ class: 'b', style: 'color', value: 'red' }), true);
  assert.equal(
    await on({ class: 'a', style: 'color', value: 'red' }),
    'color: (not set)',
  );
  assert.equal(await on({ tag: 'p', nth: 2, attribute: 'id' }), 'no id');
  assert.equal(
    await on(
      {
        events: [{ type: 'input', tag: 'input', value: 'hey' }],
        class: 'a',
        text: 'hey',
      },
      'document.querySelector("input").oninput = (e) => { document.querySelector(".a").textContent = e.target.value; };',
    ),
    true,
  );
  assert.equal(
    await on({ events: [{ type: 'click', id: 'go' }], tag: 'p', count: 2 }),
    'no #go',
  );
});

test('the page runtime keeps its dialogs, address and storage inside the worker', async () => {
  const { output, preview } = await run(
    'alert("Hi"); confirm("Sure?"); console.log(prompt("Name?"), location.pathname, sessionStorage.getItem("x")); document.body.append("end");',
    [one({ kind: 'js-page', tag: 'p', count: 0 })],
    '',
  );
  assert.deepEqual(output, [
    '[alert] Hi',
    '[confirm] Sure? → true',
    '[prompt] Name? → Sara',
    'Sara /courses/js null',
  ]);
  assert.match(preview!, /end/);
});

test('the page takes numbers as text, and its form fields as a browser does', async () => {
  const code = `const p = document.querySelector('p'); p.innerHTML = 5; p.innerHTML -= 1;
const [form] = document.forms; const field = form.elements.city;
console.log(p.innerText, field.value, field.selectedIndex);
field.value = 'b'; console.log(field.value, form.elements.length, p.elements);
form.addEventListener('submit', (e) => { console.log('sent', e.defaultPrevented); });
form.querySelector('button').click(); document.querySelector('[type=checkbox]').click();
console.log(document.querySelector('[type=checkbox]').checked);`;
  const { output, results } = await run(
    code,
    [one({ kind: 'js-page', tag: 'p', text: '4' })],
    '<p></p><form><select name="city"><option value="a">A</option><option value="b">B</option></select><button>Go</button></form><input type="checkbox">',
  );
  assert.deepEqual(output, ['4 a 0', 'b 2 undefined', 'false']);
  assert.equal(results[0]!.passed, true);
});

test('fetch and XMLHttpRequest know only articles.json', async () => {
  const code =
    'async function get(u) { return (await (await fetch(u)).json()).length; }';
  const get = (url: string, kind: string, more = {}) =>
    check(code, { kind, name: 'get', args: [url], ...more }, '');
  assert.equal(
    (await get('articles.json', 'js-resolves', { expect: 3 })).passed,
    true,
  );
  assert.equal(
    (await get('./data/articles.json', 'js-resolves', { expect: 3 })).passed,
    true,
  );
  assert.equal(
    (await get('https://api.github.com/users', 'js-rejects')).passed,
    true,
  );
  const failed = await run(
    'const r = new XMLHttpRequest(); r.onerror = () => console.log(r.readyState, r.status); r.open("GET", "x.json"); r.send();',
    [one({ kind: 'js-console', expectLines: ['4 0'], match: 'exact' })],
    '',
  );
  assert.equal(failed.results[0]!.passed, true);
});

test('a page runtime that does not load is reported, not run', async () => {
  assert.equal(
    await loadPageRuntime(() => Promise.reject(new Error('offline'))),
    null,
  );
});

test('the committed DOM runtime matches the installed linkedom and builds no code', async () => {
  const script = fileURLToPath(
    new URL('../../../scripts/build-sandbox-dom.mjs', import.meta.url),
  );
  const fresh = spawnSync(process.execPath, [script, '--check'], {
    encoding: 'utf8',
  });
  assert.equal(fresh.status, 0, fresh.stderr);
  const runtime = (await pageRuntime)!;
  assert.doesNotMatch(runtime, /\bnew Function\b|(^|[^.\w$])eval\(/);
  assert.match(runtime, /^var __elzeroDom=|^"use strict";var __elzeroDom=/);
});

test('the harness holds no "<", so nothing in it can close its script', () => {
  assert.ok(!jsHarnessScript.includes('<'));
});
