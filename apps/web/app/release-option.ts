// Native options cannot contain <bdi>, so use Unicode isolates for each value.
export function releaseOptionText(label: string, date: string) {
  return `\u2068${label}\u2069 · \u2068${date}\u2069`;
}
