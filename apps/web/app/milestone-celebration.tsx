'use client';

import { Banner, Button, Confetti } from '@elzero/ui';
import { useEffect, useState } from 'react';
import { fill, habitsText } from './habits-view';
import {
  MILESTONE_CONFIG,
  confettiAllowed,
  detectMilestones,
  milestoneStorageKey,
  parseSeen,
} from './milestones';
import type { Locale } from './preferences';

// Celebrates the first time Full Track progress reaches a milestone in this
// curriculum version. Seen milestones are stored as soon as they show, so a
// reload never repeats them.
export function MilestoneCelebration({
  percent,
  curriculum,
  locale,
}: {
  percent: number | null;
  curriculum: string | null;
  locale: Locale;
}) {
  const t = habitsText[locale];
  const [reached, setReached] = useState<number | null>(null);
  const [confetti, setConfetti] = useState(false);

  useEffect(() => {
    // A missing curriculum label would re-arm milestones on the next load.
    if (percent === null || curriculum === null) return;
    const version = `${MILESTONE_CONFIG.version}:${curriculum}`;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(milestoneStorageKey);
    } catch {
      return; // Without storage we cannot promise "once", so stay quiet.
    }
    const { fresh, seen } = detectMilestones(
      percent,
      parseSeen(stored),
      version,
    );
    if (!fresh.length) return;
    try {
      window.localStorage.setItem(milestoneStorageKey, JSON.stringify(seen));
    } catch {
      return;
    }
    setReached(fresh[fresh.length - 1]);
    setConfetti(
      confettiAllowed({
        prefersReduced: window.matchMedia('(prefers-reduced-motion: reduce)')
          .matches,
        dataReducedMotion:
          document.documentElement.dataset.reducedMotion === 'true',
      }),
    );
  }, [percent, curriculum]);

  if (reached === null) return null;
  return (
    <div className="milestone-celebration">
      <Banner
        tone="success"
        title={fill(t.milestoneTitle, { percent: reached })}
        action={
          <Button variant="text" onClick={() => setReached(null)}>
            {t.milestoneClose}
          </Button>
        }
      >
        {reached === 100 ? t.milestoneDone : t.milestoneBody}
      </Banner>
      {confetti && <Confetti onDone={() => setConfetti(false)} />}
    </div>
  );
}
