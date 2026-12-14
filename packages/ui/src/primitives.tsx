import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { AppIcon, type AppIconName } from './app-icon.js';

function cx(...names: (string | false | undefined)[]) {
  return names.filter(Boolean).join(' ');
}

export type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text';

export function Button({
  variant = 'filled',
  icon,
  className,
  type = 'button',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  icon?: AppIconName;
}) {
  return (
    <button
      type={type}
      className={cx('ui-button', `ui-button-${variant}`, className)}
      {...rest}
    >
      {icon && <AppIcon name={icon} size={18} />}
      {children}
    </button>
  );
}

export function IconButton({
  icon,
  label,
  className,
  type = 'button',
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  icon?: AppIconName;
  label: string;
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx('ui-icon-button', className)}
      {...rest}
    >
      {icon ? <AppIcon name={icon} size={22} /> : children}
    </button>
  );
}

export function Card({
  tone = 'surface',
  className,
  ...rest
}: HTMLAttributes<HTMLElement> & {
  tone?: 'surface' | 'tonal' | 'outlined';
}) {
  return (
    <section
      className={cx('ui-card', `ui-card-${tone}`, className)}
      {...rest}
    />
  );
}

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export function StatusBadge({
  tone = 'neutral',
  children,
}: {
  tone?: StatusTone;
  children: ReactNode;
}) {
  return (
    <span className={cx('ui-status-badge', `ui-tone-${tone}`)}>{children}</span>
  );
}

const bannerIcons: Record<Exclude<StatusTone, 'neutral'>, AppIconName> = {
  info: 'info',
  success: 'check',
  warning: 'warn',
  danger: 'warn',
};

export function Banner({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: Exclude<StatusTone, 'neutral'>;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cx('ui-banner', `ui-tone-${tone}`)}
      role={tone === 'danger' ? 'alert' : 'status'}
    >
      <AppIcon name={bannerIcons[tone]} size={22} />
      <div className="ui-banner-body">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
      {action && <div className="ui-banner-action">{action}</div>}
    </div>
  );
}

function clamp(value: number) {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
}

export function ProgressBar({
  value,
  label,
}: {
  value: number;
  label: string;
}) {
  const v = clamp(value);
  return (
    <div
      className="ui-progress-bar"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
    >
      <span style={{ inlineSize: `${v}%` }} />
    </div>
  );
}

export function ProgressRing({
  value,
  label,
  size = 56,
  text,
  valueText,
}: {
  value: number;
  label: string;
  size?: number;
  /** Replaces the default "{n}%" inside the ring, kept left to right. */
  text?: string;
  /** The ring's aria-valuetext, when the percent alone does not say it. */
  valueText?: string;
}) {
  const v = clamp(value);
  const r = 15.5;
  const c = 2 * Math.PI * r;
  return (
    <div
      className="ui-progress-ring"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      aria-valuetext={valueText}
      style={{ inlineSize: size, blockSize: size }}
    >
      <svg viewBox="0 0 36 36" aria-hidden="true">
        <circle className="ui-progress-ring-track" cx="18" cy="18" r={r} />
        <circle
          className="ui-progress-ring-value"
          cx="18"
          cy="18"
          r={r}
          strokeDasharray={c}
          strokeDashoffset={c - (v / 100) * c}
        />
      </svg>
      {text === undefined ? (
        <span>{Math.round(v)}%</span>
      ) : (
        <span>
          <bdi dir="ltr">{text}</bdi>
        </span>
      )}
    </div>
  );
}

export function CourseBadge({
  name,
  kind,
  icon,
  kindLabel,
}: {
  name: string;
  kind: 'main' | 'extra';
  icon: ReactNode;
  kindLabel?: string;
}) {
  return (
    <span className={cx('ui-course-badge', `ui-course-${kind}`)}>
      <span className="ui-course-tile" aria-hidden="true">
        {icon}
      </span>
      <span className="ui-course-text">
        <span dir="ltr">{name}</span>
        {kindLabel && <small>{kindLabel}</small>}
      </span>
    </span>
  );
}
