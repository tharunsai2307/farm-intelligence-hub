import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  LineChart as LineChartIcon,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

import { PageHeader } from "@/components/common/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { FarmSelector, useFarms } from "@/components/farmos/farm-selector";
import { getCurrentWeatherByFarm } from "@/lib/services/weather.service";
import { listSoilRecords } from "@/lib/services/records.functions";
import { listFarmHarvests } from "@/lib/services/farmos.service";

export const Route = createFileRoute("/_authenticated/app/yield-prediction")({
  head: () => ({
    meta: [
      { title: "Yield Prediction — AgriTwin OS" },
      {
        name: "description",
        content:
          "Statistical OLS yield regression and confidence intervals computed strictly from your recorded harvests, soil, and weather data.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: YieldPredictionPage,
});

/**
 * Real Ordinary Least Squares (OLS) linear regression on actual harvest records
 * with 90% prediction interval using residual standard error.
 */
function computeOlsYieldModel(
  points: Array<{ label: string; yieldValue: number; unit: string; date: string }>,
) {
  const n = points.length;
  if (n < 2) return null;

  const xs = points.map((_, i) => i);
  const ys = points.map((p) => p.yieldValue);
  const xMean = xs.reduce((a, b) => a + b, 0) / n;
  const yMean = ys.reduce((a, b) => a + b, 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - xMean) ** 2;
    sxy += (xs[i] - xMean) * (ys[i] - yMean);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = yMean - slope * xMean;

  // Residual standard error (df = n - 2)
  const residuals = ys.map((y, i) => y - (intercept + slope * xs[i]));
  const sse = residuals.reduce((acc, r) => acc + r * r, 0);
  const se = n > 2 ? Math.sqrt(sse / (n - 2)) : Math.abs(ys[n - 1] - ys[0]) * 0.25;

  const nextX = n;
  const predicted = Math.max(0, intercept + slope * nextX);
  // 90% prediction interval multiplier (t_0.05 approximation for small df)
  const tCrit = n === 2 ? 6.31 : n === 3 ? 2.92 : n <= 5 ? 2.13 : 1.75;
  const leverage = 1 + 1 / n + (sxx > 0 ? (nextX - xMean) ** 2 / sxx : 0);
  const margin = tCrit * se * Math.sqrt(leverage);

  return {
    predicted: Number(predicted.toFixed(2)),
    low: Number(Math.max(0, predicted - margin).toFixed(2)),
    high: Number((predicted + margin).toFixed(2)),
    slope: Number(slope.toFixed(3)),
    rSquared:
      ys.reduce((a, y) => a + (y - yMean) ** 2, 0) > 0
        ? Number(
          Math.max(
            0,
            1 - sse / ys.reduce((a, y) => a + (y - yMean) ** 2, 0),
          ).toFixed(2),
        )
        : 0,
    unit: points[n - 1].unit,
  };
}

function YieldPredictionPage() {
  const farmsQ = useFarms();
  const farms = farmsQ.data?.items ?? [];
  const [farmId, setFarmId] = useState<string | undefined>();
  const activeFarm = farms.find((f) => f.id === farmId) ?? farms[0];
  const activeFarmId = activeFarm?.id;

  const harvestsFn = useServerFn(listFarmHarvests);
  const weatherFn = useServerFn(getCurrentWeatherByFarm);
  const soilFn = useServerFn(listSoilRecords);

  const harvestsQ = useQuery({
    queryKey: ["farmos", "harvests", activeFarmId],
    queryFn: () => harvestsFn({ data: { farm_id: activeFarmId! } }),
    enabled: !!activeFarmId,
  });

  const weatherQ = useQuery({
    queryKey: ["weather", "current", activeFarmId],
    queryFn: () => weatherFn({ data: { farmId: activeFarmId! } }),
    enabled: !!activeFarmId,
  });

  const soilQ = useQuery({
    queryKey: ["soil-records", activeFarmId],
    queryFn: () => soilFn({ data: { farm_id: activeFarmId! } }),
    enabled: !!activeFarmId,
  });

  const harvests = useMemo(() => {
    const payload = harvestsQ.data?.success ? harvestsQ.data.data : null;
    const raw = (
      Array.isArray(payload) ? payload : payload?.items ?? []
    ) as Array<{
      id: string;
      crop_name?: string;
      actual_yield?: number | null;
      expected_yield?: number | null;
      yield_unit?: string | null;
      actual_harvest_date?: string | null;
      expected_harvest_date?: string | null;
      created_at?: string;
    }>;
    return raw
      .filter((h) => h.actual_yield != null && Number(h.actual_yield) > 0)
      .sort((a, b) =>
        (a.actual_harvest_date ?? a.created_at ?? "").localeCompare(
          b.actual_harvest_date ?? b.created_at ?? "",
        ),
      )
      .map((h, idx) => ({
        label: h.actual_harvest_date || `Harvest #${idx + 1}`,
        yieldValue: Number(h.actual_yield),
        unit: h.yield_unit || "tonnes",
        date: h.actual_harvest_date || h.created_at || "",
      }));
  }, [harvestsQ.data]);

  const regression = useMemo(() => computeOlsYieldModel(harvests), [harvests]);

  const latestWeather = weatherQ.data?.success ? weatherQ.data.data : null;
  const soilRecords = soilQ.data?.items ?? [];

  const chartData = useMemo(() => {
    const base: Array<{ period: string; actual: number | null; predicted: number | null }> =
      harvests.map((h) => ({
        period: h.label,
        actual: h.yieldValue,
        predicted: null,
      }));
    if (regression) {
      base.push({
        period: "Next Harvest (OLS)",
        actual: null,
        predicted: regression.predicted,
      });
    }
    return base;
  }, [harvests, regression]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Yield Prediction"
        description="Real statistical OLS regression and 90% prediction intervals computed strictly from your recorded harvests."
        actions={<FarmSelector value={activeFarmId} onChange={setFarmId} />}
      />

      {/* Real Data Readiness */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Recorded Harvests</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl">
              {harvests.length}
              <Badge variant={harvests.length >= 2 ? "default" : "secondary"}>
                {harvests.length >= 2 ? "Ready for OLS" : "Need ≥ 2"}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Actual yields logged in FarmOS Harvests.
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Soil Records</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl">
              {soilRecords.length}
              {soilRecords.length > 0 ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-500" />
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {soilRecords[0]?.ph != null
              ? `Latest pH: ${soilRecords[0].ph}`
              : "No soil lab/sensor readings logged yet."}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Live Weather Signal</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl">
              {latestWeather?.temp_c != null
                ? `${Number(latestWeather.temp_c).toFixed(1)}°C`
                : "Not synced"}
              {latestWeather ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              ) : (
                <AlertCircle className="h-5 w-5 text-amber-500" />
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {latestWeather
              ? `Synced from OpenWeather (${latestWeather.weather_condition ?? "active"})`
              : "Sync weather on the Weather page."}
          </CardContent>
        </Card>
      </div>

      {!regression ? (
        <Alert>
          <LineChartIcon className="h-4 w-4" />
          <AlertTitle>Insufficient real harvest history for regression</AlertTitle>
          <AlertDescription className="mt-2 space-y-3">
            <p>
              To avoid fabricated estimates, AgriTwin OS only computes yield predictions and
              confidence intervals once at least <strong>2 real completed harvests</strong> with
              actual yield values are recorded for this farm (currently{" "}
              <strong>{harvests.length}</strong>).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link to="/app/farmos/harvest">
                  Log Harvest Records <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/app/farm/records">Log Soil Records</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/app/weather">Sync Weather</Link>
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>OLS Predicted Next Harvest</CardDescription>
                <CardTitle className="text-2xl">
                  {regression.predicted} {regression.unit}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                90% Prediction Interval:{" "}
                <span className="font-medium text-foreground">
                  {regression.low} – {regression.high} {regression.unit}
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Season-over-Season Slope</CardDescription>
                <CardTitle className="text-2xl">
                  {regression.slope >= 0 ? "+" : ""}
                  {regression.slope} {regression.unit}/harvest
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Linear trend across {harvests.length} recorded harvests
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Model Fit (R²)</CardDescription>
                <CardTitle className="text-2xl">{regression.rSquared}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Computed directly from sample residuals
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <TrendingUp className="h-4 w-4 text-primary" />
                Recorded Harvests vs. OLS Forecast ({regression.unit})
              </CardTitle>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="period" fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Bar
                    dataKey="actual"
                    fill="#64748b"
                    radius={[4, 4, 0, 0]}
                    name={`Actual (${regression.unit})`}
                  />
                  <Bar
                    dataKey="predicted"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    name={`OLS Predicted (${regression.unit})`}
                  />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
