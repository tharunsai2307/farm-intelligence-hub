import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { localFallback, shouldUseLocalFallback } from "./local-fallback";
import { DEMO_FARM, DEMO_PLOTS } from "./demo-data";
import { cached, invalidateCachePrefix } from "../server/cache";

const toHectares = (area: number | null | undefined, unit: string | null | undefined): number => {
  if (!area || area <= 0) return 0;
  return unit === "acres" ? area * 0.404686 : area;
};

let demoPlotsState: FarmPlotRow[] | null = null;
function getDemoPlots(): FarmPlotRow[] {
  if (!demoPlotsState) demoPlotsState = [...DEMO_PLOTS];
  return demoPlotsState;
}

export type FarmPlotRow = {
  id: string;
  farm_id: string;
  user_id: string;
  name: string;
  crop: string | null;
  crop_variety: string | null;
  area: number | null;
  area_unit: string | null;
  soil_type: string | null;
  irrigation_type: string | null;
  latitude: number | null;
  longitude: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

const COLS =
  "id, farm_id, user_id, name, crop, crop_variety, area, area_unit, soil_type, irrigation_type, latitude, longitude, notes, created_at, updated_at";

const plotInputSchema = z.object({
  farm_id: z.string().uuid(),
  name: z.string().trim().min(1, "Plot name is required").max(120),
  crop: z.string().trim().max(80).optional().nullable(),
  crop_variety: z.string().trim().max(80).optional().nullable(),
  area: z.number().positive("Area must be positive").optional().nullable(),
  area_unit: z.enum(["hectares", "acres"]).optional().nullable(),
  soil_type: z.string().trim().max(60).optional().nullable(),
  irrigation_type: z.string().trim().max(60).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  notes: z.string().trim().max(2000).optional().nullable(),
});

async function fetchFarmPlotsMerged(
  supabase: any,
  farmId?: string,
): Promise<FarmPlotRow[]> {
  try {
    let q = supabase
      .from("farm_plots")
      .select(COLS)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (farmId) q = q.eq("farm_id", farmId);
    const { data: rows, error } = await q;
    if (error) {
      if (shouldUseLocalFallback(error)) {
        return await localFallback.listFarmPlots(farmId);
      }
      throw new Error(error.message);
    }
    const localItems = await localFallback.listFarmPlots(farmId);
    const remote = (rows ?? []) as FarmPlotRow[];
    const seen = new Set(remote.map((r) => r.id));
    return [...remote, ...localItems.filter((l) => !seen.has(l.id))];
  } catch (err) {
    if (shouldUseLocalFallback(err)) {
      return await localFallback.listFarmPlots(farmId);
    }
    throw err;
  }
}

async function getFarmAreaHectares(supabase: any, farmId: string): Promise<number> {
  try {
    const { data: f } = await supabase
      .from("farms")
      .select("area_hectares")
      .eq("id", farmId)
      .maybeSingle();
    if (f?.area_hectares != null) return Number(f.area_hectares);
  } catch {
    // Fall through
  }
  const lf = await localFallback.getFarmById(farmId);
  return lf?.area_hectares ?? 0;
}

async function validatePlotBusinessRules(args: {
  plots: FarmPlotRow[];
  farmAreaHa: number;
  farmId: string;
  excludePlotId?: string;
  name?: string;
  area?: number | null;
  areaUnit?: string | null;
}): Promise<void> {
  const siblings = args.plots.filter(
    (p) => p.farm_id === args.farmId && p.id !== args.excludePlotId,
  );

  if (args.name !== undefined) {
    const normalized = args.name.trim().toLowerCase();
    if (siblings.some((p) => p.name.trim().toLowerCase() === normalized)) {
      throw new Error(`A plot named "${args.name.trim()}" already exists on this farm.`);
    }
  }

  if (args.area != null && args.farmAreaHa > 0) {
    const usedArea = siblings.reduce(
      (acc, p) => acc + toHectares(p.area, p.area_unit),
      0,
    );
    const addedArea = toHectares(args.area, args.areaUnit ?? "hectares");
    if (usedArea + addedArea > args.farmAreaHa + 0.001) {
      const remaining = Math.max(0, args.farmAreaHa - usedArea).toFixed(2);
      throw new Error(
        `Plot area exceeds remaining farm area (${remaining} ha available of ${args.farmAreaHa.toFixed(2)} ha).`,
      );
    }
  }
}

export const listFarmPlots = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { farm_id?: string }) =>
    z.object({ farm_id: z.string().uuid().optional() }).parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    if (context.isDemo) {
      const plots = getDemoPlots();
      return {
        items: data.farm_id ? plots.filter((p) => p.farm_id === data.farm_id) : plots,
      };
    }

    const cacheKey = `plots:${context.userId}:${data.farm_id ?? "all"}`;
    const items = await cached(cacheKey, 60, () =>
      fetchFarmPlotsMerged(context.supabase, data.farm_id),
    );
    return { items };
  });

export const getFarmPlotById = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (context.isDemo) {
      return { plot: getDemoPlots().find((p) => p.id === data.id) ?? null };
    }
    try {
      const { data: row, error } = await context.supabase
        .from("farm_plots")
        .select(COLS)
        .eq("id", data.id)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) {
        if (shouldUseLocalFallback(error)) {
          return { plot: await localFallback.getFarmPlotById(data.id) };
        }
        throw new Error(error.message);
      }
      return { plot: (row as FarmPlotRow | null) ?? (await localFallback.getFarmPlotById(data.id)) };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        return { plot: await localFallback.getFarmPlotById(data.id) };
      }
      throw err;
    }
  });

export const createFarmPlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof plotInputSchema>) => plotInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (context.isDemo) {
      const plots = getDemoPlots();
      await validatePlotBusinessRules({
        plots,
        farmAreaHa: DEMO_FARM.area_hectares ?? 0,
        farmId: data.farm_id,
        name: data.name,
        area: data.area,
        areaUnit: data.area_unit,
      });
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const created: FarmPlotRow = {
        id,
        farm_id: data.farm_id,
        user_id: context.userId,
        name: data.name.trim(),
        crop: data.crop ?? null,
        crop_variety: data.crop_variety ?? null,
        area: data.area ?? null,
        area_unit: data.area_unit ?? "hectares",
        soil_type: data.soil_type ?? null,
        irrigation_type: data.irrigation_type ?? null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        notes: data.notes ?? null,
        created_at: now,
        updated_at: now,
      };
      plots.unshift(created);
      return { id, plot: created };
    }

    const [existingPlots, farmAreaHa] = await Promise.all([
      fetchFarmPlotsMerged(context.supabase, data.farm_id),
      getFarmAreaHectares(context.supabase, data.farm_id),
    ]);

    await validatePlotBusinessRules({
      plots: existingPlots,
      farmAreaHa,
      farmId: data.farm_id,
      name: data.name,
      area: data.area,
      areaUnit: data.area_unit,
    });

    const fallbackPayload = {
      farm_id: data.farm_id,
      name: data.name.trim(),
      crop: data.crop ?? null,
      crop_variety: data.crop_variety ?? null,
      area: data.area ?? null,
      area_unit: data.area_unit ?? "hectares",
      soil_type: data.soil_type ?? null,
      irrigation_type: data.irrigation_type ?? null,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      notes: data.notes ?? null,
    };

    try {
      const { data: row, error } = await context.supabase
        .from("farm_plots")
        .insert({ ...fallbackPayload, user_id: context.userId })
        .select(COLS)
        .single();
      if (error) {
        if (shouldUseLocalFallback(error)) {
          const res = await localFallback.createFarmPlot(context.userId, fallbackPayload);
          await invalidateCachePrefix(`plots:${context.userId}:`);
          await invalidateCachePrefix("agrimind:recs:");
          return res;
        }
        throw new Error(error.message);
      }
      await invalidateCachePrefix(`plots:${context.userId}:`);
      await invalidateCachePrefix("agrimind:recs:");
      return { id: row.id as string, plot: row as FarmPlotRow };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        const res = await localFallback.createFarmPlot(context.userId, fallbackPayload);
        await invalidateCachePrefix(`plots:${context.userId}:`);
        await invalidateCachePrefix("agrimind:recs:");
        return res;
      }
      throw err;
    }
  });

const updateSchema = plotInputSchema.partial().extend({ id: z.string().uuid() });

export const updateFarmPlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: z.infer<typeof updateSchema>) => updateSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { id, ...patch } = data;
    if (patch.name !== undefined) {
      patch.name = patch.name.trim();
    }

    if (context.isDemo) {
      const plots = getDemoPlots();
      const target = plots.find((p) => p.id === id);
      if (!target) throw new Error("Plot not found.");
      await validatePlotBusinessRules({
        plots,
        farmAreaHa: DEMO_FARM.area_hectares ?? 0,
        farmId: target.farm_id,
        excludePlotId: id,
        name: patch.name,
        area: patch.area !== undefined ? patch.area : target.area,
        areaUnit: patch.area_unit !== undefined ? patch.area_unit : target.area_unit,
      });
      Object.assign(target, patch, { updated_at: new Date().toISOString() });
      return { ok: true, plot: target };
    }

    // Load current plot so we can validate name uniqueness & area budget on update too
    const allPlots = await fetchFarmPlotsMerged(context.supabase);
    const existing = allPlots.find((p) => p.id === id);
    if (existing) {
      const farmAreaHa = await getFarmAreaHectares(context.supabase, existing.farm_id);
      await validatePlotBusinessRules({
        plots: allPlots,
        farmAreaHa,
        farmId: existing.farm_id,
        excludePlotId: id,
        name: patch.name,
        area: patch.area !== undefined ? patch.area : existing.area,
        areaUnit: patch.area_unit !== undefined ? patch.area_unit : existing.area_unit,
      });
    }

    try {
      const { error } = await context.supabase.from("farm_plots").update(patch).eq("id", id);
      if (error) {
        if (shouldUseLocalFallback(error)) {
          await localFallback.updateFarmPlot(id, patch);
          await invalidateCachePrefix(`plots:${context.userId}:`);
          await invalidateCachePrefix("agrimind:recs:");
          return { ok: true };
        }
        throw new Error(error.message);
      }
      await localFallback.updateFarmPlot(id, patch);
      await invalidateCachePrefix(`plots:${context.userId}:`);
      await invalidateCachePrefix("agrimind:recs:");
      return { ok: true };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        await localFallback.updateFarmPlot(id, patch);
        await invalidateCachePrefix(`plots:${context.userId}:`);
        await invalidateCachePrefix("agrimind:recs:");
        return { ok: true };
      }
      throw err;
    }
  });

export const deleteFarmPlot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (context.isDemo) {
      const plots = getDemoPlots();
      const idx = plots.findIndex((p) => p.id === data.id);
      if (idx !== -1) plots.splice(idx, 1);
      return { ok: true };
    }
    try {
      const { error } = await context.supabase
        .from("farm_plots")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", data.id);
      if (error) {
        if (shouldUseLocalFallback(error)) {
          await localFallback.deleteFarmPlot(data.id);
          await invalidateCachePrefix(`plots:${context.userId}:`);
          await invalidateCachePrefix("agrimind:recs:");
          return { ok: true };
        }
        throw new Error(error.message);
      }
      await localFallback.deleteFarmPlot(data.id);
      await invalidateCachePrefix(`plots:${context.userId}:`);
      await invalidateCachePrefix("agrimind:recs:");
      return { ok: true };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        await localFallback.deleteFarmPlot(data.id);
        await invalidateCachePrefix(`plots:${context.userId}:`);
        await invalidateCachePrefix("agrimind:recs:");
        return { ok: true };
      }
      throw err;
    }
  });
