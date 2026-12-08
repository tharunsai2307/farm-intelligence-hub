import { redis } from "./redis";

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Deterministic, edge-safe FNV-1a 64-bit hex hash for cache keys.
 */
export function hashKey(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export type CacheOptions<T> = {
  /** Return false to skip caching (e.g., failed ServiceResult or null). */
  shouldCache?: (value: T) => boolean;
};

/**
 * Read-through cache backed by Redis (Upstash REST) with L1 in-memory fallback
 * and single-flight request coalescing to prevent cache stampedes.
 */
export async function cached<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
  opts?: CacheOptions<T>,
): Promise<T> {
  const hit = await redis.get<T>(key);
  if (hit !== null) {
    return hit;
  }

  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) {
    return pending;
  }

  const promise = (async () => {
    try {
      const value = await fetcher();
      const allow = opts?.shouldCache
        ? opts.shouldCache(value)
        : value !== null && value !== undefined;
      if (allow) {
        await redis.set(key, value, ttlSeconds);
      }
      return value;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

export async function invalidateCache(key: string): Promise<void> {
  await redis.del(key);
}

export async function invalidateCachePrefix(prefix: string): Promise<void> {
  await redis.delByPrefix(prefix);
}
