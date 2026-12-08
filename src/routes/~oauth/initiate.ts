import { createFileRoute } from "@tanstack/react-router";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || "http://localhost:8080/~oauth/callback"; // must match Google OAuth authorized redirect

/** Initiate Google OAuth – redirects browser to Google */
export const GET = async ({ request }: { request: Request }) => {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? crypto.randomUUID();
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", CLIENT_ID ?? "");
  authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("prompt", "select_account");

  return new Response(null, {
    status: 302,
    headers: {
      location: authUrl.toString(),
      "set-cookie": `oauth_state=${state}; HttpOnly; Path=/; SameSite=Lax`,
    },
  });
};

export const Route = createFileRoute("/~oauth/initiate")({
  server: { handlers: { GET } },
});
