import { redis } from "./redis";

export type RateLimitPolicy = {
  name: string;
  limit: number;
  windowSeconds: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // epoch seconds
  retryAfterSeconds: number;
  backend: "redis" | "memory";
};

export const RATE_LIMIT_POLICIES = {
  httpGeneral: { name: "http-general", limit: 120, windowSeconds: 60 },
  httpApi: { name: "http-api", limit: 60, windowSeconds: 60 },
  httpAuth: { name: "http-auth", limit: 20, windowSeconds: 60 },
  aiAgriMind: { name: "ai-agrimind", limit: 15, windowSeconds: 60 },
  aiCrop: { name: "ai-crop", limit: 10, windowSeconds: 60 },
  weatherSync: { name: "weather-sync", limit: 20, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitPolicy>;

export async function checkRateLimit(
  policy: RateLimitPolicy,
  identifier: string,
): Promise<RateLimitResult> {
  const safeId = identifier.replace(/[^a-zA-Z0-9._:-]/g, "_").slice(0, 120) || "anon";
  const key = `rl:${policy.name}:${safeId}`;
  const { count, ttlSeconds, backend } = await redis.incr(key, policy.windowSeconds);
  const nowSec = Math.floor(Date.now() / 1000);
  const allowed = count <= policy.limit;

  return {
    allowed,
    limit: policy.limit,
    remaining: Math.max(0, policy.limit - count),
    resetAt: nowSec + ttlSeconds,
    retryAfterSeconds: allowed ? 0 : ttlSeconds,
    backend,
  };
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();

  return "local";
}

export function applyRateLimitHeaders(headers: Headers, result: RateLimitResult): void {
  headers.set("X-RateLimit-Limit", String(result.limit));
  headers.set("X-RateLimit-Remaining", String(result.remaining));
  headers.set("X-RateLimit-Reset", String(result.resetAt));
  headers.set("X-Cache-Backend", result.backend);
}

export function rateLimitExceededResponse(result: RateLimitResult): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "Retry-After": String(result.retryAfterSeconds),
    "Cache-Control": "no-store",
  });
  applyRateLimitHeaders(headers, result);

  return new Response(
    JSON.stringify({
      error: "Too many requests. Please slow down and try again shortly.",
      retryAfterSeconds: result.retryAfterSeconds,
    }),
    { status: 429, headers },
  );
}
