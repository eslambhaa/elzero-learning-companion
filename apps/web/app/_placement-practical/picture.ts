// Pictures inside a placement question (#41): what a piece of CSS looks like,
// drawn as SVG from a short list of shapes. A question holds one as
//   ![what a screen reader says](pic:300x160;r 10 10 80 40 8 #3b82f6;…)
// on a line of its own or as a whole choice ("A) ![…](pic:…)"), so the
// server's shuffle moves it with its letter. The list carries positions, sizes
// and colours only, never the CSS that made it: everything here reaches the
// learner's browser. Anything that does not parse gives null, and the page
// shows the words instead.
//
// Shapes, separated by ";", fields by spaces, lengths in pixels:
//   r x y w h radius fill            a box; radius is one number or tl/tr/br/bl
//   n x y w h radius top/right/bottom/left fill   a border inside that box
//   l x y w h radius angle c1 c2 …   a box with a linear gradient (CSS angle)
//   o x y w h radius c1 c2 …         a box with a centred radial gradient
//   p fill x y x y x y …             a polygon
//   t x y size weight fill length text   a line of text from x, baseline y
//   k x y w h radius … e             what stands between is clipped to the box
// Before a shape: "b n" blurs it, "a n" sets its opacity, "m a b c d e f"
// transforms it.

export type PictureNode = {
  tag: string;
  attrs: Record<string, string | number>;
  children?: PictureNode[];
  text?: string;
};
export type Picture = { width: number; height: number; nodes: PictureNode[] };

const NUMBER = /^-?\d{1,4}(\.\d{1,3})?$/;
const COLOUR = /^#[0-9a-f]{6}$/;
const MAX_SHAPES = 200;

class Unreadable extends Error {}
const number = (field: string | undefined): number => {
  if (field === undefined || !NUMBER.test(field)) throw new Unreadable();
  return Number(field);
};
const size = (field: string | undefined): number => {
  const value = number(field);
  if (value < 0) throw new Unreadable();
  return value;
};
const colour = (field: string | undefined): string => {
  if (field === undefined || !COLOUR.test(field)) throw new Unreadable();
  return field;
};
const round = (value: number) => Math.round(value * 100) / 100;

type Four = [number, number, number, number];
const four = (field: string | undefined): Four => {
  const parts = (field ?? '').split('/').map(size);
  if (parts.length === 1) return [parts[0]!, parts[0]!, parts[0]!, parts[0]!];
  if (parts.length !== 4) throw new Unreadable();
  return parts as Four;
};

/** The outline of a box with four corner radii, clockwise. */
function outline(
  x: number,
  y: number,
  w: number,
  h: number,
  [tl, tr, br, bl]: Four,
): string {
  const arc = (r: number, toX: number, toY: number) =>
    r > 0 ? `A${r} ${r} 0 0 1 ${round(toX)} ${round(toY)}` : '';
  return [
    `M${round(x + tl)} ${y}H${round(x + w - tr)}`,
    arc(tr, x + w, y + tr),
    `V${round(y + h - br)}`,
    arc(br, x + w - br, y + h),
    `H${round(x + bl)}`,
    arc(bl, x, y + h - bl),
    `V${round(y + tl)}`,
    arc(tl, x + tl, y),
    'Z',
  ].join('');
}

const stops = (colours: string[]): PictureNode[] => {
  if (colours.length < 2) throw new Unreadable();
  return colours.map((value, i) => ({
    tag: 'stop',
    attrs: {
      offset: round(i / (colours.length - 1)),
      stopColor: colour(value),
    },
  }));
};

/** Reads a picture; `id` makes the ids inside it unique on the page. */
export function readPicture(spec: string, id: string): Picture | null {
  try {
    return read(spec, id);
  } catch (error) {
    if (error instanceof Unreadable) return null;
    throw error;
  }
}

function read(spec: string, id: string): Picture {
  const [canvas = '', ...shapes] = spec.split(';');
  const measured = /^(\d{1,4})x(\d{1,4})$/.exec(canvas);
  if (!measured || shapes.length === 0 || shapes.length > MAX_SHAPES)
    throw new Unreadable();
  const nodes: PictureNode[] = [];
  const open: PictureNode[][] = [nodes];
  let ids = 0;
  const nextId = () => `${id}-${(ids += 1)}`;
  let extra: Record<string, string | number> = {};
  const add = (node: PictureNode) => {
    open.at(-1)!.push({ ...node, attrs: { ...node.attrs, ...extra } });
    extra = {};
  };
  const define = (node: PictureNode) => {
    open.at(-1)!.push({ tag: 'defs', attrs: {}, children: [node] });
  };
  for (const shape of shapes) {
    const [kind, ...f] = shape.split(' ');
    const box = () => ({
      x: number(f[0]),
      y: number(f[1]),
      w: size(f[2]),
      h: size(f[3]),
      radii: four(f[4]),
    });
    if (kind === 'b') {
      const filter = nextId();
      define({
        tag: 'filter',
        attrs: {
          id: filter,
          x: '-50%',
          y: '-50%',
          width: '200%',
          height: '200%',
          colorInterpolationFilters: 'sRGB',
        },
        children: [
          { tag: 'feGaussianBlur', attrs: { stdDeviation: size(f[0]) } },
        ],
      });
      extra.filter = `url(#${filter})`;
    } else if (kind === 'a') {
      extra.opacity = size(f[0]);
    } else if (kind === 'm') {
      if (f.length !== 6) throw new Unreadable();
      extra.transform = `matrix(${f.map(number).join(' ')})`;
    } else if (kind === 'r') {
      const { x, y, w, h, radii } = box();
      add({
        tag: 'path',
        attrs: { d: outline(x, y, w, h, radii), fill: colour(f[5]) },
      });
    } else if (kind === 'n') {
      const { x, y, w, h, radii } = box();
      const [top, right, bottom, left] = four(f[5]);
      const [tl, tr, br, bl] = radii;
      const inner = outline(
        x + left,
        y + top,
        Math.max(0, w - left - right),
        Math.max(0, h - top - bottom),
        [
          Math.max(0, tl - Math.max(top, left)),
          Math.max(0, tr - Math.max(top, right)),
          Math.max(0, br - Math.max(bottom, right)),
          Math.max(0, bl - Math.max(bottom, left)),
        ],
      );
      add({
        tag: 'path',
        attrs: {
          d: outline(x, y, w, h, radii) + inner,
          fill: colour(f[6]),
          fillRule: 'evenodd',
        },
      });
    } else if (kind === 'l') {
      const { x, y, w, h, radii } = box();
      const angle = (number(f[5]) * Math.PI) / 180;
      const reach =
        (Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle))) / 2;
      const dx = Math.sin(angle) * reach;
      const dy = -Math.cos(angle) * reach;
      const [cx, cy] = [x + w / 2, y + h / 2];
      const gradient = nextId();
      define({
        tag: 'linearGradient',
        attrs: {
          id: gradient,
          gradientUnits: 'userSpaceOnUse',
          x1: round(cx - dx),
          y1: round(cy - dy),
          x2: round(cx + dx),
          y2: round(cy + dy),
        },
        children: stops(f.slice(6)),
      });
      add({
        tag: 'path',
        attrs: { d: outline(x, y, w, h, radii), fill: `url(#${gradient})` },
      });
    } else if (kind === 'o') {
      const { x, y, w, h, radii } = box();
      const gradient = nextId();
      // The CSS default: an ellipse that reaches the farthest corner.
      define({
        tag: 'radialGradient',
        attrs: {
          id: gradient,
          gradientUnits: 'userSpaceOnUse',
          cx: 0,
          cy: 0,
          r: 1,
          gradientTransform: `translate(${round(x + w / 2)} ${round(y + h / 2)}) scale(${round((w / 2) * Math.SQRT2)} ${round((h / 2) * Math.SQRT2)})`,
        },
        children: stops(f.slice(5)),
      });
      add({
        tag: 'path',
        attrs: { d: outline(x, y, w, h, radii), fill: `url(#${gradient})` },
      });
    } else if (kind === 'p') {
      const points = f.slice(1).map(number);
      if (points.length < 6 || points.length % 2) throw new Unreadable();
      add({
        tag: 'polygon',
        attrs: { points: points.join(' '), fill: colour(f[0]) },
      });
    } else if (kind === 't') {
      const text = f.slice(6).join(' ');
      if (text === '') throw new Unreadable();
      add({
        tag: 'text',
        attrs: {
          x: number(f[0]),
          y: number(f[1]),
          fontSize: size(f[2]),
          fontWeight: size(f[3]),
          fill: colour(f[4]),
          textLength: size(f[5]),
        },
        text,
      });
    } else if (kind === 'k') {
      const { x, y, w, h, radii } = box();
      const clip = nextId();
      define({
        tag: 'clipPath',
        attrs: { id: clip },
        children: [{ tag: 'path', attrs: { d: outline(x, y, w, h, radii) } }],
      });
      const children: PictureNode[] = [];
      add({ tag: 'g', attrs: { clipPath: `url(#${clip})` }, children });
      open.push(children);
    } else if (kind === 'e' && open.length > 1) {
      open.pop();
    } else throw new Unreadable();
  }
  if (open.length !== 1) throw new Unreadable();
  return {
    width: Number(measured[1]),
    height: Number(measured[2]),
    nodes,
  };
}
