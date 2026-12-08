/**
 * Companion mascot: a compact soft-rounded robot face on a 48px grid.
 * Colors come from CSS classes (M3 tokens in the app stylesheet).
 */
export function Mascot({
  size = 28,
  variant = 'filled',
  className,
}: {
  size?: number;
  variant?: 'filled' | 'outline';
  className?: string;
}) {
  return (
    <svg
      className={['ui-mascot', `ui-mascot-${variant}`, className]
        .filter(Boolean)
        .join(' ')}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path className="ui-mascot-antenna" d="M24 13V7.5" />
      <circle className="ui-mascot-spark" cx="24" cy="6" r="3" />
      <rect
        className="ui-mascot-ear"
        x="3.5"
        y="22"
        width="6"
        height="11"
        rx="3"
      />
      <rect
        className="ui-mascot-ear"
        x="38.5"
        y="22"
        width="6"
        height="11"
        rx="3"
      />
      <rect
        className="ui-mascot-body"
        x="8"
        y="13"
        width="32"
        height="29"
        rx="12"
      />
      <circle className="ui-mascot-eye" cx="18.5" cy="26" r="2.8" />
      <circle className="ui-mascot-eye" cx="29.5" cy="26" r="2.8" />
      <path className="ui-mascot-smile" d="M19.5 33a6.4 6.4 0 0 0 9 0" />
    </svg>
  );
}
