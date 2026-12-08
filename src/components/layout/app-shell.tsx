import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles, LogOut } from "lucide-react";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { signOutCleanly } from "@/lib/auth-actions";

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isDemo =
    typeof window !== "undefined" &&
    (sessionStorage.getItem("demo_mode") === "true" ||
      localStorage.getItem("demo_mode") === "true");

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
