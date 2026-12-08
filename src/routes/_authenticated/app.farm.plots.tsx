import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import {
  Plus,
  MapPinned,
  Trash2,
  Sprout,
  Pencil,
  Search,
  LocateFixed,
  Compass,
  RotateCcw,
  Layers,
  Droplets,
  TrendingUp,
  ClipboardList,
  AlertTriangle,
} from "lucide-react";

import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { CardSkeleton } from "@/components/common/loading-skeleton";
import { DataCompletenessBadge } from "@/components/common/data-completeness-badge";
import { ConfirmDeleteDialog } from "@/components/common/confirm-delete-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import {
  getFarmLocation,
  getPrimaryFarm,
  listFarms,
  type FarmLocationRow,
  type FarmRow,
} from "@/lib/services/farms.functions";
import {
  createFarmPlot,
  deleteFarmPlot,
  listFarmPlots,
  updateFarmPlot,
  type FarmPlotRow,
} from "@/lib/services/farm-plots.functions";

export const Route = createFileRoute("/_authenticated/app/farm/plots")({
  head: () => ({ meta: [{ title: "Farm Plots — AgriTwin OS" }] }),
  component: PlotsPage,
});

const SOIL_TYPES = [
  "Loamy",
  "Clay",
  "Sandy",
  "Sandy Loam",
  "Clay Loam",
  "Silt",
  "Black Cotton",
  "Red Laterite",
  "Alluvial",
  "Peat",
] as const;

const IRRIGATION_TYPES = [
  "Drip",
  "Sprinkler",
  "Flood / Surface",
  "Subsurface",
  "Furrow",
  "Center Pivot",
  "Rainfed",
] as const;

const plotForm = z.object({
  name: z.string().trim().min(1, "Plot name is required").max(120),
  crop: z.string().trim().max(80).optional().or(z.literal("")),
  crop_variety: z.string().trim().max(80).optional().or(z.literal("")),
  area: z
    .union([z.string(), z.number()])
    .transform((v) => (v === "" || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0), "Area must be positive")
    .optional(),
  area_unit: z.enum(["hectares", "acres"]).default("hectares"),
  soil_type: z.string().trim().max(60).optional().or(z.literal("")),
  irrigation_type: z.string().trim().max(60).optional().or(z.literal("")),
  latitude: z
    .union([z.string(), z.number()])
    .transform((v) => (v === "" || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= -90 && v <= 90), "Invalid latitude (-90 to 90)")
    .optional(),
  longitude: z
    .union([z.string(), z.number()])
    .transform((v) => (v === "" || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= -180 && v <= 180), "Invalid longitude (-180 to 180)")
    .optional(),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
});
type PlotFormValues = z.input<typeof plotForm>;

const REQUIRED_FIELDS: Array<keyof FarmPlotRow> = [
  "name",
  "crop",
  "area",
  "soil_type",
  "irrigation_type",
];

function completeness(p: FarmPlotRow) {
  const filled = REQUIRED_FIELDS.filter((k) => {
    const v = p[k];
    return v !== null && v !== undefined && v !== "";
  }).length;
  return (filled / REQUIRED_FIELDS.length) * 100;
}

function toHectares(area: number | null | undefined, unit: string | null | undefined) {
  if (!area || area <= 0) return 0;
  return unit === "acres" ? area * 0.404686 : area;
}

function fromHectares(ha: number, unit: "hectares" | "acres") {
  return unit === "acres" ? ha / 0.404686 : ha;
}

function PlotsPage() {
  const qc = useQueryClient();
  const farmsQ = useQuery({ queryKey: ["farms"], queryFn: () => listFarms() });
  const primaryFarmQ = useQuery({ queryKey: ["primary-farm"], queryFn: () => getPrimaryFarm() });

  const farms = farmsQ.data?.items ?? [];
  const [selectedFarmId, setSelectedFarmId] = useState<string | null>(null);

  const farm = useMemo(() => {
    if (selectedFarmId) {
      const found = farms.find((f) => f.id === selectedFarmId);
      if (found) return found;
    }
    return farms[0] ?? primaryFarmQ.data?.farm ?? null;
  }, [farms, selectedFarmId, primaryFarmQ.data?.farm]);

  const farmLocQ = useQuery({
    queryKey: ["farm-location", farm?.id],
    queryFn: () => getFarmLocation({ data: { farm_id: farm!.id } }),
    enabled: !!farm?.id,
  });
  const farmLocation = farmLocQ.data?.location ?? null;

  const plotsQ = useQuery({
    queryKey: ["farm-plots", farm?.id],
    queryFn: () => listFarmPlots({ data: { farm_id: farm!.id } }),
    enabled: !!farm?.id,
  });

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingPlot, setEditingPlot] = useState<FarmPlotRow | null>(null);
  const [search, setSearch] = useState("");
  const [cropFilter, setCropFilter] = useState<string>("all");

  const plots = plotsQ.data?.items ?? [];

  const uniqueCrops = useMemo(() => {
    const set = new Set<string>();
    for (const p of plots) {
      if (p.crop?.trim()) set.add(p.crop.trim());
    }
    return Array.from(set).sort();
  }, [plots]);

  const filteredPlots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plots.filter((p) => {
      if (cropFilter !== "all" && (p.crop?.trim() ?? "") !== cropFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.crop ?? "").toLowerCase().includes(q) ||
        (p.crop_variety ?? "").toLowerCase().includes(q) ||
        (p.soil_type ?? "").toLowerCase().includes(q) ||
        (p.irrigation_type ?? "").toLowerCase().includes(q)
      );
    });
  }, [plots, search, cropFilter]);

  const areaStats = useMemo(() => {
    const allocatedHa = plots.reduce((acc, p) => acc + toHectares(p.area, p.area_unit), 0);
    const totalHa = farm?.area_hectares ? Number(farm.area_hectares) : 0;
    const remainingHa = totalHa > 0 ? Math.max(0, totalHa - allocatedHa) : null;
    const pct = totalHa > 0 ? Math.min(100, Math.round((allocatedHa / totalHa) * 100)) : 0;
    const irrigatedCount = plots.filter(
      (p) => p.irrigation_type && p.irrigation_type.toLowerCase() !== "rainfed",
    ).length;
    return { allocatedHa, totalHa, remainingHa, pct, irrigatedCount };
  }, [plots, farm?.area_hectares]);

  const invalidateConnectedQueries = () => {
    const keys = [
      "farm-plots",
      "dashboard-summary",
      "primary-farm",
      "farms",
      "digital-twin",
      "agrisense",
      "agrimind-recommendations",
      "farmos-tasks",
      "farm-harvests",
      "soil-records",
      "irrigation-records",
      "crop-observations",
    ];
    for (const k of keys) {
      qc.invalidateQueries({ queryKey: [k] });
    }
  };

  const saveMut = useMutation({
    mutationFn: async (values: PlotFormValues) => {
      const parsed = plotForm.parse(values);
      const payload = {
        name: parsed.name,
        crop: parsed.crop || null,
        crop_variety: parsed.crop_variety || null,
        area: parsed.area ?? null,
        area_unit: parsed.area_unit,
        soil_type: parsed.soil_type || null,
        irrigation_type: parsed.irrigation_type || null,
        latitude: parsed.latitude ?? null,
        longitude: parsed.longitude ?? null,
        notes: parsed.notes || null,
      };
      if (editingPlot) {
        return updateFarmPlot({
          data: { id: editingPlot.id, ...payload },
        });
      }
      return createFarmPlot({
        data: { farm_id: farm!.id, ...payload },
      });
    },
    onSuccess: () => {
      toast.success(editingPlot ? "Plot updated and synced across FarmOS" : "Plot created and connected to Digital Twin");
      setSheetOpen(false);
      setEditingPlot(null);
      invalidateConnectedQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteFarmPlot({ data: { id } }),
    onSuccess: () => {
      toast.success("Plot deleted");
      invalidateConnectedQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openCreate = () => {
    setEditingPlot(null);
    setSheetOpen(true);
  };

  const openEdit = (plot: FarmPlotRow) => {
    setEditingPlot(plot);
    setSheetOpen(true);
  };

  const isLoadingFarms = farmsQ.isLoading && primaryFarmQ.isLoading;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Farm Plots"
        description="Define plots, soil, irrigation, and GPS coordinates. Connected directly to Digital Twin, Farm Records, AgriMind, and Yield Prediction."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {farms.length > 1 && farm && (
              <Select value={farm.id} onValueChange={setSelectedFarmId}>
                <SelectTrigger className="w-[190px]">
                  <SelectValue placeholder="Select farm" />
                </SelectTrigger>
                <SelectContent>
                  {farms.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {farm && (
              <Button onClick={openCreate}>
                <Plus className="mr-2 h-4 w-4" /> Add plot
              </Button>
            )}
          </div>
        }
      />

      {farm && (
        <PlotSheet
          open={sheetOpen}
          onOpenChange={(v) => {
            setSheetOpen(v);
            if (!v) setEditingPlot(null);
          }}
          farm={farm}
          farmLocation={farmLocation}
          existingPlots={plots}
          editingPlot={editingPlot}
          loading={saveMut.isPending}
          onSubmit={(v) => saveMut.mutate(v)}
        />
      )}

      {farm && plotsQ.isSuccess && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="surface-card p-4">
            <p className="text-xs font-medium text-muted-foreground">Total Plots</p>
            <p className="mt-1 text-2xl font-bold">{plots.length}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {uniqueCrops.length} {uniqueCrops.length === 1 ? "crop" : "crops"} · {areaStats.irrigatedCount} irrigated
            </p>
          </div>
          <div className="surface-card col-span-1 p-4 sm:col-span-2 lg:col-span-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">
                  Farm Area Allocation ({farm.name})
                </p>
                <p className="text-sm font-semibold">
                  {areaStats.allocatedHa.toFixed(2)} ha allocated
                  {areaStats.totalHa > 0 && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      of {areaStats.totalHa.toFixed(2)} ha total ({areaStats.remainingHa?.toFixed(2)} ha remaining)
                    </span>
                  )}
                </p>
              </div>
              {areaStats.totalHa > 0 && (
                <div className="w-full max-w-xs space-y-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full transition-all ${areaStats.pct >= 95 ? "bg-amber-500" : "bg-emerald-500"}`}
                      style={{ width: `${areaStats.pct}%` }}
                    />
                  </div>
                  <p className="text-right text-[11px] text-muted-foreground">{areaStats.pct}% allocated</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {farm && plotsQ.isSuccess && plots.length > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative max-w-sm flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search plots by name, crop, soil, irrigation..."
              className="pl-9"
            />
          </div>
          {uniqueCrops.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant={cropFilter === "all" ? "default" : "outline"}
                size="sm"
                onClick={() => setCropFilter("all")}
              >
                All ({plots.length})
              </Button>
              {uniqueCrops.map((crop) => (
                <Button
                  key={crop}
                  variant={cropFilter === crop ? "default" : "outline"}
                  size="sm"
                  onClick={() => setCropFilter(crop)}
                >
                  {crop}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {isLoadingFarms && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => <CardSkeleton key={i} />)}
        </div>
      )}

      {!isLoadingFarms && !farm && (
        <EmptyState
          icon={Sprout}
          title="Add a farm first"
          description="Plots belong to a farm. Set up your farm to start creating plots."
          action={
            <Button asChild>
              <Link to="/onboarding/farm">Add farm</Link>
            </Button>
          }
        />
      )}

      {farm && plotsQ.isError && (
        <ErrorState message="Could not load plots." onRetry={() => plotsQ.refetch()} />
      )}

      {farm && plotsQ.isSuccess && plots.length === 0 && (
        <EmptyState
          icon={MapPinned}
          title="No farm plots created yet"
          description="Create your first plot to start building the Digital Twin layout, tracking records, and generating plot-level AI advice."
          action={
            <Button onClick={openCreate}>
              <Plus className="mr-2 h-4 w-4" /> Create First Plot
            </Button>
          }
        />
      )}

      {farm && plotsQ.isSuccess && plots.length > 0 && filteredPlots.length === 0 && (
        <EmptyState
          icon={Search}
          title="No matching plots"
          description="Try clearing your search or crop filter."
          action={
            <Button
              variant="outline"
              onClick={() => {
                setSearch("");
                setCropFilter("all");
              }}
            >
              Reset filters
            </Button>
          }
        />
      )}

      {farm && plotsQ.isSuccess && filteredPlots.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredPlots.map((p) => {
            const ha = toHectares(p.area, p.area_unit);
            return (
              <article key={p.id} className="surface-card flex flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-semibold">{p.name}</h3>
                    <p className="truncate text-xs text-muted-foreground">
                      {p.crop ?? "No crop set"}
                      {p.crop_variety ? ` · ${p.crop_variety}` : ""}
                    </p>
                  </div>
                  <DataCompletenessBadge percent={completeness(p)} />
                </div>

                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <Fact
                    label="Area"
                    value={
                      p.area
                        ? p.area_unit === "acres"
                          ? `${p.area} ac (${ha.toFixed(2)} ha)`
                          : `${p.area} ha`
                        : "—"
                    }
                  />
                  <Fact label="Soil" value={p.soil_type ?? "—"} />
                  <Fact label="Irrigation" value={p.irrigation_type ?? "—"} />
                  <Fact
                    label="Coords"
                    value={
                      p.latitude != null && p.longitude != null
                        ? `${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}`
                        : "—"
                    }
                  />
                </dl>

                {p.notes && (
                  <p className="line-clamp-2 rounded-md bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                    {p.notes}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Link to="/app/digital-twin">
                    <Badge variant="outline" className="inline-flex items-center gap-1 text-[10px] hover:bg-muted">
                      <Layers className="h-3 w-3" /> Twin
                    </Badge>
                  </Link>
                  <Link to="/app/farm/records">
                    <Badge variant="outline" className="inline-flex items-center gap-1 text-[10px] hover:bg-muted">
                      <ClipboardList className="h-3 w-3" /> Records
                    </Badge>
                  </Link>
                  <Link to="/app/yield-prediction">
                    <Badge variant="outline" className="inline-flex items-center gap-1 text-[10px] hover:bg-muted">
                      <TrendingUp className="h-3 w-3" /> Yield
                    </Badge>
                  </Link>
                </div>

                <div className="mt-auto flex items-center justify-end gap-2 border-t pt-2.5">
                  <Button variant="ghost" size="sm" onClick={() => openEdit(p)}>
                    <Pencil className="mr-1 h-4 w-4" /> Edit
                  </Button>
                  <ConfirmDeleteDialog
                    title={`Delete plot "${p.name}"?`}
                    description="This will remove the plot and its association with records."
                    onConfirm={() => deleteMut.mutateAsync(p.id)}
                    loading={deleteMut.isPending}
                    trigger={
                      <Button variant="ghost" size="sm" className="text-destructive">
                        <Trash2 className="mr-1 h-4 w-4" /> Delete
                      </Button>
                    }
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-muted/30 px-2 py-1.5">
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="truncate text-xs font-medium">{value}</dd>
    </div>
  );
}

function PlotSheet({
  open,
  onOpenChange,
  farm,
  farmLocation,
  existingPlots,
  editingPlot,
  onSubmit,
  loading,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  farm: FarmRow;
  farmLocation: FarmLocationRow | null;
  existingPlots: FarmPlotRow[];
  editingPlot: FarmPlotRow | null;
  onSubmit: (values: PlotFormValues) => void;
  loading?: boolean;
}) {
  const form = useForm<PlotFormValues>({
    resolver: zodResolver(plotForm) as any,
    defaultValues: {
      name: "",
      crop: "",
      crop_variety: "",
      area: "",
      area_unit: "hectares",
      soil_type: "",
      irrigation_type: "",
      latitude: "",
      longitude: "",
      notes: "",
    },
  });

  const [locating, setLocating] = useState(false);

  const applyFarmDefaults = () => {
    form.setValue("crop", farm.primary_crop ?? "");
    form.setValue("crop_variety", farm.crop_variety ?? "");
    form.setValue("soil_type", farm.soil_type ?? "");
    form.setValue("irrigation_type", farm.irrigation_type ?? "");
    if (farmLocation?.latitude != null && farmLocation?.longitude != null) {
      form.setValue("latitude", String(farmLocation.latitude));
      form.setValue("longitude", String(farmLocation.longitude));
    }
  };

  useEffect(() => {
    if (!open) return;
    if (editingPlot) {
      form.reset({
        name: editingPlot.name,
        crop: editingPlot.crop ?? "",
        crop_variety: editingPlot.crop_variety ?? "",
        area: editingPlot.area != null ? String(editingPlot.area) : "",
        area_unit: editingPlot.area_unit === "acres" ? "acres" : "hectares",
        soil_type: editingPlot.soil_type ?? "",
        irrigation_type: editingPlot.irrigation_type ?? "",
        latitude: editingPlot.latitude != null ? String(editingPlot.latitude) : "",
        longitude: editingPlot.longitude != null ? String(editingPlot.longitude) : "",
        notes: editingPlot.notes ?? "",
      });
    } else {
      const nextIndex = existingPlots.length + 1;
      form.reset({
        name: `Plot ${nextIndex}`,
        crop: farm.primary_crop ?? "",
        crop_variety: farm.crop_variety ?? "",
        area: "",
        area_unit: farm.area_unit === "acres" ? "acres" : "hectares",
        soil_type: farm.soil_type ?? "",
        irrigation_type: farm.irrigation_type ?? "",
        latitude: farmLocation?.latitude != null ? String(farmLocation.latitude) : "",
        longitude: farmLocation?.longitude != null ? String(farmLocation.longitude) : "",
        notes: "",
      });
    }
  }, [open, editingPlot, farm, farmLocation]);

  const watchedName = String(form.watch("name") ?? "").trim().toLowerCase();
  const watchedAreaRaw = form.watch("area");
  const watchedUnit = (form.watch("area_unit") ?? "hectares") as "hectares" | "acres";
  const watchedSoil = String(form.watch("soil_type") ?? "");
  const watchedIrrigation = String(form.watch("irrigation_type") ?? "");

  const numericArea =
    watchedAreaRaw !== "" && watchedAreaRaw !== undefined && watchedAreaRaw !== null
      ? Number(watchedAreaRaw)
      : 0;
  const inputAreaHa = Number.isFinite(numericArea) && numericArea > 0 ? toHectares(numericArea, watchedUnit) : 0;

  const totalFarmHa = farm.area_hectares ? Number(farm.area_hectares) : 0;
  const otherAllocatedHa = existingPlots
    .filter((p) => p.id !== editingPlot?.id)
    .reduce((acc, p) => acc + toHectares(p.area, p.area_unit), 0);
  const availableHa = totalFarmHa > 0 ? Math.max(0, totalFarmHa - otherAllocatedHa) : null;
  const exceedsBudget = availableHa !== null && inputAreaHa > availableHa + 0.001;

  const isDuplicateName =
    watchedName.length > 0 &&
    existingPlots.some(
      (p) => p.id !== editingPlot?.id && p.name.trim().toLowerCase() === watchedName,
    );

  const projectedPct =
    totalFarmHa > 0
      ? Math.min(100, Math.round(((otherAllocatedHa + inputAreaHa) / totalFarmHa) * 100))
      : 0;

  const useCurrentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("Geolocation is not supported by this browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        form.setValue("latitude", pos.coords.latitude.toFixed(6));
        form.setValue("longitude", pos.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success("Pinned current GPS coordinates");
      },
      (err) => {
        setLocating(false);
        toast.error(err.message || "Could not read GPS position");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {editingPlot ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {editingPlot ? `Edit "${editingPlot.name}"` : "Create farm plot"}
          </SheetTitle>
          <SheetDescription>
            {editingPlot
              ? "Update plot details. Changes sync to Digital Twin, Records, and AgriMind."
              : `Pre-filled from ${farm.name} defaults. Area is validated against remaining farm capacity.`}
          </SheetDescription>
        </SheetHeader>

        <form
          className="grid gap-4 px-4 pb-6"
          onSubmit={form.handleSubmit((v) => {
            if (isDuplicateName) {
              toast.error("A plot with this name already exists on this farm.");
              return;
            }
            if (exceedsBudget) {
              toast.error("Plot area exceeds remaining farm capacity.");
              return;
            }
            onSubmit(v);
          })}
        >
          {totalFarmHa > 0 && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                exceedsBudget
                  ? "border-destructive/50 bg-destructive/10 text-destructive"
                  : "bg-muted/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {exceedsBudget ? (
                    <span className="inline-flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" /> Exceeds farm area budget
                    </span>
                  ) : (
                    "Remaining Farm Capacity"
                  )}
                </span>
                <span className="font-semibold">
                  {availableHa?.toFixed(2)} ha ({fromHectares(availableHa ?? 0, "acres").toFixed(2)} ac) left
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full transition-all ${exceedsBudget ? "bg-destructive" : "bg-emerald-500"}`}
                  style={{ width: `${projectedPct}%` }}
                />
              </div>
              {availableHa !== null && availableHa > 0 && !exceedsBudget && (
                <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Projected allocation: {projectedPct}% of {totalFarmHa.toFixed(2)} ha</span>
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() => {
                      const val = fromHectares(availableHa, watchedUnit);
                      form.setValue("area", val.toFixed(2));
                    }}
                  >
                    Use remaining
                  </button>
                </div>
              )}
            </div>
          )}

          {!editingPlot && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={applyFarmDefaults}
              >
                <RotateCcw className="mr-1.5 h-3 w-3" /> Reset to farm defaults
              </Button>
            </div>
          )}

          <Field
            label="Plot name"
            error={
              form.formState.errors.name?.message ||
              (isDuplicateName ? "A plot with this name already exists on this farm." : undefined)
            }
          >
            <Input {...form.register("name")} placeholder="North Field" />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Crop">
              <Input {...form.register("crop")} placeholder="Wheat" />
            </Field>
            <Field label="Variety">
              <Input {...form.register("crop_variety")} placeholder="HD 2967" />
            </Field>
          </div>

          <div className="grid grid-cols-[1fr_120px] gap-3">
            <Field
              label="Area"
              error={
                (form.formState.errors.area?.message as string) ||
                (exceedsBudget && availableHa !== null
                  ? `Max ${fromHectares(availableHa, watchedUnit).toFixed(2)} ${watchedUnit}`
                  : undefined)
              }
            >
              <Input type="number" step="0.01" {...form.register("area")} placeholder="2.5" />
              {inputAreaHa > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  {watchedUnit === "acres"
                    ? `≈ ${inputAreaHa.toFixed(2)} hectares`
                    : `≈ ${fromHectares(inputAreaHa, "acres").toFixed(2)} acres`}
                </p>
              )}
            </Field>
            <Field label="Unit">
              <Select
                value={watchedUnit}
                onValueChange={(v) => form.setValue("area_unit", v as "hectares" | "acres")}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hectares">hectares</SelectItem>
                  <SelectItem value="acres">acres</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Soil type">
              <Select
                value={SOIL_TYPES.includes(watchedSoil as any) ? watchedSoil : "__custom__"}
                onValueChange={(v) => {
                  if (v !== "__custom__") form.setValue("soil_type", v);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select soil type" />
                </SelectTrigger>
                <SelectContent>
                  {SOIL_TYPES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                  <SelectItem value="__custom__">Custom…</SelectItem>
                </SelectContent>
              </Select>
              {!SOIL_TYPES.includes(watchedSoil as any) && (
                <Input
                  className="mt-1.5"
                  {...form.register("soil_type")}
                  placeholder="Enter custom soil type"
                />
              )}
            </Field>

            <Field label="Irrigation">
              <Select
                value={IRRIGATION_TYPES.includes(watchedIrrigation as any) ? watchedIrrigation : "__custom__"}
                onValueChange={(v) => {
                  if (v !== "__custom__") form.setValue("irrigation_type", v);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select irrigation" />
                </SelectTrigger>
                <SelectContent>
                  {IRRIGATION_TYPES.map((ir) => (
                    <SelectItem key={ir} value={ir}>
                      {ir}
                    </SelectItem>
                  ))}
                  <SelectItem value="__custom__">Custom…</SelectItem>
                </SelectContent>
              </Select>
              {!IRRIGATION_TYPES.includes(watchedIrrigation as any) && (
                <Input
                  className="mt-1.5"
                  {...form.register("irrigation_type")}
                  placeholder="Enter custom irrigation"
                />
              )}
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-muted-foreground">Plot GPS Coordinates</Label>
              <div className="flex items-center gap-1.5">
                {farmLocation && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => {
                      form.setValue("latitude", String(farmLocation.latitude));
                      form.setValue("longitude", String(farmLocation.longitude));
                    }}
                  >
                    <Compass className="mr-1 h-3 w-3" /> Farm GPS
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  disabled={locating}
                  onClick={useCurrentGps}
                >
                  <LocateFixed className="mr-1 h-3 w-3" /> {locating ? "Locating…" : "Current GPS"}
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Latitude" error={form.formState.errors.latitude?.message as string}>
                <Input type="number" step="0.000001" {...form.register("latitude")} placeholder="28.6139" />
              </Field>
              <Field label="Longitude" error={form.formState.errors.longitude?.message as string}>
                <Input type="number" step="0.000001" {...form.register("longitude")} placeholder="77.2090" />
              </Field>
            </div>
          </div>

          <Field label="Notes">
            <Textarea
              rows={3}
              {...form.register("notes")}
              placeholder="Sowing date, slope, drainage notes, previous crop..."
            />
          </Field>

          <SheetFooter className="px-0">
            <Button
              type="submit"
              disabled={loading || isDuplicateName || exceedsBudget}
            >
              {loading ? "Saving…" : editingPlot ? "Update plot" : "Save plot"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
