'use client';

import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { AppIcon } from './app-icon.js';

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  busy,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  // A change is being saved: announced as busy and further presses are
  // ignored, but the switch stays focusable (unlike disabled).
  busy?: boolean;
}) {
  const id = useId();
  return (
    <div className="ui-switch-row">
      <span className="ui-switch-text">
        <span id={`${id}-label`}>{label}</span>
        {description && <small id={`${id}-desc`}>{description}</small>}
      </span>
      <button
        type="button"
        role="switch"
        className="ui-switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        aria-busy={busy || undefined}
        disabled={disabled}
        onClick={() => {
          if (busy) return;
          onChange(!checked);
        }}
      >
        <span className="ui-switch-thumb" aria-hidden="true" />
      </button>
    </div>
  );
}

export function SegmentedTabs<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let next = -1;
    if (event.key === forward) next = (index + 1) % options.length;
    else if (event.key === back)
      next = (index - 1 + options.length) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    if (next < 0) return;
    event.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  }
  return (
    <div className="ui-segmented" role="tablist" aria-label={label}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKey(event, index)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Accessible modal built on the native <dialog>: focus is trapped by the
 * browser, Escape closes it, and focus returns to the opener on close.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  hideTitle = false,
  closeLabel,
  className,
  describedBy,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hideTitle?: boolean;
  closeLabel: string;
  className?: string;
  // Ids of the elements a screen reader reads with the title on open.
  describedBy?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
      dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);
  useEffect(() => {
    if (open) return;
    const target = opener.current;
    if (target instanceof HTMLElement && target.isConnected) target.focus();
    opener.current = null;
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={['ui-modal', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ui-modal-surface">
        <div className="ui-modal-header">
          <h2 id={titleId} className={hideTitle ? 'ui-visually-hidden' : ''}>
            {title}
          </h2>
          <button
            type="button"
            className="ui-icon-button ui-modal-close"
            aria-label={closeLabel}
            title={closeLabel}
            onClick={onClose}
          >
            <AppIcon name="close" size={20} />
          </button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}
