/**
 * AgriMind AI Decision Engine — server-only.
 *
 * Pipeline:
 *  1) Gather real data: farm, weather (current + forecast + alerts),
 *     recent crop AI analyses, soil records, irrigation records, crop observations.
 *  2) Ask Lovable AI (Gemini) to produce 1..N grounded recommendations using
 *     ONLY the gathered data. Model is instructed to abstain when data is
 *     insufficient. Returns translations for en/ta/te in the same call.
 *  3) Persist recommendations into public.farm_recommendations (RLS scoped).
 *
 * Never fabricates data. If LOVABLE_API_KEY is missing or the LLM cannot
 * be reached, returns a typed ServiceResult error and persists nothing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { fail, ok, type ServiceResult } from "./result";
import { localFallback, shouldUseLocalFallback } from "./local-fallback";
import { cached, hashKey, invalidateCachePrefix } from "../server/cache";
import { checkRateLimit, RATE_LIMIT_POLICIES } from "../server/rate-limit";

type SB = SupabaseClient<Database>;

export const AGRIMIND_ERRORS = {
  NOT_CONFIGURED: "AgriMind AI is currently unavailable.",
  FARM_NOT_FOUND: "Farm not found or you don't have access.",
  NO_DATA: "Insufficient data to generate recommendation.",
  LLM_FAILED: "AgriMind AI is currently unavailable.",
  PERSIST_FAILED: "Could not save recommendation.",
} as const;

const ALLOWED_TYPES = [
  "Irrigation",
  "Weather",
  "Crop Health",
  "Soil",
  "Harvest Planning",
  "General Advisory",
  "Monitoring Reminder",
  "Resource Optimization",
  "Sustainability",
] as const;
type RecType = (typeof ALLOWED_TYPES)[number];

const ALLOWED_MODULES = [
  "Weather API",
  "Crop Disease AI",
  "Soil Records",
  "Irrigation Records",
  "Crop Observations",
  "Farm Information",
  "User Preferences",
] as const;

export type LangCode = "en" | "ta" | "te";

export type AgriMindRecommendation = {
  id: string;
  recommendation_type: RecType;
  title: string;
  recommendation: string;
  reason: string;
  confidence: "low" | "medium" | "high" | "rule-based";
  source_modules: string[];
  language: LangCode;
  translations: Record<LangCode, { title: string; recommendation: string; reason: string }>;
  created_at: string;
  status: string;
  accepted: boolean;
  dismissed: boolean;
  plot_id: string | null;
};

function isLlmConfigured(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY || process.env.LOVABLE_API_KEY || process.env.OPENAI_API_KEY,
  );
}

export function isAgriMindConfigured(): boolean {
  return isLlmConfigured();
}

/** Gather every real data source the engine is allowed to reason over. */
async function gatherContext(supabase: SB, farmId: string) {
  let farm: Record<string, unknown> | null = null;
  try {
    const { data } = await supabase
      .from("farms")
      .select(
        "id, name, primary_crop, crop_variety, farming_season, sowing_date, area_hectares, area_unit, farm_type, state, district, soil_type, irrigation_type",
      )
      .eq("id", farmId)
      .is("deleted_at", null)
      .maybeSingle();
    if (data) farm = data as Record<string, unknown>;
  } catch {
    // Fall back below
  }

  if (!farm) {
    const localFarm = await localFallback.getFarmById(farmId);
    if (localFarm) farm = localFarm as unknown as Record<string, unknown>;
  }

  if (!farm) return { farm: null } as const;

  let location: unknown = null;
  let weatherCurrent: unknown = null;
  let forecasts: unknown[] = [];
  let alerts: unknown[] = [];
  let cropAi: unknown[] = [];
  let soil: unknown[] = [];
  let irrigation: unknown[] = [];
  let observations: unknown[] = [];
  let plots: Array<{ id: string; name?: string | null; crop?: string | null; area?: number | null; area_unit?: string | null }> = [];

  try {
    const [
      locRes,
      wcRes,
      fcRes,
      alRes,
      caRes,
      soRes,
      irRes,
      obRes,
      plRes,
    ] = await Promise.all([
      supabase.from("farm_locations").select("latitude, longitude, address").eq("farm_id", farmId).maybeSingle(),
      supabase.from("weather_records").select("temp_c, humidity, rainfall_mm, wind_kph, pressure, uv_index, weather_condition, recorded_at").eq("farm_id", farmId).order("recorded_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("weather_forecasts").select("forecast_date, min_temp, max_temp, humidity, rainfall, rain_probability, wind_speed, weather_condition").eq("farm_id", farmId).order("forecast_date", { ascending: true }).limit(5),
      supabase.from("weather_alerts").select("alert_type, title, severity, description, starts_at, ends_at").eq("farm_id", farmId).order("starts_at", { ascending: false }).limit(5),
      supabase.from("crop_analysis").select("prediction, scientific_name, confidence, severity, recommendation, created_at").eq("farm_id", farmId).order("created_at", { ascending: false }).limit(3),
      supabase.from("soil_records").select("ph, moisture, nitrogen, phosphorus, potassium, organic_matter, temperature, recorded_at").eq("farm_id", farmId).is("deleted_at", null).order("recorded_at", { ascending: false }).limit(3),
      supabase.from("irrigation_records").select("method, volume_liters, duration_minutes, started_at").eq("farm_id", farmId).is("deleted_at", null).order("started_at", { ascending: false }).limit(5),
      supabase.from("crop_observations").select("crop_stage, visual_condition, notes, recorded_at").eq("farm_id", farmId).is("deleted_at", null).order("recorded_at", { ascending: false }).limit(3),
      supabase.from("farm_plots").select("id, name, crop, area, area_unit").eq("farm_id", farmId).is("deleted_at", null),
    ]);
    location = locRes.data ?? null;
    weatherCurrent = wcRes.data ?? null;
    forecasts = fcRes.data ?? [];
    alerts = alRes.data ?? [];
    cropAi = caRes.data ?? [];
    soil = soRes.data ?? [];
    irrigation = irRes.data ?? [];
    observations = obRes.data ?? [];
    plots = (plRes.data ?? []) as typeof plots;
  } catch {
    // Fall back to localFallback below
  }

  if (!location) location = await localFallback.getFarmLocation(farmId);
  if (!weatherCurrent) weatherCurrent = await localFallback.getCurrentWeather(farmId);
  if (forecasts.length === 0) forecasts = await localFallback.getForecasts(farmId);
  if (alerts.length === 0) alerts = await localFallback.getWeatherAlerts(farmId);
  if (cropAi.length === 0) cropAi = (await localFallback.listCropAnalyses(farmId)).slice(0, 3);
  if (plots.length === 0) plots = await localFallback.listFarmPlots(farmId);

  return {
    farm,
    location: location ?? null,
    weatherCurrent: weatherCurrent ?? null,
    forecasts,
    alerts,
    cropAi,
    soil,
    irrigation,
    observations,
    plots,
  } as const;
}

function summarizeSources(ctx: Awaited<ReturnType<typeof gatherContext>>): string[] {
  const sources: string[] = [];
  if (ctx.farm) sources.push("Farm Information");
  if (ctx.weatherCurrent || (ctx.forecasts && ctx.forecasts.length > 0) || (ctx.alerts && ctx.alerts.length > 0))
    sources.push("Weather API");
  if (ctx.cropAi && ctx.cropAi.length > 0) sources.push("Crop Disease AI");
  if (ctx.soil && ctx.soil.length > 0) sources.push("Soil Records");
  if (ctx.irrigation && ctx.irrigation.length > 0) sources.push("Irrigation Records");
  if (ctx.observations && ctx.observations.length > 0) sources.push("Crop Observations");
  return sources;
}

type LlmRec = {
  recommendation_type: RecType;
  confidence: "low" | "medium" | "high";
  source_modules: string[];
  plot_hint?: string | null;
  translations: Record<LangCode, { title: string; recommendation: string; reason: string }>;
};

type LlmEnvelope = {
  has_data: boolean;
  reason_if_no_data?: string;
  recommendations: LlmRec[];
};

async function callLlm(
  ctx: Awaited<ReturnType<typeof gatherContext>>,
  preferredLanguage: LangCode,
): Promise<{ envelope: LlmEnvelope | null; error?: string }> {
  const geminiKey = process.env.GEMINI_API_KEY;
  const lovableKey = process.env.LOVABLE_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !lovableKey && !openaiKey) {
    return { envelope: null, error: "No AI API key configured (GEMINI_API_KEY, LOVABLE_API_KEY, or OPENAI_API_KEY)." };
  }

  const sys = `You are AgriMind, the decision engine of an agricultural Digital Twin.
You generate explainable, grounded farm recommendations ONLY from the data provided.
Strict rules:
- NEVER invent weather, sensor values, disease names, or numbers not present in the input.
- If the provided data is empty or clearly insufficient to support a useful recommendation, return {"has_data": false, "reason_if_no_data": "...", "recommendations": []}.
- Only use recommendation_type from this exact list: ${ALLOWED_TYPES.join(", ")}.
- Only list data sources you actually used, from: ${ALLOWED_MODULES.join(", ")}.
- Keep each recommendation actionable and concise. Reason must explicitly cite the data observations that justify it.
- Always return translations for English (en), Tamil (ta), and Telugu (te). Translate ONLY the text; never change the underlying recommendation between languages.
- Respond as strict JSON matching the schema. No prose outside JSON.`;

  const user = JSON.stringify({
    preferred_language: preferredLanguage,
    farm: ctx.farm,
    location: ctx.location,
    weather_current: ctx.weatherCurrent,
    weather_forecasts: ctx.forecasts,
    weather_alerts: ctx.alerts,
    crop_ai_recent: ctx.cropAi,
    soil_recent: ctx.soil,
    irrigation_recent: ctx.irrigation,
    crop_observations_recent: ctx.observations,
    plots: ctx.plots,
    schema: {
      has_data: "boolean",
      reason_if_no_data: "string (only when has_data is false)",
      recommendations: [
        {
          recommendation_type: `one of: ${ALLOWED_TYPES.join("|")}`,
          confidence: "low|medium|high",
          source_modules: "array of strings, subset of allowed modules",
          plot_hint: "optional plot name from input or null",
          translations: {
            en: { title: "string", recommendation: "string", reason: "string" },
            ta: { title: "string", recommendation: "string", reason: "string" },
            te: { title: "string", recommendation: "string", reason: "string" },
          },
        },
      ],
    },
    instruction:
      "Produce 1 to 4 recommendations grounded in the data. If insufficient data, set has_data=false and return an empty recommendations array.",
  });

  let lastError: string | undefined;
  try {
    if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sys }] },
            contents: [{ role: "user", parts: [{ text: user }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        },
      );
      if (res.ok) {
        const j = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = j.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) return { envelope: JSON.parse(raw) as LlmEnvelope };
      } else {
        const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        lastError = `Gemini API error (${res.status}): ${errJson.error?.message || res.statusText}`;
      }
    }

    if (lovableKey) {
      const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Lovable-API-Key": lovableKey,
        },
        body: JSON.stringify({
          model: "google/gemini-3-flash-preview",
          messages: [
            { role: "system", content: sys },
            { role: "user", content: user },
          ],
          response_format: { type: "json_object" },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = json.choices?.[0]?.message?.content;
        if (raw) return { envelope: JSON.parse(raw) as LlmEnvelope };
      } else {
        lastError = `Lovable AI error (${res.status})`;
      }
    }

    if (openaiKey) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini",
          messages: [
            { role: "system", content: sys },
            { role: "user", content: user },
          ],
          response_format: { type: "json_object" },
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = json.choices?.[0]?.message?.content;
        if (raw) return { envelope: JSON.parse(raw) as LlmEnvelope };
      } else {
        const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        lastError = `OpenAI API error (${res.status}): ${errJson.error?.message || res.statusText}`;
      }
    }
    return { envelope: null, error: lastError };
  } catch (e) {
    console.error("[agrimind] llm error", e);
    return { envelope: null, error: e instanceof Error ? e.message : "LLM request failed." };
  }
}

function sanitizeRec(rec: LlmRec): LlmRec | null {
  if (!ALLOWED_TYPES.includes(rec.recommendation_type)) return null;
  const modules = (rec.source_modules ?? []).filter((m) =>
    (ALLOWED_MODULES as readonly string[]).includes(m),
  );
  if (modules.length === 0) return null;
  const t = rec.translations;
  if (!t?.en?.title || !t?.en?.recommendation || !t?.en?.reason) return null;
  // backfill missing language with English so UI never breaks
  const en = t.en;
  const ta = t.ta?.title ? t.ta : en;
  const te = t.te?.title ? t.te : en;
  return {
    recommendation_type: rec.recommendation_type,
    confidence: rec.confidence === "high" || rec.confidence === "low" ? rec.confidence : "medium",
    source_modules: modules,
    plot_hint: rec.plot_hint ?? null,
    translations: { en, ta, te },
  };
}

export type GenerateInput = {
  farm_id: string;
  language?: LangCode;
};

export type GenerateResult = {
  generated: number;
  recommendations: AgriMindRecommendation[];
};

export async function generateRecommendations(
  supabase: SB,
  userId: string,
  input: GenerateInput,
): Promise<ServiceResult<GenerateResult>> {
  if (!isLlmConfigured()) return fail(AGRIMIND_ERRORS.NOT_CONFIGURED);
  const rl = await checkRateLimit(RATE_LIMIT_POLICIES.aiAgriMind, userId);
  if (!rl.allowed) {
    return fail(`AgriMind rate limit exceeded. Please retry in ${rl.retryAfterSeconds}s.`);
  }

  const ctx = await gatherContext(supabase, input.farm_id);
  if (!ctx.farm) return fail(AGRIMIND_ERRORS.FARM_NOT_FOUND);

  const sources = summarizeSources(ctx);
  const hasSignal =
    sources.includes("Weather API") ||
    sources.includes("Crop Disease AI") ||
    sources.includes("Soil Records") ||
    sources.includes("Irrigation Records") ||
    sources.includes("Crop Observations");
  if (!hasSignal) return fail(AGRIMIND_ERRORS.NO_DATA);

  const lang: LangCode = input.language ?? "en";
  const { envelope: llm, error: llmError } = await callLlm(ctx, lang);
  if (!llm) return fail(llmError ?? AGRIMIND_ERRORS.LLM_FAILED);
  if (!llm.has_data || !Array.isArray(llm.recommendations) || llm.recommendations.length === 0) {
    return fail(llm.reason_if_no_data || AGRIMIND_ERRORS.NO_DATA);
  }

  const plotByName = new Map<string, string>();
  for (const p of ctx.plots) {
    if (p?.name) plotByName.set(String(p.name).toLowerCase(), p.id);
  }

  const rows = [];
  for (const r of llm.recommendations) {
    const clean = sanitizeRec(r);
    if (!clean) continue;
    const chosen = clean.translations[lang];
    const plotId = clean.plot_hint
      ? plotByName.get(String(clean.plot_hint).toLowerCase()) ?? null
      : null;
    rows.push({
      user_id: userId,
      farm_id: input.farm_id,
      plot_id: plotId,
      recommendation_type: clean.recommendation_type,
      title: chosen.title,
      recommendation: chosen.recommendation,
      reason: chosen.reason,
      confidence: clean.confidence,
      source_modules: clean.source_modules,
      language: lang,
      translations: clean.translations as unknown as Database["public"]["Tables"]["farm_recommendations"]["Insert"]["translations"],
      status: "active",
      accepted: false,
      dismissed: false,
    });
  }

  if (rows.length === 0) return fail(AGRIMIND_ERRORS.NO_DATA);

  try {
    const { data: inserted, error } = await supabase
      .from("farm_recommendations")
      .insert(rows)
      .select("*");
    if (!error && inserted) {
      return ok({
        generated: inserted.length,
        recommendations: inserted.map(rowToRec),
      });
    }
    if (error && !shouldUseLocalFallback(error)) {
      console.error("[agrimind] persist failed", error);
      return fail(AGRIMIND_ERRORS.PERSIST_FAILED);
    }
  } catch (err) {
    if (!shouldUseLocalFallback(err)) {
      console.error("[agrimind] persist exception", err);
      return fail(AGRIMIND_ERRORS.PERSIST_FAILED);
    }
  }

  const savedLocal = await localFallback.saveRecommendations(
    rows.map((r) => ({
      ...r,
      translations: r.translations as unknown as Record<string, { title: string; recommendation: string; reason: string }>,
    })),
  );
  await invalidateCachePrefix(`agrimind:recs:${input.farm_id}`);
  return ok({
    generated: savedLocal.length,
    recommendations: savedLocal.map((r) => rowToRec(r as unknown as Database["public"]["Tables"]["farm_recommendations"]["Row"])),
  });
}

function rowToRec(row: Database["public"]["Tables"]["farm_recommendations"]["Row"]): AgriMindRecommendation {
  return {
    id: row.id,
    recommendation_type: row.recommendation_type as RecType,
    title: row.title,
    recommendation: row.recommendation,
    reason: row.reason,
    confidence: (row.confidence ?? "medium") as AgriMindRecommendation["confidence"],
    source_modules: (row.source_modules ?? []) as string[],
    language: (row.language ?? "en") as LangCode,
    translations: (row.translations ?? {}) as AgriMindRecommendation["translations"],
    created_at: row.created_at,
    status: row.status,
    accepted: row.accepted,
    dismissed: row.dismissed,
    plot_id: row.plot_id,
  };
}

export async function listRecommendations(
  supabase: SB,
  opts: { farmId?: string; limit?: number; includeDismissed?: boolean } = {},
): Promise<ServiceResult<AgriMindRecommendation[]>> {
  const cacheKey = `agrimind:recs:${opts.farmId ?? "all"}:${opts.limit ?? 50}:${Boolean(opts.includeDismissed)}`;
  return cached(
    cacheKey,
    60,
    async () => {
      try {
        let q = supabase
          .from("farm_recommendations")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(opts.limit ?? 50);
        if (opts.farmId) q = q.eq("farm_id", opts.farmId);
        if (!opts.includeDismissed) q = q.eq("dismissed", false);
        const { data, error } = await q;
        if (!error && data && data.length > 0) return ok(data.map(rowToRec));
        if (error && !shouldUseLocalFallback(error)) return fail(error.message);
      } catch (err) {
        if (!shouldUseLocalFallback(err)) return fail((err as Error).message);
      }
      const localRows = await localFallback.listRecommendations(opts);
      return ok(
        localRows.map((r) =>
          rowToRec(r as unknown as Database["public"]["Tables"]["farm_recommendations"]["Row"]),
        ),
      );
    },
    { shouldCache: (r) => r.success },
  );
}

export async function getLatestRecommendation(
  supabase: SB,
  farmId?: string,
): Promise<ServiceResult<AgriMindRecommendation | null>> {
  try {
    let q = supabase
      .from("farm_recommendations")
      .select("*")
      .eq("dismissed", false)
      .order("created_at", { ascending: false })
      .limit(1);
    if (farmId) q = q.eq("farm_id", farmId);
    const { data, error } = await q.maybeSingle();
    if (!error && data) return ok(rowToRec(data));
    if (error && !shouldUseLocalFallback(error)) return fail(error.message);
  } catch (err) {
    if (!shouldUseLocalFallback(err)) return fail((err as Error).message);
  }
  const localRow = await localFallback.getLatestRecommendation(farmId);
  return ok(
    localRow
      ? rowToRec(localRow as unknown as Database["public"]["Tables"]["farm_recommendations"]["Row"])
      : null,
  );
}

export async function setRecommendationStatus(
  supabase: SB,
  id: string,
  patch: { accepted?: boolean; dismissed?: boolean },
): Promise<ServiceResult<AgriMindRecommendation>> {
  const update: Database["public"]["Tables"]["farm_recommendations"]["Update"] = {};
  if (typeof patch.accepted === "boolean") {
    update.accepted = patch.accepted;
    update.status = patch.accepted ? "accepted" : "active";
  }
  if (typeof patch.dismissed === "boolean") {
    update.dismissed = patch.dismissed;
    if (patch.dismissed) update.status = "dismissed";
  }
  try {
    const { data, error } = await supabase
      .from("farm_recommendations")
      .update(update)
      .eq("id", id)
      .select("*")
      .maybeSingle();
    if (!error && data) {
      await invalidateCachePrefix("agrimind:recs:");
      return ok(rowToRec(data));
    }
    if (error && !shouldUseLocalFallback(error)) return fail(error.message);
  } catch (err) {
    if (!shouldUseLocalFallback(err)) return fail((err as Error).message);
  }
  const localUpdated = await localFallback.updateRecommendationStatus(id, patch);
  if (!localUpdated) return fail("Recommendation not found.");
  await invalidateCachePrefix("agrimind:recs:");
  return ok(
    rowToRec(localUpdated as unknown as Database["public"]["Tables"]["farm_recommendations"]["Row"]),
  );
}

/** Translate arbitrary text. Used by /api/translate. */
export async function translateText(
  text: string,
  target: LangCode,
): Promise<ServiceResult<{ text: string }>> {
  if (!text.trim()) return ok({ text });
  const cacheKey = `agrimind:tr:${target}:${hashKey(text)}`;
  return cached(
    cacheKey,
    86_400,
    async () => {
      const geminiKey = process.env.GEMINI_API_KEY;
      const lovableKey = process.env.LOVABLE_API_KEY;
      const openaiKey = process.env.OPENAI_API_KEY;
      if (!geminiKey && !lovableKey && !openaiKey) return fail("Translation service unavailable.");
      const langName = { en: "English", ta: "Tamil", te: "Telugu" }[target];

      try {
        if (geminiKey) {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                systemInstruction: {
                  parts: [
                    {
                      text: `Translate the user's text into ${langName}. Preserve agricultural terminology. Return ONLY the translated text, no quotes, no commentary.`,
                    },
                  ],
                },
                contents: [{ role: "user", parts: [{ text }] }],
              }),
            },
          );
          if (res.ok) {
            const j = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const out = j.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
            if (out) return ok({ text: out });
          }
        }

        if (lovableKey || openaiKey) {
          const endpoint = lovableKey
            ? "https://ai.gateway.lovable.dev/v1/chat/completions"
            : "https://api.openai.com/v1/chat/completions";
          const headers: Record<string, string> = lovableKey
            ? { "Content-Type": "application/json", "Lovable-API-Key": lovableKey }
            : { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` };
          const res = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify({
              model: lovableKey ? "google/gemini-3-flash-preview" : "gpt-4o-mini",
              messages: [
                {
                  role: "system",
                  content: `Translate the user's text into ${langName}. Preserve agricultural terminology. Return ONLY the translated text, no quotes, no commentary.`,
                },
                { role: "user", content: text },
              ],
            }),
          });
          if (res.ok) {
            const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
            const out = json.choices?.[0]?.message?.content?.trim();
            if (out) return ok({ text: out });
          }
        }
        return fail("Translation service unavailable.");
      } catch (e) {
        console.error("[agrimind] translate error", e);
        return fail("Translation service unavailable.");
      }
    },
    { shouldCache: (r) => r.success },
  );
}

/** Text-to-speech via Lovable AI Gateway or OpenAI TTS. Returns base64-encoded MP3. */
export async function speakText(
  text: string,
  language: LangCode,
): Promise<ServiceResult<{ audio_base64: string; mime: string }>> {
  if (!text.trim()) return fail("Nothing to speak.");
  const lovableKey = process.env.LOVABLE_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!lovableKey && !openaiKey) return fail("Voice service unavailable.");

  const endpoint = lovableKey
    ? "https://ai.gateway.lovable.dev/v1/audio/speech"
    : "https://api.openai.com/v1/audio/speech";
  const headers: Record<string, string> = lovableKey
    ? { "Content-Type": "application/json", "Lovable-API-Key": lovableKey }
    : { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey}` };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: lovableKey ? "openai/gpt-4o-mini-tts" : "tts-1",
        input: text,
        voice: "alloy",
        response_format: "mp3",
      }),
    });
    if (!res.ok) {
      console.error("[agrimind] tts failed", res.status, await res.text().catch(() => ""));
      return fail("Voice service unavailable.");
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    const base64 =
      typeof Buffer !== "undefined"
        ? Buffer.from(buf).toString("base64")
        : btoa(String.fromCharCode(...buf));
    return ok({ audio_base64: base64, mime: "audio/mpeg" });
  } catch (e) {
    console.error("[agrimind] tts error", e);
    return fail("Voice service unavailable.");
  }
}
