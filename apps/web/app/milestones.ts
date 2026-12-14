// Full Track milestone celebrations (PRD F23). Pure helpers; the browser
// stores the seen milestones per version under `milestoneStorageKey`.
export const MILESTONE_CONFIG = {
  version: 'milestones-v1',
  thresholds: [10, 25, 50, 100],
} as const;

export const milestoneStorageKey = 'elzero-milestones-seen';
export const mascotStorageKey = 'elzero-mascot-hidden';
// Dispatched on window after the settings page changes the study buddy, so
// the shell re-reads the key without a reload.
export const mascotChangeEvent = 'elzero-mascot-change';

export type SeenMilestones = Record<string, number[]>;

/** Thresholds reached for the first time in `version`, ascending. */
export function detectMilestones(
  percent: number,
  seen: SeenMilestones,
  version: string,
): { fresh: number[]; seen: SeenMilestones } {
  const before = seen[version] ?? [];
  const fresh = MILESTONE_CONFIG.thresholds.filter(
    (threshold) => percent >= threshold && !before.includes(threshold),
  );
  // Older versions are dropped so storage never grows.
  return { fresh, seen: { [version]: [...before, ...fresh] } };
}

/** Reads stored seen milestones; anything malformed counts as nothing seen. */
export function parseSeen(raw: string | null): SeenMilestones {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const entries = Object.entries(value);
    return entries.every(
      ([, list]) =>
        Array.isArray(list) && list.every((item) => typeof item === 'number'),
    )
      ? (Object.fromEntries(entries) as SeenMilestones)
      : {};
  } catch {
    return {};
  }
}

export function confettiAllowed(motion: {
  prefersReduced: boolean;
  dataReducedMotion: boolean;
}) {
  return !motion.prefersReduced && !motion.dataReducedMotion;
}
