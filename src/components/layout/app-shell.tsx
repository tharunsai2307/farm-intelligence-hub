import { useEffect, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles, LogOut } from "lucide-react";
import { toast } from "sonner";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { signOutCleanly } from "@/lib/auth-actions";
import { supabase } from "@/integrations/supabase/client";

const SESSION_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
const AUTO_REFRESH_MS = 60 * 1000; // 1 minute
const ACTIVITY_KEY = "agritwin_last_activity";

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isDemo =
    typeof window !== "undefined" &&
    (sessionStorage.getItem("demo_mode") === "true" ||
      localStorage.getItem("demo_mode") === "true");

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Initialize activity timestamp on mount
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));

    let throttleTimer: number | null = null;
    const recordActivity = () => {
      if (throttleTimer !== null) return;
      throttleTimer = window.setTimeout(() => {
        throttleTimer = null;
      }, 1000);
      localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    };

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
      "click",
    ];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }

    // Check every 5s if 5 minutes of inactivity has elapsed
    let loggingOut = false;
    const inactivityInterval = window.setInterval(async () => {
      if (loggingOut) return;
      const last = Number(localStorage.getItem(ACTIVITY_KEY) || Date.now());
      if (Date.now() - last >= SESSION_TIMEOUT_MS) {
        loggingOut = true;
        await signOutCleanly(queryClient);
        toast.info("Session expired after 5 minutes of inactivity.");
        navigate({ to: "/login", replace: true });
      }
    }, 5000);

    // Automatically refresh auth session & active queries every 1 minute
    const refreshInterval = window.setInterval(async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          await supabase.auth.refreshSession();
        }
      } catch {
        // Ignore network errors during background session refresh
      }
      queryClient.invalidateQueries();
    }, AUTO_REFRESH_MS);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity);
      }
      if (throttleTimer !== null) window.clearTimeout(throttleTimer);
      window.clearInterval(inactivityInterval);
      window.clearInterval(refreshInterval);
    };
  }, [navigate, queryClient]);

  const exitDemo = async () => {
    await signOutCleanly(queryClient);
    navigate({ to: "/login", replace: true });
  };

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <AppSidebar />
        <SidebarInset className="flex min-w-0 flex-1 flex-col">
          {isDemo && (
            <div className="flex items-center justify-between gap-2 border-b bg-amber-500/10 px-4 py-1.5 text-xs text-amber-900 dark:text-amber-200">
              <span className="flex items-center gap-1.5 font-medium">
                <Sparkles className="h-3.5 w-3.5" />
                Demo Mode — Viewing sample farm data. Real accounts show only verified live data.
              </span>
              <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={exitDemo}>
                <LogOut className="mr-1.5 h-3 w-3" />
                Exit Demo &amp; Sign In
              </Button>
            </div>
          )}
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
            <SidebarTrigger className="md:hidden" />
            <Separator orientation="vertical" className="mr-2 h-4 md:hidden" />
            <Topbar />
          </header>
          <main className="flex-1 px-4 pb-24 pt-6 md:px-8 md:pb-10">{children}</main>
          <MobileNav />
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
