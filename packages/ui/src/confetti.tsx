'use client';

import type { CSSProperties } from 'react';

const pieces = 28;

/**
 * One short confetti burst. Render it only when motion is allowed; it calls
 * `onDone` when the last piece lands. Decorative, so hidden from assistive tech.
 */
export function Confetti({ onDone }: { onDone?: () => void }) {
  return (
    <div className="ui-confetti" aria-hidden="true">
      {Array.from({ length: pieces }, (_, index) => (
        <span
          key={index}
          className={`ui-confetti-piece ui-confetti-tone-${index % 4}`}
          style={
            {
              '--confetti-x': `${((index * 37) % 100).toFixed(0)}%`,
              '--confetti-delay': `${(index % 7) * 60}ms`,
              '--confetti-turn': `${(index % 5) * 90 + 180}deg`,
            } as CSSProperties
          }
          onAnimationEnd={index === pieces - 1 ? onDone : undefined}
        />
      ))}
    </div>
  );
}
