import type { PlacementReviewDetail } from '@elzero/shared';
import { isPage, type ProjectFile } from './project-files';
import type { ReactServer } from './project-react';

// What the site can check of a placement project (#41). A criterion may carry
// checks: data written with the question, all of which must hold. The ones
// about the code as written are read here, from a document that never runs;
// the ones about layout or behaviour go to the closed frame
// (project-frame.ts). The outcome only suggests a tick: a reviewer decides.

export type ProjectCheck = Record<string, unknown> & { kind: string };
export type Criterion =
  PlacementReviewDetail['questions'][number]['rubric'][number];
export type Outcome = 'met' | 'missed' | 'unknown';
/** One closed frame: a page, a width and the checks that share them. */
export type FrameRun = {
  page: string;
  width: number;
  checks: ProjectCheck[];
  /** How a React project's own server answers (project-react.ts). */
  server?: ReactServer;
};
/** A frame answers true or false, or the page's markup for an 'html' check. */
export type FrameResult = boolean | string;

const defaultWidth = 1200;
const sourceKinds = new Set([
  'source',
  'count',
  'text',
  'attr',
  'each',
  'table',
  'labelled',
  'named',
  'order',
  'distinct',
  'same',
  'unique',
  'outline',
  'uses',
]);

const words = (value: unknown) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

function fieldsOf(root: ParentNode, at: string) {
  return [...root.querySelectorAll(at)].flatMap((form) =>
    [...form.querySelectorAll('input, select, textarea')].filter(
      (field) =>
        !/^(submit|button|reset|hidden|image)$/i.test(
          field.getAttribute('type') ?? '',
        ),
    ),
  );
}

type Read = {
  files: readonly ProjectFile[];
  page: (name: string) => Document;
};

// The code of a script without its comments and strings.
const bareCode = (code: string) =>
  code.replace(
    /\/\*[^]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g,
    ' ',
  );

function readSource(check: ProjectCheck, name: string, read: Read): boolean {
  const c = check as Record<string, never> & { kind: string };
  const page = read.page(name);
  const all = (at: string) => [...page.querySelectorAll(at)];
  const every = (test: (element: Element) => boolean) => {
    const found = all(c.at);
    return found.length > 0 && found.every(test);
  };
  switch (c.kind) {
    case 'source': {
      const text = read.files.find((file) => file.name === name)?.text ?? '';
      return words(text.replace(/^\s*(?:<!--[^]*?-->\s*)+/, '')).startsWith(
        c.starts,
      );
    }
    case 'count': {
      const found = all(c.at).length;
      return found >= (c.min ?? 0) && found <= (c.max ?? Infinity);
    }
    case 'text':
      return every((element) => {
        const text = words(element.textContent);
        return text !== '' && text.includes(words(c.contains));
      });
    case 'attr':
      return every((element) => {
        const value = words(element.getAttribute(c.name));
        return (
          value !== '' &&
          (c.is === undefined || value === words(c.is)) &&
          !(c.notFile && /\.(jpe?g|png|gif|webp|svg|avif)$/.test(value))
        );
      });
    case 'each':
      return every((element) => element.querySelector(c.has) !== null);
    case 'same':
    case 'unique': {
      const values = all(c.at).map((e) => words(e.getAttribute(c.name)));
      const different = new Set(values).size;
      return (
        values.length > 0 &&
        !values.includes('') &&
        different === (c.kind === 'same' ? 1 : values.length)
      );
    }
    case 'distinct': {
      const texts = read.files
        .filter((file) => isPage(file.name))
        .map((file) =>
          words(
            read.page(file.name).querySelector(c.at as string)?.textContent,
          ),
        );
      return new Set(texts).size === texts.length;
    }
    case 'order': {
      const places = (c.at as string[]).map((at) => all(at)[0]);
      return places.every(
        (element, i) =>
          element !== undefined &&
          (i === 0 ||
            // 4: the element comes after the one before it.
            (places[i - 1]!.compareDocumentPosition(element) & 4) === 4),
      );
    }
    case 'outline': {
      const levels = all('h1, h2, h3, h4, h5, h6').map((h) =>
        Number(h.tagName[1]),
      );
      return (
        levels[0] === 1 &&
        levels.every((level, i) => i === 0 || level <= levels[i - 1]! + 1)
      );
    }
    case 'table':
      return all(c.at).some((table) => {
        const rows = [...table.querySelectorAll('tr')].map((row) =>
          [...row.children].filter((cell) => /^T[HD]$/.test(cell.tagName)),
        );
        const names = rows[0] ?? [];
        // A cell counts for the columns and the rows it spans.
        const widths = rows.map(() => 0);
        rows.forEach((cells, i) =>
          cells.forEach((cell) => {
            const wide = Number(cell.getAttribute('colspan')) || 1;
            const high = Number(cell.getAttribute('rowspan')) || 1;
            for (let down = 0; down < high && i + down < rows.length; down += 1)
              widths[i + down]! += wide;
          }),
        );
        return (
          names.length >= c.columns &&
          names.every((cell) => cell.tagName === 'TH') &&
          rows.length > c.rows &&
          widths.every((width) => width === widths[0])
        );
      });
    case 'named': {
      const fields = fieldsOf(page, c.at);
      return (
        fields.length > 0 &&
        fields.every((field) => words(field.getAttribute('name')) !== '')
      );
    }
    case 'labelled': {
      const fields = fieldsOf(page, c.at);
      const labels = all('label').filter((l) => words(l.textContent) !== '');
      return (
        fields.length > 0 &&
        fields.every((field) =>
          labels.some((label) => {
            const target = label.getAttribute('for');
            return target === null
              ? label.contains(field)
              : target !== '' && target === field.getAttribute('id');
          }),
        )
      );
    }
    case 'uses': {
      // file '*': any of the project's scripts.
      const code = bareCode(
        read.files
          .filter(({ name: file }) =>
            c.file === '*' ? /\.jsx?$/.test(file) : file === c.file,
          )
          .map(({ text }) => text)
          .join('\n'),
      );
      return (c.words as string[]).some((word) =>
        new RegExp(
          `(^|[^\\w$])${word.replace(/[^\w]/g, '\\$&')}(?![\\w$])`,
        ).test(code),
      );
    }
    default:
      return false;
  }
}

/**
 * Checks a project against its criteria. `parse` reads a page without running
 * it (DOMParser); `frame` runs one closed frame and answers one boolean per
 * check, or null when the frame gave no answer.
 */
export async function checkProject(
  files: readonly ProjectFile[],
  rubric: readonly Criterion[],
  parse: (html: string) => Document,
  frame: (run: FrameRun) => Promise<FrameResult[] | null>,
): Promise<Record<string, Outcome>> {
  const pages = files.filter((file) => isPage(file.name));
  const first = pages[0]?.name ?? '';
  const parsed = new Map<string, Document>();
  const read: Read = {
    files,
    page: (name) => {
      let page = parsed.get(name);
      if (!page) {
        page = parse(files.find((file) => file.name === name)?.text ?? '');
        parsed.set(name, page);
      }
      return page;
    },
  };
  // Checks of one page at one width share a frame, if the same actions come
  // before them (`after`); every play has its own.
  const runs = new Map<string, FrameRun>();
  const answers = new Map<ProjectCheck, FrameResult | null>();
  const queue = (check: ProjectCheck, page: string) => {
    const plays = check.kind === 'play' || check.kind === 'load';
    const width = Number(check.width) || defaultWidth;
    const after = JSON.stringify(check.after ?? []);
    const server = check.server as ReactServer | undefined;
    const key = plays
      ? `play ${runs.size}`
      : `${page} ${width} ${after} ${server}`;
    const run = runs.get(key) ?? {
      page,
      width,
      checks: [],
      ...(server && { server }),
    };
    run.checks.push(check);
    runs.set(key, run);
  };
  type Tree =
    | { all: Tree[] }
    | { any: Tree[] }
    // `reads`: a check about the code of the page that the frame gives back.
    | { leaf: ProjectCheck; reads?: ProjectCheck }
    | { met: boolean };
  const plan = (check: ProjectCheck, inherited?: string): Tree => {
    const page = (check.page as string | undefined) ?? inherited;
    if (page === '*')
      return {
        all: pages.map(({ name }) => plan({ ...check, page: name })),
      };
    if (check.kind === 'any')
      return { any: (check.of as ProjectCheck[]).map((c) => plan(c, page)) };
    const on = page ?? first;
    if (sourceKinds.has(check.kind) && check.rendered) {
      // What a script drew is not in the file: the frame says what the page
      // holds once it ran, and that text is read here, where nothing runs.
      const { width, after, server } = check;
      const leaf = { kind: 'html', width, after, server };
      queue(leaf, on);
      return { leaf, reads: check };
    }
    if (sourceKinds.has(check.kind)) {
      try {
        return { met: readSource(check, on, read) };
      } catch {
        return { met: false };
      }
    }
    // A copy of its own, so that it finds its own answer again.
    const leaf = { ...check };
    queue(leaf, on);
    return { leaf };
  };
  const plans = rubric.map((criterion) => ({
    key: criterion.key,
    tree: criterion.checks?.length
      ? { all: criterion.checks.map((c) => plan(c as ProjectCheck)) }
      : null,
  }));
  await Promise.all(
    [...runs.values()].map(async (run) => {
      const results = await frame(run);
      run.checks.forEach((check, i) =>
        answers.set(check, results?.[i] ?? null),
      );
    }),
  );
  // null: the frame did not answer, so nobody knows.
  const settle = (tree: Tree): boolean | null => {
    if ('met' in tree) return tree.met;
    if ('leaf' in tree) {
      const answer = answers.get(tree.leaf) ?? null;
      if (answer === null) return null;
      if (!tree.reads) return answer === true;
      try {
        const page = parse(String(answer));
        return readSource(tree.reads, first, { files, page: () => page });
      } catch {
        return false;
      }
    }
    const found = ('all' in tree ? tree.all : tree.any).map(settle);
    const decides = 'any' in tree;
    if (found.includes(decides)) return decides;
    return found.includes(null) ? null : !decides;
  };
  return Object.fromEntries(
    plans.map(({ key, tree }): [string, Outcome] => {
      const met = tree === null ? null : settle(tree);
      return [key, met === null ? 'unknown' : met ? 'met' : 'missed'];
    }),
  );
}
