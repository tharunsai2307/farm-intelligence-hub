import type { Database } from "@/integrations/supabase/types";
import type { FarmLocationRow, FarmRow } from "./farms.functions";
import type { FarmPlotRow } from "./farm-plots.functions";
import type { ProfileRow } from "./profile.functions";

export type LocalTaskRow = Database["public"]["Tables"]["tasks"]["Row"];

export type LocalCropAnalysisRow = {
  id: string;
  user_id: string;
  farm_id: string;
  plot_id: string | null;
  image_path: string;
  image_data_url?: string | null;
  crop_type: string | null;
  prediction: string;
  scientific_name: string | null;
  confidence: number;
  severity: string;
  affected_area: number | null;
  recommendation: string;
  explanation: string | null;
  raw_response: unknown;
  model_name: string;
  model_version: string;
  processing_time_ms: number;
  status: string;
  created_at: string;
};

export type LocalWeatherRecord = {
  id: string;
  farm_id: string;
  user_id: string;
  recorded_at: string;
  fetched_at: string;
  latitude: number;
  longitude: number;
  temp_c: number | null;
  humidity: number | null;
  rainfall_mm: number | null;
  wind_kph: number | null;
  pressure: number | null;
  uv_index: number | null;
  weather_condition: string | null;
  source: string;
};

export type LocalWeatherForecast = {
  id: string;
  user_id: string;
  farm_id: string;
  forecast_date: string;
  min_temp: number | null;
  max_temp: number | null;
  humidity: number | null;
  rain_probability: number | null;
  rainfall: number | null;
  wind_speed: number | null;
  weather_condition: string | null;
  source: string;
  fetched_at: string;
};

export type LocalWeatherAlert = {
  id: string;
  user_id: string;
  farm_id: string;
  alert_type: string;
  severity: "low" | "medium" | "high";
  title: string;
  description: string | null;
  source: string;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
};

export type LocalRecommendationRow = {
  id: string;
  user_id: string;
  farm_id: string;
  plot_id: string | null;
  recommendation_type: string;
  title: string;
  recommendation: string;
  reason: string;
  confidence: string;
  source_modules: string[];
  language: string;
  translations: Record<string, { title: string; recommendation: string; reason: string }>;
  status: string;
  accepted: boolean;
  dismissed: boolean;
  created_at: string;
};

type StoreData = {
  farms: Array<FarmRow & { owner_id: string; deleted_at?: string | null }>;
  farm_locations: Array<FarmLocationRow & { created_at: string }>;
  farm_plots: Array<FarmPlotRow & { deleted_at?: string | null }>;
  profiles: Record<string, ProfileRow>;
  crop_analyses: LocalCropAnalysisRow[];
  weather_records: LocalWeatherRecord[];
  weather_forecasts: LocalWeatherForecast[];
  weather_alerts: LocalWeatherAlert[];
  farm_recommendations: LocalRecommendationRow[];
  tasks: LocalTaskRow[];
};

const emptyStore = (): StoreData => ({
  farms: [],
  farm_locations: [],
  farm_plots: [],
  profiles: {},
  crop_analyses: [],
  weather_records: [],
  weather_forecasts: [],
  weather_alerts: [],
  farm_recommendations: [],
  tasks: [],
});

let memoryStore: StoreData | null = null;

async function getStoreFilePath(): Promise<string | null> {
  try {
    const path = await import(/* @vite-ignore */ "node:path");
    const fs = await import(/* @vite-ignore */ "node:fs/promises");
    const dir = path.join(process.cwd(), ".local-data");
    await fs.mkdir(dir, { recursive: true });
    return path.join(dir, "agritwin-store.json");
  } catch {
    return null;
  }
}

async function readStore(): Promise<StoreData> {
  if (memoryStore) return memoryStore;
  try {
    const filePath = await getStoreFilePath();
    if (filePath) {
      const fs = await import(/* @vite-ignore */ "node:fs/promises");
      const raw = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      memoryStore = {
        farms: Array.isArray(parsed.farms) ? parsed.farms : [],
        farm_locations: Array.isArray(parsed.farm_locations) ? parsed.farm_locations : [],
        farm_plots: Array.isArray(parsed.farm_plots) ? parsed.farm_plots : [],
        profiles: parsed.profiles && typeof parsed.profiles === "object" ? parsed.profiles : {},
        crop_analyses: Array.isArray(parsed.crop_analyses) ? parsed.crop_analyses : [],
        weather_records: Array.isArray(parsed.weather_records) ? parsed.weather_records : [],
        weather_forecasts: Array.isArray(parsed.weather_forecasts) ? parsed.weather_forecasts : [],
        weather_alerts: Array.isArray(parsed.weather_alerts) ? parsed.weather_alerts : [],
        farm_recommendations: Array.isArray(parsed.farm_recommendations)
          ? parsed.farm_recommendations
          : [],
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      };
      return memoryStore;
    }
  } catch {
    // File doesn't exist yet or fs unavailable
  }
  memoryStore = emptyStore();
  return memoryStore;
}

async function writeStore(data: StoreData): Promise<void> {
  memoryStore = data;
  try {
    const filePath = await getStoreFilePath();
    if (filePath) {
      const fs = await import(/* @vite-ignore */ "node:fs/promises");
      await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
    }
  } catch {
    // Ignore disk write errors in read-only/edge environments
  }
}

export function shouldUseLocalFallback(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === "string"
      ? err
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : String(err);
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";

  const lower = msg.toLowerCase();
  return (
    lower.includes("fetch failed") ||
    lower.includes("enotfound") ||
    lower.includes("econnrefused") ||
    lower.includes("etimedout") ||
    lower.includes("network") ||
    lower.includes("schema cache") ||
    lower.includes("row-level security") ||
    lower.includes("foreign key") ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    code === "42P01" ||
    code === "42501" ||
    code === "23503"
  );
}

export const localFallback = {
  async listFarms(): Promise<FarmRow[]> {
    const store = await readStore();
    return store.farms
      .filter((f) => !f.deleted_at)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  },

  async getPrimaryFarm(): Promise<FarmRow | null> {
    const store = await readStore();
    const active = store.farms
      .filter((f) => !f.deleted_at)
      .sort((a, b) => (a.created_at > b.created_at ? 1 : -1));
    return active[0] ?? null;
  },

  async getFarmById(id: string): Promise<FarmRow | null> {
    const store = await readStore();
    return store.farms.find((f) => f.id === id && !f.deleted_at) ?? null;
  },

  async createFarm(
    userId: string,
    farmInput: Record<string, unknown>,
    coords?: { latitude?: number | null; longitude?: number | null },
  ): Promise<{ id: string }> {
    const store = await readStore();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const row: FarmRow & { owner_id: string; deleted_at?: string | null } = {
      id,
      owner_id: userId,
      name: String(farmInput.name ?? "My Farm"),
      owner_name: (farmInput.owner_name as string | null) ?? null,
      area_hectares: (farmInput.area_hectares as number | null) ?? null,
      area_unit: (farmInput.area_unit as string | null) ?? "hectares",
      farm_type: (farmInput.farm_type as string | null) ?? null,
      country: (farmInput.country as string | null) ?? null,
      state: (farmInput.state as string | null) ?? null,
      district: (farmInput.district as string | null) ?? null,
      village: (farmInput.village as string | null) ?? null,
      pincode: (farmInput.pincode as string | null) ?? null,
      primary_crop: (farmInput.primary_crop as string | null) ?? null,
      crop_variety: (farmInput.crop_variety as string | null) ?? null,
      sowing_date: (farmInput.sowing_date as string | null) ?? null,
      farming_season: (farmInput.farming_season as string | null) ?? null,
      soil_type: (farmInput.soil_type as string | null) ?? null,
      irrigation_type: (farmInput.irrigation_type as string | null) ?? null,
      water_source: (farmInput.water_source as string | null) ?? null,
      planting_date: (farmInput.planting_date as string | null) ?? null,
      expected_harvest: (farmInput.expected_harvest as string | null) ?? null,
      has_soil_sensors: (farmInput.has_soil_sensors as boolean | null) ?? false,
      has_weather_station: (farmInput.has_weather_station as boolean | null) ?? false,
      wants_api_connection: (farmInput.wants_api_connection as boolean | null) ?? false,
      created_at: now,
      deleted_at: null,
    };
    store.farms.push(row);

    if (coords?.latitude != null && coords?.longitude != null) {
      store.farm_locations.push({
        id: crypto.randomUUID(),
        farm_id: id,
        label: "Primary",
        latitude: coords.latitude,
        longitude: coords.longitude,
        created_at: now,
      });
    }

    await writeStore(store);
    return { id };
  },

  async getFarmLocation(farmId: string): Promise<FarmLocationRow | null> {
    const store = await readStore();
    return store.farm_locations.find((l) => l.farm_id === farmId) ?? null;
  },

  async updateFarmLocation(
    farmId: string,
    latitude: number,
    longitude: number,
    label?: string | null,
  ): Promise<void> {
    const store = await readStore();
    const existing = store.farm_locations.find((l) => l.farm_id === farmId);
    if (existing) {
      existing.latitude = latitude;
      existing.longitude = longitude;
      existing.label = label ?? "Primary";
    } else {
      store.farm_locations.push({
        id: crypto.randomUUID(),
        farm_id: farmId,
        latitude,
        longitude,
        label: label ?? "Primary",
        created_at: new Date().toISOString(),
      });
    }
    await writeStore(store);
  },

  async listFarmPlots(farmId?: string): Promise<FarmPlotRow[]> {
    const store = await readStore();
    return store.farm_plots
      .filter((p) => !p.deleted_at && (!farmId || p.farm_id === farmId))
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  },

  async getFarmPlotById(id: string): Promise<FarmPlotRow | null> {
    const store = await readStore();
    return store.farm_plots.find((p) => p.id === id && !p.deleted_at) ?? null;
  },

  async createFarmPlot(
    userId: string,
    input: Omit<FarmPlotRow, "id" | "user_id" | "created_at" | "updated_at">,
  ): Promise<{ id: string }> {
    const store = await readStore();
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    store.farm_plots.push({
      ...input,
      id,
      user_id: userId,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    await writeStore(store);
    return { id };
  },

  async updateFarmPlot(id: string, patch: Partial<FarmPlotRow>): Promise<void> {
    const store = await readStore();
    const plot = store.farm_plots.find((p) => p.id === id && !p.deleted_at);
    if (plot) {
      Object.assign(plot, patch, { updated_at: new Date().toISOString() });
      await writeStore(store);
    }
  },

  async deleteFarmPlot(id: string): Promise<void> {
    const store = await readStore();
    const plot = store.farm_plots.find((p) => p.id === id);
    if (plot) {
      plot.deleted_at = new Date().toISOString();
      await writeStore(store);
    }
  },

  async getProfile(userId: string): Promise<ProfileRow | null> {
    const store = await readStore();
    return store.profiles[userId] ?? null;
  },

  async updateProfile(userId: string, patch: Partial<ProfileRow>): Promise<void> {
    const store = await readStore();
    const existing = store.profiles[userId] ?? {
      id: userId,
      full_name: null,
      email: null,
      phone: null,
      avatar_url: null,
      language: "en",
      location: null,
      state: null,
      district: null,
      user_role: "farmer",
      onboarded: false,
    };
    store.profiles[userId] = { ...existing, ...patch, id: userId };
    await writeStore(store);
  },

  async getDashboardStats(): Promise<{
    farms: number;
    plots: number;
    locations: number;
    recentPlots: Array<{ id: string; name: string; created_at: string }>;
  }> {
    const store = await readStore();
    const activeFarms = store.farms.filter((f) => !f.deleted_at);
    const activePlots = store.farm_plots
      .filter((p) => !p.deleted_at)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return {
      farms: activeFarms.length,
      plots: activePlots.length,
      locations: store.farm_locations.length,
      recentPlots: activePlots.slice(0, 5).map((p) => ({
        id: p.id,
        name: p.name,
        created_at: p.created_at,
      })),
    };
  },

  async saveCropAnalysis(
    row: Omit<LocalCropAnalysisRow, "id" | "created_at"> & { id?: string; created_at?: string },
  ): Promise<LocalCropAnalysisRow> {
    const store = await readStore();
    const saved: LocalCropAnalysisRow = {
      ...row,
      id: row.id ?? crypto.randomUUID(),
      created_at: row.created_at ?? new Date().toISOString(),
    };
    store.crop_analyses.unshift(saved);
    await writeStore(store);
    return saved;
  },

  async listCropAnalyses(farmId?: string): Promise<LocalCropAnalysisRow[]> {
    const store = await readStore();
    return store.crop_analyses
      .filter((a) => !farmId || a.farm_id === farmId)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  },

  async getCropAnalysisById(id: string): Promise<LocalCropAnalysisRow | null> {
    const store = await readStore();
    return store.crop_analyses.find((a) => a.id === id) ?? null;
  },

  async saveWeatherSync(
    farmId: string,
    record: Omit<LocalWeatherRecord, "id"> | null,
    forecasts: Array<Omit<LocalWeatherForecast, "id">>,
    alerts: Array<Omit<LocalWeatherAlert, "id" | "created_at">>,
  ): Promise<void> {
    const store = await readStore();
    if (record) {
      store.weather_records.unshift({ ...record, id: crypto.randomUUID() });
      if (store.weather_records.length > 100) store.weather_records.length = 100;
    }
    if (forecasts.length > 0) {
      store.weather_forecasts = store.weather_forecasts.filter((f) => f.farm_id !== farmId);
      for (const f of forecasts) {
        store.weather_forecasts.push({ ...f, id: crypto.randomUUID() });
      }
    }
    if (alerts.length > 0) {
      const now = new Date().toISOString();
      store.weather_alerts = store.weather_alerts.filter((a) => a.farm_id !== farmId);
      for (const a of alerts) {
        store.weather_alerts.push({ ...a, id: crypto.randomUUID(), created_at: now });
      }
    }
    await writeStore(store);
  },

  async getWeatherRecords(farmId: string): Promise<LocalWeatherRecord[]> {
    const store = await readStore();
    return store.weather_records
      .filter((r) => r.farm_id === farmId)
      .sort((a, b) => (a.fetched_at < b.fetched_at ? 1 : -1))
      .slice(0, 50);
  },

  async getCurrentWeather(farmId: string): Promise<LocalWeatherRecord | null> {
    const rows = await this.getWeatherRecords(farmId);
    return rows[0] ?? null;
  },

  async getForecasts(farmId: string, fromDate?: string): Promise<LocalWeatherForecast[]> {
    const store = await readStore();
    return store.weather_forecasts
      .filter((f) => f.farm_id === farmId && (!fromDate || f.forecast_date >= fromDate))
      .sort((a, b) => (a.forecast_date > b.forecast_date ? 1 : -1))
      .slice(0, 7);
  },

  async getWeatherAlerts(farmId: string): Promise<LocalWeatherAlert[]> {
    const store = await readStore();
    return store.weather_alerts
      .filter((a) => a.farm_id === farmId)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, 50);
  },

  async saveRecommendations(
    rows: Array<Omit<LocalRecommendationRow, "id" | "created_at">>,
  ): Promise<LocalRecommendationRow[]> {
    const store = await readStore();
    const now = new Date().toISOString();
    const saved = rows.map((r) => ({
      ...r,
      id: crypto.randomUUID(),
      created_at: now,
    }));
    store.farm_recommendations = [...saved, ...store.farm_recommendations].slice(0, 200);
    await writeStore(store);
    return saved;
  },

  async listRecommendations(opts: {
    farmId?: string;
    limit?: number;
    includeDismissed?: boolean;
  }): Promise<LocalRecommendationRow[]> {
    const store = await readStore();
    return store.farm_recommendations
      .filter(
        (r) =>
          (!opts.farmId || r.farm_id === opts.farmId) &&
          (opts.includeDismissed || !r.dismissed),
      )
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, opts.limit ?? 50);
  },

  async getLatestRecommendation(farmId?: string): Promise<LocalRecommendationRow | null> {
    const rows = await this.listRecommendations({ farmId, limit: 1, includeDismissed: false });
    return rows[0] ?? null;
  },

  async updateRecommendationStatus(
    id: string,
    patch: { accepted?: boolean; dismissed?: boolean },
  ): Promise<LocalRecommendationRow | null> {
    const store = await readStore();
    const row = store.farm_recommendations.find((r) => r.id === id);
    if (!row) return null;
    if (typeof patch.accepted === "boolean") {
      row.accepted = patch.accepted;
      row.status = patch.accepted ? "accepted" : "active";
    }
    if (typeof patch.dismissed === "boolean") {
      row.dismissed = patch.dismissed;
      if (patch.dismissed) row.status = "dismissed";
    }
    await writeStore(store);
    return row;
  },

  async listTasks(opts: {
    farmId?: string;
    status?: LocalTaskRow["status"];
    workerId?: string;
  }): Promise<LocalTaskRow[]> {
    const store = await readStore();
    return store.tasks
      .filter(
        (t) =>
          !t.deleted_at &&
          (!opts.farmId || t.farm_id === opts.farmId) &&
          (!opts.status || t.status === opts.status) &&
          (!opts.workerId || t.worker_id === opts.workerId),
      )
      .sort((a, b) => {
        if (!a.due_date && !b.due_date) return 0;
        if (!a.due_date) return 1;
        if (!b.due_date) return -1;
        return a.due_date.localeCompare(b.due_date);
      });
  },

  async upsertTask(
    userId: string,
    payload: Partial<LocalTaskRow> & { farm_id: string; title: string },
  ): Promise<LocalTaskRow> {
    const store = await readStore();
    const now = new Date().toISOString();
    const idx = payload.id ? store.tasks.findIndex((t) => t.id === payload.id) : -1;
    if (idx >= 0) {
      const existing = store.tasks[idx];
      const updated: LocalTaskRow = {
        ...existing,
        ...payload,
        user_id: userId,
        completed_at:
          payload.status === "completed" && !payload.completed_at && !existing.completed_at
            ? now
            : (payload.completed_at ?? existing.completed_at),
        updated_at: now,
      };
      store.tasks[idx] = updated;
      await writeStore(store);
      return updated;
    }

    const created: LocalTaskRow = {
      id: payload.id ?? crypto.randomUUID(),
      user_id: userId,
      farm_id: payload.farm_id,
      plot_id: payload.plot_id ?? null,
      worker_id: payload.worker_id ?? null,
      title: payload.title,
      description: payload.description ?? null,
      task_type: payload.task_type ?? "other",
      priority: payload.priority ?? "medium",
      status: payload.status ?? "pending",
      progress: payload.progress ?? 0,
      due_date: payload.due_date ?? null,
      completed_at: payload.status === "completed" ? (payload.completed_at ?? now) : null,
      completion_notes: payload.completion_notes ?? null,
      source_recommendation_id: payload.source_recommendation_id ?? null,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
    store.tasks.unshift(created);
    await writeStore(store);
    return created;
  },

  async softDeleteTask(id: string): Promise<void> {
    const store = await readStore();
    const row = store.tasks.find((t) => t.id === id);
    if (row) {
      row.deleted_at = new Date().toISOString();
      row.updated_at = row.deleted_at;
      await writeStore(store);
    }
  },
};
