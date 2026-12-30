import { PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH } from '@elzero/shared';

// A placement project (#41): one practical task that the learner builds as a
// small site. Its text names the files on the first line,
//   (files:index.html,about.html,style.css)
// or, for React, (files:index.html,style.css,data.json,main.jsx,App.jsx),
// and the answer is still one text: the files one after the other, each under
// a line with its name, so the table, the API and the review keep one shape.

export type ProjectFile = { name: string; text: string };
export type ProjectLanguage = 'html' | 'css' | 'js';

const token = /^\(files:([A-Za-z0-9.,-]{1,300})\)\n/;
const fileName =
  /^(?:[a-z0-9-]{1,40}\.(?:html|css|js|json)|[A-Za-z0-9-]{1,40}\.jsx)$/;

/** The project's file names, or null for a task that is not a project. */
export function projectFiles(prompt: string): string[] | null {
  const names = token.exec(prompt)?.[1]?.split(',');
  return names &&
    names.length <= 8 &&
    names[0]!.endsWith('.html') &&
    names.every((name) => fileName.test(name)) &&
    new Set(names).size === names.length
    ? names
    : null;
}

/** What the editor colours a file as; JSX and JSON read as JavaScript. */
export const projectLanguage = (name: string): ProjectLanguage =>
  /\.(jsx|json)$/.test(name)
    ? 'js'
    : (name.slice(name.lastIndexOf('.') + 1) as ProjectLanguage);
export const isPage = (name: string) => name.endsWith('.html');

const heading = (name: string) => `===== ${name} =====`;
// A line of the learner's own that looks like a heading gets a \ in front.
const looksLikeHeading = /^\\*===== .* =====$/;

export function joinFiles(files: readonly ProjectFile[]): string {
  return files
    .map(({ name, text }) =>
      [
        heading(name),
        ...text
          .split('\n')
          .map((line) => (looksLikeHeading.test(line) ? `\\${line}` : line)),
      ].join('\n'),
    )
    .join('\n');
}

/** The files of an answer, always one per name and in that order. */
export function splitFiles(
  names: readonly string[],
  answer: string,
): ProjectFile[] {
  const lines = new Map<string, string[]>();
  let open: string[] | undefined;
  for (const line of answer.replace(/\r\n?/g, '\n').split('\n')) {
    const name = names.find((n) => line === heading(n));
    if (name !== undefined && !lines.has(name)) {
      open = [];
      lines.set(name, open);
    } else {
      open?.push(looksLikeHeading.test(line) ? line.slice(1) : line);
    }
  }
  return names.map((name) => ({
    name,
    text: lines.get(name)?.join('\n') ?? '',
  }));
}

/** Whether an answer is ready: something is written, and it fits. */
export function projectReady(names: readonly string[], answer: string) {
  return (
    answer.length <= PLACEMENT_PRACTICAL_ANSWER_MAX_LENGTH &&
    splitFiles(names, answer).some(({ text }) => text.trim() !== '')
  );
}

export type BriefBlock =
  | { kind: 'text'; text: string }
  | { kind: 'part'; title: string; first: number; steps: string[] };

/** The project's text in blocks: paragraphs, and parts ("## name") with their
 *  numbered steps. */
export function readBrief(prompt: string): BriefBlock[] {
  const blocks: BriefBlock[] = [];
  let part: Extract<BriefBlock, { kind: 'part' }> | null = null;
  for (const line of prompt.replace(token, '').split('\n')) {
    const step = /^(\d{1,3})\. (.+)$/.exec(line);
    if (line.startsWith('## ')) {
      part = { kind: 'part', title: line.slice(3), first: 0, steps: [] };
      blocks.push(part);
    } else if (step && part) {
      if (part.steps.length === 0) part.first = Number(step[1]);
      part.steps.push(step[2]!);
    } else if (line.trim() !== '') {
      part = null;
      blocks.push({ kind: 'text', text: line });
    }
  }
  return blocks;
}
