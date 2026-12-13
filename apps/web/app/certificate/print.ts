// Download PDF for the certificate (#127, 36b): the browser's own print
// window, where the learner picks "Save as PDF". Pure and free of React.

export type PrintResult = 'opened' | 'unsupported';

// Opens the print window of `target` (the page's window). A browser without
// one, or one that refuses it, reports 'unsupported' instead of throwing.
export function printCertificate(
  target: { print?: unknown } | undefined,
): PrintResult {
  const print = target?.print;
  if (typeof print !== 'function') return 'unsupported';
  try {
    // Called on its owner: window.print throws when detached from window.
    print.call(target);
    return 'opened';
  } catch {
    return 'unsupported';
  }
}

const verifyPath = '/certificates/verify';

// The verify form page printed on the certificate. Only a bare http(s)
// origin (no path, query or credentials) is joined to the path; anything
// else, or no origin yet (the server render), gives the relative path.
export function certificateVerifyAddress(origin: string | null): string {
  if (!origin) return verifyPath;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return verifyPath;
  }
  const bare =
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    !url.username &&
    !url.password &&
    url.origin === origin;
  return bare ? `${url.origin}${verifyPath}` : verifyPath;
}
