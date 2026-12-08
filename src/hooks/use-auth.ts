import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AuthState = {
  user: User | null;
  session: Session | null;
  loading: boolean;
};

export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(() => {
    if (typeof window !== "undefined") {
      const isDemo =
        sessionStorage.getItem("demo_mode") === "true" ||
        localStorage.getItem("demo_mode") === "true";
      if (isDemo) {
        const demoUser = {
          id: "00000000-0000-0000-0000-000000000000",
          email: "demo@agritwin.farm",
          user_metadata: { full_name: "Demo Farmer" },
          app_metadata: {},
          aud: "authenticated",
          created_at: new Date().toISOString(),
        } as unknown as User;
        return { user: demoUser, session: { user: demoUser } as any, loading: false };
      }

      const storedGoogleUser =
        sessionStorage.getItem("google_user") || localStorage.getItem("google_user");
      if (storedGoogleUser) {
        try {
          const gu = JSON.parse(storedGoogleUser);
          if (gu && (gu.email || gu.sub)) {
            const googleUser = {
              id: gu.sub || gu.id || `google-user-${gu.email || "id"}`,
              email: gu.email,
              user_metadata: {
                full_name: gu.name || gu.given_name || gu.email?.split("@")[0] || "Farmer",
                avatar_url: gu.picture || "",
              },
              app_metadata: { provider: "google" },
              aud: "authenticated",
              created_at: new Date().toISOString(),
            } as unknown as User;
            return { user: googleUser, session: { user: googleUser } as any, loading: false };
          }
        } catch (_) {}
      }
    }
    return { user: null, session: null, loading: true };
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const isDemo =
        sessionStorage.getItem("demo_mode") === "true" ||
        localStorage.getItem("demo_mode") === "true";
      const hasGoogleUser =
        sessionStorage.getItem("google_user") || localStorage.getItem("google_user");
      if (isDemo || hasGoogleUser) return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setState({ session: data.session, user: data.session?.user ?? null, loading: false });
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setState({ session, user: session?.user ?? null, loading: false });
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return state;
}
