import assert from 'node:assert/strict';
import test from 'node:test';
import { readPicture, type PictureNode } from './_placement-practical/picture';

// Example shapes for these tests only: no question of the private bank.
const box = 'r 10 10 30 20 0 #ff0000';
const tags = (nodes: PictureNode[]): string[] =>
  nodes.flatMap((node) => [node.tag, ...tags(node.children ?? [])]);

test('#41: a picture reads its size and shapes', () => {
  const picture = readPicture(`100x60;${box}`, 'p');
  assert.deepEqual(picture, {
    width: 100,
    height: 60,
    nodes: [
      { tag: 'path', attrs: { d: 'M10 10H40V30H10V10Z', fill: '#ff0000' } },
    ],
  });
});

test('#41: rounded corners, borders, gradients, polygons, text and clips draw as SVG', () => {
  const picture = readPicture(
    [
      '100x60',
      'r 0 0 40 20 4/0/0/0 #ff0000',
      'n 0 0 40 20 0 2 #000000',
      'l 0 0 40 20 0 90 #ffffff #000000',
      'o 0 0 40 20 0 #ffffff #000000',
      'p #00ff00 0 0 10 0 5 10',
      't 5 50 12 400 #000000 30 two words',
      'k 0 0 20 20 0',
      box,
      'e',
    ].join(';'),
    'p',
  )!;
  assert.deepEqual(tags(picture.nodes), [
    'path',
    'path',
    'defs',
    'linearGradient',
    'stop',
    'stop',
    'path',
    'defs',
    'radialGradient',
    'stop',
    'stop',
    'path',
    'polygon',
    'text',
    'defs',
    'clipPath',
    'path',
    'g',
    'path',
  ]);
  assert.match(String(picture.nodes[0]!.attrs.d), /A4 4 0 0 1 4 0Z$/);
  assert.equal(
    picture.nodes.find((node) => node.tag === 'text')!.text,
    'two words',
  );
  // 90deg runs from the left edge to the right edge, as in CSS.
  const { x1, x2, y1, y2 } = picture.nodes[2]!.children![0]!.attrs;
  assert.deepEqual([x1, x2, y1, y2], [0, 40, 10, 10]);
});

test('#41: blur, opacity and transform belong to the next shape only', () => {
  const picture = readPicture(
    `100x60;b 3;a 0.5;m 1 0 0 1 5 5;${box};${box}`,
    'p',
  )!;
  const [first, second] = picture.nodes.filter((node) => node.tag === 'path');
  assert.deepEqual(
    [first!.attrs.filter, first!.attrs.opacity, first!.attrs.transform],
    ['url(#p-1)', 0.5, 'matrix(1 0 0 1 5 5)'],
  );
  assert.deepEqual(Object.keys(second!.attrs), ['d', 'fill']);
});

test('#41: anything else in a picture is refused, never drawn', () => {
  for (const spec of [
    '',
    '100x60',
    `100;${box}`,
    '100x60;z 1 2',
    '100x60;r 10 10 30 20 0 red',
    '100x60;r 10 10 30 20 0 url(#a)',
    '100x60;r 10 10 -30 20 0 #ff0000',
    '100x60;r 10 10 30 20 0 #ff0000" onload="x',
    '100x60;l 0 0 40 20 0 90 #ffffff',
    '100x60;p #00ff00 0 0 10 0',
    '100x60;t 5 50 12 400 #000000 30 ',
    `100x60;k 0 0 20 20 0;${box}`,
    `100x60;${box};e`,
    ['100x60', ...Array<string>(201).fill(box)].join(';'),
  ])
    assert.equal(readPicture(spec, 'p'), null, spec.slice(0, 60));
});
