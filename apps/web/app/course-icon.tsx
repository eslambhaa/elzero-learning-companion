export function CourseIcon({ name }: { name: string }) {
  const icons: Record<string, React.ReactNode> = {
    HTML: (
      <>
        <path d="M5.2 4.6a1.6 1.6 0 0 1 1.6-1.6h10.4a1.6 1.6 0 0 1 1.6 1.6l-1.1 12.8a2 2 0 0 1-1.35 1.72l-3.7 1.23a2 2 0 0 1-1.3 0l-3.7-1.23a2 2 0 0 1-1.35-1.72L5.2 4.6z" />
        <path d="M15.1 7.4H9.4l-.3 3.5h5.4a.8.8 0 0 1 .8.88l-.35 3.2a.9.9 0 0 1-.62.75l-2.33.72-2.33-.72a.8.8 0 0 1-.52-.63" />
      </>
    ),
    CSS: (
      <>
        <path d="M5.2 4.6a1.6 1.6 0 0 1 1.6-1.6h10.4a1.6 1.6 0 0 1 1.6 1.6l-1.1 12.8a2 2 0 0 1-1.35 1.72l-3.7 1.23a2 2 0 0 1-1.3 0l-3.7-1.23a2 2 0 0 1-1.35-1.72L5.2 4.6z" />
        <path d="M9.1 7.4h5.9l-.35 3.4h-4.4" />
        <path d="M14.6 10.8h.4a.8.8 0 0 1 .8.88l-.35 3.2a.9.9 0 0 1-.62.75l-2.33.72-2.33-.72a.8.8 0 0 1-.52-.63" />
      </>
    ),
    JavaScript: (
      <>
        <path d="M11.4 9.5v6.2a2.3 2.3 0 0 1-2.3 2.3 2 2 0 0 1-1.8-1" />
        <path d="M19.2 11a2 2 0 0 0-2-1.5h-.9a1.9 1.9 0 0 0-1.9 1.9c0 1.1.7 1.7 2 2l1 .25c1.3.35 2 1 2 2a2 2 0 0 1-2 1.95h-1.1a2.1 2.1 0 0 1-2-1.45" />
      </>
    ),
    Reactjs: (
      <>
        <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
        <ellipse cx="12" cy="12" rx="9" ry="3.6" />
        <ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)" />
        <ellipse
          cx="12"
          cy="12"
          rx="9"
          ry="3.6"
          transform="rotate(120 12 12)"
        />
      </>
    ),
    'Command Line': (
      <>
        <rect x="3" y="4" width="18" height="16" rx="4" />
        <line x1="3.5" y1="8.8" x2="20.5" y2="8.8" />
        <circle cx="6.3" cy="6.4" r=".75" fill="currentColor" stroke="none" />
        <circle cx="8.6" cy="6.4" r=".75" fill="currentColor" stroke="none" />
        <circle cx="10.9" cy="6.4" r=".75" fill="currentColor" stroke="none" />
        <path d="M7.5 12.2l2.5 2a.55.55 0 0 1 0 .85l-2.5 2" />
        <line x1="12.6" y1="16.4" x2="16.5" y2="16.4" />
      </>
    ),
    Jest: (
      <>
        <path d="M8.8 5.2h6.4a.8.8 0 0 1 .76 1.05l-1.2 3.8a.6.6 0 0 1-1.08.15L12 7.8l-1.68 2.4a.6.6 0 0 1-1.08-.15l-1.2-3.8A.8.8 0 0 1 8.8 5.2z" />
        <circle cx="6.8" cy="12.8" r="1.4" />
        <circle cx="12" cy="12.2" r="1.4" />
        <circle cx="17.2" cy="12.8" r="1.4" />
        <path d="M6.4 15.6c-.4 2.2 1.2 3.8 3.6 3.8 2.8 0 4.8-1.4 7.1-2.1 1.1-.35 1.8-1.1 1.6-2.1" />
      </>
    ),
    TypeScript: (
      <>
        <line x1="6.8" y1="10" x2="12.6" y2="10" />
        <line x1="9.7" y1="10" x2="9.7" y2="18.2" />
        <path d="M19.4 11.4a2 2 0 0 0-2-1.4h-1a1.9 1.9 0 0 0-1.9 1.9c0 1.1.7 1.7 2 2l1 .25c1.3.35 2 1 2 2a2 2 0 0 1-2 1.95h-1.1a2.1 2.1 0 0 1-2-1.45" />
      </>
    ),
    SASS: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M15.6 8.8c0-1.6-1.6-2.8-3.8-2.8-2.3 0-4 1.4-4 3.1 0 1.7 1.4 2.6 3.7 3.1 2.2.5 3.4 1.3 3.4 2.8 0 1.7-1.6 3-3.9 3-1.9 0-3.3-.8-3.7-2.1" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      width="30"
      height="30"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  );
}
