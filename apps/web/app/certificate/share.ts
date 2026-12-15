// The address of the learner's public share link (#128, 36c). With a bare
// http(s) origin (no path, query, fragment or credentials) it is absolute,
// otherwise the path alone. It is built from the share code only, never from
// the verification code.
export function certificateShareAddress(
  origin: string | null,
  shareCode: string,
): string {
  const path = `/certificates/share/${shareCode}`;
  if (!origin) return path;
  try {
    const url = new URL(origin);
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.origin === origin &&
      url.username === '' &&
      url.password === ''
    )
      return `${url.origin}${path}`;
  } catch {
    // Not a URL: the path is still a working link.
  }
  return path;
}
