import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentTaskCatalog } from '@elzero/shared';
import {
  caretAt,
  highlight,
  highlightLimit,
  type CodeLanguage,
} from './code-highlight';

const kinds = (code: string, language: CodeLanguage) =>
  highlight(code, language)
    .filter(({ text }) => text.trim())
    .map(({ kind, text }) => `${kind}:${text.trim()}`);

test('the parts always join back to the same code', () => {
  const samples = [
    ...assignmentTaskCatalog.tasks.map(({ starter }) => starter.html),
    '',
    '<',
    '<p class="x',
    '<!-- open',
    '<b>مرحبًا & أهلًا 👋</b>\n',
    '<style>p{color:red}</style><script>let a = `x',
    '}}{;:@media (min-width: 1px){.a:hover{margin:-1.5rem auto!important}',
    "const f = (x) => <App a={1}>{'ok'}</App>; // تعليق\n/* open",
  ];
  for (const code of samples)
    for (const language of ['html', 'css', 'js'] as const)
      assert.equal(
        highlight(code, language)
          .map(({ text }) => text)
          .join(''),
        code,
        `${language}: ${code.slice(0, 40)}`,
      );
});

test('HTML, CSS and JavaScript parts get their kinds', () => {
  assert.deepEqual(kinds('<a href="/x">Hi</a><!-- c -->', 'html'), [
    'tag:<a',
    'attr:href',
    'plain:=',
    'string:"/x"',
    'tag:>',
    'plain:Hi',
    'tag:</a>',
    'comment:<!-- c -->',
  ]);
  assert.deepEqual(kinds('.a:hover { color: red; width: 10px }', 'css'), [
    'tag:.a',
    'punct::',
    'tag:hover',
    'punct:{',
    'attr:color',
    'punct::',
    'plain:red',
    'punct:;',
    'attr:width',
    'punct::',
    'number:10px',
    'punct:}',
  ]);
  assert.deepEqual(kinds("let a = sum(2, 'b'); // c", 'js'), [
    'keyword:let',
    'plain:a',
    'punct:=',
    'name:sum',
    'punct:(',
    'number:2',
    'punct:,',
    "string:'b'",
    'punct:);',
    'comment:// c',
  ]);
});

test('very long code is one plain part, and the caret counts from 1', () => {
  const long = '<b>'.repeat(highlightLimit);
  assert.deepEqual(highlight(long, 'html'), [{ kind: 'plain', text: long }]);
  assert.deepEqual(caretAt('ab\ncd', 0), { line: 1, column: 1 });
  assert.deepEqual(caretAt('ab\ncd', 4), { line: 2, column: 2 });
});
