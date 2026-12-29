// The text of our on-platform exercises. In a source text, «code» is a piece
// of code: English shows it as it is, and Arabic isolates it, so its quotes
// and symbols keep their left-to-right order inside a right-to-left line.
// The wording rules and the glossary are in docs/exercise-wording.md.
export const englishText = (text: string) => text.replace(/[«»]/g, '');
export const arabicText = (text: string) =>
  text.replace(/«/g, '\u2066').replace(/»/g, '\u2069');
