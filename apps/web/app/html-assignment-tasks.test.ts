import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { assignmentTaskCatalog, checksFor } from '@elzero/shared';
import { htmlAssignmentSolutions } from '../test-fixtures/html-assignment-solutions';
import { checkDocument, tagsClosed } from './check-runner';

// The HTML on-platform exercises run through the real check interpreter
// (the script checkDocument puts in the frame), in node:vm against a small
// document built from the markup: every reference solution meets every
// criterion of its assignment, and every starter misses at least one. The
// parser below handles the well-formed markup of our own fixtures and
// starters (elements, attributes, comments, void and raw-text elements, and
// the implied html, head and body), not the whole HTML parsing algorithm.

type Node = Element | Text | Comment;
class Text {
  readonly nodeType = 3;
  constructor(readonly data: string) {}
  get textContent() {
    return this.data;
  }
}
class Comment {
  readonly nodeType = 8;
  constructor(readonly data: string) {}
  get textContent() {
    return '';
  }
}
class Element {
  readonly nodeType = 1;
  readonly childNodes: Node[] = [];
  constructor(
    readonly localName: string,
    readonly attributes: Map<string, string> = new Map(),
  ) {}
  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  hasAttribute(name: string) {
    return this.attributes.has(name);
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  getElementsByTagName(tag: string): Element[] {
    const found: Element[] = [];
    const walk = (node: Element) => {
      for (const child of node.childNodes)
        if (child instanceof Element) {
          if (child.localName === tag) found.push(child);
          walk(child);
        }
    };
    walk(this);
    return found;
  }
}

const voids = new Set(
  'area base br col embed hr img input link meta source track wbr'.split(' '),
);
const rawText = new Set(['script', 'style', 'title', 'textarea']);
const headOnly = new Set(['title', 'meta', 'link', 'style', 'base']);

function parseAttributes(source: string) {
  const attributes = new Map<string, string>();
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const m of source.matchAll(pattern)) {
    const name = m[1]!.toLowerCase();
    if (!attributes.has(name)) attributes.set(name, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attributes;
}

function parse(markup: string) {
  const html = new Element('html');
  const head = new Element('head');
  const body = new Element('body');
  html.childNodes.push(head, body);
  const document = Object.assign(new Element('#document'), {
    readyState: 'complete',
    styleSheets: [],
  });
  document.childNodes.push(html);
  const merge = (into: Element, from: Map<string, string>) => {
    for (const [k, v] of from)
      if (!into.attributes.has(k)) into.attributes.set(k, v);
  };
  let inBody = false;
  const stack: Element[] = [];
  const current = () => stack.at(-1) ?? (inBody ? body : head);
  let i = 0;
  while (i < markup.length) {
    if (markup.startsWith('<!--', i)) {
      const end = markup.indexOf('-->', i + 4);
      assert.ok(end >= 0, 'closed comment');
      current().childNodes.push(new Comment(markup.slice(i + 4, end)));
      i = end + 3;
    } else if (markup.startsWith('<!', i)) {
      i = markup.indexOf('>', i) + 1;
    } else if (markup.startsWith('</', i)) {
      const end = markup.indexOf('>', i);
      const name = markup
        .slice(i + 2, end)
        .trim()
        .toLowerCase();
      if (name === 'head') inBody = true;
      const at = stack.map((e) => e.localName).lastIndexOf(name);
      if (at >= 0) stack.length = at;
      i = end + 1;
    } else if (markup[i] === '<' && /[a-z]/i.test(markup[i + 1] ?? '')) {
      const end = markup.indexOf('>', i);
      const raw = markup.slice(i + 1, end).replace(/\/$/, '');
      const name = /^[a-z0-9-]+/i.exec(raw)![0].toLowerCase();
      const attributes = parseAttributes(raw.slice(name.length));
      i = end + 1;
      if (name === 'html') merge(html, attributes);
      else if (name === 'head') merge(head, attributes);
      else if (name === 'body') {
        inBody = true;
        merge(body, attributes);
      } else {
        if (!headOnly.has(name) && stack.length === 0) inBody = true;
        const element = new Element(name, attributes);
        current().childNodes.push(element);
        if (rawText.has(name)) {
          const close = markup.toLowerCase().indexOf(`</${name}`, i);
          element.childNodes.push(new Text(markup.slice(i, close)));
          i = markup.indexOf('>', close) + 1;
        } else if (!voids.has(name)) stack.push(element);
      }
    } else {
      const next = markup.indexOf('<', i + 1);
      const end = next < 0 ? markup.length : next;
      const data = markup.slice(i, end);
      if (data.trim()) {
        if (stack.length === 0) inBody = true;
        current().childNodes.push(new Text(data));
      }
      i = end;
    }
  }
  return document;
}

function run(assignmentKey: string, markup: string) {
  const criteria = checksFor(assignmentKey);
  const doc = checkDocument(markup, '', 'a1b2c3d4e5f6a7b8c9d0', criteria);
  const script = /<script\b[^>]*>([\s\S]*?)<\/script>/i.exec(doc)![1]!;
  const posted: { results: { id: string; passed: boolean }[] }[] = [];
  const context: Record<string, unknown> = {
    document: parse(markup),
    parent: {
      postMessage: (message: unknown) =>
        posted.push(JSON.parse(JSON.stringify(message))),
    },
  };
  context.window = context;
  vm.runInNewContext(script, context);
  assert.equal(posted.length, 1);
  return posted[0]!.results;
}

test('the small parser builds what the checks read', () => {
  const doc = parse(
    '<html lang="ar"><head><title>T</title></head><body><!-- c --><p>A <b>b</b></p><img src="x" alt=""></body></html>',
  );
  assert.equal(doc.getElementsByTagName('html')[0]!.getAttribute('lang'), 'ar');
  assert.equal(doc.getElementsByTagName('title')[0]!.textContent, 'T');
  assert.equal(doc.getElementsByTagName('b').length, 1);
  assert.equal(doc.getElementsByTagName('img')[0]!.getAttribute('alt'), '');
});

test('attribute-value and comment-count in the interpreter', () => {
  const markup =
    '<!-- one --><p class=" Note  ">a</p><p class="note">b</p><!-- two -->';
  const results = run('html.assignment-10', markup);
  // class="note" twice (trimmed, lowercased); id="intro" missing.
  assert.deepEqual(
    results.map((r) => r.passed),
    [false, true, true],
  );
  assert.deepEqual(
    run('html.assignment-03', markup).map((r) => r.passed),
    [true, false, true, true],
  );
  assert.deepEqual(
    run('html.assignment-04', '<p>a</p><p>b</p>').map((r) => r.passed),
    [true, false, true],
  );
});

const htmlTasks = assignmentTaskCatalog.tasks.filter((t) =>
  t.assignmentKey.startsWith('html.'),
);
const missed = (assignmentKey: string, markup: string) =>
  run(assignmentKey, markup)
    .filter((r) => !r.passed)
    .map((r) => r.id);

test('a class criterion matches one class of several, never a part of one', () => {
  assert.deepEqual(
    missed(
      'html.assignment-10',
      '<p id="intro">a</p><p class="note big">b</p><p class="big\n note">c</p>',
    ),
    [],
  );
  assert.deepEqual(
    missed(
      'html.assignment-18',
      '<div class="card big"><h3>A</h3><p>b</p></div>',
    ),
    [],
  );
  assert.deepEqual(
    missed(
      'html.assignment-20',
      '<div class="big header">a</div><div class="content wide">b</div><div class="footer dark">c</div>',
    ),
    [],
  );
  assert.deepEqual(
    missed(
      'html.assignment-18',
      '<div class="cardboard my-card"><h3>A</h3><p>b</p></div>',
    ),
    ['html-18-card'],
  );
  // Any other attribute is still compared whole.
  assert.deepEqual(
    missed(
      'html.assignment-10',
      '<p id="intro two">a</p><p class="note">b</p><p class="note">c</p>',
    ),
    ['html-10-id-intro'],
  );
});

test('a tag the learner left open fails, though the browser closes it', () => {
  const page = (body: string) =>
    `<html lang="en"><head><title>T</title></head><body>${body}</body></html>`;
  assert.deepEqual(
    missed('html.assignment-02', page('<p>a <b>b</b></p><p>c</p>')),
    [],
  );
  assert.deepEqual(
    missed('html.assignment-02', page('<p>a <b>b</p><p>c</p>')),
    ['html-02-tags-closed'],
  );
});

test('tagsClosed reads the code as typed', () => {
  for (const good of [
    '',
    'a < b and <3',
    '<!doctype html><P>a<br>b<img src="x"/><hr /></p>',
    '<!-- <b> --><!--><p title="a > b" id=\'x>y\'>c</p >',
    "<p title=it's>a</p>",
    '<title>a <b> c</title><textarea><p></textarea>',
    '<svg><path d="M0 0"/></svg><ul><li>a</li></ul>',
    '<p>a</p></b>',
  ])
    assert.equal(tagsClosed(good), true, good);
  for (const bad of [
    '<b>',
    '<b/>',
    '<p>a<p>',
    '<b>a',
    '<b>a</b',
    '<b',
    '<p><b>a</p></b>',
    '<ul><li>a<li>b</ul>',
    '<!-- a',
    '<title>a',
    '<p title="a>b</p>',
  ])
    assert.equal(tagsClosed(bad), false, bad);
});

test('#25 counts named fields only: buttons need no name and are not fields', () => {
  const form = (fields: string) =>
    missed(
      'html.assignment-25',
      `<form action="/go" method="post">${fields}</form>`,
    );
  const two = '<input name="user"><input type="email" name="mail">';
  for (const good of [
    `${two}<input type="submit" value="Send">`,
    `${two}<input type="reset"><input type="image" src="a.png"><input type="BUTTON"><button>Go</button>`,
    '<input name="user"><textarea name="message"></textarea>',
    '<select name="city"><option>Cairo</option></select><input name="user">',
  ])
    assert.deepEqual(form(good), [], good);
  for (const bad of [
    '',
    '<input name="user">',
    '<input name="user"><input type="submit" name="go">',
    '<input name="user"><input name=" ">',
    `${two}<input type="text">`,
  ])
    assert.deepEqual(form(bad), ['html-25-named-fields'], bad);
  assert.deepEqual(
    missed(
      'html.assignment-25',
      `<form action="/go" method="post"></form>${two}`,
    ),
    ['html-25-named-fields'],
    'fields outside the form',
  );
});

test('#3: the starter plus one comment of the learner still misses the two comments', () => {
  const { starter } = assignmentTaskCatalog.tasks.find(
    (t) => t.assignmentKey === 'html.assignment-03',
  )!;
  const add = (body: string) =>
    missed(
      'html.assignment-03',
      starter.html.replace('</body>', `${body}</body>`),
    );
  const rest = '<h1>A</h1><p>b</p><!-- the heading -->';
  assert.deepEqual(add(rest), ['html-03-two-comments']);
  assert.deepEqual(add(`${rest}<!-- the text -->`), []);
});

test('every HTML task has a reference solution that meets every criterion', () => {
  for (const { assignmentKey } of htmlTasks) {
    const solution = htmlAssignmentSolutions[assignmentKey];
    assert.ok(solution, `${assignmentKey} has a reference solution`);
    const failed = run(assignmentKey, solution)
      .filter((r) => !r.passed)
      .map((r) => r.id);
    assert.deepEqual(failed, [], `${assignmentKey} reference`);
  }
  assert.equal(Object.keys(htmlAssignmentSolutions).length, htmlTasks.length);
});

test('every HTML starter misses at least one criterion', () => {
  for (const { assignmentKey, starter } of htmlTasks) {
    const results = run(assignmentKey, starter.html);
    assert.ok(
      results.some((r) => !r.passed),
      `${assignmentKey} starter meets every criterion`,
    );
  }
});
