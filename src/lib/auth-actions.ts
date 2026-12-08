import { supabase } from "@/integrations/supabase/client";
import type { QueryClient } from "@tanstack/react-query";

/**
 * Sign-out hygiene: cancel queries → clear cache → signOut → caller navigates.
 * Always replace history to /auth so Back doesn't restore protected state.
 */
export async function signOutCleanly(queryClient: QueryClient) {
  if (typeof window !== "undefined") {
    sessionStorage.removeItem("demo_mode");
    localStorage.removeItem("demo_mode");
    sessionStorage.removeItem("google_user");
    localStorage.removeItem("google_user");
    localStorage.removeItem("agritwin_last_activity");
    document.cookie = "agritwin_demo=; path=/; max-age=0";
  }
  await queryClient.cancelQueries();
  queryClient.clear();
  await supabase.auth.signOut();
}
