import { expect, test, type Page } from '@playwright/test';
import { DOMParser } from 'linkedom';
import {
  checkProject,
  type Criterion,
  type FrameResult,
  type FrameRun,
  type ProjectCheck,
} from '../../apps/web/app/_placement-project/project-checks';
import type { ProjectFile } from '../../apps/web/app/_placement-project/project-files';
import {
  buildReact,
  isReactProject,
  type ReactBuild,
} from '../../apps/web/app/_placement-project/project-react';
import {
  projectDocument,
  projectSandbox,
} from '../../apps/web/app/_placement-project/project-frame';
import { newNonce } from '../../apps/web/app/check-runner';

// A placement project's closed frame in a real browser: the layout checks, the
// plays of a script, and what a page may not do. The site below is made up for
// this test; the real projects and their checks are not in the repository.

type Site = Record<string, string>;
const filesOf = (site: Site): ProjectFile[] =>
  Object.entries(site).map(([name, text]) => ({ name, text }));

function openFrame(page: Page, site: Site, run: FrameRun, react?: ReactBuild) {
  return page.evaluate(
    ({ srcdoc, sandbox, width, checks }) =>
      new Promise<FrameResult[] | null>((resolve) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', sandbox);
        frame.style.cssText = `border:0;width:${width}px;height:800px`;
        const end = setTimeout(() => settle(null), 12_000);
        const settle = (results: FrameResult[] | null) => {
          clearTimeout(end);
          window.removeEventListener('message', onMessage);
          frame.remove();
          resolve(results);
        };
        const onMessage = (event: MessageEvent) => {
          if (!frame.contentWindow || event.source !== frame.contentWindow[0])
            return;
          if (event.data?.type === 'elzero-project-ready')
            (event.source as Window).postMessage(
              { type: 'elzero-project-task', do: 'check', run: 'one', checks },
              '*',
            );
          else if (event.data?.type === 'elzero-project')
            settle(event.data.results);
        };
        window.addEventListener('message', onMessage);
        frame.srcdoc = srcdoc;
        document.body.append(frame);
      }),
    {
      srcdoc: projectDocument(
        filesOf(site),
        run.page,
        newNonce(),
        react,
        run.server,
      ),
      sandbox: projectSandbox(filesOf(site)),
      width: run.width,
      checks: run.checks,
    },
  );
}
const rubricOf = (checks: Record<string, ProjectCheck[]>) =>
  Object.entries(checks).map(
    ([key, list]) => ({ key, observation: key, checks: list }) as Criterion,
  );
async function missed(
  page: Page,
  site: Site,
  checks: Record<string, ProjectCheck[]>,
) {
  const files = filesOf(site);
  const react = isReactProject(files) ? await buildReact(files) : undefined;
  const outcomes = await checkProject(
    files,
    rubricOf(checks),
    (html) =>
      new DOMParser().parseFromString(html, 'text/html') as unknown as Document,
    (run) => openFrame(page, site, run, react),
  );
  expect(Object.values(outcomes)).not.toContain('unknown');
  return Object.keys(outcomes).filter((key) => outcomes[key] === 'missed');
}

const pageOf = (file: string, main: string) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${file}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header><a class="logo" href="index.html">Harbour</a>
    <nav><a ${file === 'index.html' ? 'class="active" ' : ''}href="index.html">Home</a> <a ${file === 'boats.html' ? 'class="active" ' : ''}href="boats.html">Boats</a></nav>
  </header>
  <main>${main}</main>
  <footer><ul><li><a href="https://example.com/a">A</a></li><li><a href="https://example.com/b">B</a></li></ul></footer>
</body>
</html>`;
const html: Site = {
  'index.html': pageOf(
    'index.html',
    `<section class="hero"><h1>Harbour</h1><p>Boats for a day.</p><a class="button" href="boats.html">See the boats</a></section>
     <section id="map"><img src="map.png" alt="A map"><div class="words"><h2>Where</h2><p>At the pier.</p></div></section>`,
  ),
  'boats.html': pageOf(
    'boats.html',
    `<h1>Boats</h1><div class="boats">${Array.from({ length: 6 }, (_, i) => `<article class="boat">${i === 0 ? '<span class="mark">New</span>' : ''}<h2>Boat ${i}</h2><p class="line"><span class="name">Price</span> <span class="price">${i}0</span></p></article>`).join('')}</div>
     <form id="ask"><label>Name <input name="name"></label><textarea name="text" aria-label="Text"></textarea><button>Send</button></form>
     <table><tr><th>Day</th><th>Hours</th></tr><tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr><tr><td>5</td><td>6</td></tr></table>`,
  ),
};
const boats = 'boats.html';
const on = (list: ProjectCheck[]) => list.map((c) => ({ page: boats, ...c }));
const checks: Record<string, ProjectCheck[]> = {
  variable: [{ kind: 'variable', uses: 2 }],
  reading: [{ kind: 'reading', at: 'body', min: 1.5, page: '*' }],
  header: [1000, 1200].map((width) => ({
    kind: 'ends',
    width,
    box: 'header',
    first: 'header .logo',
    rest: 'header nav a',
  })),
  stays: [
    {
      kind: 'style',
      at: 'header',
      property: 'position',
      is: ['sticky', 'fixed'],
    },
    { kind: 'style', at: 'header', property: 'top', is: ['0px'] },
  ],
  active: [
    {
      kind: 'differs',
      at: 'nav a.active',
      from: 'nav a:not(.active)',
      properties: ['color', 'background-color', 'text-decoration-line'],
    },
  ],
  hero: [
    { kind: 'size', at: '.hero', minHeight: 400 },
    { kind: 'centered', at: '.hero h1', in: '.hero' },
    { kind: 'centered', at: '.hero p', in: '.hero' },
  ],
  button: [
    {
      kind: 'state',
      state: 'hover',
      at: '.button',
      properties: ['background-color', 'background'],
    },
    {
      kind: 'style',
      at: '.button',
      property: 'text-decoration-line',
      is: ['none'],
    },
  ],
  sides: [
    {
      kind: 'beside',
      width: 1000,
      first: '#map img',
      second: '#map .words',
    },
    { kind: 'below', width: 375, first: '#map img', second: '#map .words' },
  ],
  row: on([{ kind: 'row', width: 1000, at: '.boat', count: 3, gap: 20 }]),
  tablet: on([{ kind: 'columns', width: 768, at: '.boat', count: 2 }]),
  phone: on([{ kind: 'column', width: 375, at: '.boat' }]),
  mark: on([
    { kind: 'style', at: '.mark', property: 'position', is: ['absolute'] },
    { kind: 'corner', at: '.mark', in: '.boat' },
  ]),
  hover: on([
    { kind: 'hover', at: '.boat', properties: ['transform', 'top'] },
    {
      kind: 'style',
      at: '.boat',
      property: 'transition-duration',
      min: 0.01,
    },
  ]),
  line: on([
    {
      kind: 'ends',
      width: 1000,
      box: 'form',
      first: 'form label',
      rest: 'form button',
    },
  ]),
  fields: on([
    { kind: 'fills', at: '#ask textarea', in: '#ask' },
    {
      kind: 'state',
      state: 'focus',
      at: '#ask textarea, #ask input',
      properties: ['outline', 'border-color'],
    },
  ]),
  stripes: on([
    {
      kind: 'any',
      of: ['tr:nth-child(even)', 'tr:nth-child(even) td'].map((at) => ({
        kind: 'differs',
        at,
        from: `${at.replace('even', 'odd')}:not(:has(th))`,
        properties: ['background-color'],
      })),
    },
  ]),
  footer: [
    { kind: 'columns', at: 'footer li', count: 2 },
    { kind: 'nodots', at: 'footer li' },
  ],
  sideways: [{ kind: 'fits', width: 375, page: '*' }],
};
// The last form line is laid out on purpose: the label at one end, the button
// at the other, the text field above them.
const shared = `
#ask { display: grid; grid-template-columns: auto auto; justify-content: space-between; align-items: center; padding: 10px }
#ask textarea { grid-column: 1 / -1; grid-row: 1; width: 100% }
#ask label { grid-row: 2 } #ask button { grid-row: 2 }
@supports (display: grid) { #ask { grid-template-columns: 1fr auto } #ask label { justify-self: start } }
#ask { justify-content: stretch }
#ask :focus { outline: 2px solid teal }`;
const grid = `:root { --main: teal }
* { box-sizing: border-box }
body { margin: 0; font-family: Arial, sans-serif; line-height: 1.6 }
header { position: sticky; top: 0; display: flex; justify-content: space-between; align-items: center; padding: 10px; background: white }
header .active { color: var(--main); font-weight: bold }
.hero { min-height: 420px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center }
.button { background: var(--main); color: white; padding: 10px; text-decoration: none }
.button:hover { background: black }
#map { display: grid; grid-template-columns: 1fr 1fr } #map img { width: 100% }
.boats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px }
.boat { position: relative; padding: 10px; border: 1px solid; transition: transform .3s }
.boat:hover { transform: translateY(-5px) }
.mark { position: absolute; top: 5px; right: 5px }
tr:nth-child(even) { background: #eee }
footer { border-top: 1px solid var(--main) } footer ul { list-style: none } footer li { display: inline-block }
@media (max-width: 900px) { .boats { grid-template-columns: 1fr 1fr } }
@media (max-width: 600px) { .boats, #map { grid-template-columns: 1fr } }
${shared}`;
// Nested rules, floats, a fixed header, ranges, inline blocks, no variable
// name in common.
const other = `html { --tint: rgb(0, 100, 100) } *, ::before, ::after { box-sizing: border-box }
body { margin: 0; padding-top: 90px; font: 16px/1.7 Tahoma, sans-serif }
header { position: fixed; inset: 0 0 auto; background: #fff; line-height: 50px; border-bottom: 1px solid var(--tint) }
.logo { float: left } nav { float: right; & a { display: inline-block; margin-left: 10px; &.active { background: #eee } } }
.hero { height: 60vh; padding-top: 100px; text-align: center; background: linear-gradient(#fff, var(--tint)) }
.button { display: inline-block; text-decoration: none; &:hover { background: #eee } }
#map::after, .boats::after { content: ''; display: block; clear: both }
#map img { display: block; max-width: 100% }
.boat { position: relative; top: 0; padding: 5px; margin-bottom: 20px; transition: .2s; &:hover { top: -4px } }
.mark { position: absolute; left: 0; top: 0 }
tr td { background: #fff } tr:nth-child(even) td { background: #ddd }
footer { overflow: hidden } footer li { float: left; margin-right: 20px } footer ul { padding: 0; list-style-type: none }
@media (min-width: 601px) { .boat { float: left; width: calc(50% - 10px) } .boat:nth-child(odd) { margin-right: 20px } }
@media (width >= 950px) {
  .boat, .boat:nth-child(odd) { width: calc((100% - 40px) / 3); margin-right: 20px } .boat:nth-child(3n) { margin-right: 0 }
  #map img { float: left; width: 45% } .words { float: right; width: 50% }
}
${shared}`;

test('two sites laid out in different ways meet every criterion', async ({
  page,
}) => {
  for (const [name, css] of Object.entries({ grid, other }))
    expect(
      await missed(page, { ...html, 'style.css': css }, checks),
      name,
    ).toEqual([]);
});

const wrong: [string, string | RegExp, string][] = [
  ['variable', /var\(--main\)/g, 'teal'],
  ['reading', 'line-height: 1.6', 'line-height: 1.2'],
  ['reading', 'font-family: Arial, sans-serif; ', ''],
  ['header', 'justify-content: space-between; align-items: center', ''],
  ['stays', 'position: sticky; top: 0;', ''],
  ['active', 'header .active { color: var(--main); font-weight: bold }', ''],
  ['hero', 'min-height: 420px', 'min-height: 200px'],
  ['hero', 'align-items: center; justify-content: center; text-align', 'x'],
  ['button', '.button:hover { background: black }', ''],
  ['button', '; text-decoration: none', ''],
  ['sides', '#map { display: grid; grid', '#map { grid'],
  ['row', 'gap: 20px', 'gap: 30px'],
  ['row', 'repeat(3, 1fr)', '2fr 1fr 1fr'],
  ['tablet', '{ .boats { grid-template-columns: 1fr 1fr }', '{'],
  ['phone', '.boats, #map', '#map'],
  ['mark', 'position: absolute;', ''],
  ['mark', 'position: relative; ', ''],
  ['hover', 'translateY(-5px)', 'translateY(5px)'],
  ['hover', '; transition: transform .3s', ''],
  ['fields', '#ask :focus { outline: 2px solid teal }', ''],
  ['fields', 'grid-row: 1; width: 100%', 'grid-row: 1; width: 50%'],
  ['stripes', 'tr:nth-child(even) { background: #eee }', ''],
  [
    'footer',
    'list-style: none } footer li { display: inline-block',
    '} footer li { float: left',
  ],
  ['footer', 'display: inline-block', ''],
  ['sideways', '#map img { width: 100% }', '#map img { width: 500px }'],
];
test('a wrong style misses its own criterion only', async ({ page }) => {
  test.setTimeout(120_000);
  for (const [key, from, to] of wrong) {
    const css = grid.replace(from, to);
    expect(css, key).not.toBe(grid);
    expect(
      await missed(page, { ...html, 'style.css': css }, checks),
      `${key}: ${String(from)}`,
    ).toEqual([key]);
  }
});

test('the style applies only through its link, and a script of an HTML and CSS project never runs', async ({
  page,
}) => {
  const site: Site = { ...html, 'style.css': grid };
  const color: Record<string, ProjectCheck[]> = {
    styled: [
      {
        kind: 'style',
        at: '.button',
        property: 'color',
        is: ['rgb(255, 255, 255)'],
      },
    ],
    untouched: [{ kind: 'visible', at: 'h1' }],
  };
  expect(await missed(page, site, color)).toEqual([]);
  expect(
    await missed(
      page,
      {
        ...site,
        'index.html': site['index.html']!.replace(/<link[^>]*>/, ''),
      },
      color,
    ),
  ).toEqual(['styled']);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  expect(
    await missed(
      page,
      {
        ...site,
        'index.html': site['index.html']!.replace(
          '<head>',
          '<head><meta http-equiv="refresh" content="0; url=https://example.com/meta"><script>document.documentElement.innerHTML = ""</script>',
        ).replace(
          '<h1>',
          '<iframe src="https://example.com/frame"></iframe><img src="x" onerror="document.body.remove()"><h1>',
        ),
      },
      color,
    ),
  ).toEqual([]);
  expect(asked.filter((url) => url.startsWith('http'))).toEqual([]);
});

const app: Site = {
  'index.html': `<!DOCTYPE html><html lang="en"><head><title>List</title><script src="script.js" defer></script></head><body>
<form id="add"><input id="what" required><button>Add</button></form>
<ul id="list"></ul><p id="total">٠</p><button id="toggle" type="button" onclick="hide()">Hide</button>
<div id="note" hidden>Saved</div><p id="late"></p></body></html>`,
  'script.js': `const list = document.querySelector('#list');
function hide() { list.style.display = list.style.display ? '' : 'none'; }
document.querySelector('#add').addEventListener('submit', (event) => {
  event.preventDefault();
  const item = document.createElement('li');
  item.textContent = document.querySelector('#what').value;
  list.append(item);
  document.querySelector('#what').value = '';
  document.querySelector('#total').textContent = list.children.length.toLocaleString('ar-EG');
  document.querySelector('#note').hidden = false;
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') list.replaceChildren(); });
setTimeout(() => { document.querySelector('#late').textContent = 'Later'; }, 300);`,
};
const add = (text: string) => [{ type: text, in: '#what' }, { submit: '#add' }];
const plays: Record<string, ProjectCheck[]> = {
  adds: [
    {
      kind: 'play',
      do: [...add('Milk'), ...add('Bread')],
      then: [
        { kind: 'count', at: '#list li', min: 2, max: 2 },
        { kind: 'text', at: '#list li:last-child', is: 'bread' },
        { kind: 'text', at: '#total', is: '2' },
        { kind: 'changed', at: '#total' },
        { kind: 'visible', at: '#note', is: true },
        { kind: 'value', at: '#what', is: '' },
      ],
    },
  ],
  required: [
    {
      kind: 'play',
      do: [{ submit: '#add button' }],
      then: [{ kind: 'count', at: '#list li', min: 0, max: 0 }],
    },
  ],
  hides: [
    {
      kind: 'play',
      do: [...add('Milk'), { click: '#toggle' }],
      then: [{ kind: 'visible', at: '#list', is: false }],
    },
  ],
  escape: [
    {
      kind: 'play',
      do: [...add('Milk'), { key: 'Escape', in: '#what' }],
      then: [{ kind: 'count', at: '#list li', min: 0, max: 0 }],
    },
  ],
  start: [
    {
      kind: 'load',
      then: [
        { kind: 'count', at: '#list li', min: 0, max: 0 },
        { kind: 'visible', at: '#note', is: false },
      ],
    },
  ],
  waits: [
    {
      kind: 'play',
      do: [{ wait: 500 }],
      then: [{ kind: 'text', at: '#late', is: 'Later' }],
    },
  ],
};
test('a project with a script is played like a visitor would', async ({
  page,
}) => {
  expect(await missed(page, app, plays)).toEqual([]);
  const wrongs: [string[], string, string][] = [
    [['adds'], "document.querySelector('#what').value = '';", ''],
    [['escape'], "event.key === 'Escape'", "event.key === 'Esc'"],
    [['waits'], '}, 300)', '}, 5000)'],
    // The form would load the page again.
    [['adds', 'hides', 'escape'], 'event.preventDefault();', ''],
  ];
  for (const [keys, from, to] of wrongs)
    expect(
      await missed(
        page,
        { ...app, 'script.js': app['script.js']!.replace(from, to) },
        plays,
      ),
      from,
    ).toEqual(keys);
  // Without its tag the script does not run.
  expect(
    await missed(
      page,
      {
        ...app,
        'index.html': app['index.html']!.replace(/<script.*?<\/script>/, ''),
      },
      plays,
    ),
  ).toEqual(['adds', 'hides', 'escape', 'waits']);
});

const screens: Site = {
  'index.html': `<!DOCTYPE html><html lang="en"><head><title>Rooms</title>
<link rel="stylesheet" href="style.css"><script src="script.js" type="module"></script></head><body>
<header><button data-screen="rooms">Rooms</button> <button data-screen="ask">Ask</button> <button id="dark">Dark</button></header>
<main><section class="screen" id="rooms"><div class="rooms"></div><button id="more">More</button><p id="extra">0</p></section>
<section class="screen" id="ask"><form><input name="who"><select name="room"><option value="">Pick</option></select>
<label class="pick"><input type="radio" name="stay" value="long">Long</label><p id="length"></p>
<button class="send">Send</button></form><p id="sent"></p></section></main></body></html>`,
  'style.css': `.screen { opacity: 1; transition: opacity 1s } .screen.off { display: none }
.rooms { display: grid; grid-template-columns: 1fr 1fr; gap: 20px }
.pick input { opacity: 0; position: absolute } form { padding: 10px }
form input[name="who"] { box-sizing: border-box; width: 100% }
body { background: white; color: black; transition: background-color 1s } body.dark { background: black; color: white }
@media (max-width: 600px) { .rooms { grid-template-columns: 1fr } }`,
  'script.js': `const rooms = [{ id: 1, name: 'Sea', times: ['10:00', '12:00'] }, { id: 2, name: 'Garden', times: ['12:00'] }, { id: 3, name: 'Tower', times: [] }];
const $ = (at) => document.querySelector(at), form = $('form');
const open = (id) => document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('off', s.id !== id));
for (const room of rooms) {
  $('.rooms').insertAdjacentHTML('beforeend', '<article class="room"><h2>' + room.name + '</h2>' + room.times.map((t) => '<button class="time">' + t + '</button>').join('') + '</article>');
  form.room.insertAdjacentHTML('beforeend', '<option value="' + room.id + '">' + room.name + '</option>');
}
open('rooms');
document.querySelectorAll('[data-screen]').forEach((b) => b.addEventListener('click', () => open(b.dataset.screen)));
$('.rooms').addEventListener('click', (e) => { if (e.target.matches('.time')) e.target.closest('.room').hidden = true; });
$('#more').onclick = () => { $('#extra').textContent = Number($('#extra').textContent) + 1; $('#more').disabled = $('#extra').textContent === '2'; };
$('#dark').onclick = () => document.body.classList.toggle('dark');
form.addEventListener('change', () => { $('#length').textContent = form.stay.value; $('.send').disabled = !form.room.value; });
$('.send').disabled = true;
form.addEventListener('submit', (e) => { e.preventDefault(); $('#sent').textContent = form.who.value; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') open('rooms'); });`,
};
const go = (screen: string) => ({ click: `[data-screen="${screen}"]` });
const played = (
  actions: object[],
  ...then: Record<string, unknown>[]
): ProjectCheck[] => [{ kind: 'play', do: actions, then }];
const shows = (at: string, is: boolean) => ({ kind: 'visible', at, is });
const visits: Record<string, ProjectCheck[]> = {
  starts: [
    {
      kind: 'load',
      then: [
        shows('#rooms', true),
        shows('#ask', false),
        { kind: 'list', at: '.room h2', contains: ['sea', 'garden', 'tower'] },
      ],
    },
  ],
  has: played([{ click: '.time', has: '12:00' }], {
    kind: 'list',
    at: '.room',
    contains: ['Garden', 'Tower'],
  }),
  // The first room is hidden by then, so the first visible time is another.
  seen: played([{ click: '.time' }, { click: '.time' }], {
    kind: 'list',
    at: '.room',
    contains: ['Tower'],
  }),
  hidden: played(
    [go('ask'), { key: 'Escape', in: 'body' }],
    shows('#rooms', true),
  ),
  disabled: played(
    [{ click: '#more' }, { click: '#more' }, { click: '#more' }],
    { kind: 'text', at: '#extra', is: '2' },
  ),
  unsent: played(
    [go('ask'), { type: 'Mona', in: '[name="who"]' }, { submit: 'form' }],
    { kind: 'count', at: '#sent:empty', min: 1 },
  ),
  sent: played(
    [
      go('ask'),
      { type: 'Mona', in: '[name="who"]' },
      { type: '2', in: '[name="room"]' },
      { submit: 'form' },
    ],
    { kind: 'text', at: '#sent', is: 'Mona' },
  ),
  // The radio itself is out of sight: its label is what a visitor presses.
  radio: played([go('ask'), { click: '[name="stay"]' }], {
    kind: 'count',
    at: '[name="stay"]:checked',
    min: 1,
  }),
  layout: [
    { kind: 'row', at: '.room', count: 2, gap: 20 },
    { kind: 'column', at: '.room', width: 375 },
    { kind: 'fits', width: 375 },
    { kind: 'fits', width: 375, after: [go('ask')] },
  ],
  after: [
    { kind: 'fills', at: '[name="who"]', in: 'form', after: [go('ask')] },
  ],
  dark: [
    {
      kind: 'restyled',
      at: 'body',
      properties: ['background-color', 'color'],
      after: [{ click: '#dark' }],
    },
  ],
};
test('one page with screens: actions reach what a visitor sees, and the layout is read after them', async ({
  page,
}) => {
  expect(await missed(page, screens, visits)).toEqual([]);
  // What a visitor cannot do or see does not count.
  expect(
    await missed(page, screens, {
      action: played([{ submit: 'form' }], shows('#rooms', true)),
      option: played(
        [go('ask'), { type: '9', in: '[name="room"]' }],
        shows('#ask', true),
      ),
      text: played([{ click: '.time', has: '13:00' }], shows('#rooms', true)),
      fewer: played([], { kind: 'list', at: '.room', contains: ['sea'] }),
      closed: [{ kind: 'fills', at: '[name="who"]', in: 'form' }],
      nothing: [{ kind: 'fits', width: 375, after: [{ click: '#none' }] }],
      same: [
        {
          kind: 'restyled',
          at: 'body',
          properties: ['background-color'],
          after: [go('ask')],
        },
      ],
    }),
  ).toEqual(['action', 'option', 'text', 'fewer', 'closed', 'nothing', 'same']);
});

test('a script reaches no network, no storage, no other page and not its own checks', async ({
  page,
}) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.route('**/*', (route) => route.abort());
  const heard = `const say = (id) => { const p = document.createElement('p'); p.id = id; p.textContent = id; document.body.append(p); };
addEventListener('message', (e) => say('told'), true);
fetch('https://example.com/fetch').catch(() => say('nofetch'));
try { localStorage.setItem('a', 'b'); } catch { say('nostorage'); }
try { parent.document; } catch { say('noparent'); }
try { top.document; } catch { say('notop'); }`;
  const state = (id: string, there: boolean): ProjectCheck[] => [
    {
      kind: 'play',
      do: [{ wait: 300 }],
      then: [
        { kind: 'count', at: `#${id}`, min: there ? 1 : 0, max: there ? 1 : 0 },
      ],
    },
  ];
  expect(
    await missed(
      page,
      { ...app, 'script.js': heard },
      {
        told: state('told', false),
        nofetch: state('nofetch', true),
        nostorage: state('nostorage', true),
        noparent: state('noparent', true),
        notop: state('notop', true),
      },
    ),
  ).toEqual([]);
  // A page that tries to leave gives no answer and asks for nothing outside.
  for (const leave of [
    "location.href = 'https://example.com/leave'",
    "window.open('https://example.com/open')",
    "document.body.innerHTML = '<a id=out href=\"https://example.com/link\">x</a>'; document.querySelector('#out').click()",
  ])
    await openFrame(
      page,
      { ...app, 'script.js': leave },
      { page: 'index.html', width: 800, checks: [plays.waits![0]!] },
    );
  expect(asked.filter((url) => url.startsWith('http'))).toEqual([]);
});

test('in the preview a link asks for its page and goes nowhere', async ({
  page,
}) => {
  const site: Site = { ...html, 'style.css': grid };
  const srcdoc = projectDocument(filesOf(site), 'index.html', newNonce());
  await page.setContent('<div id="log"></div>');
  await page.evaluate(
    ({ srcdoc, sandbox }) => {
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'elzero-project-open')
          document.querySelector('#log')!.textContent = event.data.href;
      });
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', sandbox);
      frame.style.cssText = 'width:1000px;height:700px';
      frame.srcdoc = srcdoc;
      document.body.append(frame);
    },
    { srcdoc, sandbox: projectSandbox(filesOf(site)) },
  );
  const inside = page.frameLocator('iframe').frameLocator('iframe');
  await inside.getByRole('link', { name: 'See the boats' }).click();
  await expect(page.locator('#log')).toHaveText('boats.html');
  await expect(inside.locator('h1')).toHaveText('Harbour');
});

// A React site of the same harbour: a list from data.json, a page for each
// boat, a form that sends, and a mark that a refresh keeps.
const react: Site = {
  'index.html': `<!DOCTYPE html>
<html lang="en">
<head><title>Harbour</title></head>
<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>
</html>`,
  'style.css':
    '.boats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; } .on { color: rgb(0, 128, 0); }',
  'data.json': '[{ "id": 1, "name": "Tern" }, { "id": 2, "name": "Gull" }]',
  'main.jsx': `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App.jsx';
import './style.css';
createRoot(document.getElementById('root')).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>);`,
  'App.jsx': `import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router';
import * as boats from './boats';

export default function App() {
  const [list, setList] = useState();
  const [error, setError] = useState(false);
  useEffect(() => {
    fetch('data.json')
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(setList)
      .catch(() => setError(true));
  }, []);
  return (
    <>
      <nav><NavLink to="/">Home</NavLink> <NavLink to="/ask">Ask</NavLink></nav>
      {!list && !error && <p className="loading">Wait</p>}
      {error && <p className="error">Sorry</p>}
      <Routes>
        <Route path="/" element={<boats.List list={list ?? []} />} />
        <Route path="/boats/:id" element={<Boat list={list ?? []} />} />
        <Route path="/ask" element={<Ask />} />
        <Route path="*" element={<h1>Nothing here</h1>} />
      </Routes>
    </>
  );
}
function Boat({ list }) {
  const { id } = useParams();
  const [on, setOn] = useState(localStorage.getItem('on') === id);
  const mark = () => { localStorage.setItem('on', id); setOn(true); };
  return <><h1>{list.find((b) => b.id === Number(id))?.name}</h1><button className={on ? 'on' : ''} onClick={mark}>Mark</button></>;
}
function Ask() {
  const name = useRef(null);
  const go = useNavigate();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (event) => {
    event.preventDefault();
    if (!value) return name.current.focus();
    setBusy(true);
    await fetch('/api/asks', { method: 'POST', body: JSON.stringify({ name: value }) });
    go('/boats/2');
  };
  return <form onSubmit={send} noValidate><label htmlFor="n">Name</label><input id="n" ref={name} value={value} onChange={(e) => setValue(e.target.value)} /><button disabled={busy}>Send</button></form>;
}`,
  'boats.jsx': `import { Link } from 'react-router';
export const List = ({ list }) => <><h1>Boats</h1><div className="boats">{list.map((b) => <article key={b.id}><h2>{b.name}</h2><Link to={'/boats/' + b.id}>More</Link></article>)}</div></>;`,
};
const names = { kind: 'list', at: 'article h2', contains: ['Tern', 'Gull'] };
const seen = (at: string, is = true) => ({ kind: 'visible', at, is });
const reactChecks: Record<string, ProjectCheck[]> = {
  draws: [{ kind: 'load', then: [names, seen('.loading, .error', false)] }],
  style: [{ kind: 'row', at: 'article', count: 2, gap: 20 }],
  narrow: [{ kind: 'fits', width: 375, after: [{ open: '/ask' }] }],
  slow: [{ kind: 'load', server: 'slow', then: [seen('.loading')] }],
  down: [{ kind: 'load', server: 'down', then: [seen('.error')] }],
  error: [{ kind: 'load', server: 'error', then: [seen('.error')] }],
  empty: [
    {
      kind: 'load',
      server: 'empty',
      then: [{ kind: 'count', at: 'article', max: 0 }, seen('.error', false)],
    },
  ],
  link: [
    {
      kind: 'play',
      do: [{ click: 'article a', nth: 2 }],
      then: [{ kind: 'text', at: 'h1', is: 'Gull' }],
    },
  ],
  address: [
    {
      kind: 'play',
      do: [{ open: '/boats/1' }],
      then: [{ kind: 'text', at: 'h1', is: 'Tern' }],
    },
  ],
  active: [
    { kind: 'count', at: 'nav .active', min: 1, max: 1, rendered: true },
  ],
  labelled: [
    { kind: 'labelled', at: 'form', rendered: true, after: [{ open: '/ask' }] },
  ],
  refresh: [
    {
      kind: 'play',
      do: [{ open: '/boats/2' }, { click: 'button' }, { reload: true }],
      then: [{ kind: 'count', at: 'button.on', min: 1 }],
    },
  ],
  focus: [
    {
      kind: 'play',
      do: [{ open: '/ask' }, { submit: 'form' }],
      then: [{ kind: 'focused', at: '#n' }],
    },
  ],
  busy: [
    {
      kind: 'play',
      do: [
        { open: '/ask' },
        { type: 'Nour', in: '#n' },
        { submit: 'form', wait: 5 },
      ],
      then: [{ kind: 'count', at: 'button:disabled', min: 1 }],
    },
  ],
  sends: [
    {
      kind: 'play',
      do: [
        { open: '/ask' },
        { type: 'Nour', in: '#n' },
        { submit: 'form' },
        { wait: 200 },
      ],
      then: [
        {
          kind: 'sent',
          method: 'POST',
          to: '/api/asks',
          has: { name: 'nour' },
        },
        { kind: 'text', at: 'h1', is: 'Gull' },
      ],
    },
  ],
};

test('a React project runs in the frame: its files, router, data, refresh and requests', async ({
  page,
}) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.setContent('<div></div>');
  expect(await missed(page, react, reactChecks)).toEqual([]);
  const without = {
    ...react,
    'App.jsx': react['App.jsx']!.replace(
      'if (!r.ok) throw',
      'if (r.none) throw',
    )
      .replace("localStorage.setItem('on', id);", '')
      .replace('name.current.focus()', 'undefined')
      .replace('disabled={busy}', '')
      .replace("'POST'", "'PUT'"),
    'main.jsx': react['main.jsx']!.replace("import './style.css';", ''),
  };
  expect(await missed(page, without, reactChecks)).toEqual([
    'style',
    'error',
    'refresh',
    'focus',
    'busy',
    'sends',
  ]);
  expect(asked.filter((url) => url.startsWith('http'))).toEqual([]);
});

test('a React page that draws late is looked at only once it is still', async ({
  page,
}) => {
  const late: Site = {
    ...react,
    'App.jsx': `import { useEffect, useState } from 'react';
export default function App() {
  const [data, setData] = useState([]);
  const [step, setStep] = useState(0);
  useEffect(() => { fetch('/data.json').then((r) => r.json()).then(setData); }, []);
  useEffect(() => {
    if (data.length === 0 || step === 6) return;
    const next = setTimeout(() => setStep(step + 1), 50);
    return () => clearTimeout(next);
  }, [data, step]);
  return <main><p>{step}</p>{step === 6 && <h1>Ready</h1>}</main>;
}`,
  };
  expect(
    await missed(page, late, {
      late: [
        {
          kind: 'play',
          do: [{ open: '/' }],
          then: [{ kind: 'text', at: 'h1', is: 'Ready' }],
        },
      ],
    }),
  ).toEqual([]);
});
