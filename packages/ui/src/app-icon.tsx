import { useId, type ReactNode } from 'react';

/** Soft-rounded outline icons (24px grid, round caps/joins, no sharp corners). */
const outline = {
  dashboard: (
    <path d="M10.7 3.7 4.1 9.2a2.2 2.2 0 0 0-.8 1.7v7.4A2.7 2.7 0 0 0 6 21h3.8v-5.3a1.2 1.2 0 0 1 1.2-1.2h2a1.2 1.2 0 0 1 1.2 1.2V21H18a2.7 2.7 0 0 0 2.7-2.7v-7.4a2.2 2.2 0 0 0-.8-1.7l-6.6-5.5a2.1 2.1 0 0 0-2.6 0z" />
  ),
  roadmap: (
    <>
      <path d="M8.6 4.2 4.2 6.2A1.8 1.8 0 0 0 3 7.9v10.7a1.5 1.5 0 0 0 2.1 1.4l3.9-1.7 5.4 2.2a1.8 1.8 0 0 0 1.4 0l4-1.8a1.8 1.8 0 0 0 1.2-1.7V6.3a1.5 1.5 0 0 0-2.1-1.4L15 6.6 9.6 4.2a1.8 1.8 0 0 0-1 0z" />
      <path d="M9 4.5v13.7M15 6.8v13.6" />
    </>
  ),
  planner: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v4.3a1 1 0 0 0 .45.83l2.8 1.87" />
    </>
  ),
  progress: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="4.5" />
      <path d="m6.8 15.2 3.2-3.2 2.3 2.3 4.9-4.9M14.2 9.4h3v3" />
    </>
  ),
  achievements: (
    <>
      <path d="M6.5 4.5h11a1 1 0 0 1 1 1v3a5.5 5.5 0 0 1-5.5 5.5h-2a5.5 5.5 0 0 1-5.5-5.5v-3a1 1 0 0 1 1-1z" />
      <path d="M5.5 6.5H4a1 1 0 0 0-1 1v.8a3.2 3.2 0 0 0 3 3.2M18.5 6.5H20a1 1 0 0 1 1 1v.8a3.2 3.2 0 0 1-3 3.2M12 14v5M8.5 19.5h7" />
    </>
  ),
  community: (
    <>
      <path d="M15.5 20.5V19a4 4 0 0 0-4-4h-5a4 4 0 0 0-4 4v1.5" />
      <circle cx="9" cy="7.5" r="3.8" />
      <path d="M21.5 20.5V19a3.8 3.8 0 0 0-2.8-3.6M15.8 4a3.6 3.6 0 0 1 0 7" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33 1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82 1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
  search: <path d="M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM20 20l-3.8-3.8" />,
  close: <path d="m6.5 6.5 11 11m0-11-11 11" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  user: (
    <>
      <path d="M19.5 20.5V19a4 4 0 0 0-4-4h-7a4 4 0 0 0-4 4v1.5" />
      <circle cx="12" cy="7.5" r="3.8" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 3v1.8m0 14.4V21M3 12h1.8m14.4 0H21M5.64 5.64l1.27 1.27m10.18 10.18 1.27 1.27M5.64 18.36l1.27-1.27M17.09 6.91l1.27-1.27" />
    </>
  ),
  moon: (
    <path d="M9.43 3.93A7.8 7.8 0 0 0 20.07 14.57 8.6 8.6 0 1 1 9.43 3.93z" />
  ),
  motion: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 9v6M14 9v6" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 12.2 2 2 4.2-4.2" />
    </>
  ),
  warn: (
    <>
      <path d="M10.4 4.4a1.85 1.85 0 0 1 3.2 0l7.2 12.6a1.85 1.85 0 0 1-1.6 2.8H4.8a1.85 1.85 0 0 1-1.6-2.8z" />
      <path d="M12 9.5v3.7M12 16.4h.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.8h.01" />
    </>
  ),
  logout: (
    <path d="M14.5 4.5h2.8a2.7 2.7 0 0 1 2.7 2.7v9.6a2.7 2.7 0 0 1-2.7 2.7h-2.8M9.5 8 5.5 12l4 4M5.8 12H15" />
  ),
  tune: (
    <path d="M5 6.5h8.5m4 0H19M5 12h3m4 0h7M5 17.5h8.5m4 0H19M15.5 4.5v4M10 10v4M15.5 15.5v4" />
  ),
  lock: (
    <>
      <rect x="4" y="10.5" width="16" height="10.5" rx="3.8" />
      <path d="M8 10.5v-3a4 4 0 0 1 8 0v3" />
    </>
  ),
} as const;

export type AppIconName = keyof typeof outline;

type Filled = (mask: string) => ReactNode;

/** Inverted negative-space filled variants used for the active nav route. */
const filled: Partial<Record<AppIconName, Filled>> = {
  dashboard: () => (
    <path
      fillRule="evenodd"
      d="M10.7 3.5 4.1 9a2.2 2.2 0 0 0-.8 1.7v7.6A2.7 2.7 0 0 0 6 21h12a2.7 2.7 0 0 0 2.7-2.7v-7.6a2.2 2.2 0 0 0-.8-1.7l-6.6-5.5a2.1 2.1 0 0 0-2.6 0zM9.8 15.5a1.2 1.2 0 0 1 1.2-1.2h2a1.2 1.2 0 0 1 1.2 1.2V21H9.8z"
    />
  ),
  roadmap: (m) => (
    <>
      <mask id={m}>
        <rect width="24" height="24" fill="#fff" />
        <path
          d="M9 3v18M15 3v18"
          stroke="#000"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </mask>
      <path
        mask={`url(#${m})`}
        d="M8.5 3.7 4.2 5.7A1.8 1.8 0 0 0 3 7.4v11.1a1.7 1.7 0 0 0 2.4 1.5l3.6-1.6 5.5 2.2a1.8 1.8 0 0 0 1.4 0l3.9-1.8a1.8 1.8 0 0 0 1.2-1.7V5.9a1.7 1.7 0 0 0-2.4-1.5L15 6.1 9.5 3.7a1.8 1.8 0 0 0-1 0z"
      />
    </>
  ),
  planner: (m) => (
    <>
      <mask id={m}>
        <rect width="24" height="24" fill="#fff" />
        <path
          d="M12 7.2V12l3.2 2"
          fill="none"
          stroke="#000"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <circle cx="12" cy="12" r="9.5" mask={`url(#${m})`} />
    </>
  ),
  progress: (m) => (
    <>
      <mask id={m}>
        <rect width="24" height="24" fill="#fff" />
        <path
          d="m6.5 15.5 3.4-3.4 2.4 2.4 5.2-5.2M14.3 9.3h3.2v3.2"
          fill="none"
          stroke="#000"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </mask>
      <rect x="2.5" y="3.5" width="19" height="17" rx="5" mask={`url(#${m})`} />
    </>
  ),
  achievements: (m) => (
    <>
      <mask id={m}>
        <rect width="24" height="24" fill="#fff" />
        <circle cx="12" cy="9" r="2.2" fill="#000" />
      </mask>
      <path
        mask={`url(#${m})`}
        d="M18.5 5h-.8v-.4A1.6 1.6 0 0 0 16.1 3H7.9a1.6 1.6 0 0 0-1.6 1.6V5h-.8a2.2 2.2 0 0 0-2.2 2.2v.9a4.2 4.2 0 0 0 3.5 4.1 5.8 5.8 0 0 0 4.1 2.8v2.8H8.4a1.2 1.2 0 0 0 0 2.4h7.2a1.2 1.2 0 0 0 0-2.4h-2.5V15a5.8 5.8 0 0 0 4.1-2.8 4.2 4.2 0 0 0 3.5-4.1v-.9A2.2 2.2 0 0 0 18.5 5z"
      />
    </>
  ),
  community: () => (
    <path d="M9.2 11.2a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6zm0 2c-3.1 0-6.4 1.5-6.4 4.5V19a1.5 1.5 0 0 0 1.5 1.5h9.8a1.5 1.5 0 0 0 1.5-1.5v-1.3c0-3-3.3-4.5-6.4-4.5zm7.2-1.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6zm0 2c-.5 0-1 .08-1.5.2a5.2 5.2 0 0 1 2.2 4.1V19a1.5 1.5 0 0 0 1.5 1.5h1.5a1.5 1.5 0 0 0 1.5-1.5v-1.1c0-2.6-2.7-4.5-5.2-4.5z" />
  ),
  settings: (m) => (
    <>
      <mask id={m}>
        <rect width="24" height="24" fill="#fff" />
        <circle cx="12" cy="12" r="3.4" fill="#000" />
      </mask>
      <path
        mask={`url(#${m})`}
        strokeLinejoin="round"
        d="M18.9 12.9a6.8 6.8 0 0 0 0-1.8l1.7-1.3a1 1 0 0 0 .2-1.3l-1.6-2.8a1 1 0 0 0-1.2-.4l-2 .8a6.8 6.8 0 0 0-1.5-.9l-.3-2.1a1 1 0 0 0-1-.9h-3.2a1 1 0 0 0-1 .9l-.3 2.1a6.8 6.8 0 0 0-1.5.9l-2-.8a1 1 0 0 0-1.2.4L2.4 8.5a1 1 0 0 0 .2 1.3l1.7 1.3a6.8 6.8 0 0 0 0 1.8l-1.7 1.3a1 1 0 0 0-.2 1.3L4 18.3a1 1 0 0 0 1.2.4l2-.8a6.8 6.8 0 0 0 1.5.9l.3 2.1a1 1 0 0 0 1 .9h3.2a1 1 0 0 0 1-.9l.3-2.1a6.8 6.8 0 0 0 1.5-.9l2 .8a1 1 0 0 0 1.2-.4l1.6-2.8a1 1 0 0 0-.2-1.3z"
      />
    </>
  ),
};

export function hasFilledIcon(name: AppIconName): boolean {
  return name in filled;
}

export function AppIcon({
  name,
  variant = 'outline',
  size = 24,
  className,
}: {
  name: AppIconName;
  variant?: 'outline' | 'filled';
  size?: number;
  className?: string;
}) {
  const mask = `ui-icon-${useId().replace(/:/g, '')}`;
  const solid = variant === 'filled' ? filled[name] : undefined;
  const classes = ['ui-icon', className].filter(Boolean).join(' ');
  if (solid)
    return (
      <svg
        className={classes}
        aria-hidden="true"
        focusable="false"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        {solid(mask)}
      </svg>
    );
  return (
    <svg
      className={classes}
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {outline[name]}
    </svg>
  );
}
