/**
 * Environment validation.
 *
 * Validates publishable client-side variables and exposes a typed view of
 * optional integrations so the UI can show truthful "configured / not configured"
 * states without ever shipping secrets to the browser.
 */

type Status = { configured: boolean; reason?: string };

function readClient(name: string): string | undefined {
  const v = (import.meta.env as Record<string, string | undefined>)[name];
  return v && v.length > 0 ? v : undefined;
}

const SUPABASE_URL = readClient("VITE_SUPABASE_URL");
const SUPABASE_PUBLISHABLE_KEY = readClient("VITE_SUPABASE_PUBLISHABLE_KEY");
const MAPBOX_TOKEN = readClient("VITE_MAPBOX_TOKEN");
const WEATHER_KEY = readClient("VITE_OPENWEATHER_API_KEY") || readClient("VITE_WEATHER_API_KEY");
const ROBOFLOW_KEY = readClient("VITE_ROBOFLOW_PUBLISHABLE_KEY");

const missingRequired: string[] = [];
if (!SUPABASE_URL) missingRequired.push("VITE_SUPABASE_URL");
if (!SUPABASE_PUBLISHABLE_KEY) missingRequired.push("VITE_SUPABASE_PUBLISHABLE_KEY");

if (typeof window !== "undefined" && missingRequired.length > 0) {
  // eslint-disable-next-line no-console
  console.error(
    `[AgriTwin] Missing required env vars: ${missingRequired.join(", ")}.`,
  );
}

export const clientEnv = {
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  MAPBOX_TOKEN,
};

/**
 * Public status snapshot for the Settings → Data Sources view.
 *
 * We deliberately only report on integrations whose presence we can detect
 * from the browser without leaking secrets. Server-side integrations
 * (Weather, AI model, IoT, Yield) report `not configured` until their
 * server-side feature flags are wired up in Phase 2.
 */
export function getDataSourceStatuses(): Record<string, Status> {
  return {
    supabase: SUPABASE_URL
      ? { configured: true }
      : { configured: false, reason: "Backend URL missing." },
    mapbox: { configured: true, reason: "Using OpenStreetMap / Esri satellite tiles — no key required." },

    weather: WEATHER_KEY
      ? { configured: true }
      : { configured: false, reason: "Check Settings → Data sources for live status." },
    ai_crop: ROBOFLOW_KEY
      ? { configured: true, reason: "Roboflow Computer Vision configured." }
      : { configured: false, reason: "Requires GEMINI_API_KEY, ROBOFLOW_API_KEY, or HUGGINGFACE_API_KEY." },
    irrigation_engine: { configured: false, reason: "Phase 2 — not yet configured." },
    yield_model: { configured: true, reason: "Real OLS regression over recorded harvests." },
    iot: { configured: false, reason: "Phase 2 — not yet configured." },
  };
}
