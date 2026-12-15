'use client';
import React from 'react';
import {
  applyIndent,
  applyOutdent,
  gutterText,
  lineCount,
  nextEscaped,
  tabAction,
} from '../../code-editor';

// One labelled HTML or CSS field with a line-number gutter (#35). Tab
// indents; Esc, then Tab, moves focus on, so the field never traps the
// keyboard (WCAG 2.1.2). Learner code runs only in the sandboxed preview.
export function CodeEditorField({
  label,
  value,
  fieldRef,
  onChange,
  readOnly,
  describedBy,
}: {
  label: string;
  value: string;
  // Lets the check runner move focus to this field (#126 round 3).
  fieldRef?: React.RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  readOnly: boolean;
  describedBy: string;
}) {
  const id = React.useId();
  const area = React.useRef<HTMLTextAreaElement>(null);
  const setArea = React.useCallback(
    (node: HTMLTextAreaElement | null) => {
      area.current = node;
      if (fieldRef) fieldRef.current = node;
    },
    [fieldRef],
  );
  const gutter = React.useRef<HTMLPreElement>(null);
  // Esc switches Tab off until another key or the field loses focus.
  const escaped = React.useRef(false);
  // The selection to restore once a Tab edit has rendered.
  const selection = React.useRef<{ start: number; end: number } | null>(null);

  React.useLayoutEffect(() => {
    const next = selection.current;
    const field = area.current;
    if (!next || !field) return;
    selection.current = null;
    field.setSelectionRange(next.start, next.end);
  }, [value]);

  const syncGutter = React.useCallback(() => {
    if (gutter.current && area.current)
      gutter.current.scrollTop = area.current.scrollTop;
  }, []);

  // A new value (typing, Tab, a restored draft) can scroll the field
  // without a scroll event reaching the gutter first.
  React.useLayoutEffect(() => syncGutter(), [value, syncGutter]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const action = tabAction({
      key: event.key,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
      isComposing: event.nativeEvent.isComposing,
      readOnly: field.readOnly,
      escaped: escaped.current,
    });
    escaped.current = nextEscaped(escaped.current, event.key);
    if (action !== 'indent' && action !== 'outdent') return;
    event.preventDefault();
    const edit = (action === 'indent' ? applyIndent : applyOutdent)(
      field.value,
      field.selectionStart,
      field.selectionEnd,
    );
    if (edit.value === field.value) {
      field.setSelectionRange(edit.start, edit.end);
      return;
    }
    selection.current = { start: edit.start, end: edit.end };
    onChange(edit.value);
  };

  return (
    <div className="code-editor">
      <label className="code-editor-label" htmlFor={id}>
        {label}
      </label>
      <div className="code-editor-field" dir="ltr">
        <pre ref={gutter} className="code-editor-gutter" aria-hidden="true">
          {gutterText(lineCount(value))}
        </pre>
        <textarea
          ref={setArea}
          id={id}
          dir="ltr"
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-describedby={describedBy}
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => {
            escaped.current = false;
          }}
          onScroll={syncGutter}
        />
      </div>
    </div>
  );
}
