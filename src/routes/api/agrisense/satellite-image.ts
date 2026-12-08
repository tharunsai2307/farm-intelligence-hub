/**
 * GET /api/agrisense/satellite-image?farm_id=uuid&zoom=16&w=640&h=400
 *
 * Proxies Google Maps Static API ("satellite" map type) using the server-side
 * GOOGLE_EARTH_ENGINE_API_KEY so the key is never exposed to the browser.
 * Returns the raw image bytes for the farm's GPS location.
 */
import { createFileRoute } from "@tanstack/react-router";
import { getRequestSupabase, jsonError } from "@/lib/server/request-auth.server";
import { localFallback } from "@/lib/services/local-fallback";
import { DEMO_FARM_ID, DEMO_LOCATION } from "@/lib/services/demo-data";

function latLonToTile(lat: number, lon: number, zoom: number) {
  const z = Math.max(1, Math.min(18, Math.round(zoom)));
  const n = Math.pow(2, z);
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return { z, x, y };
}

export const Route = createFileRoute("/api/agrisense/satellite-image")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const auth = await getRequestSupabase(request);

        const url = new URL(request.url);
        const farmId = url.searchParams.get("farm_id");
        if (!farmId) return jsonError("farm_id required", 400);

        const zoom = Number(url.searchParams.get("zoom") ?? "16");
        const w = Math.min(Number(url.searchParams.get("w") ?? "640"), 640);
        const h = Math.min(Number(url.searchParams.get("h") ?? "400"), 640);

        let coords: { lat: number; lon: number } | null = null;
        if (auth) {
          try {
            const { data: farm } = await auth.supabase
              .from("farm_locations")
              .select("latitude, longitude")
              .eq("farm_id", farmId)
              .maybeSingle();
            if (farm?.latitude != null && farm?.longitude != null) {
              coords = { lat: Number(farm.latitude), lon: Number(farm.longitude) };
            }
          } catch {
            // Fall back to localFallback
          }
        }

        if (!coords) {
          if (farmId === DEMO_FARM_ID) {
            coords = { lat: DEMO_LOCATION.latitude, lon: DEMO_LOCATION.longitude };
          } else {
            const localLoc = await localFallback.getFarmLocation(farmId);
            if (localLoc) {
              coords = { lat: Number(localLoc.latitude), lon: Number(localLoc.longitude) };
            } else {
              return jsonError("Farm has no GPS coordinates. Set your farm location first.", 400);
            }
          }
        }

        const lovableKey = process.env.LOVABLE_API_KEY;
        const gmapsKey =
          process.env.GOOGLE_MAPS_API_KEY ||
          process.env.VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY;
        const legacyKey = process.env.GOOGLE_EARTH_ENGINE_API_KEY;

        if (legacyKey || gmapsKey) {
          const params = new URLSearchParams({
            center: `${coords.lat},${coords.lon}`,
            zoom: String(zoom),
            size: `${w}x${h}`,
            maptype: "satellite",
            scale: "2",
          });
          params.append("markers", `color:red|${coords.lat},${coords.lon}`);

          const useGateway = Boolean(lovableKey && gmapsKey);
          const endpoint = useGateway
            ? `https://connector-gateway.lovable.dev/google_maps/maps/api/staticmap?${params.toString()}`
            : `https://maps.googleapis.com/maps/api/staticmap?${params.toString()}&key=${legacyKey || gmapsKey}`;

          try {
            const upstream = await fetch(
              endpoint,
              useGateway
                ? {
                    headers: {
                      Authorization: `Bearer ${lovableKey}`,
                      "X-Connection-Api-Key": gmapsKey as string,
                    },
                  }
                : undefined,
            );
            if (upstream.ok) {
              return new Response(upstream.body, {
                status: 200,
                headers: {
                  "content-type": upstream.headers.get("content-type") ?? "image/png",
                  "cache-control": "private, max-age=600",
                },
              });
            }
          } catch {
            // Fall through to Esri World Imagery
          }
        }

        // Keyless fallback: Esri World Imagery satellite tile
        const { z, x, y } = latLonToTile(coords.lat, coords.lon, zoom);
        const esriUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
        const esriRes = await fetch(esriUrl);
        if (!esriRes.ok) {
          return jsonError(`Satellite tile error: ${esriRes.status}`, 502);
        }
        return new Response(esriRes.body, {
          status: 200,
          headers: {
            "content-type": esriRes.headers.get("content-type") ?? "image/jpeg",
            "cache-control": "private, max-age=600",
          },
        });
      },
    },
  },
});
