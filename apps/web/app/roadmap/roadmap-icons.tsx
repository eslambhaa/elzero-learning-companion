import React from 'react';
import { CourseIcon } from '../course-icon';
import { skillToken, stageIconName } from './stage-model';

// Soft-rounded outline icons for the roadmap and stage pages (design-system
// §4). They are decorative: every control also has its text label.
type IconProps = { className?: string };

function Svg({
  className,
  children,
}: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      className={className ? `roadmap-icon ${className}` : 'roadmap-icon'}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Points forward in the reading direction (flipped in RTL). */
export function ForwardIcon({ className }: IconProps) {
  return (
    <Svg className={`flip-rtl${className ? ` ${className}` : ''}`}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Svg>
  );
}

/** Points back in the reading direction (flipped in RTL). */
export function BackIcon() {
  return (
    <Svg className="flip-rtl">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </Svg>
  );
}

export function ListIcon() {
  return (
    <Svg>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" r="1" />
      <circle cx="4.5" cy="12" r="1" />
      <circle cx="4.5" cy="18" r="1" />
    </Svg>
  );
}

export function TreeIcon() {
  return (
    <Svg>
      <rect x="9" y="3" width="6" height="5" rx="1.5" />
      <rect x="3" y="16" width="6" height="5" rx="1.5" />
      <rect x="15" y="16" width="6" height="5" rx="1.5" />
      <path d="M12 8v4M6 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
    </Svg>
  );
}

export function BookIcon() {
  return (
    <Svg>
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5z" />
      <path d="M5 20.5A2.5 2.5 0 0 0 7.5 23H19v-5" />
    </Svg>
  );
}

export function EyeIcon() {
  return (
    <Svg>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  );
}

export function InfoIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </Svg>
  );
}

export function FolderIcon() {
  return (
    <Svg>
      <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
    </Svg>
  );
}

export function ChecklistIcon() {
  return (
    <Svg>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </Svg>
  );
}

export function PlayIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M10.5 9l4.5 3-4.5 3z" />
    </Svg>
  );
}

export function ExternalIcon() {
  return (
    <Svg className="flip-rtl">
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
    </Svg>
  );
}

// Dashboard (#82) card icons.
export function TargetIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.2" />
    </Svg>
  );
}

export function FlameIcon() {
  return (
    <Svg>
      <path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.3 2.4-5.4 3.7-7.6.5 1.6 1.4 2.7 2.5 3.3.3-2.9 1.6-5.3 3.6-7 .4 3.2 3.2 5.6 3.2 10.1C18.5 18.2 15.9 21 12 21z" />
      <path d="M12 21c-1.6 0-2.8-1.2-2.8-2.8 0-1.6 1.4-2.6 2.8-4.2 1.4 1.6 2.8 2.6 2.8 4.2 0 1.6-1.2 2.8-2.8 2.8z" />
    </Svg>
  );
}

export function BoltIcon() {
  return (
    <Svg>
      <path d="M13.2 2.8 5.6 13.1c-.4.5 0 1.2.6 1.2H11l-1 6.9c-.1.6.7.9 1 .4l7.6-10.3c.4-.5 0-1.2-.6-1.2H13l1-6.9c.1-.6-.7-.9-1-.4z" />
    </Svg>
  );
}

export function ClockIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5V12l3 2" />
    </Svg>
  );
}

export function ChartIcon() {
  return (
    <Svg>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M7.5 15l3-3.5 2.5 2 3.5-4.5" />
    </Svg>
  );
}

export function RefreshIcon() {
  return (
    <Svg>
      <path d="M20 11a8 8 0 0 0-14.3-4.6L4 8.5" />
      <path d="M4 4v4.5h4.5" />
      <path d="M4 13a8 8 0 0 0 14.3 4.6L20 15.5" />
      <path d="M20 20v-4.5h-4.5" />
    </Svg>
  );
}

export function CalendarIcon() {
  return (
    <Svg>
      <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </Svg>
  );
}

export function BellIcon() {
  return (
    <Svg>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" />
      <path d="M10 20.5a2.2 2.2 0 0 0 4 0" />
    </Svg>
  );
}

/** Sets --stage-color to the stage's skill token, for borders and tiles. */
export function stageColorStyle(
  stageKey: string,
): React.CSSProperties | undefined {
  const token = skillToken(stageKey);
  return token
    ? ({ '--stage-color': `var(--skill-${token})` } as React.CSSProperties)
    : undefined;
}

/** A square tile in the stage's skill colour with its course icon. */
export function StageTile({
  stageKey,
  className,
}: {
  stageKey: string;
  className: string;
}) {
  const token = skillToken(stageKey);
  const icon = stageIconName(stageKey);
  return (
    <span
      className={className}
      style={token ? { background: `var(--skill-${token})` } : undefined}
      aria-hidden="true"
    >
      {icon ? <CourseIcon name={icon} /> : <BookIcon />}
    </span>
  );
}
