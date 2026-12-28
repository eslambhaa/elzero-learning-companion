// Syntax colours for the assignment editor: splits code into coloured parts.
// Text in, text out: the parts always join back to the same code, and the
// editor renders them as text, never as markup.

export type CodeLanguage = 'html' | 'css' | 'js';
export type TokenKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'tag'
  | 'attr'
  | 'keyword'
  | 'number'
  | 'name'
  | 'punct';
export type Token = { kind: TokenKind; text: string };

// shortcut: longer code shows without colours, tokenize by line if it matters
export const highlightLimit = 60_000;

type Rule = readonly [TokenKind, RegExp];

const jsRules: Rule[] = [
  ['comment', /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
  [
    'string',
    /"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?/y,
  ],
  ['tag', /<\/?[A-Za-z][\w.]*(?=[\s/>])|<\/?>|\/>/y],
  [
    'keyword',
    /(?:async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield)(?![\w$])/y,
  ],
  ['number', /\d[\w.]*/y],
  ['name', /[A-Za-z_$][\w$]*(?=\s{0,20}\()/y],
  ['plain', /[\p{L}_$][\p{L}\p{N}_$]*|\s+/uy],
  ['punct', /[^\s\w$]/uy],
];
const cssRules: Rule[] = [
  ['comment', /\/\*[\s\S]*?(?:\*\/|$)/y],
  ['string', /"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?/y],
  ['keyword', /@[\w-]+|![a-z]+/y],
];
const cssValueRules: Rule[] = [
  ['number', /#[\da-fA-F]{3,8}\b|[+-]?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?/y],
  ['name', /[A-Za-z][\w-]*(?=\()/y],
  ['plain', /[\p{L}_-][\p{L}\p{N}_-]*|\s+/uy],
];
const htmlRules: Rule[] = [
  ['comment', /<!--[\s\S]*?(?:-->|$)/y],
  ['keyword', /<![^>]*>?|&#?\w+;/y],
  ['tag', /<\/?[A-Za-z][\w:-]*/y],
  ['plain', /[^<&]+/y],
];
const htmlTagRules: Rule[] = [
  ['tag', /\/?>/y],
  ['string', /"[^"]*"?|'[^']*'?/y],
  ['attr', /[^\s=>"'/]+/y],
  ['plain', /\s+/y],
];

// The first rule that matches at `at`, else one plain character.
function next(rules: Rule[], code: string, at: number): Token {
  for (const [kind, pattern] of rules) {
    pattern.lastIndex = at;
    const text = pattern.exec(code)?.[0];
    if (text) return { kind, text };
  }
  return { kind: 'plain', text: code[at]! };
}

function js(code: string): Token[] {
  const out: Token[] = [];
  for (let at = 0; at < code.length; at += out.at(-1)!.text.length)
    out.push(next(jsRules, code, at));
  return out;
}

// A declaration (name, colon, value) reads as attribute and value; anything
// else is a selector.
const cssProperty = /[-\w]+(?=\s{0,20}:[^;{}]{0,200}(?:[;}]|$))/y;
function css(code: string): Token[] {
  const out: Token[] = [];
  let depth = 0;
  let value = false;
  for (let at = 0; at < code.length; at += out.at(-1)!.text.length) {
    let token = next(cssRules, code, at);
    if (token.kind === 'plain') {
      cssProperty.lastIndex = at;
      const property = depth > 0 && !value && cssProperty.exec(code)?.[0];
      const char = code[at]!;
      if (property) token = { kind: 'attr', text: property };
      else if (/[{};:,()]/.test(char)) {
        token = { kind: 'punct', text: char };
        if (char === '{') depth += 1;
        if (char === '}') depth -= 1;
        if (/[{};]/.test(char)) value = false;
        else if (char === ':' && out.at(-1)?.kind === 'attr') value = true;
      } else if (value) token = next(cssValueRules, code, at);
      else token = { kind: /\s/.test(char) ? 'plain' : 'tag', text: char };
    }
    out.push(token);
  }
  return out;
}

function html(code: string): Token[] {
  const out: Token[] = [];
  let tag = '';
  let at = 0;
  const push = (...tokens: Token[]) => {
    for (const token of tokens) {
      out.push(token);
      at += token.text.length;
    }
  };
  while (at < code.length) {
    const token = next(tag ? htmlTagRules : htmlRules, code, at);
    push(token);
    if (token.kind !== 'tag') continue;
    if (token.text.startsWith('<')) {
      tag = token.text.toLowerCase();
      continue;
    }
    // The code inside style and script has its own colours.
    if (token.text === '>' && (tag === '<style' || tag === '<script')) {
      const close = code.toLowerCase().indexOf(`</${tag.slice(1)}`, at);
      const inner = code.slice(at, close < 0 ? undefined : close);
      push(...(tag === '<style' ? css(inner) : js(inner)));
    }
    tag = '';
  }
  return out;
}

const languages = { html, css, js };

export function highlight(code: string, language: CodeLanguage): Token[] {
  if (code.length > highlightLimit) return [{ kind: 'plain', text: code }];
  const merged: Token[] = [];
  for (const token of languages[language](code)) {
    const last = merged.at(-1);
    if (last?.kind === token.kind) last.text += token.text;
    else merged.push({ ...token });
  }
  return merged;
}

/** The caret's line and column, counted from 1. */
export function caretAt(code: string, index: number) {
  const before = code.slice(0, index);
  return {
    line: before.split('\n').length,
    column: index - before.lastIndexOf('\n'),
  };
}
