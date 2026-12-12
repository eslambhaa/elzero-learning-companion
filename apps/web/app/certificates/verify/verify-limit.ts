// Per-visitor limit for the public certificate check (#36, 36a): an
// in-memory fixed window per client address in this web process, with the
// same algorithm as the API's createWriteLimit. Only lookups count.
export const VERIFY_PAGE_CHECKS_PER_WINDOW = 20;
export const VERIFY_PAGE_WINDOW_MS = 60_000;
export const VERIFY_PAGE_MAX_KEYS = 10_000;

export type VerifyLimitResult = { ok: true } | { retryAfterSeconds: number };

export function createVerifyLimit({
  windowMs = VERIFY_PAGE_WINDOW_MS,
  maxPerWindow = VERIFY_PAGE_CHECKS_PER_WINDOW,
  maxKeys = VERIFY_PAGE_MAX_KEYS,
}: { windowMs?: number; maxPerWindow?: number; maxKeys?: number } = {}) {
  const keys = new Map<string, { since: number; count: number }>();
  return {
    check(key: string, now = Date.now()): VerifyLimitResult {
      const entry = keys.get(key);
      if (entry && now - entry.since < windowMs) {
        if (entry.count >= maxPerWindow)
          return {
            retryAfterSeconds: Math.max(
              1,
              Math.ceil((entry.since + windowMs - now) / 1000),
            ),
          };
        entry.count++;
        return { ok: true };
      }
      for (const [k, value] of keys) {
        if (now - value.since >= windowMs) keys.delete(k);
      }
      if (keys.size >= maxKeys)
        return { retryAfterSeconds: Math.ceil(windowMs / 1000) };
      keys.set(key, { since: now, count: 1 });
      return { ok: true };
    },
  };
}

// The client address as set by the hosting platform: the first
// x-forwarded-for entry, else x-real-ip, else one shared key.
//
// Accepted for now (spec open question 5): the web host is not chosen yet
// (Technical Design §G), so which hop the platform itself sets is not known.
// On a host that appends to a client-sent x-forwarded-for, the first entry
// is the client's own claim: rotating it skips this limit, and filling the
// key table makes new visitors wait up to a minute. Neither exposes anything,
// since codes have 160 bits, and the API's one shared bucket still caps
// database load. When the host is chosen, key on the hop that platform sets
// (its own header, or the rightmost entry its proxy appends).
export function verifyClientKey(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const real = headers.get('x-real-ip')?.trim();
  return (forwarded || real || 'unknown').slice(0, 100);
}

// One limit for this web process.
export const verifyPageLimit = createVerifyLimit();
