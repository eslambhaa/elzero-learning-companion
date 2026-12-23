// A learner's practical answer as the reviewer reads it (issue 117, part 117b): plain
// text in a left-to-right <pre>, isolated from the page's direction, never
// parsed as HTML and never run. Bidi controls can reorder what the reviewer
// sees (the "Trojan Source" trick: code that reads one way and runs
// another), and invisible characters can hide text, so each one is replaced
// by a visible [U+XXXX] mark and counted. Nothing else in the answer is
// changed; line breaks and tabs stay.

// Bidi formatting characters (ALM, LRM, RLM, LRE…RLO, LRI…PDI), zero-width
// space, word joiner and BOM, every C0 or C1 control except tab, line feed
// and carriage return, and other characters that hide or break text: soft
// hyphen, Mongolian vowel separator, line and paragraph separators (they
// break lines in the <pre> but are not line feeds), the invisible math
// operators U+2061–U+2064, the interlinear annotation marks U+FFF9–U+FFFB
// and the Tag block U+E0000–U+E007F (invisible "ASCII smuggling" text). The
// `u` flag lets the pattern match that astral block. ZWNJ and ZWJ (U+200C,
// U+200D) stay unmarked: Arabic and emoji text use them.
const hiddenPattern =
  // eslint-disable-next-line no-control-regex
  /[\u00ad\u061c\u180e\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufff9-\ufffb\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u{e0000}-\u{e007f}]/gu;

export type AnswerPart =
  { kind: 'text'; text: string } | { kind: 'hidden'; code: string };

/** The answer cut into text and marked hidden characters, in order. */
export function answerParts(answer: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let at = 0;
  for (const match of answer.matchAll(hiddenPattern)) {
    const index = match.index;
    if (index > at) parts.push({ kind: 'text', text: answer.slice(at, index) });
    const code = match[0].codePointAt(0)!.toString(16).toUpperCase();
    parts.push({ kind: 'hidden', code: `U+${code.padStart(4, '0')}` });
    at = index + match[0].length;
  }
  if (at < answer.length) parts.push({ kind: 'text', text: answer.slice(at) });
  return parts;
}

/** How many hidden characters the answer holds. */
export const hiddenCount = (answer: string) =>
  (answer.match(hiddenPattern) ?? []).length;

/** The answer in a focusable (scrollable by keyboard) <pre>, named by its
 *  visible label. */
export function AnswerText({
  answer,
  labelledBy,
}: {
  answer: string;
  labelledBy: string;
}) {
  return (
    <pre
      className="placement-review-answer"
      dir="ltr"
      tabIndex={0}
      aria-labelledby={labelledBy}
    >
      <code>
        {answerParts(answer).map((part, i) =>
          part.kind === 'text' ? (
            part.text
          ) : (
            <span key={i} className="placement-review-hidden">
              {`[${part.code}]`}
            </span>
          ),
        )}
      </code>
    </pre>
  );
}
