// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { ConfigEnv } from "vite";

const baseConfig = defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    resolve: {
      tsconfigPaths: true,
    },
  },
});

function removeTsConfigPaths(plugins: any): any {
  if (!plugins) return plugins;
  if (Array.isArray(plugins)) {
    return plugins
      .filter((p) => !(p && typeof p === "object" && !Array.isArray(p) && "name" in p && p.name === "vite-tsconfig-paths"))
      .map(removeTsConfigPaths);
  }
  return plugins;
}

export default async (env: ConfigEnv) => {
  const config = await baseConfig(env);
  config.plugins = removeTsConfigPaths(config.plugins);
  return config;
};
