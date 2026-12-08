import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  applyRateLimitHeaders,
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_POLICIES,
  rateLimitExceededResponse,
} from "./lib/server/rate-limit";
import { setRuntimeEnv } from "./lib/server/redis";

const STATIC_ASSET_RE =
  /^(?:\/assets\/|\/_build\/|\/favicon\.ico$|\/robots\.txt$)|\.[a-z0-9]{2,5}$/i;

function selectRateLimitPolicy(pathname: string) {
  if (pathname.startsWith("/~oauth") || pathname.startsWith("/login")) {
    return RATE_LIMIT_POLICIES.httpAuth;
  }
  if (pathname.startsWith("/_serverFn") || pathname.startsWith("/api/")) {
    return RATE_LIMIT_POLICIES.httpApi;
  }
  return RATE_LIMIT_POLICIES.httpGeneral;
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    setRuntimeEnv(env);
    try {
      const url = new URL(request.url);
      let rlResult: Awaited<ReturnType<typeof checkRateLimit>> | null = null;
      if (!STATIC_ASSET_RE.test(url.pathname)) {
        const policy = selectRateLimitPolicy(url.pathname);
        rlResult = await checkRateLimit(policy, getClientIp(request));
        if (!rlResult.allowed) {
          return rateLimitExceededResponse(rlResult);
        }
      }

      const handler = await getServerEntry();
      const response = await normalizeCatastrophicSsrResponse(
        await handler.fetch(request, env, ctx),
      );
      if (!rlResult) return response;

      const headers = new Headers(response.headers);
      applyRateLimitHeaders(headers, rlResult);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
