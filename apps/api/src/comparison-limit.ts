// Per-process admission control protects the shared pool before any DB work.
// An expired entry is removed before admitting a new identity.
export function createComparisonLimit() {
  const windowMs = 60_000;
  const maxPerWindow = 6;
  const maxIdentities = 4096;
  const maxConcurrent = 4;
  const users = new Map<string, { since: number; count: number }>();
  let active = 0;
  return {
    acquire(user: string, now = Date.now()): 'rate' | 'busy' | (() => void) {
      const entry = users.get(user);
      if (entry && now - entry.since < windowMs && entry.count >= maxPerWindow)
        return 'rate';
      if (active >= maxConcurrent) return 'busy';
      if (!entry || now - entry.since >= windowMs) {
        for (const [key, value] of users) {
          if (now - value.since >= windowMs) users.delete(key);
        }
        if (!users.has(user) && users.size >= maxIdentities) return 'busy';
        users.set(user, { since: now, count: 1 });
      } else {
        entry.count++;
      }
      active++;
      let released = false;
      return () => {
        if (!released) {
          released = true;
          active--;
        }
      };
    },
  };
}
