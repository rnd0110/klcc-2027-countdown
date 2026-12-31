/** Token bucket: `burst` at once, then one more every `refillMs`. */
export function createRateLimiter(burst: number, refillMs: number, clock: () => number = Date.now): () => boolean {
  let tokens = burst;
  let last = clock();
  return () => {
    const now = clock();
    tokens = Math.min(burst, tokens + Math.max(0, now - last) / refillMs);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}
