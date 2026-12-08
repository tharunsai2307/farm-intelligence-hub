-- =====================================================
-- Migration: 20260629041216_5895fe89-dbf9-433c-bac3-ea8842f4407c.sql
-- =====================================================

-- =====================================================================
-- AgriTwin OS — Phase 1 Part 1 schema
-- =====================================================================

-- Shared utility: updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

-- =====================================================================
-- Roles
-- =====================================================================
CREATE TYPE public.app_role AS ENUM ('admin', 'agronomist', 'farmer');

CREATE TABLE public.user_roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        public.app_role NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user_roles read own" ON public.user_roles FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

-- =====================================================================
-- Profiles (1:1 auth.users)
-- =====================================================================
CREATE TABLE public.profiles (
  id           UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name    TEXT,
  email        TEXT,
  phone        TEXT,
  avatar_url   TEXT,
  language     TEXT NOT NULL DEFAULT 'en',
  location     TEXT,
  onboarded    BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "profiles read own" ON public.profiles FOR SELECT
  TO authenticated USING (auth.uid() = id);
CREATE POLICY "profiles update own" ON public.profiles FOR UPDATE
  TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles insert own" ON public.profiles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = id);
CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================================
-- User settings
-- =====================================================================
CREATE TABLE public.user_settings (
  user_id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme                    TEXT NOT NULL DEFAULT 'system',  -- light | dark | system
  language                 TEXT NOT NULL DEFAULT 'en',
  notif_email              BOOLEAN NOT NULL DEFAULT true,
  notif_push               BOOLEAN NOT NULL DEFAULT true,
  privacy_share_analytics  BOOLEAN NOT NULL DEFAULT false,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.user_settings TO authenticated;
GRANT ALL ON public.user_settings TO service_role;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "settings read own" ON public.user_settings FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "settings upsert own" ON public.user_settings FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "settings update own" ON public.user_settings FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE TRIGGER user_settings_updated_at BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================================
-- Farms
-- =====================================================================
CREATE TABLE public.farms (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  area_hectares     NUMERIC(10,3),
  soil_type         TEXT,
  irrigation_type   TEXT,
  water_source      TEXT,
  planting_date     DATE,
  expected_harvest  DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at        TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.farms TO authenticated;
GRANT ALL ON public.farms TO service_role;
ALTER TABLE public.farms ENABLE ROW LEVEL SECURITY;
CREATE INDEX farms_owner_idx ON public.farms(owner_id) WHERE deleted_at IS NULL;
CREATE POLICY "farms owner all" ON public.farms FOR ALL
  TO authenticated USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
CREATE TRIGGER farms_updated_at BEFORE UPDATE ON public.farms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper: is the caller the owner of a farm?
CREATE OR REPLACE FUNCTION public.owns_farm(_farm_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.farms WHERE id = _farm_id AND owner_id = auth.uid());
$$;

-- =====================================================================
-- Farm locations
-- =====================================================================
CREATE TABLE public.farm_locations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id     UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  label       TEXT,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  geojson     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_locations TO authenticated;
GRANT ALL ON public.farm_locations TO service_role;
ALTER TABLE public.farm_locations ENABLE ROW LEVEL SECURITY;
CREATE INDEX farm_locations_farm_idx ON public.farm_locations(farm_id);
CREATE POLICY "farm_locations owner all" ON public.farm_locations FOR ALL
  TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));
CREATE TRIGGER farm_locations_updated_at BEFORE UPDATE ON public.farm_locations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================================
-- Crops
-- =====================================================================
CREATE TABLE public.crops (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id           UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  variety           TEXT,
  planted_on        DATE,
  expected_harvest  DATE,
  status            TEXT NOT NULL DEFAULT 'growing',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at        TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crops TO authenticated;
GRANT ALL ON public.crops TO service_role;
ALTER TABLE public.crops ENABLE ROW LEVEL SECURITY;
CREATE INDEX crops_farm_idx ON public.crops(farm_id) WHERE deleted_at IS NULL;
CREATE POLICY "crops owner all" ON public.crops FOR ALL
  TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));
CREATE TRIGGER crops_updated_at BEFORE UPDATE ON public.crops
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================================
-- Crop images
-- =====================================================================
CREATE TABLE public.crop_images (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  crop_id      UUID NOT NULL REFERENCES public.crops(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  captured_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crop_images TO authenticated;
GRANT ALL ON public.crop_images TO service_role;
ALTER TABLE public.crop_images ENABLE ROW LEVEL SECURITY;
CREATE INDEX crop_images_crop_idx ON public.crop_images(crop_id);
CREATE POLICY "crop_images owner all" ON public.crop_images FOR ALL
  TO authenticated USING (EXISTS (
    SELECT 1 FROM public.crops c WHERE c.id = crop_id AND public.owns_farm(c.farm_id)
  )) WITH CHECK (EXISTS (
    SELECT 1 FROM public.crops c WHERE c.id = crop_id AND public.owns_farm(c.farm_id)
  ));

-- =====================================================================
-- Weather records
-- =====================================================================
CREATE TABLE public.weather_records (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id       UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  temp_c        NUMERIC(5,2),
  humidity      NUMERIC(5,2),
  rainfall_mm   NUMERIC(7,2),
  wind_kph      NUMERIC(6,2),
  source        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.weather_records TO authenticated;
GRANT ALL ON public.weather_records TO service_role;
ALTER TABLE public.weather_records ENABLE ROW LEVEL SECURITY;
CREATE INDEX weather_records_farm_time_idx ON public.weather_records(farm_id, recorded_at DESC);
CREATE POLICY "weather owner all" ON public.weather_records FOR ALL
  TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));

-- =====================================================================
-- Soil records
-- =====================================================================
CREATE TABLE public.soil_records (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id         UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ph              NUMERIC(4,2),
  moisture        NUMERIC(5,2),
  nitrogen        NUMERIC(6,2),
  phosphorus      NUMERIC(6,2),
  potassium       NUMERIC(6,2),
  organic_matter  NUMERIC(5,2),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.soil_records TO authenticated;
GRANT ALL ON public.soil_records TO service_role;
ALTER TABLE public.soil_records ENABLE ROW LEVEL SECURITY;
CREATE INDEX soil_records_farm_time_idx ON public.soil_records(farm_id, recorded_at DESC);
CREATE POLICY "soil owner all" ON public.soil_records FOR ALL
  TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));

-- =====================================================================
-- Irrigation records
-- =====================================================================
CREATE TABLE public.irrigation_records (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id        UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at       TIMESTAMPTZ,
  volume_liters  NUMERIC(10,2),
  method         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.irrigation_records TO authenticated;
GRANT ALL ON public.irrigation_records TO service_role;
ALTER TABLE public.irrigation_records ENABLE ROW LEVEL SECURITY;
CREATE INDEX irrigation_records_farm_time_idx ON public.irrigation_records(farm_id, started_at DESC);
CREATE POLICY "irrigation owner all" ON public.irrigation_records FOR ALL
  TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));

-- =====================================================================
-- Notifications
-- =====================================================================
CREATE TABLE public.notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  body        TEXT,
  severity    TEXT NOT NULL DEFAULT 'info',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE INDEX notifications_user_idx ON public.notifications(user_id, created_at DESC);
CREATE POLICY "notifications owner all" ON public.notifications FOR ALL
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- =====================================================================
-- New user bootstrap: create profile + default settings + farmer role
-- =====================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_settings (user_id) VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'farmer')
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- =====================================================
-- Migration: 20260629041248_800c2618-ef84-4d24-bcdc-d9ca774dc17b.sql
-- =====================================================

REVOKE EXECUTE ON FUNCTION public.set_updated_at()           FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user()          FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owns_farm(uuid)            FROM PUBLIC, anon;
-- has_role / owns_farm remain callable by authenticated since policies reference them as the calling user.
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owns_farm(uuid)            TO authenticated;


-- =====================================================
-- Migration: 20260629042013_89028326-32dd-4d8f-bd59-a8277ada950a.sql
-- =====================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS district TEXT,
  ADD COLUMN IF NOT EXISTS user_role TEXT;

ALTER TABLE public.farms
  ADD COLUMN IF NOT EXISTS owner_name TEXT,
  ADD COLUMN IF NOT EXISTS area_unit TEXT DEFAULT 'hectares',
  ADD COLUMN IF NOT EXISTS farm_type TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT,
  ADD COLUMN IF NOT EXISTS state TEXT,
  ADD COLUMN IF NOT EXISTS district TEXT,
  ADD COLUMN IF NOT EXISTS village TEXT,
  ADD COLUMN IF NOT EXISTS pincode TEXT,
  ADD COLUMN IF NOT EXISTS primary_crop TEXT,
  ADD COLUMN IF NOT EXISTS crop_variety TEXT,
  ADD COLUMN IF NOT EXISTS sowing_date DATE,
  ADD COLUMN IF NOT EXISTS farming_season TEXT,
  ADD COLUMN IF NOT EXISTS has_soil_sensors BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_weather_station BOOLEAN DEFAULT false,
  ADD COLUMN IF NOT EXISTS wants_api_connection BOOLEAN DEFAULT false;


-- =====================================================
-- Migration: 20260629042846_22c2e416-7bb7-4a6b-823d-2c6036fcc3b6.sql
-- =====================================================

-- ============================================================================
-- PHASE 1 PART 3 — farm plots, crop observations, extend soil & irrigation
-- ============================================================================

-- ---------- farm_plots ------------------------------------------------------
CREATE TABLE public.farm_plots (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id      UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL,
  name         TEXT NOT NULL,
  crop         TEXT,
  crop_variety TEXT,
  area         NUMERIC,
  area_unit    TEXT DEFAULT 'hectares',
  soil_type    TEXT,
  irrigation_type TEXT,
  latitude     DOUBLE PRECISION,
  longitude    DOUBLE PRECISION,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX farm_plots_farm_id_idx ON public.farm_plots(farm_id);
CREATE INDEX farm_plots_user_id_idx ON public.farm_plots(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_plots TO authenticated;
GRANT ALL ON public.farm_plots TO service_role;

ALTER TABLE public.farm_plots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "plots: owners read"   ON public.farm_plots FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "plots: owners insert" ON public.farm_plots FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));
CREATE POLICY "plots: owners update" ON public.farm_plots FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "plots: owners delete" ON public.farm_plots FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER farm_plots_set_updated_at BEFORE UPDATE ON public.farm_plots
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------- crop_observations -----------------------------------------------
CREATE TABLE public.crop_observations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id         UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id         UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  user_id         UUID NOT NULL,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  crop_stage      TEXT,
  visual_condition TEXT,
  notes           TEXT,
  image_url       TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ
);
CREATE INDEX crop_observations_farm_idx ON public.crop_observations(farm_id);
CREATE INDEX crop_observations_user_idx ON public.crop_observations(user_id);
CREATE INDEX crop_observations_plot_idx ON public.crop_observations(plot_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crop_observations TO authenticated;
GRANT ALL ON public.crop_observations TO service_role;

ALTER TABLE public.crop_observations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "obs: owners read"   ON public.crop_observations FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "obs: owners insert" ON public.crop_observations FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));
CREATE POLICY "obs: owners update" ON public.crop_observations FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "obs: owners delete" ON public.crop_observations FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE TRIGGER crop_observations_set_updated_at BEFORE UPDATE ON public.crop_observations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------- extend soil_records ---------------------------------------------
ALTER TABLE public.soil_records
  ADD COLUMN IF NOT EXISTS plot_id      UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS user_id      UUID,
  ADD COLUMN IF NOT EXISTS temperature  NUMERIC,
  ADD COLUMN IF NOT EXISTS notes        TEXT,
  ADD COLUMN IF NOT EXISTS updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at   TIMESTAMPTZ;

-- backfill user_id from farms
UPDATE public.soil_records sr
SET user_id = f.owner_id
FROM public.farms f
WHERE sr.farm_id = f.id AND sr.user_id IS NULL;

CREATE INDEX IF NOT EXISTS soil_records_user_idx ON public.soil_records(user_id);
CREATE INDEX IF NOT EXISTS soil_records_plot_idx ON public.soil_records(plot_id);

DROP TRIGGER IF EXISTS soil_records_set_updated_at ON public.soil_records;
CREATE TRIGGER soil_records_set_updated_at BEFORE UPDATE ON public.soil_records
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- add owner-scoped policies in addition to existing farm-scoped ones
DROP POLICY IF EXISTS "soil: owners full" ON public.soil_records;
CREATE POLICY "soil: owners full" ON public.soil_records
  FOR ALL TO authenticated
  USING (public.owns_farm(farm_id))
  WITH CHECK (public.owns_farm(farm_id));

-- ---------- extend irrigation_records ---------------------------------------
ALTER TABLE public.irrigation_records
  ADD COLUMN IF NOT EXISTS plot_id          UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS user_id          UUID,
  ADD COLUMN IF NOT EXISTS duration_minutes NUMERIC,
  ADD COLUMN IF NOT EXISTS energy_used      NUMERIC,
  ADD COLUMN IF NOT EXISTS notes            TEXT,
  ADD COLUMN IF NOT EXISTS updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at       TIMESTAMPTZ;

UPDATE public.irrigation_records ir
SET user_id = f.owner_id
FROM public.farms f
WHERE ir.farm_id = f.id AND ir.user_id IS NULL;

CREATE INDEX IF NOT EXISTS irrigation_records_user_idx ON public.irrigation_records(user_id);
CREATE INDEX IF NOT EXISTS irrigation_records_plot_idx ON public.irrigation_records(plot_id);

DROP TRIGGER IF EXISTS irrigation_records_set_updated_at ON public.irrigation_records;
CREATE TRIGGER irrigation_records_set_updated_at BEFORE UPDATE ON public.irrigation_records
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP POLICY IF EXISTS "irrigation: owners full" ON public.irrigation_records;
CREATE POLICY "irrigation: owners full" ON public.irrigation_records
  FOR ALL TO authenticated
  USING (public.owns_farm(farm_id))
  WITH CHECK (public.owns_farm(farm_id));


-- =====================================================
-- Migration: 20260629042908_33a396c2-5435-45d2-af46-79b1beddf710.sql
-- =====================================================

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.owns_farm(uuid) FROM PUBLIC, anon, authenticated;


-- =====================================================
-- Migration: 20260629042942_61fe63bc-e9b7-489d-8ec0-3f19ac527940.sql
-- =====================================================

CREATE POLICY "crop-obs: read own"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'crop-observations' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "crop-obs: insert own"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'crop-observations' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "crop-obs: update own"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'crop-observations' AND (storage.foldername(name))[1] = auth.uid()::text)
WITH CHECK (bucket_id = 'crop-observations' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "crop-obs: delete own"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'crop-observations' AND (storage.foldername(name))[1] = auth.uid()::text);


-- =====================================================
-- Migration: 20260629043848_5da5bf48-4663-4ae4-bd9f-82890e4a1be2.sql
-- =====================================================

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','farms','farm_locations','farm_plots','crops','crop_observations','soil_records','irrigation_records','weather_records','user_settings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS set_updated_at ON public.%I', t);
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', t);
  END LOOP;
END$$;

CREATE INDEX IF NOT EXISTS farms_owner_alive_idx ON public.farms(owner_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS farm_plots_alive_idx ON public.farm_plots(farm_id, user_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS soil_records_recorded_at_idx ON public.soil_records(recorded_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS irrigation_records_started_at_idx ON public.irrigation_records(started_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS crop_observations_recorded_at_idx ON public.crop_observations(recorded_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications(user_id, created_at DESC);


-- =====================================================
-- Migration: 20260629044145_68410326-61ae-491e-89cb-2ea155c018da.sql
-- =====================================================

-- Extend existing weather_records
ALTER TABLE public.weather_records
  ADD COLUMN IF NOT EXISTS user_id UUID,
  ADD COLUMN IF NOT EXISTS latitude NUMERIC,
  ADD COLUMN IF NOT EXISTS longitude NUMERIC,
  ADD COLUMN IF NOT EXISTS pressure NUMERIC,
  ADD COLUMN IF NOT EXISTS uv_index NUMERIC,
  ADD COLUMN IF NOT EXISTS weather_condition TEXT,
  ADD COLUMN IF NOT EXISTS fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_weather_records_updated_at ON public.weather_records;
CREATE TRIGGER trg_weather_records_updated_at BEFORE UPDATE ON public.weather_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS weather_records_farm_fetched_idx
  ON public.weather_records(farm_id, fetched_at DESC);

-- weather_forecasts
CREATE TABLE IF NOT EXISTS public.weather_forecasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  forecast_date DATE NOT NULL,
  min_temp NUMERIC,
  max_temp NUMERIC,
  humidity NUMERIC,
  rain_probability NUMERIC,
  rainfall NUMERIC,
  wind_speed NUMERIC,
  weather_condition TEXT,
  source TEXT NOT NULL DEFAULT 'openweather',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (farm_id, forecast_date)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.weather_forecasts TO authenticated;
GRANT ALL ON public.weather_forecasts TO service_role;

ALTER TABLE public.weather_forecasts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view forecasts for their farms" ON public.weather_forecasts
  FOR SELECT TO authenticated USING (public.owns_farm(farm_id));
CREATE POLICY "Users insert forecasts for their farms" ON public.weather_forecasts
  FOR INSERT TO authenticated WITH CHECK (public.owns_farm(farm_id) AND user_id = auth.uid());
CREATE POLICY "Users update forecasts for their farms" ON public.weather_forecasts
  FOR UPDATE TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));
CREATE POLICY "Users delete forecasts for their farms" ON public.weather_forecasts
  FOR DELETE TO authenticated USING (public.owns_farm(farm_id));

DROP TRIGGER IF EXISTS trg_weather_forecasts_updated_at ON public.weather_forecasts;
CREATE TRIGGER trg_weather_forecasts_updated_at BEFORE UPDATE ON public.weather_forecasts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS weather_forecasts_farm_date_idx
  ON public.weather_forecasts(farm_id, forecast_date);

-- weather_alerts
CREATE TABLE IF NOT EXISTS public.weather_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low','medium','high')),
  title TEXT NOT NULL,
  description TEXT,
  source TEXT NOT NULL DEFAULT 'openweather',
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.weather_alerts TO authenticated;
GRANT ALL ON public.weather_alerts TO service_role;

ALTER TABLE public.weather_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view alerts for their farms" ON public.weather_alerts
  FOR SELECT TO authenticated USING (public.owns_farm(farm_id));
CREATE POLICY "Users insert alerts for their farms" ON public.weather_alerts
  FOR INSERT TO authenticated WITH CHECK (public.owns_farm(farm_id) AND user_id = auth.uid());
CREATE POLICY "Users update alerts for their farms" ON public.weather_alerts
  FOR UPDATE TO authenticated USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));
CREATE POLICY "Users delete alerts for their farms" ON public.weather_alerts
  FOR DELETE TO authenticated USING (public.owns_farm(farm_id));

DROP TRIGGER IF EXISTS trg_weather_alerts_updated_at ON public.weather_alerts;
CREATE TRIGGER trg_weather_alerts_updated_at BEFORE UPDATE ON public.weather_alerts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE INDEX IF NOT EXISTS weather_alerts_farm_created_idx
  ON public.weather_alerts(farm_id, created_at DESC);


-- =====================================================
-- Migration: 20260629045300_3e8c9900-11e7-4639-9970-e123bb87379e.sql
-- =====================================================

-- Crop analysis tables
CREATE TABLE public.crop_analysis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id uuid REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  observation_id uuid REFERENCES public.crop_observations(id) ON DELETE SET NULL,
  image_path text NOT NULL,
  crop_type text,
  prediction text,
  scientific_name text,
  confidence numeric,
  severity text,
  affected_area numeric,
  recommendation text,
  explanation text,
  raw_response jsonb,
  model_name text NOT NULL,
  model_version text,
  processing_time_ms integer,
  status text NOT NULL DEFAULT 'completed',
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crop_analysis TO authenticated;
GRANT ALL ON public.crop_analysis TO service_role;

ALTER TABLE public.crop_analysis ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_select_own_analysis" ON public.crop_analysis
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "users_insert_own_analysis" ON public.crop_analysis
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "users_update_own_analysis" ON public.crop_analysis
  FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "users_delete_own_analysis" ON public.crop_analysis
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX crop_analysis_user_created_idx ON public.crop_analysis(user_id, created_at DESC);
CREATE INDEX crop_analysis_farm_idx ON public.crop_analysis(farm_id, created_at DESC);
CREATE INDEX crop_analysis_plot_idx ON public.crop_analysis(plot_id, created_at DESC);

CREATE TRIGGER set_crop_analysis_updated_at
  BEFORE UPDATE ON public.crop_analysis
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Disease reference table (public read)
CREATE TABLE public.crop_disease_reference (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  disease_key text NOT NULL UNIQUE,
  disease_name text NOT NULL,
  scientific_name text,
  description text,
  symptoms text,
  causes text,
  treatment text,
  prevention text,
  organic_solution text,
  chemical_solution text,
  reference_source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.crop_disease_reference TO authenticated, anon;
GRANT ALL ON public.crop_disease_reference TO service_role;

ALTER TABLE public.crop_disease_reference ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public_read_disease_reference" ON public.crop_disease_reference
  FOR SELECT TO authenticated, anon USING (true);

CREATE TRIGGER set_disease_reference_updated_at
  BEFORE UPDATE ON public.crop_disease_reference
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- =====================================================
-- Migration: 20260629045325_58aae1c3-d2c6-48ef-a003-29cf86c3ef3b.sql
-- =====================================================

CREATE POLICY "crop_analysis_select_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'crop-analysis-images' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "crop_analysis_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'crop-analysis-images' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "crop_analysis_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'crop-analysis-images' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "crop_analysis_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'crop-analysis-images' AND auth.uid()::text = (storage.foldername(name))[1]);


-- =====================================================
-- Migration: 20260629045756_dd3dd60f-a6c9-47c0-8654-9941af11532d.sql
-- =====================================================

CREATE TABLE public.farm_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id uuid REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  recommendation_type text NOT NULL,
  title text NOT NULL,
  recommendation text NOT NULL,
  reason text NOT NULL,
  confidence text NOT NULL DEFAULT 'rule-based',
  source_modules text[] NOT NULL DEFAULT '{}',
  language text NOT NULL DEFAULT 'en',
  translations jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active',
  accepted boolean NOT NULL DEFAULT false,
  dismissed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_recommendations TO authenticated;
GRANT ALL ON public.farm_recommendations TO service_role;

ALTER TABLE public.farm_recommendations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "rec_select_own" ON public.farm_recommendations
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "rec_insert_own" ON public.farm_recommendations
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rec_update_own" ON public.farm_recommendations
  FOR UPDATE TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "rec_delete_own" ON public.farm_recommendations
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX rec_user_created_idx ON public.farm_recommendations(user_id, created_at DESC);
CREATE INDEX rec_farm_created_idx ON public.farm_recommendations(farm_id, created_at DESC);

CREATE TRIGGER set_rec_updated_at
  BEFORE UPDATE ON public.farm_recommendations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS preferred_language text DEFAULT 'en';


-- =====================================================
-- Migration: 20260629050506_509f078a-4712-4b9a-aea2-3efa6dddbbe3.sql
-- =====================================================
-- ============================================================
-- AgriSense: sensor devices
-- ============================================================
CREATE TYPE public.sensor_device_status AS ENUM
  ('online', 'offline', 'low_battery', 'maintenance', 'unknown');

CREATE TYPE public.sensor_device_type AS ENUM
  ('esp32', 'arduino', 'lora', 'mqtt', 'weather_station', 'soil_probe', 'camera', 'other');

CREATE TABLE public.sensor_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  device_name TEXT NOT NULL,
  device_type public.sensor_device_type NOT NULL DEFAULT 'other',
  manufacturer TEXT,
  serial_number TEXT,
  firmware_version TEXT,
  status public.sensor_device_status NOT NULL DEFAULT 'unknown',
  battery_level INT,
  last_seen TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sensor_devices_battery_chk CHECK (battery_level IS NULL OR (battery_level BETWEEN 0 AND 100))
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.sensor_devices TO authenticated;
GRANT ALL ON public.sensor_devices TO service_role;

ALTER TABLE public.sensor_devices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view their devices"
  ON public.sensor_devices FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "Users insert their devices"
  ON public.sensor_devices FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));
CREATE POLICY "Users update their devices"
  ON public.sensor_devices FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete their devices"
  ON public.sensor_devices FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX sensor_devices_farm_idx ON public.sensor_devices (farm_id, created_at DESC);
CREATE INDEX sensor_devices_plot_idx ON public.sensor_devices (plot_id);

CREATE TRIGGER sensor_devices_set_updated_at
  BEFORE UPDATE ON public.sensor_devices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================
-- AgriSense: sensor readings (append-only)
-- ============================================================
CREATE TABLE public.sensor_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.sensor_devices(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  sensor_type TEXT NOT NULL,
  value NUMERIC NOT NULL,
  unit TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.sensor_readings TO authenticated;
GRANT ALL ON public.sensor_readings TO service_role;

ALTER TABLE public.sensor_readings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view their readings"
  ON public.sensor_readings FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "Users insert their readings"
  ON public.sensor_readings FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));
CREATE POLICY "Users delete their readings"
  ON public.sensor_readings FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX sensor_readings_farm_time_idx ON public.sensor_readings (farm_id, recorded_at DESC);
CREATE INDEX sensor_readings_device_time_idx ON public.sensor_readings (device_id, recorded_at DESC);

ALTER PUBLICATION supabase_realtime ADD TABLE public.sensor_readings;
ALTER TABLE public.sensor_readings REPLICA IDENTITY FULL;

-- ============================================================
-- AgriSense: satellite records
-- ============================================================
CREATE TABLE public.satellite_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  image_date DATE NOT NULL,
  provider TEXT NOT NULL,
  resolution TEXT,
  ndvi NUMERIC,
  moisture_index NUMERIC,
  vegetation_index NUMERIC,
  image_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.satellite_records TO authenticated;
GRANT ALL ON public.satellite_records TO service_role;

ALTER TABLE public.satellite_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view their satellite records"
  ON public.satellite_records FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "Users insert their satellite records"
  ON public.satellite_records FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));
CREATE POLICY "Users update their satellite records"
  ON public.satellite_records FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete their satellite records"
  ON public.satellite_records FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX satellite_records_farm_date_idx ON public.satellite_records (farm_id, image_date DESC);

-- ============================================================
-- AgriSense: drone surveys
-- ============================================================
CREATE TYPE public.drone_survey_status AS ENUM
  ('planned', 'in_progress', 'completed', 'failed', 'cancelled');

CREATE TABLE public.drone_surveys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  survey_date DATE NOT NULL,
  pilot TEXT,
  coverage_area NUMERIC,
  coverage_area_unit TEXT DEFAULT 'hectares',
  image_count INT NOT NULL DEFAULT 0,
  status public.drone_survey_status NOT NULL DEFAULT 'planned',
  notes TEXT,
  report_url TEXT,
  geojson_url TEXT,
  orthomosaic_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.drone_surveys TO authenticated;
GRANT ALL ON public.drone_surveys TO service_role;

ALTER TABLE public.drone_surveys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users view their drone surveys"
  ON public.drone_surveys FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "Users insert their drone surveys"
  ON public.drone_surveys FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));
CREATE POLICY "Users update their drone surveys"
  ON public.drone_surveys FOR UPDATE TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete their drone surveys"
  ON public.drone_surveys FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX drone_surveys_farm_date_idx ON public.drone_surveys (farm_id, survey_date DESC);

CREATE TRIGGER drone_surveys_set_updated_at
  BEFORE UPDATE ON public.drone_surveys
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- Migration: 20260629050538_8bab90a9-4543-4d67-ade4-64a7f744841c.sql
-- =====================================================
CREATE POLICY "Users read own drone uploads"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'drone-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users insert own drone uploads"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'drone-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users update own drone uploads"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'drone-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "Users delete own drone uploads"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'drone-uploads' AND (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================
-- Migration: 20260629051447_283d4fb3-c893-40ab-833b-b8ffcabc4d8e.sql
-- =====================================================

-- =====================================================
-- ENUMS
-- =====================================================
CREATE TYPE public.inventory_category AS ENUM (
  'seeds','fertilizers','pesticides','organic_inputs','tools','spare_parts','storage_materials','other'
);

CREATE TYPE public.equipment_type AS ENUM (
  'tractor','pump_set','drip_system','sprayer','harvest_machine','sensor','other'
);

CREATE TYPE public.equipment_status AS ENUM ('operational','maintenance_due','out_of_service');

CREATE TYPE public.task_type AS ENUM (
  'irrigation','spraying','harvest','inspection','fertilizer_application','maintenance','manual_work','other'
);

CREATE TYPE public.task_priority AS ENUM ('low','medium','high','urgent');

CREATE TYPE public.task_status AS ENUM ('pending','in_progress','completed','cancelled');

CREATE TYPE public.expense_category AS ENUM (
  'seeds','labor','fuel','water','electricity','equipment','maintenance','transport','other'
);

CREATE TYPE public.payment_method AS ENUM ('cash','bank_transfer','upi','card','credit','other');

CREATE TYPE public.harvest_status AS ENUM ('planned','in_progress','completed','sold','cancelled');

CREATE TYPE public.calendar_event_type AS ENUM (
  'task','harvest','maintenance','weather','observation','irrigation','custom'
);

CREATE TYPE public.attendance_status AS ENUM ('present','absent','half_day','leave');

-- =====================================================
-- INVENTORY ITEMS
-- =====================================================
CREATE TABLE public.inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category public.inventory_category NOT NULL,
  quantity NUMERIC(14,3) NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'unit',
  supplier TEXT,
  purchase_date DATE,
  expiry_date DATE,
  cost NUMERIC(14,2),
  storage_location TEXT,
  min_stock_level NUMERIC(14,3) DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventory_items TO authenticated;
GRANT ALL ON public.inventory_items TO service_role;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own inventory" ON public.inventory_items FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own inventory" ON public.inventory_items FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own inventory" ON public.inventory_items FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own inventory" ON public.inventory_items FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_inventory_user_farm ON public.inventory_items(user_id, farm_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_inventory_expiry ON public.inventory_items(expiry_date) WHERE deleted_at IS NULL AND expiry_date IS NOT NULL;
CREATE TRIGGER trg_inventory_updated BEFORE UPDATE ON public.inventory_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- EQUIPMENT
-- =====================================================
CREATE TABLE public.equipment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type public.equipment_type NOT NULL,
  manufacturer TEXT,
  purchase_date DATE,
  status public.equipment_status NOT NULL DEFAULT 'operational',
  last_maintenance_date DATE,
  next_maintenance_date DATE,
  operating_hours NUMERIC(10,1) DEFAULT 0,
  serial_number TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.equipment TO authenticated;
GRANT ALL ON public.equipment TO service_role;
ALTER TABLE public.equipment ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own equipment" ON public.equipment FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own equipment" ON public.equipment FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own equipment" ON public.equipment FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own equipment" ON public.equipment FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_equipment_user_farm ON public.equipment(user_id, farm_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_equipment_updated BEFORE UPDATE ON public.equipment FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- WORKERS
-- =====================================================
CREATE TABLE public.workers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  role TEXT,
  daily_wage NUMERIC(10,2),
  skills TEXT[] DEFAULT '{}',
  available BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workers TO authenticated;
GRANT ALL ON public.workers TO service_role;
ALTER TABLE public.workers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own workers" ON public.workers FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own workers" ON public.workers FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own workers" ON public.workers FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own workers" ON public.workers FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_workers_user_farm ON public.workers(user_id, farm_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_workers_updated BEFORE UPDATE ON public.workers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- WORKER ATTENDANCE
-- =====================================================
CREATE TABLE public.worker_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  worker_id UUID NOT NULL REFERENCES public.workers(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status public.attendance_status NOT NULL DEFAULT 'present',
  hours_worked NUMERIC(5,2),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(worker_id, date)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.worker_attendance TO authenticated;
GRANT ALL ON public.worker_attendance TO service_role;
ALTER TABLE public.worker_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own attendance" ON public.worker_attendance FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own attendance" ON public.worker_attendance FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own attendance" ON public.worker_attendance FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own attendance" ON public.worker_attendance FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_attendance_worker_date ON public.worker_attendance(worker_id, date DESC);
CREATE TRIGGER trg_attendance_updated BEFORE UPDATE ON public.worker_attendance FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- TASKS
-- =====================================================
CREATE TABLE public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  worker_id UUID REFERENCES public.workers(id) ON DELETE SET NULL,
  source_recommendation_id UUID REFERENCES public.farm_recommendations(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  task_type public.task_type NOT NULL DEFAULT 'manual_work',
  priority public.task_priority NOT NULL DEFAULT 'medium',
  due_date DATE,
  status public.task_status NOT NULL DEFAULT 'pending',
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  completion_notes TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;
GRANT ALL ON public.tasks TO service_role;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own tasks" ON public.tasks FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own tasks" ON public.tasks FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own tasks" ON public.tasks FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own tasks" ON public.tasks FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_tasks_user_farm ON public.tasks(user_id, farm_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_tasks_status_due ON public.tasks(status, due_date) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_tasks_updated BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- EXPENSES
-- =====================================================
CREATE TABLE public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  category public.expense_category NOT NULL,
  description TEXT,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  receipt_url TEXT,
  payment_method public.payment_method,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.expenses TO authenticated;
GRANT ALL ON public.expenses TO service_role;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own expenses" ON public.expenses FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own expenses" ON public.expenses FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own expenses" ON public.expenses FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own expenses" ON public.expenses FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_expenses_user_farm_date ON public.expenses(user_id, farm_id, expense_date DESC) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_expenses_updated BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- HARVEST RECORDS
-- =====================================================
CREATE TABLE public.harvest_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  plot_id UUID REFERENCES public.farm_plots(id) ON DELETE SET NULL,
  crop TEXT NOT NULL,
  expected_harvest_date DATE,
  actual_harvest_date DATE,
  expected_quantity NUMERIC(14,3),
  actual_quantity NUMERIC(14,3),
  unit TEXT DEFAULT 'kg',
  storage_location TEXT,
  buyer TEXT,
  status public.harvest_status NOT NULL DEFAULT 'planned',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.harvest_records TO authenticated;
GRANT ALL ON public.harvest_records TO service_role;
ALTER TABLE public.harvest_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own harvest" ON public.harvest_records FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own harvest" ON public.harvest_records FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own harvest" ON public.harvest_records FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own harvest" ON public.harvest_records FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_harvest_user_farm ON public.harvest_records(user_id, farm_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_harvest_updated BEFORE UPDATE ON public.harvest_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =====================================================
-- CALENDAR EVENTS (ad-hoc; combines with tasks/harvest in UI)
-- =====================================================
CREATE TABLE public.calendar_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id UUID NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  event_type public.calendar_event_type NOT NULL DEFAULT 'custom',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  all_day BOOLEAN NOT NULL DEFAULT false,
  related_task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  related_harvest_id UUID REFERENCES public.harvest_records(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.calendar_events TO authenticated;
GRANT ALL ON public.calendar_events TO service_role;
ALTER TABLE public.calendar_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users select own calendar" ON public.calendar_events FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users insert own calendar" ON public.calendar_events FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users update own calendar" ON public.calendar_events FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users delete own calendar" ON public.calendar_events FOR DELETE TO authenticated USING (auth.uid() = user_id);
CREATE INDEX idx_calendar_user_farm_starts ON public.calendar_events(user_id, farm_id, starts_at) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_calendar_updated BEFORE UPDATE ON public.calendar_events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- =====================================================
-- Migration: 20260629051549_8a6ce323-4cb8-4ae6-94b1-b5169f13a2b6.sql
-- =====================================================

CREATE POLICY "Users read own receipts" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'farmos-receipts' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users upload own receipts" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'farmos-receipts' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users update own receipts" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'farmos-receipts' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "Users delete own receipts" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'farmos-receipts' AND auth.uid()::text = (storage.foldername(name))[1]);


-- =====================================================
-- Migration: 20260629054253_92d085d4-b905-4591-a44e-caedbb9c5634.sql
-- =====================================================

-- ============ ENUMS ============
DO $$ BEGIN CREATE TYPE public.listing_status AS ENUM ('draft','active','sold','withdrawn','expired'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.order_status AS ENUM ('pending','confirmed','in_transit','delivered','cancelled','disputed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.logistics_status AS ENUM ('planned','dispatched','in_transit','delivered','cancelled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.warehouse_type AS ENUM ('cold_storage','dry_storage','silo','open_yard','controlled_atmosphere'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.booking_status AS ENUM ('pending','confirmed','active','completed','cancelled'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.scheme_category AS ENUM ('subsidy','insurance','credit','equipment','irrigation','training','market_support','sustainability','other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.application_status AS ENUM ('draft','submitted','under_review','approved','rejected','disbursed','closed'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.collaborator_role AS ENUM ('manager','worker','viewer'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.invitation_status AS ENUM ('pending','accepted','revoked','expired'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.carbon_source AS ENUM ('fertilizer','fuel','electricity','irrigation','livestock','residue_burning','sequestration_cover','sequestration_trees','sequestration_soil','other'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'admin'; EXCEPTION WHEN others THEN NULL; END $$;

-- ============ FARM COLLABORATORS ============
CREATE TABLE IF NOT EXISTS public.farm_collaborators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.collaborator_role NOT NULL DEFAULT 'viewer',
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (farm_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_collaborators TO authenticated;
GRANT ALL ON public.farm_collaborators TO service_role;
ALTER TABLE public.farm_collaborators ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_access_farm(_farm_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.farms WHERE id = _farm_id AND owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.farm_collaborators WHERE farm_id = _farm_id AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.can_manage_farm(_farm_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.farms WHERE id = _farm_id AND owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.farm_collaborators WHERE farm_id = _farm_id AND user_id = auth.uid() AND role = 'manager');
$$;

DROP POLICY IF EXISTS "farm_collab_select" ON public.farm_collaborators;
CREATE POLICY "farm_collab_select" ON public.farm_collaborators FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.owns_farm(farm_id));
DROP POLICY IF EXISTS "farm_collab_owner_manage" ON public.farm_collaborators;
CREATE POLICY "farm_collab_owner_manage" ON public.farm_collaborators FOR ALL TO authenticated
  USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));
DROP TRIGGER IF EXISTS farm_collab_set_updated_at ON public.farm_collaborators;
CREATE TRIGGER farm_collab_set_updated_at BEFORE UPDATE ON public.farm_collaborators
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ FARM INVITATIONS ============
CREATE TABLE public.farm_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.collaborator_role NOT NULL DEFAULT 'viewer',
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24),'hex'),
  status public.invitation_status NOT NULL DEFAULT 'pending',
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.farm_invitations TO authenticated;
GRANT ALL ON public.farm_invitations TO service_role;
ALTER TABLE public.farm_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invites_owner_manage" ON public.farm_invitations FOR ALL TO authenticated
  USING (public.owns_farm(farm_id)) WITH CHECK (public.owns_farm(farm_id));
CREATE POLICY "invites_self_view" ON public.farm_invitations FOR SELECT TO authenticated
  USING (lower(email) = lower((auth.jwt() ->> 'email')));
CREATE TRIGGER farm_invitations_set_updated_at BEFORE UPDATE ON public.farm_invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ MARKET PRICES ============
CREATE TABLE public.market_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commodity text NOT NULL,
  variety text,
  grade text,
  state text NOT NULL,
  district text,
  market text NOT NULL,
  min_price numeric(12,2),
  max_price numeric(12,2),
  modal_price numeric(12,2),
  unit text NOT NULL DEFAULT 'INR/quintal',
  arrival_date date NOT NULL,
  source text NOT NULL DEFAULT 'data.gov.in',
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.market_prices TO authenticated;
GRANT ALL ON public.market_prices TO service_role;
ALTER TABLE public.market_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "market_prices_read" ON public.market_prices FOR SELECT TO authenticated USING (true);
CREATE UNIQUE INDEX market_prices_unique_row ON public.market_prices
  (commodity, market, state, arrival_date, COALESCE(variety,''), COALESCE(grade,''));
CREATE INDEX market_prices_commodity_date_idx ON public.market_prices (commodity, arrival_date DESC);
CREATE INDEX market_prices_market_idx ON public.market_prices (state, market);

-- ============ BUYER PROFILES ============
CREATE TABLE public.buyer_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  business_name text NOT NULL,
  business_type text,
  gstin text,
  phone text,
  state text,
  district text,
  city text,
  preferred_commodities text[] DEFAULT '{}',
  bio text,
  verified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.buyer_profiles TO authenticated;
GRANT ALL ON public.buyer_profiles TO service_role;
ALTER TABLE public.buyer_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "buyer_profiles_read_all_auth" ON public.buyer_profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "buyer_profiles_manage_own" ON public.buyer_profiles FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE TRIGGER buyer_profiles_set_updated_at BEFORE UPDATE ON public.buyer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ MARKETPLACE LISTINGS ============
CREATE TABLE public.marketplace_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  commodity text NOT NULL,
  variety text,
  grade text,
  quantity numeric(12,2) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL DEFAULT 'quintal',
  price_per_unit numeric(12,2) NOT NULL CHECK (price_per_unit >= 0),
  currency text NOT NULL DEFAULT 'INR',
  description text,
  harvest_date date,
  available_from date,
  available_until date,
  pickup_address text,
  pickup_state text,
  pickup_district text,
  pickup_lat double precision,
  pickup_lng double precision,
  image_urls text[] DEFAULT '{}',
  status public.listing_status NOT NULL DEFAULT 'active',
  views_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketplace_listings TO authenticated;
GRANT ALL ON public.marketplace_listings TO service_role;
ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "listings_browse_active" ON public.marketplace_listings FOR SELECT TO authenticated
  USING (status = 'active' OR owner_id = auth.uid() OR public.owns_farm(farm_id));
CREATE POLICY "listings_owner_manage" ON public.marketplace_listings FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR public.owns_farm(farm_id))
  WITH CHECK (owner_id = auth.uid() AND public.owns_farm(farm_id));
CREATE INDEX listings_commodity_idx ON public.marketplace_listings (commodity, status);
CREATE INDEX listings_owner_idx ON public.marketplace_listings (owner_id);
CREATE TRIGGER listings_set_updated_at BEFORE UPDATE ON public.marketplace_listings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ MARKETPLACE ORDERS ============
CREATE TABLE public.marketplace_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.marketplace_listings(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  seller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  quantity numeric(12,2) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL,
  unit_price numeric(12,2) NOT NULL,
  total_amount numeric(14,2) NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  delivery_address text,
  delivery_state text,
  delivery_district text,
  delivery_date date,
  status public.order_status NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketplace_orders TO authenticated;
GRANT ALL ON public.marketplace_orders TO service_role;
ALTER TABLE public.marketplace_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "orders_party_select" ON public.marketplace_orders FOR SELECT TO authenticated
  USING (buyer_id = auth.uid() OR seller_id = auth.uid() OR public.owns_farm(farm_id));
CREATE POLICY "orders_buyer_insert" ON public.marketplace_orders FOR INSERT TO authenticated
  WITH CHECK (buyer_id = auth.uid());
CREATE POLICY "orders_party_update" ON public.marketplace_orders FOR UPDATE TO authenticated
  USING (buyer_id = auth.uid() OR seller_id = auth.uid() OR public.owns_farm(farm_id))
  WITH CHECK (buyer_id = auth.uid() OR seller_id = auth.uid() OR public.owns_farm(farm_id));
CREATE POLICY "orders_party_delete" ON public.marketplace_orders FOR DELETE TO authenticated
  USING (buyer_id = auth.uid() OR seller_id = auth.uid() OR public.owns_farm(farm_id));
CREATE INDEX orders_buyer_idx ON public.marketplace_orders (buyer_id, created_at DESC);
CREATE INDEX orders_seller_idx ON public.marketplace_orders (seller_id, created_at DESC);
CREATE TRIGGER orders_set_updated_at BEFORE UPDATE ON public.marketplace_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ LOGISTICS PLANS ============
CREATE TABLE public.logistics_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  pickup_address text NOT NULL,
  pickup_lat double precision,
  pickup_lng double precision,
  dropoff_address text NOT NULL,
  dropoff_lat double precision,
  dropoff_lng double precision,
  distance_km numeric(8,2),
  vehicle_type text,
  weight_kg numeric(10,2),
  estimated_cost numeric(12,2),
  scheduled_at timestamptz,
  carrier_name text,
  carrier_phone text,
  status public.logistics_status NOT NULL DEFAULT 'planned',
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.logistics_plans TO authenticated;
GRANT ALL ON public.logistics_plans TO service_role;
ALTER TABLE public.logistics_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "logistics_party_access" ON public.logistics_plans FOR ALL TO authenticated
  USING (created_by = auth.uid() OR public.owns_farm(farm_id))
  WITH CHECK (created_by = auth.uid() OR public.owns_farm(farm_id));
CREATE TRIGGER logistics_set_updated_at BEFORE UPDATE ON public.logistics_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ WAREHOUSES ============
CREATE TABLE public.warehouses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type public.warehouse_type NOT NULL DEFAULT 'dry_storage',
  address text NOT NULL,
  state text NOT NULL,
  district text,
  pincode text,
  lat double precision,
  lng double precision,
  capacity_kg numeric(14,2) NOT NULL,
  available_kg numeric(14,2) NOT NULL,
  rate_per_kg_per_day numeric(10,4) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'INR',
  features text[] DEFAULT '{}',
  contact_phone text,
  description text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.warehouses TO authenticated;
GRANT ALL ON public.warehouses TO service_role;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "warehouses_browse" ON public.warehouses FOR SELECT TO authenticated
  USING (active = true OR owner_id = auth.uid());
CREATE POLICY "warehouses_owner_manage" ON public.warehouses FOR ALL TO authenticated
  USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE TRIGGER warehouses_set_updated_at BEFORE UPDATE ON public.warehouses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ WAREHOUSE BOOKINGS ============
CREATE TABLE public.warehouse_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id uuid NOT NULL REFERENCES public.warehouses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid REFERENCES public.farms(id) ON DELETE SET NULL,
  commodity text NOT NULL,
  quantity_kg numeric(14,2) NOT NULL CHECK (quantity_kg > 0),
  start_date date NOT NULL,
  end_date date NOT NULL,
  rate_per_kg_per_day numeric(10,4) NOT NULL,
  total_cost numeric(14,2) NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  status public.booking_status NOT NULL DEFAULT 'pending',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.warehouse_bookings TO authenticated;
GRANT ALL ON public.warehouse_bookings TO service_role;
ALTER TABLE public.warehouse_bookings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "wb_party_access" ON public.warehouse_bookings FOR ALL TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.warehouses w WHERE w.id = warehouse_id AND w.owner_id = auth.uid()))
  WITH CHECK (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.warehouses w WHERE w.id = warehouse_id AND w.owner_id = auth.uid()));
CREATE TRIGGER wb_set_updated_at BEFORE UPDATE ON public.warehouse_bookings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ GOVERNMENT SCHEMES ============
CREATE TABLE public.government_schemes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id text UNIQUE,
  name text NOT NULL,
  agency text,
  level text,
  state text,
  category public.scheme_category NOT NULL DEFAULT 'other',
  description text,
  eligibility jsonb DEFAULT '{}'::jsonb,
  benefits text,
  documents_required text[] DEFAULT '{}',
  application_url text,
  helpline text,
  source text NOT NULL DEFAULT 'data.gov.in',
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.government_schemes TO authenticated;
GRANT ALL ON public.government_schemes TO service_role;
ALTER TABLE public.government_schemes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "schemes_read" ON public.government_schemes FOR SELECT TO authenticated USING (active = true);
CREATE TRIGGER schemes_set_updated_at BEFORE UPDATE ON public.government_schemes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE INDEX schemes_category_idx ON public.government_schemes (category, state);

-- ============ SCHEME APPLICATIONS ============
CREATE TABLE public.scheme_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid REFERENCES public.farms(id) ON DELETE SET NULL,
  scheme_id uuid NOT NULL REFERENCES public.government_schemes(id) ON DELETE CASCADE,
  status public.application_status NOT NULL DEFAULT 'draft',
  reference_no text,
  notes text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheme_applications TO authenticated;
GRANT ALL ON public.scheme_applications TO service_role;
ALTER TABLE public.scheme_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "scheme_apps_own" ON public.scheme_applications FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE TRIGGER scheme_apps_set_updated_at BEFORE UPDATE ON public.scheme_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ LOAN PRODUCTS / APPLICATIONS ============
CREATE TABLE public.loan_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  lender text NOT NULL,
  loan_type text NOT NULL,
  min_amount numeric(14,2),
  max_amount numeric(14,2),
  interest_rate_min numeric(5,2),
  interest_rate_max numeric(5,2),
  tenure_months_min int,
  tenure_months_max int,
  eligibility jsonb DEFAULT '{}'::jsonb,
  documents_required text[] DEFAULT '{}',
  application_url text,
  description text,
  active boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'curated',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.loan_products TO authenticated;
GRANT ALL ON public.loan_products TO service_role;
ALTER TABLE public.loan_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loan_products_read" ON public.loan_products FOR SELECT TO authenticated USING (active = true);
CREATE TRIGGER loan_products_set_updated_at BEFORE UPDATE ON public.loan_products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.loan_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  loan_product_id uuid NOT NULL REFERENCES public.loan_products(id) ON DELETE CASCADE,
  farm_id uuid REFERENCES public.farms(id) ON DELETE SET NULL,
  requested_amount numeric(14,2) NOT NULL,
  tenure_months int,
  purpose text,
  status public.application_status NOT NULL DEFAULT 'draft',
  reference_no text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.loan_applications TO authenticated;
GRANT ALL ON public.loan_applications TO service_role;
ALTER TABLE public.loan_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loan_apps_own" ON public.loan_applications FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE TRIGGER loan_apps_set_updated_at BEFORE UPDATE ON public.loan_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ INSURANCE ============
CREATE TABLE public.insurance_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  provider text NOT NULL,
  scheme_code text,
  crops_covered text[] DEFAULT '{}',
  states_covered text[] DEFAULT '{}',
  premium_rate_pct numeric(5,2),
  coverage_details text,
  documents_required text[] DEFAULT '{}',
  application_url text,
  active boolean NOT NULL DEFAULT true,
  source text NOT NULL DEFAULT 'curated',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.insurance_products TO authenticated;
GRANT ALL ON public.insurance_products TO service_role;
ALTER TABLE public.insurance_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "insurance_products_read" ON public.insurance_products FOR SELECT TO authenticated USING (active = true);
CREATE TRIGGER insurance_products_set_updated_at BEFORE UPDATE ON public.insurance_products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.insurance_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.insurance_products(id) ON DELETE SET NULL,
  policy_no text,
  crop text,
  season text,
  sum_insured numeric(14,2),
  premium_paid numeric(14,2),
  start_date date,
  end_date date,
  status public.application_status NOT NULL DEFAULT 'submitted',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.insurance_policies TO authenticated;
GRANT ALL ON public.insurance_policies TO service_role;
ALTER TABLE public.insurance_policies ENABLE ROW LEVEL SECURITY;
CREATE POLICY "insurance_policies_own" ON public.insurance_policies FOR ALL TO authenticated
  USING (user_id = auth.uid() OR public.owns_farm(farm_id))
  WITH CHECK (user_id = auth.uid());
CREATE TRIGGER insurance_policies_set_updated_at BEFORE UPDATE ON public.insurance_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ SUSTAINABILITY + CARBON ============
CREATE TABLE public.sustainability_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  overall_score numeric(5,2) NOT NULL CHECK (overall_score >= 0 AND overall_score <= 100),
  water_score numeric(5,2),
  soil_score numeric(5,2),
  biodiversity_score numeric(5,2),
  carbon_score numeric(5,2),
  breakdown jsonb DEFAULT '{}'::jsonb,
  rating text,
  computed_by text NOT NULL DEFAULT 'rule_engine',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (farm_id, period_start, period_end)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sustainability_scores TO authenticated;
GRANT ALL ON public.sustainability_scores TO service_role;
ALTER TABLE public.sustainability_scores ENABLE ROW LEVEL SECURITY;
CREATE POLICY "sust_scores_farm" ON public.sustainability_scores FOR ALL TO authenticated
  USING (public.can_access_farm(farm_id)) WITH CHECK (public.can_manage_farm(farm_id));
CREATE TRIGGER sust_scores_set_updated_at BEFORE UPDATE ON public.sustainability_scores
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.carbon_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id uuid NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
  source public.carbon_source NOT NULL,
  occurred_on date NOT NULL,
  emissions_kg_co2e numeric(12,2) NOT NULL DEFAULT 0,
  sequestration_kg_co2e numeric(12,2) NOT NULL DEFAULT 0,
  activity text,
  quantity numeric(12,4),
  unit text,
  details jsonb DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.carbon_records TO authenticated;
GRANT ALL ON public.carbon_records TO service_role;
ALTER TABLE public.carbon_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "carbon_records_farm" ON public.carbon_records FOR ALL TO authenticated
  USING (public.can_access_farm(farm_id)) WITH CHECK (public.can_manage_farm(farm_id));
CREATE TRIGGER carbon_records_set_updated_at BEFORE UPDATE ON public.carbon_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE INDEX carbon_records_farm_date_idx ON public.carbon_records (farm_id, occurred_on DESC);

-- ============ PUSH SUBSCRIPTIONS ============
CREATE TABLE public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  device_label text,
  user_agent text,
  active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "push_subs_own" ON public.push_subscriptions FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE TRIGGER push_subs_set_updated_at BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ ADMIN AUDIT LOG ============
CREATE TABLE public.admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_table text,
  target_id uuid,
  payload jsonb DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.admin_audit_log TO authenticated;
GRANT ALL ON public.admin_audit_log TO service_role;
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit_admins_read" ON public.admin_audit_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "audit_self_insert" ON public.admin_audit_log FOR INSERT TO authenticated
  WITH CHECK (actor_id = auth.uid());


-- =====================================================
-- Migration: 20260629054321_ca850bd7-a3ea-4243-9952-67d1a998f988.sql
-- =====================================================

REVOKE ALL ON FUNCTION public.can_access_farm(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_farm(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.can_manage_farm(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_farm(uuid) TO authenticated, service_role;


-- =====================================================
-- Migration: 20260629054609_6f93e92a-c6b8-48e6-a51f-55309af46123.sql
-- =====================================================

-- Tighten INSERT policies to verify farm ownership
DROP POLICY IF EXISTS "Users insert own calendar" ON public.calendar_events;
CREATE POLICY "Users insert own calendar" ON public.calendar_events
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own equipment" ON public.equipment;
CREATE POLICY "Users insert own equipment" ON public.equipment
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own expenses" ON public.expenses;
CREATE POLICY "Users insert own expenses" ON public.expenses
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own harvest" ON public.harvest_records;
CREATE POLICY "Users insert own harvest" ON public.harvest_records
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own inventory" ON public.inventory_items;
CREATE POLICY "Users insert own inventory" ON public.inventory_items
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own tasks" ON public.tasks;
CREATE POLICY "Users insert own tasks" ON public.tasks
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own workers" ON public.workers;
CREATE POLICY "Users insert own workers" ON public.workers
  FOR INSERT WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

-- Add missing UPDATE policy on sensor_readings
DROP POLICY IF EXISTS "Users update their readings" ON public.sensor_readings;
CREATE POLICY "Users update their readings" ON public.sensor_readings
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));


-- =====================================================
-- Migration: 20260629060020_c28333c2-1cd6-4002-99fc-f87299d9d4c6.sql
-- =====================================================

DROP POLICY IF EXISTS "Users insert own inventory" ON public.inventory_items;
CREATE POLICY "Users insert own inventory" ON public.inventory_items FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own equipment" ON public.equipment;
CREATE POLICY "Users insert own equipment" ON public.equipment FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own workers" ON public.workers;
CREATE POLICY "Users insert own workers" ON public.workers FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own harvest" ON public.harvest_records;
CREATE POLICY "Users insert own harvest" ON public.harvest_records FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own tasks" ON public.tasks;
CREATE POLICY "Users insert own tasks" ON public.tasks FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own expenses" ON public.expenses;
CREATE POLICY "Users insert own expenses" ON public.expenses FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users insert own calendar" ON public.calendar_events;
CREATE POLICY "Users insert own calendar" ON public.calendar_events FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id AND public.owns_farm(farm_id));

DROP POLICY IF EXISTS "Users update their readings" ON public.sensor_readings;
CREATE POLICY "Users update their readings" ON public.sensor_readings FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.sensor_devices d WHERE d.id = sensor_readings.device_id AND d.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.sensor_devices d WHERE d.id = sensor_readings.device_id AND d.user_id = auth.uid()));

DROP POLICY IF EXISTS "buyer_profiles_read_all_auth" ON public.buyer_profiles;
CREATE POLICY "buyer_profiles_read_own" ON public.buyer_profiles FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "audit_self_insert" ON public.admin_audit_log;
CREATE POLICY "audit_service_insert" ON public.admin_audit_log FOR INSERT TO service_role WITH CHECK (true);

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, authenticated, anon;


-- =====================================================
-- Migration: 20260629061538_92fa804c-7afa-4131-9530-6ee4f2536dad.sql
-- =====================================================

-- 1. Private schema for SECURITY DEFINER helpers (not exposed by PostgREST)
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- 2. Recreate the four helpers inside `private`
CREATE OR REPLACE FUNCTION private.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;

CREATE OR REPLACE FUNCTION private.owns_farm(_farm_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.farms WHERE id = _farm_id AND owner_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION private.can_access_farm(_farm_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.farms WHERE id = _farm_id AND owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.farm_collaborators WHERE farm_id = _farm_id AND user_id = auth.uid())
$$;

CREATE OR REPLACE FUNCTION private.can_manage_farm(_farm_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.farms WHERE id = _farm_id AND owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.farm_collaborators WHERE farm_id = _farm_id AND user_id = auth.uid() AND role = 'manager')
$$;

-- Lock down direct API access; only allow what's needed for RLS evaluation
REVOKE ALL ON FUNCTION private.has_role(uuid, public.app_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.owns_farm(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.can_access_farm(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.can_manage_farm(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.owns_farm(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_access_farm(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_manage_farm(uuid) TO authenticated, service_role;

-- 3. Recreate every policy that referenced the public helpers, now using private.*
-- admin_audit_log
DROP POLICY IF EXISTS "audit_admins_read" ON public.admin_audit_log;
CREATE POLICY "audit_admins_read" ON public.admin_audit_log FOR SELECT TO authenticated USING (private.has_role(auth.uid(), 'admin'::public.app_role));

-- calendar_events
DROP POLICY IF EXISTS "Users insert own calendar" ON public.calendar_events;
CREATE POLICY "Users insert own calendar" ON public.calendar_events FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- carbon_records
DROP POLICY IF EXISTS "carbon_records_farm" ON public.carbon_records;
CREATE POLICY "carbon_records_farm" ON public.carbon_records FOR ALL TO authenticated USING (private.can_access_farm(farm_id)) WITH CHECK (private.can_manage_farm(farm_id));

-- crop_images
DROP POLICY IF EXISTS "crop_images owner all" ON public.crop_images;
CREATE POLICY "crop_images owner all" ON public.crop_images FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.crops c WHERE c.id = crop_images.crop_id AND private.owns_farm(c.farm_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.crops c WHERE c.id = crop_images.crop_id AND private.owns_farm(c.farm_id)));

-- crop_observations
DROP POLICY IF EXISTS "obs: owners insert" ON public.crop_observations;
CREATE POLICY "obs: owners insert" ON public.crop_observations FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- crops
DROP POLICY IF EXISTS "crops owner all" ON public.crops;
CREATE POLICY "crops owner all" ON public.crops FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));

-- drone_surveys
DROP POLICY IF EXISTS "Users insert their drone surveys" ON public.drone_surveys;
CREATE POLICY "Users insert their drone surveys" ON public.drone_surveys FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- equipment
DROP POLICY IF EXISTS "Users insert own equipment" ON public.equipment;
CREATE POLICY "Users insert own equipment" ON public.equipment FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- expenses
DROP POLICY IF EXISTS "Users insert own expenses" ON public.expenses;
CREATE POLICY "Users insert own expenses" ON public.expenses FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- farm_collaborators
DROP POLICY IF EXISTS "farm_collab_owner_manage" ON public.farm_collaborators;
CREATE POLICY "farm_collab_owner_manage" ON public.farm_collaborators FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "farm_collab_select" ON public.farm_collaborators;
CREATE POLICY "farm_collab_select" ON public.farm_collaborators FOR SELECT TO authenticated USING ((user_id = auth.uid()) OR private.owns_farm(farm_id));

-- farm_invitations
DROP POLICY IF EXISTS "invites_owner_manage" ON public.farm_invitations;
CREATE POLICY "invites_owner_manage" ON public.farm_invitations FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));

-- farm_locations
DROP POLICY IF EXISTS "farm_locations owner all" ON public.farm_locations;
CREATE POLICY "farm_locations owner all" ON public.farm_locations FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));

-- farm_plots
DROP POLICY IF EXISTS "plots: owners insert" ON public.farm_plots;
CREATE POLICY "plots: owners insert" ON public.farm_plots FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- harvest_records
DROP POLICY IF EXISTS "Users insert own harvest" ON public.harvest_records;
CREATE POLICY "Users insert own harvest" ON public.harvest_records FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- insurance_policies
DROP POLICY IF EXISTS "insurance_policies_own" ON public.insurance_policies;
CREATE POLICY "insurance_policies_own" ON public.insurance_policies FOR ALL TO authenticated USING ((user_id = auth.uid()) OR private.owns_farm(farm_id)) WITH CHECK (user_id = auth.uid());

-- inventory_items
DROP POLICY IF EXISTS "Users insert own inventory" ON public.inventory_items;
CREATE POLICY "Users insert own inventory" ON public.inventory_items FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- irrigation_records
DROP POLICY IF EXISTS "irrigation owner all" ON public.irrigation_records;
CREATE POLICY "irrigation owner all" ON public.irrigation_records FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "irrigation: owners full" ON public.irrigation_records;
CREATE POLICY "irrigation: owners full" ON public.irrigation_records FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));

-- logistics_plans
DROP POLICY IF EXISTS "logistics_party_access" ON public.logistics_plans;
CREATE POLICY "logistics_party_access" ON public.logistics_plans FOR ALL TO authenticated USING ((created_by = auth.uid()) OR private.owns_farm(farm_id)) WITH CHECK ((created_by = auth.uid()) OR private.owns_farm(farm_id));

-- marketplace_listings
DROP POLICY IF EXISTS "listings_browse_active" ON public.marketplace_listings;
CREATE POLICY "listings_browse_active" ON public.marketplace_listings FOR SELECT TO authenticated USING ((status = 'active'::listing_status) OR (owner_id = auth.uid()) OR private.owns_farm(farm_id));
DROP POLICY IF EXISTS "listings_owner_manage" ON public.marketplace_listings;
CREATE POLICY "listings_owner_manage" ON public.marketplace_listings FOR ALL TO authenticated USING ((owner_id = auth.uid()) OR private.owns_farm(farm_id)) WITH CHECK ((owner_id = auth.uid()) AND private.owns_farm(farm_id));

-- marketplace_orders
DROP POLICY IF EXISTS "orders_party_delete" ON public.marketplace_orders;
CREATE POLICY "orders_party_delete" ON public.marketplace_orders FOR DELETE TO authenticated USING ((buyer_id = auth.uid()) OR (seller_id = auth.uid()) OR private.owns_farm(farm_id));
DROP POLICY IF EXISTS "orders_party_select" ON public.marketplace_orders;
CREATE POLICY "orders_party_select" ON public.marketplace_orders FOR SELECT TO authenticated USING ((buyer_id = auth.uid()) OR (seller_id = auth.uid()) OR private.owns_farm(farm_id));
DROP POLICY IF EXISTS "orders_party_update" ON public.marketplace_orders;
CREATE POLICY "orders_party_update" ON public.marketplace_orders FOR UPDATE TO authenticated USING ((buyer_id = auth.uid()) OR (seller_id = auth.uid()) OR private.owns_farm(farm_id)) WITH CHECK ((buyer_id = auth.uid()) OR (seller_id = auth.uid()) OR private.owns_farm(farm_id));

-- satellite_records
DROP POLICY IF EXISTS "Users insert their satellite records" ON public.satellite_records;
CREATE POLICY "Users insert their satellite records" ON public.satellite_records FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- sensor_devices
DROP POLICY IF EXISTS "Users insert their devices" ON public.sensor_devices;
CREATE POLICY "Users insert their devices" ON public.sensor_devices FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- sensor_readings
DROP POLICY IF EXISTS "Users insert their readings" ON public.sensor_readings;
CREATE POLICY "Users insert their readings" ON public.sensor_readings FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- soil_records
DROP POLICY IF EXISTS "soil owner all" ON public.soil_records;
CREATE POLICY "soil owner all" ON public.soil_records FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "soil: owners full" ON public.soil_records;
CREATE POLICY "soil: owners full" ON public.soil_records FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));

-- sustainability_scores
DROP POLICY IF EXISTS "sust_scores_farm" ON public.sustainability_scores;
CREATE POLICY "sust_scores_farm" ON public.sustainability_scores FOR ALL TO authenticated USING (private.can_access_farm(farm_id)) WITH CHECK (private.can_manage_farm(farm_id));

-- tasks
DROP POLICY IF EXISTS "Users insert own tasks" ON public.tasks;
CREATE POLICY "Users insert own tasks" ON public.tasks FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- weather_alerts
DROP POLICY IF EXISTS "Users delete alerts for their farms" ON public.weather_alerts;
CREATE POLICY "Users delete alerts for their farms" ON public.weather_alerts FOR DELETE TO authenticated USING (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "Users insert alerts for their farms" ON public.weather_alerts;
CREATE POLICY "Users insert alerts for their farms" ON public.weather_alerts FOR INSERT TO authenticated WITH CHECK (private.owns_farm(farm_id) AND (user_id = auth.uid()));
DROP POLICY IF EXISTS "Users update alerts for their farms" ON public.weather_alerts;
CREATE POLICY "Users update alerts for their farms" ON public.weather_alerts FOR UPDATE TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "Users view alerts for their farms" ON public.weather_alerts;
CREATE POLICY "Users view alerts for their farms" ON public.weather_alerts FOR SELECT TO authenticated USING (private.owns_farm(farm_id));

-- weather_forecasts
DROP POLICY IF EXISTS "Users delete forecasts for their farms" ON public.weather_forecasts;
CREATE POLICY "Users delete forecasts for their farms" ON public.weather_forecasts FOR DELETE TO authenticated USING (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "Users insert forecasts for their farms" ON public.weather_forecasts;
CREATE POLICY "Users insert forecasts for their farms" ON public.weather_forecasts FOR INSERT TO authenticated WITH CHECK (private.owns_farm(farm_id) AND (user_id = auth.uid()));
DROP POLICY IF EXISTS "Users update forecasts for their farms" ON public.weather_forecasts;
CREATE POLICY "Users update forecasts for their farms" ON public.weather_forecasts FOR UPDATE TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));
DROP POLICY IF EXISTS "Users view forecasts for their farms" ON public.weather_forecasts;
CREATE POLICY "Users view forecasts for their farms" ON public.weather_forecasts FOR SELECT TO authenticated USING (private.owns_farm(farm_id));

-- weather_records
DROP POLICY IF EXISTS "weather owner all" ON public.weather_records;
CREATE POLICY "weather owner all" ON public.weather_records FOR ALL TO authenticated USING (private.owns_farm(farm_id)) WITH CHECK (private.owns_farm(farm_id));

-- workers
DROP POLICY IF EXISTS "Users insert own workers" ON public.workers;
CREATE POLICY "Users insert own workers" ON public.workers FOR INSERT TO authenticated WITH CHECK ((auth.uid() = user_id) AND private.owns_farm(farm_id));

-- 4. Drop the now-unused public helpers so signed-in users can no longer call them via the Data API
DROP FUNCTION IF EXISTS public.has_role(uuid, public.app_role);
DROP FUNCTION IF EXISTS public.owns_farm(uuid);
DROP FUNCTION IF EXISTS public.can_access_farm(uuid);
DROP FUNCTION IF EXISTS public.can_manage_farm(uuid);


-- =====================================================
-- Migration: 20260629062556_05fb4143-4a00-48dc-b78e-21acbc71bffc.sql
-- =====================================================

-- Drop the unsafe insert policy and revoke direct insert
DROP POLICY IF EXISTS "orders_buyer_insert" ON public.marketplace_orders;
REVOKE INSERT ON public.marketplace_orders FROM authenticated;

-- Positive amount checks
ALTER TABLE public.marketplace_orders
  DROP CONSTRAINT IF EXISTS marketplace_orders_unit_price_check;
ALTER TABLE public.marketplace_orders
  ADD CONSTRAINT marketplace_orders_unit_price_check CHECK (unit_price > 0);
ALTER TABLE public.marketplace_orders
  DROP CONSTRAINT IF EXISTS marketplace_orders_total_amount_check;
ALTER TABLE public.marketplace_orders
  ADD CONSTRAINT marketplace_orders_total_amount_check CHECK (total_amount > 0);

-- Secure RPC to place an order, sourcing trusted fields from the listing
CREATE OR REPLACE FUNCTION public.place_order(
  _listing_id uuid,
  _quantity numeric,
  _delivery_address text DEFAULT NULL,
  _delivery_state text DEFAULT NULL,
  _delivery_district text DEFAULT NULL,
  _delivery_date date DEFAULT NULL,
  _notes text DEFAULT NULL
) RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing public.marketplace_listings%ROWTYPE;
  v_order public.marketplace_orders%ROWTYPE;
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF _quantity IS NULL OR _quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be greater than zero';
  END IF;

  SELECT * INTO v_listing FROM public.marketplace_listings WHERE id = _listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;
  IF v_listing.status <> 'active' THEN
    RAISE EXCEPTION 'Listing is not active';
  END IF;
  IF v_listing.owner_id = v_uid THEN
    RAISE EXCEPTION 'Cannot order your own listing';
  END IF;
  IF v_listing.price_per_unit IS NULL OR v_listing.price_per_unit <= 0 THEN
    RAISE EXCEPTION 'Listing price is invalid';
  END IF;

  INSERT INTO public.marketplace_orders (
    listing_id, buyer_id, seller_id, farm_id,
    quantity, unit, unit_price, total_amount, currency,
    delivery_address, delivery_state, delivery_district, delivery_date, notes
  ) VALUES (
    v_listing.id, v_uid, v_listing.owner_id, v_listing.farm_id,
    _quantity, v_listing.unit, v_listing.price_per_unit,
    ROUND(_quantity * v_listing.price_per_unit, 2),
    COALESCE(v_listing.currency, 'INR'),
    _delivery_address, _delivery_state, _delivery_district, _delivery_date, _notes
  ) RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.place_order(uuid, numeric, text, text, text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, numeric, text, text, text, date, text) TO authenticated;


-- =====================================================
-- Migration: 20260629070721_3e183667-53e2-4b71-ae41-0e37103af147.sql
-- =====================================================
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.place_order(uuid, numeric, text, text, text, date, text) FROM PUBLIC, anon, authenticated;

-- =====================================================
-- Migration: 20260629071946_b70a6db9-72c1-40d2-9e06-0a42b1aa45f9.sql
-- =====================================================
CREATE OR REPLACE FUNCTION public.prevent_marketplace_order_field_tamper()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.unit_price IS DISTINCT FROM OLD.unit_price
     OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW.unit IS DISTINCT FROM OLD.unit
     OR NEW.listing_id IS DISTINCT FROM OLD.listing_id
     OR NEW.buyer_id IS DISTINCT FROM OLD.buyer_id
     OR NEW.seller_id IS DISTINCT FROM OLD.seller_id
     OR NEW.farm_id IS DISTINCT FROM OLD.farm_id
  THEN
    RAISE EXCEPTION 'Cannot modify immutable order fields (pricing, parties, listing, quantity)';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_marketplace_order_field_tamper ON public.marketplace_orders;
CREATE TRIGGER trg_prevent_marketplace_order_field_tamper
  BEFORE UPDATE ON public.marketplace_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_marketplace_order_field_tamper();

