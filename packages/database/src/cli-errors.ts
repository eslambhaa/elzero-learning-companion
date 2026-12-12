// Error text for the owner CLIs (db:migrate and verify:staging). Their
// connection URL holds the owner password, and Node prints a bad URL in full
// when a parse error is left uncaught, so these CLIs print only this text.

const invalidUrlCodes = new Set(['ERR_INVALID_URL', 'ERR_INVALID_URL_SCHEME']);

function isUrlParseError(error: unknown) {
  if (error instanceof URIError) return true;
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && invalidUrlCodes.has(code);
}

// Removes the URL itself, its password (raw and decoded) and any
// `scheme://user:password@` part from a message, in case a driver repeats it.
function scrub(message: string, url: string) {
  const secrets = new Set<string>([url]);
  const match = /^[a-z][a-z0-9+.-]*:\/\/[^:/?#@]*:(.*)@/i.exec(url);
  if (match?.[1]) {
    secrets.add(match[1]);
    try {
      secrets.add(decodeURIComponent(match[1]));
    } catch {
      // A password that is not valid percent-encoding stays raw.
    }
  }
  let text = message;
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (secret) text = text.split(secret).join('[hidden]');
  }
  return text.replace(/(:\/\/[^\s:/@]*):[^\s@]*@/g, '$1:[hidden]@');
}

export function connectionErrorMessage(
  error: unknown,
  variable: string,
  url: string,
) {
  if (isUrlParseError(error)) {
    return `${variable} is not a valid connection URL. URL-encode @ : / ? # and % in the password.`;
  }
  // A driver error often keeps the database's own reason in `cause`.
  const parts: string[] = [];
  let current: unknown = error;
  while (current !== undefined && parts.length < 3) {
    parts.push(current instanceof Error ? current.message : String(current));
    current = current instanceof Error ? current.cause : undefined;
  }
  return scrub(parts.join(': '), url);
}
