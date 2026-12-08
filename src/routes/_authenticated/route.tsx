import { createFileRoute, redirect, Outlet } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/layout/app-shell";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const isDemo =
      typeof window !== "undefined" &&
      (sessionStorage.getItem("demo_mode") === "true" ||
        localStorage.getItem("demo_mode") === "true");

    // 1. Check Demo Mode
    if (isDemo) {
      return {
        user: {
          id: "00000000-0000-0000-0000-000000000000",
          email: "demo@agritwin.farm",
          user_metadata: { full_name: "Demo Farmer" },
          app_metadata: {},
          aud: "authenticated",
          created_at: new Date().toISOString(),
        } as any,
      };
    }

    // 2. Check Google OAuth User
    const storedGoogleUser =
      typeof window !== "undefined"
        ? sessionStorage.getItem("google_user") || localStorage.getItem("google_user")
        : null;

    if (storedGoogleUser) {
      try {
        const gu = JSON.parse(storedGoogleUser);
        if (gu && (gu.email || gu.sub)) {
          return {
            user: {
              id: gu.sub || gu.id || `google-user-${gu.email || "id"}`,
              email: gu.email,
              user_metadata: {
                full_name: gu.name || gu.given_name || gu.email?.split("@")[0] || "Farmer",
                avatar_url: gu.picture || "",
              },
              app_metadata: { provider: "google" },
              aud: "authenticated",
              created_at: new Date().toISOString(),
            } as any,
          };
        }
      } catch (_) {}
    }

    // 3. Check Supabase User
    let authUser = null;
    try {
      const { data, error } = await supabase.auth.getUser();
      if (!error && data?.user) {
        authUser = data.user;
      }
    } catch (_) {}

    if (!authUser) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }

    const path = location.pathname;
    const onOnboarding = path.startsWith("/onboarding");

    // Pull profile + farm count to gate access to /app/*
    try {
      const [{ data: profile }, { count: farmCount }] = await Promise.all([
        supabase
          .from("profiles")
          .select("onboarded, full_name")
          .eq("id", authUser.id)
          .maybeSingle(),
        supabase
          .from("farms")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", authUser.id),
      ]);

      const profileComplete = Boolean(profile?.onboarded || profile?.full_name);
      const hasFarm = (farmCount ?? 0) > 0;

      if (!onOnboarding) {
        if (!profileComplete) {
          throw redirect({ to: "/onboarding/profile" });
        }
        if (!hasFarm) {
          throw redirect({ to: "/onboarding/farm" });
        }
      }
    } catch (e) {
      console.warn("Could not verify profile/farm in Supabase:", e);
    }

    return { user: authUser };
  },

  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

