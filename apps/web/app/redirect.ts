const fallback = '/dashboard';
function unsafe(value: string) {
  return [...value].some((char) => {
    const code = char.charCodeAt(0);
    return code < 0x20 || code === 0x7f || char === '\\';
  });
}

// Accepts only same-origin relative paths for post-sign-in redirects.
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) {
    return fallback;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (unsafe(value) || unsafe(decoded) || decoded.startsWith('//')) {
    return fallback;
  }
  const base = 'http://localhost';
  return new URL(value, base).origin === base ? value : fallback;
}
