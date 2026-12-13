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
