// Invalidating a generation prevents an older request from changing dialog state.
export function createRequestGuard() {
  let generation = 0;
  return {
    start() {
      const current = ++generation;
      return () => current === generation;
    },
    invalidate() {
      generation++;
    },
  };
}
