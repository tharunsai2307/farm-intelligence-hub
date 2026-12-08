// src/routes/~oauth/callback.ts
import { createFileRoute } from "@tanstack/react-router";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || process.env.VITE_GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || "http://localhost:8080/~oauth/callback"; // must match Google OAuth authorized redirect

/** Callback endpoint – Google returns an auth code via GET */
export const GET = async ({ request }: { request: Request }) => {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    return new Response(JSON.stringify({ error: "Missing code or state" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Exchange auth code for tokens
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID ?? "",
      client_secret: CLIENT_SECRET ?? "",
      code,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
    }),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.json().catch(() => ({}));
    return new Response(JSON.stringify({ error: `Token exchange failed: ${err.error || tokenRes.statusText}` }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const tokenData = await tokenRes.json();
  const { access_token, id_token } = tokenData;

  // Fetch user profile (optional)
  const userInfoRes = await fetch(
    `https://www.googleapis.com/oauth2/v3/userinfo?access_token=${access_token}`
  );
  const userInfo = await userInfoRes.json().catch(() => ({}));

  // Render an HTML page that sets the auth tokens in client storage / Supabase and redirects to dashboard
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Completing Sign-In | AgriTwin OS</title>
  <style>
    body {
      background: #0d1512;
      color: #e5f5ed;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      margin: 0;
    }
    .card {
      background: rgba(255,255,255,0.05);
      border: 1px solid rgba(255,255,255,0.1);
      border-radius: 16px;
      padding: 32px 48px;
      text-align: center;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
    }
    .spinner {
      width: 40px;
      height: 40px;
      border: 3px solid rgba(52,211,153,0.2);
      border-top-color: #34d399;
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      margin: 0 auto 20px;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    h2 { font-size: 20px; margin: 0 0 8px; font-weight: 500; }
    p { font-size: 14px; color: #a0b5ab; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="spinner"></div>
    <h2>Welcome to AgriTwin OS</h2>
    <p id="status-text">Completing sign-in, redirecting...</p>
  </div>
  <script type="module">
    import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

    const SUPABASE_URL = ${JSON.stringify(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "https://oowfwybburyiqlzhrbih.supabase.co")};
    const SUPABASE_KEY = ${JSON.stringify(process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_IVIzFMq1uQWkps5rVg04Bg_dzOM9u9r")};
    const idToken = ${JSON.stringify(id_token || "")};
    const userInfo = ${JSON.stringify(userInfo || {})};

    async function finish() {
      try {
        if (SUPABASE_URL && SUPABASE_KEY && idToken) {
          const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
          const { data, error } = await supabase.auth.signInWithIdToken({
            provider: "google",
            token: idToken,
          });
          if (!error && data.session) {
            window.location.href = "/app/dashboard";
            return;
          }
        }
      } catch (err) {
        console.warn("Supabase IdToken sign in error:", err);
      }

      // Clear any prior demo session when a real Google user signs in
      try {
        sessionStorage.removeItem("demo_mode");
        localStorage.removeItem("demo_mode");
        document.cookie = "agritwin_demo=; path=/; max-age=0";
      } catch (_) {}

      // Store Google user info for session persistence across the app
      if (userInfo && (userInfo.email || userInfo.sub)) {
        const payload = JSON.stringify(userInfo);
        try {
          sessionStorage.setItem("google_user", payload);
          localStorage.setItem("google_user", payload);
        } catch (_) {}
      }

      window.location.replace("/app/dashboard");
    }

    finish();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
};

export const Route = createFileRoute("/~oauth/callback")({
  server: { handlers: { GET } },
});
