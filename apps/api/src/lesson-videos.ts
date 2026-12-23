// Owner-approved YouTube playlist for each course, keyed by course (stage)
// key. Command Line stays without a video until the short ID `PLPekubhUiZ90`
// is confirmed to be a real, embeddable playlist. Reactjs plays Elzero Web
// School's "Learn Reactjs" playlist, which the owner sent (#41, 2026-12-23).
const playlists: Record<string, string> = {
  html: 'PLDoPjvoNmBAw_t_XWUFbBX-c9MafPk9ji',
  css: 'PLDoPjvoNmBAzjsz06gkzlSrlev53MGIKe',
  javascript: 'PLDoPjvoNmBAx3kiplQR_oeDqLDBUDYwVv',
  sass: 'PLDoPjvoNmBAzlpyFHOaB3b-eubmF0TAV2',
  typescript: 'PLDoPjvoNmBAy532K9M_fjiAmrJ0gkCyLJ',
  jest: 'PLDoPjvoNmBAwSrfBPERTnCmWAbcMAwG9O',
  reactjs: 'PLOORLoXkJA58',
};

// `number` is the 1-based lesson number among the course's lessons, which is
// the video's 1-based position in the playlist.
export function lessonVideo(courseKey: string, number: number) {
  const playlistId = Object.hasOwn(playlists, courseKey)
    ? playlists[courseKey]
    : undefined;
  return playlistId ? { playlistId, index: number } : null;
}
