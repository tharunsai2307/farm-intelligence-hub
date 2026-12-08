/**
 * Distributed Redis client (Upstash REST API) with automatic bounded
 * in-memory LRU/TTL fallback.
 *
 * Edge & Node compatible: uses only standard `fetch` and `Map`, so it works
 * in Vite dev, Node.js, and Cloudflare Workers without native TCP sockets.
 *
 * Configure via environment variables (or Worker `env` bindings):
 *   UPSTASH_REDIS_REST_URL=https://...upstash.io
 *   UPSTASH_REDIS_REST_TOKEN=...
 * (Also supports KV_REST_API_URL / KV_REST_API_TOKEN.)
 */

type MemoryEntry = {
  value: string;
  expiresAt: number; // epoch ms, 0 = no expiry
};

type CounterEntry = {
  count: number;
  expiresAt: number; // epoch ms
};

const MAX_MEMORY_ENTRIES = 1000;
const REDIS_TIMEOUT_MS = 2000;

const memoryStore = new Map<string, MemoryEntry>();
const memoryCounters = new Map<string, CounterEntry>();
let runtimeEnv: Record<string, string | undefined> = {};
let loggedMemoryMode = false;

export function setRuntimeEnv(env: unknown): void {
  if (env && typeof env === "object") {
    runtimeEnv = env as Record<string, string | undefined>;
  }
}

function readEnv(name: string): string | undefined {
  return (
    runtimeEnv[name] ??
    (typeof process !== "undefined" ? process.env?.[name] : undefined)
  );
}

function getRedisConfig(): { url: string; token: string } | null {
  const url =
    readEnv("UPSTASH_REDIS_REST_URL") ||
    readEnv("KV_REST_API_URL") ||
    (readEnv("REDIS_URL")?.startsWith("http") ? readEnv("REDIS_URL") : undefined);
  const token = readEnv("UPSTASH_REDIS_REST_TOKEN") || readEnv("KV_REST_API_TOKEN");

  if (!url || !token) {
    if (!loggedMemoryMode) {
      loggedMemoryMode = true;
      console.info(
        "[redis] UPSTASH_REDIS_REST_URL/TOKEN not set — using bounded in-memory cache & rate-limit store",
      );
    }
    return null;
  }
  return { url: url.replace(/\/+$/, ""), token };
}

export function getBackendStatus(): { backend: "redis" | "memory"; configured: boolean } {
  const cfg = getRedisConfig();
  return { backend: cfg ? "redis" : "memory", configured: Boolean(cfg) };
}

function pruneMemory(): void {
  const now = Date.now();
  for (const [k, v] of memoryStore) {
    if (v.expiresAt > 0 && v.expiresAt <= now) {
      memoryStore.delete(k);
    }
  }
  while (memoryStore.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memoryStore.keys().next().value;
    if (!oldest) break;
    memoryStore.delete(oldest);
  }
}

function pruneCounters(): void {
  const now = Date.now();
  for (const [k, v] of memoryCounters) {
    if (v.expiresAt <= now) {
      memoryCounters.delete(k);
    }
  }
  while (memoryCounters.size >= MAX_MEMORY_ENTRIES * 2) {
    const oldest = memoryCounters.keys().next().value;
    if (!oldest) break;
    memoryCounters.delete(oldest);
  }
}

async function upstashCommand<T = unknown>(
  cfg: { url: string; token: string },
  command: Array<string | number>,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REDIS_TIMEOUT_MS);
  try {
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: string };
    if (json.error) return null;
    return json.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function upstashPipeline(
  cfg: { url: string; token: string },
  commands: Array<Array<string | number>>,
): Promise<Array<{ result?: unknown; error?: string }> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REDIS_TIMEOUT_MS);
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(commands),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as Array<{ result?: unknown; error?: string }>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const redis = {
  async get<T>(key: string): Promise<T | null> {
    // Check L1 memory first for ultra-fast hit if unexpired
    const mem = memoryStore.get(key);
    if (mem) {
      if (mem.expiresAt === 0 || mem.expiresAt > Date.now()) {
        try {
          return JSON.parse(mem.value) as T;
        } catch {
          memoryStore.delete(key);
        }
      } else {
        memoryStore.delete(key);
      }
    }

    const cfg = getRedisConfig();
    if (!cfg) return null;

    const raw = await upstashCommand<string>(cfg, ["GET", key]);
    if (typeof raw !== "string") return null;
    try {
      const parsed = JSON.parse(raw) as T;
      pruneMemory();
      // Populate L1 memory briefly (30s max) to reduce redundant REST hops
      memoryStore.set(key, { value: raw, expiresAt: Date.now() + 30_000 });
      return parsed;
    } catch {
      return null;
    }
  },

  async set<T>(key: string, value: T, ttlSeconds = 300): Promise<void> {
    const serialized = JSON.stringify(value);
    pruneMemory();
    memoryStore.set(key, {
      value: serialized,
      expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0,
    });

    const cfg = getRedisConfig();
    if (!cfg) return;

    if (ttlSeconds > 0) {
      await upstashCommand(cfg, ["SET", key, serialized, "EX", Math.ceil(ttlSeconds)]);
    } else {
      await upstashCommand(cfg, ["SET", key, serialized]);
    }
  },

  async del(key: string): Promise<void> {
    memoryStore.delete(key);
    const cfg = getRedisConfig();
    if (!cfg) return;
    await upstashCommand(cfg, ["DEL", key]);
  },

  async delByPrefix(prefix: string): Promise<void> {
    for (const k of memoryStore.keys()) {
      if (k.startsWith(prefix)) memoryStore.delete(k);
    }

    const cfg = getRedisConfig();
    if (!cfg) return;

    let cursor = "0";
    for (let i = 0; i < 10; i++) {
      const scanRes = await upstashCommand<[string, string[]]>(cfg, [
        "SCAN",
        cursor,
        "MATCH",
        `${prefix}*`,
        "COUNT",
        100,
      ]);
      if (!scanRes) break;
      const [nextCursor, keys] = scanRes;
      if (Array.isArray(keys) && keys.length > 0) {
        await upstashCommand(cfg, ["DEL", ...keys]);
      }
      cursor = nextCursor;
      if (cursor === "0") break;
    }
  },

  /**
   * Atomically increments a counter for `windowSeconds` and returns
   * `{ count, ttlSeconds, backend }`.
   */
  async incr(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; ttlSeconds: number; backend: "redis" | "memory" }> {
    const cfg = getRedisConfig();
    if (cfg) {
      const results = await upstashPipeline(cfg, [
        ["INCR", key],
        ["TTL", key],
      ]);
      const count = Number(results?.[0]?.result ?? 0);
      let ttl = Number(results?.[1]?.result ?? -1);
      if (count > 0) {
        if (ttl < 0) {
          await upstashCommand(cfg, ["EXPIRE", key, Math.ceil(windowSeconds)]);
          ttl = Math.ceil(windowSeconds);
        }
        return { count, ttlSeconds: Math.max(1, ttl), backend: "redis" };
      }
    }

    pruneCounters();
    const now = Date.now();
    const existing = memoryCounters.get(key);
    if (!existing || existing.expiresAt <= now) {
      const expiresAt = now + windowSeconds * 1000;
      memoryCounters.set(key, { count: 1, expiresAt });
      return { count: 1, ttlSeconds: Math.ceil(windowSeconds), backend: "memory" };
    }

    existing.count += 1;
    const ttlSeconds = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
    return { count: existing.count, ttlSeconds, backend: "memory" };
  },
};
