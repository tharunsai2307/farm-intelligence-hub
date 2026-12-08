import type { FarmLocationRow, FarmRow } from "./farms.functions";
import type { FarmPlotRow } from "./farm-plots.functions";
import type { SoilRecordRow, IrrigationRecordRow, CropObservationRow } from "./records.functions";

export const DEMO_USER_ID = "00000000-0000-0000-0000-000000000000";
export const DEMO_FARM_ID = "11111111-1111-4111-8111-111111111111";

export const DEMO_FARM: FarmRow = {
  id: DEMO_FARM_ID,
  name: "GreenValley Demo Farm",
  owner_name: "Demo Farmer",
  area_hectares: 4.5,
  area_unit: "hectares",
  farm_type: "open_field",
  country: "India",
  state: "Telangana",
  district: "Rangareddy",
  village: "Shamshabad",
  pincode: "501218",
  primary_crop: "Rice",
  crop_variety: "BPT-5204 (Samba Mahsuri)",
  sowing_date: new Date(Date.now() - 48 * 86400_000).toISOString().slice(0, 10),
  farming_season: "Kharif",
  soil_type: "Clay Loam",
  irrigation_type: "Drip",
  water_source: "Borewell",
  planting_date: new Date(Date.now() - 48 * 86400_000).toISOString().slice(0, 10),
  expected_harvest: new Date(Date.now() + 72 * 86400_000).toISOString().slice(0, 10),
  has_soil_sensors: true,
  has_weather_station: true,
  wants_api_connection: true,
  created_at: new Date(Date.now() - 120 * 86400_000).toISOString(),
};

export const DEMO_LOCATION: FarmLocationRow = {
  id: "22222222-2222-4222-8222-222222222222",
  farm_id: DEMO_FARM_ID,
  label: "Primary Field",
  latitude: 17.2403,
  longitude: 78.4294,
};

export const DEMO_PLOTS: FarmPlotRow[] = [
  {
    id: "33333333-3333-4333-8333-333333333301",
    farm_id: DEMO_FARM_ID,
    user_id: DEMO_USER_ID,
    name: "North Paddy Block",
    crop: "Rice",
    crop_variety: "BPT-5204",
    area: 2.0,
    area_unit: "hectares",
    soil_type: "Clay Loam",
    irrigation_type: "Drip",
    latitude: 17.2412,
    longitude: 78.4298,
    notes: "Demo plot — vegetative tillering stage",
    created_at: new Date(Date.now() - 60 * 86400_000).toISOString(),
    updated_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
  },
  {
    id: "33333333-3333-4333-8333-333333333302",
    farm_id: DEMO_FARM_ID,
    user_id: DEMO_USER_ID,
    name: "South Vegetable Block",
    crop: "Tomato",
    crop_variety: "Arka Rakshak",
    area: 1.5,
    area_unit: "hectares",
    soil_type: "Sandy Loam",
    irrigation_type: "Drip",
    latitude: 17.2395,
    longitude: 78.4288,
    notes: "Demo plot — flowering stage",
    created_at: new Date(Date.now() - 45 * 86400_000).toISOString(),
    updated_at: new Date(Date.now() - 1 * 86400_000).toISOString(),
  },
];

export const DEMO_SOIL_RECORDS: SoilRecordRow[] = [
  {
    id: "44444444-4444-4444-8444-444444444401",
    farm_id: DEMO_FARM_ID,
    plot_id: DEMO_PLOTS[0].id,
    user_id: DEMO_USER_ID,
    recorded_at: new Date(Date.now() - 1 * 86400_000).toISOString(),
    moisture: 44,
    ph: 6.6,
    nitrogen: 142,
    phosphorus: 38,
    potassium: 185,
    temperature: 25.4,
    notes: "Demo soil sensor snapshot",
    created_at: new Date(Date.now() - 1 * 86400_000).toISOString(),
  },
  {
    id: "44444444-4444-4444-8444-444444444402",
    farm_id: DEMO_FARM_ID,
    plot_id: DEMO_PLOTS[0].id,
    user_id: DEMO_USER_ID,
    recorded_at: new Date(Date.now() - 7 * 86400_000).toISOString(),
    moisture: 39,
    ph: 6.5,
    nitrogen: 136,
    phosphorus: 36,
    potassium: 180,
    temperature: 26.1,
    notes: "Weekly demo check",
    created_at: new Date(Date.now() - 7 * 86400_000).toISOString(),
  },
];

export const DEMO_IRRIGATION_RECORDS: IrrigationRecordRow[] = [
  {
    id: "55555555-5555-4555-8555-555555555501",
    farm_id: DEMO_FARM_ID,
    plot_id: DEMO_PLOTS[0].id,
    user_id: DEMO_USER_ID,
    started_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
    ended_at: new Date(Date.now() - 2 * 86400_000 + 3600_000).toISOString(),
    method: "Drip",
    volume_liters: 1850,
    duration_minutes: 60,
    energy_used: 2.1,
    notes: "Morning demo cycle",
    created_at: new Date(Date.now() - 2 * 86400_000).toISOString(),
  },
];

export const DEMO_OBSERVATIONS: CropObservationRow[] = [
  {
    id: "66666666-6666-4666-8666-666666666601",
    farm_id: DEMO_FARM_ID,
    plot_id: DEMO_PLOTS[0].id,
    user_id: DEMO_USER_ID,
    recorded_at: new Date(Date.now() - 3 * 86400_000).toISOString(),
    crop_stage: "Vegetative",
    visual_condition: "Healthy",
    notes: "Uniform canopy density across North Paddy Block (Demo)",
    image_url: null,
    created_at: new Date(Date.now() - 3 * 86400_000).toISOString(),
  },
];

export const DEMO_HARVESTS = [
  {
    id: "77777777-7777-4777-8777-777777777701",
    farm_id: DEMO_FARM_ID,
    crop_name: "Rice",
    actual_yield: 18.4,
    expected_yield: 18.0,
    yield_unit: "tonnes",
    actual_harvest_date: "2024-11-15",
    status: "completed",
    created_at: "2024-11-15T10:00:00Z",
  },
  {
    id: "77777777-7777-4777-8777-777777777702",
    farm_id: DEMO_FARM_ID,
    crop_name: "Rice",
    actual_yield: 19.8,
    expected_yield: 19.5,
    yield_unit: "tonnes",
    actual_harvest_date: "2025-04-10",
    status: "completed",
    created_at: "2025-04-10T10:00:00Z",
  },
  {
    id: "77777777-7777-4777-8777-777777777703",
    farm_id: DEMO_FARM_ID,
    crop_name: "Rice",
    actual_yield: 21.1,
    expected_yield: 20.5,
    yield_unit: "tonnes",
    actual_harvest_date: "2025-11-12",
    status: "completed",
    created_at: "2025-11-12T10:00:00Z",
  },
];

export const DEMO_WEATHER = {
  id: "88888888-8888-4888-8888-888888888801",
  farm_id: DEMO_FARM_ID,
  user_id: DEMO_USER_ID,
  recorded_at: new Date().toISOString(),
  fetched_at: new Date().toISOString(),
  latitude: DEMO_LOCATION.latitude,
  longitude: DEMO_LOCATION.longitude,
  temp_c: 28.4,
  humidity: 62,
  rainfall_mm: 0,
  wind_kph: 11.2,
  pressure: 1013,
  uv_index: 5.4,
  weather_condition: "Partly cloudy (Demo)",
  source: "demo",
};

export const DEMO_RECOMMENDATION = {
  id: "99999999-9999-4999-8999-999999999901",
  recommendation_type: "Irrigation" as const,
  title: "Morning drip cycle recommended for North Paddy Block (Demo)",
  recommendation:
    "Schedule a 45-minute drip irrigation cycle at 06:00 AM to maintain topsoil moisture between 42% and 48%.",
  reason: "Demo sensor moisture is 44% and daytime temperature is 28.4°C.",
  confidence: "high" as const,
  source_modules: ["Weather API", "Soil Records", "Farm Information"],
  language: "en" as const,
  translations: {
    en: {
      title: "Morning drip cycle recommended for North Paddy Block (Demo)",
      recommendation:
        "Schedule a 45-minute drip irrigation cycle at 06:00 AM to maintain topsoil moisture between 42% and 48%.",
      reason: "Demo sensor moisture is 44% and daytime temperature is 28.4°C.",
    },
    ta: {
      title: "வடக்கு நெல் வயலுக்கு காலை சொட்டு நீர்ப்பாசனம் (டெமோ)",
      recommendation: "மண் ஈரப்பதத்தை 42%–48%க்குள் வைத்திருக்க காலை 6 மணிக்கு 45 நிமிடம் சொட்டு நீர்ப்பாசனம் செய்யவும்.",
      reason: "டெமோ மண் ஈரப்பதம் 44% மற்றும் வெப்பநிலை 28.4°C.",
    },
    te: {
      title: "ఉత్తర వరి బ్లాక్‌కు ఉదయం డ్రిప్ నీటిపారుదల (డెమో)",
      recommendation: "నేల తేమను 42%–48% మధ్య ఉంచడానికి ఉదయం 6 గంటలకు 45 నిమిషాల డ్రిప్ నీటిపారుదల చేయండి.",
      reason: "డెమో నేల తేమ 44% మరియు ఉష్ణోగ్రత 28.4°C.",
    },
  },
  created_at: new Date().toISOString(),
  status: "active",
  accepted: false,
  dismissed: false,
  plot_id: DEMO_PLOTS[0].id,
};
