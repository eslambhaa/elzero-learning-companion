import type { Locale } from './preferences';

export type PlayerInputs = {
  hasVideo: boolean;
  scriptFailed: boolean;
  timedOut: boolean;
  playerError: boolean;
  offline: boolean;
};

// The embedded player is shown only while nothing has gone wrong; any failure
// swaps it for the unavailable state with the official links.
export function playerView(inputs: PlayerInputs): 'player' | 'unavailable' {
  return inputs.hasVideo &&
    !inputs.scriptFailed &&
    !inputs.timedOut &&
    !inputs.playerError &&
    !inputs.offline
    ? 'player'
    : 'unavailable';
}

export function watchUrl(playlistId: string, index: number) {
  const params = new URLSearchParams({ list: playlistId, index: `${index}` });
  return `https://www.youtube.com/watch?${params}`;
}

export function lessonHref(key: string) {
  return `/learn/${encodeURIComponent(key)}`;
}

// The locale's title, falling back to the other language.
export function localizedTitle(
  titles: { titleAr: string | null; titleEn: string | null },
  locale: Locale,
) {
  return (
    (locale === 'ar'
      ? (titles.titleAr ?? titles.titleEn)
      : (titles.titleEn ?? titles.titleAr)) ?? ''
  );
}
