import { unstable_rethrow } from 'next/navigation';

/**
 * Waits for a server action called from a client form (#83b).
 *
 * A redirect (or notFound) from the action reaches the client as a rejected
 * promise, and Next navigates only if that rejection keeps going up, so
 * Next's own errors are rethrown. Any other failure (offline, server
 * unreachable) resolves to `fallback`, which the form shows as an outcome.
 */
export async function settle<T>(call: Promise<T>, fallback: T): Promise<T> {
  try {
    return await call;
  } catch (error) {
    unstable_rethrow(error);
    return fallback;
  }
}
