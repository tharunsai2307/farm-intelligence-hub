import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { localFallback, shouldUseLocalFallback } from "./local-fallback";
import { DEMO_FARM, DEMO_PLOTS } from "./demo-data";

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
    try {
      let q = context.supabase
        .from("farm_plots")
        .select(COLS)
        .is("deleted_at", null)
        .order("created_at", { ascending: false });
      if (data.farm_id) q = q.eq("farm_id", data.farm_id);
      const { data: rows, error } = await q;
      if (error) {
        if (shouldUseLocalFallback(error)) {
          return { items: await localFallback.listFarmPlots(data.farm_id) };
        }
        throw new Error(error.message);
      }
      const localItems = await localFallback.listFarmPlots(data.farm_id);
      return { items: (rows && rows.length > 0 ? rows : localItems) as FarmPlotRow[] };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        return { items: await localFallback.listFarmPlots(data.farm_id) };
      }
      throw err;
    }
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
    const normalizeName = data.name.trim().toLowerCase();

    if (context.isDemo) {
      const plots = getDemoPlots();
      if (plots.some((p) => p.farm_id === data.farm_id && p.name.trim().toLowerCase() === normalizeName)) {
        throw new Error(`A plot named "${data.name.trim()}" already exists on this farm.`);
      }
      const farmArea = DEMO_FARM.area_hectares ?? 0;
      const usedArea = plots
        .filter((p) => p.farm_id === data.farm_id)
        .reduce((acc, p) => acc + toHectares(p.area, p.area_unit), 0);
      const addedArea = toHectares(data.area, data.area_unit ?? "hectares");
      if (farmArea > 0 && usedArea + addedArea > farmArea + 0.001) {
        const remaining = Math.max(0, farmArea - usedArea).toFixed(2);
        throw new Error(`Plot area exceeds remaining farm area (${remaining} ha available of ${farmArea} ha).`);
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      plots.unshift({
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
      });
      return { id };
    }

    // Business validation for real users (duplicate name & area budget)
    const existingPlots = await (async () => {
      try {
        const { data: rows, error } = await context.supabase
          .from("farm_plots")
          .select(COLS)
          .eq("farm_id", data.farm_id)
          .is("deleted_at", null);
        if (!error && rows) return rows as FarmPlotRow[];
      } catch {
        // Fall through
      }
      return await localFallback.listFarmPlots(data.farm_id);
    })();

    if (existingPlots.some((p) => p.name.trim().toLowerCase() === normalizeName)) {
      throw new Error(`A plot named "${data.name.trim()}" already exists on this farm.`);
    }

    const farmArea = await (async () => {
      try {
        const { data: f } = await context.supabase
          .from("farms")
          .select("area_hectares")
          .eq("id", data.farm_id)
          .maybeSingle();
        if (f?.area_hectares != null) return Number(f.area_hectares);
      } catch {
        // Fall through
      }
      const lf = await localFallback.getFarmById(data.farm_id);
      return lf?.area_hectares ?? 0;
    })();

    const usedArea = existingPlots.reduce(
      (acc, p) => acc + toHectares(p.area, p.area_unit),
      0,
    );
    const addedArea = toHectares(data.area, data.area_unit ?? "hectares");
    if (farmArea > 0 && usedArea + addedArea > farmArea + 0.001) {
      const remaining = Math.max(0, farmArea - usedArea).toFixed(2);
      throw new Error(
        `Plot area exceeds remaining farm area (${remaining} ha available of ${farmArea.toFixed(2)} ha).`,
      );
    }

    try {
      const { data: row, error } = await context.supabase
        .from("farm_plots")
        .insert({ ...data, user_id: context.userId })
        .select("id")
        .single();
      if (error) {
        if (shouldUseLocalFallback(error)) {
          return await localFallback.createFarmPlot(context.userId, {
            farm_id: data.farm_id,
            name: data.name,
            crop: data.crop ?? null,
            crop_variety: data.crop_variety ?? null,
            area: data.area ?? null,
            area_unit: data.area_unit ?? null,
            soil_type: data.soil_type ?? null,
            irrigation_type: data.irrigation_type ?? null,
            latitude: data.latitude ?? null,
            longitude: data.longitude ?? null,
            notes: data.notes ?? null,
          });
        }
        throw new Error(error.message);
      }
      return { id: row.id as string };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        return await localFallback.createFarmPlot(context.userId, {
          farm_id: data.farm_id,
          name: data.name,
          crop: data.crop ?? null,
          crop_variety: data.crop_variety ?? null,
          area: data.area ?? null,
          area_unit: data.area_unit ?? null,
          soil_type: data.soil_type ?? null,
          irrigation_type: data.irrigation_type ?? null,
          latitude: data.latitude ?? null,
          longitude: data.longitude ?? null,
          notes: data.notes ?? null,
        });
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
    if (context.isDemo) {
      const plots = getDemoPlots();
      const target = plots.find((p) => p.id === id);
      if (target) {
        Object.assign(target, patch, { updated_at: new Date().toISOString() });
      }
      return { ok: true };
    }
    try {
      const { error } = await context.supabase.from("farm_plots").update(patch).eq("id", id);
      if (error) {
        if (shouldUseLocalFallback(error)) {
          await localFallback.updateFarmPlot(id, patch);
          return { ok: true };
        }
        throw new Error(error.message);
      }
      await localFallback.updateFarmPlot(id, patch);
      return { ok: true };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        await localFallback.updateFarmPlot(id, patch);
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
          return { ok: true };
        }
        throw new Error(error.message);
      }
      await localFallback.deleteFarmPlot(data.id);
      return { ok: true };
    } catch (err) {
      if (shouldUseLocalFallback(err)) {
        await localFallback.deleteFarmPlot(data.id);
        return { ok: true };
      }
      throw err;
    }
  });
