// Reference solutions of the CSS on-platform exercises (css-assignments.ts in
// @elzero/shared). Test fixtures only: nothing in the app imports this file,
// so it is never shipped. Our own code for our own exercises.
// e2e/exercises/css-assignments.spec.ts runs each one through the real check
// document in a browser: it meets every criterion of its assignment, and
// each starter misses at least one.
export type CssSolution = { css: string; html?: string };

const s = (n: number, css: string, html?: string): [string, CssSolution] => [
  `css.assignment-${String(n).padStart(2, '0')}`,
  html === undefined ? { css } : { css, html },
];

export const cssAssignmentSolutions: Record<string, CssSolution> =
  Object.fromEntries([
    s(1, 'h1 { color: blue; } p { color: green; }'),
    s(2, '.note { background-color: yellow; color: navy; }'),
    s(3, '#main-title { color: tomato; font-size: 40px; }'),
    s(
      4,
      '.user-card { color: white; background: teal; } .user-name { color: gold; }',
      '<div class="user-card"><h3 class="user-name">Mona Ali</h3><p>Front-end student</p></div>',
    ),
    s(5, '.box { width: 200px; height: 100px; background: orange; }'),
    s(6, '.text { color: purple; } .big { font-size: 30px; }'),
    s(7, '.hero { background: navy url("stars.png") no-repeat; }'),
    s(
      8,
      '.cover { background-position: center; background-size: cover; background-attachment: fixed; }',
    ),
    s(9, '.card { padding: 20px 40px; }'),
    s(10, '.first { margin-bottom: 50px; } .second { margin-left: 80px; }'),
    s(
      11,
      '.box { border: 3px solid red; border-bottom-style: dashed; outline: 2px solid black; }',
    ),
    s(
      12,
      '.item { display: inline-block; width: 90px; } .gone { display: none; } .ghost { visibility: hidden; }',
    ),
    s(13, 'h2, h3, h4 { color: teal; } .menu a { color: crimson; }'),
    s(
      14,
      '.box { width: 250px; height: 80px; overflow-x: hidden; overflow-y: auto; }',
    ),
    s(15, '.title { color: navy; text-shadow: 2px 2px 4px gray; }'),
    s(
      16,
      '.one { text-align: center; } .two { text-align: right; } .three { text-align: justify; }',
    ),
    s(
      17,
      'a { text-decoration: none; } .old { text-decoration: line-through; } .shout { text-transform: uppercase; }',
    ),
    s(
      18,
      '.wide { letter-spacing: 5px; line-height: 40px; } .short { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    ),
    s(
      19,
      '.parent { color: purple; border: 2px solid black; } .parent p { border: inherit; }',
    ),
    s(
      20,
      'html { font-size: 20px; } body { font-family: Arial, sans-serif; } h1 { font-size: 2rem; }',
    ),
    s(
      21,
      '.quote { font-style: italic; } .name { font-variant: small-caps; } .strong { font-weight: 700; } .button { cursor: pointer; }',
    ),
    s(
      22,
      '.side { float: left; } .main { float: right; } .footer { clear: both; }',
    ),
    s(23, '.content { width: calc(100% - 200px); } .faded { opacity: 0.5; }'),
    s(
      24,
      '.card { position: relative; } .badge { position: absolute; top: 10px; right: 10px; }',
    ),
    s(
      25,
      '.front { position: relative; z-index: 2; } .back { position: relative; z-index: 1; }',
    ),
    s(26, '.menu { list-style: none; } .ideas { list-style: square inside; }'),
    s(
      27,
      'table { border-collapse: collapse; } th, td { border: 1px solid black; padding: 10px; }',
    ),
    s(
      28,
      '.button { background-color: teal; } .button:hover { background-color: navy; }',
    ),
    s(
      29,
      '.story::first-letter { font-size: 50px; } .story::selection { background: gold; }',
    ),
    s(30, '.required::after { content: "*"; color: red; }'),
    s(
      31,
      '.title::before { content: ""; display: block; width: 60px; height: 4px; background: tomato; }',
    ),
    s(32, '.avatar { width: 120px; height: 120px; border-radius: 50%; }'),
    s(
      33,
      '.card { border-radius: 12px; box-shadow: 0 4px 10px gray; } .pressed { box-shadow: inset 0 2px 6px gray; }',
    ),
    s(
      34,
      '.panel { width: 300px; padding: 20px; border: 5px solid black; box-sizing: border-box; }',
    ),
    s(
      35,
      '.box { background: gold; transition: background-color 0.3s; } .box:hover { background-color: teal; }',
    ),
    s(36, '.alert { color: red !important; } .box { margin: 30px 0; }'),
    s(
      37,
      ':root { --main-color: teal; --text-color: white; } .card { background: var(--main-color); color: var( --text-color ); }',
    ),
    s(38, '.list { display: flex; flex-direction: column; gap: 15px; }'),
    s(
      39,
      '.header { display: flex; justify-content: space-between; align-items: center; }',
    ),
    s(
      40,
      '.stage { display: flex; justify-content: center; align-items: center; }',
    ),
    s(
      41,
      '.gallery { display: flex; flex-wrap: wrap; align-content: space-between; }',
    ),
    s(
      42,
      '.row { display: flex; } .main { flex-grow: 1; } .side { flex-shrink: 0; order: -1; }',
    ),
    s(
      43,
      '.team { display: flex; } .member { flex-basis: 100px; } .leader { align-self: flex-end; }',
    ),
    s(44, '.photo { filter: grayscale(100%); } .photo:hover { filter: none; }'),
    s(
      45,
      '.banner { background: linear-gradient(to right, navy, teal); } .disabled { pointer-events: none; } input { caret-color: red; }',
    ),
    s(46, '.grid { display: grid; grid-template-columns: repeat(3, 1fr); }'),
    s(
      47,
      '.grid { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 100px 50px; gap: 20px 10px; }',
    ),
    s(
      48,
      '.grid { display: grid; grid-template-columns: 80px 80px; justify-content: center; align-content: center; }',
    ),
    s(
      49,
      '.page { display: grid; grid-template-areas: "head head" "side main" "foot foot"; } .head { grid-area: head; } .side { grid-area: side; } .main { grid-area: main; } .foot { grid-area: foot; }',
    ),
    s(
      50,
      '.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); } .wide { grid-column: span 2; }',
    ),
    s(
      51,
      '.card { transition: transform 0.3s; } .card:hover { transform: scale(1.2); }',
    ),
    s(
      52,
      '.quarter { transform: rotate(90deg); } .tilted { transform: rotate(-10deg); }',
    ),
    s(
      53,
      '.box { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); }',
    ),
    s(
      54,
      '.label { transform: skewX(-20deg); } .text { transform: skewX(20deg); }',
    ),
    s(55, '.box { transform: matrix(2, 0, 0, 2, 30, 10); }'),
    s(56, '.hand { transform: rotate(45deg); transform-origin: left; }'),
    s(
      57,
      '.scene { perspective: 600px; } .card { transform: rotateY(45deg); }',
    ),
    s(
      58,
      '.flip { transform-style: preserve-3d; transition: transform 1s; } .face { backface-visibility: hidden; } .back { transform: rotateY(180deg); } .flip:hover { transform: rotateY(180deg); }',
    ),
    s(
      59,
      '@keyframes paint { from { background-color: red; } to { background-color: blue; } } .box { animation: paint 3s; }',
    ),
    s(
      60,
      '@keyframes spin { to { transform: rotate(360deg); } } .spinner { animation: spin 1s linear infinite; }',
    ),
    s(
      61,
      '@keyframes bounce { from { margin-left: 0; } to { margin-left: 200px; } } .ball { animation: bounce 2s ease 1s infinite alternate; } .ball:hover { animation-play-state: paused; }',
    ),
    s(62, '.box > p { color: red; }'),
    s(63, 'h2 + p { color: teal; } .start ~ li { background-color: orange; }'),
    s(
      64,
      'input[type="email"] { background-color: yellow; } a[target="_blank"] { color: green; }',
    ),
    s(
      65,
      'li:nth-child(even) { background: gold; } li:first-child, li:last-child { font-weight: bold; }',
    ),
    s(66, '.card:not(.active) { opacity: 0.5; }'),
    s(
      67,
      'input:checked + label { color: green; } input:disabled { background-color: gray; }',
    ),
    s(
      68,
      '.article p:first-of-type { color: purple; } .box:empty { display: none; }',
    ),
    s(
      69,
      'input:focus { border-color: teal; outline: none; } input::placeholder { color: crimson; }',
    ),
    s(70, '@media (max-width: 600px) { .sidebar { display: none; } }'),
    s(
      71,
      '.cards { display: grid; } @media (width >= 768px) { .cards { grid-template-columns: repeat(3, 1fr); } }',
    ),
    s(
      72,
      '.menu { display: flex; } @media (max-width: 500px) { .menu { flex-direction: column; } } @media (prefers-color-scheme: dark) { body { background: black; } }',
    ),
    s(
      73,
      '.d-flex { display: flex; } .p-20 { padding: 20px; } .c-white { color: white; }',
    ),
    s(
      74,
      'h2 { font-size: initial; } a { color: inherit; } .plain { border: unset; }',
    ),
  ]);
