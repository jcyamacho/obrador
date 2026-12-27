import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import { stableServices } from "./scripts/dev-proxy.ts";

// One id per `vite build`, compiled into the browser and the server code alike. An open tab
// compares its id with the server's to notice a deploy. Development has no id.
const buildId = `build-${crypto.randomUUID()}`;

export default defineConfig(({ command }) => ({
  resolve: { tsconfigPaths: true },
  define: command === "build" ? { __BUILD_ID__: JSON.stringify(buildId) } : {},
  server: {
    host: "127.0.0.1",
    port: 5173,
    // The preview is served through a reverse proxy under another host name. `hmr` stays unset on
    // purpose: the HMR client then connects to the origin that served the page.
    allowedHosts: true,
  },
  plugins: [
    stableServices(process.env.PREVIEW_HOST),
    tailwindcss(),
    tanstackStart({
      importProtection: {
        // A build fails when browser code reaches one of these files. The list replaces the
        // default one, whose only entry is the first.
        client: { files: ["**/*.server.*", "src/db/**", "src/env.ts"] },
      },
    }),
    nitro({
      preset: "bun",
      plugins: ["./src/startup.ts"],
      serverEntry: "./src/server-options.ts",
      // Nitro's dev server refuses requests that arrive through a proxy, as every preview request
      // does. The server listens on loopback only, and the appliance's proxy lets only admins in.
      devServer: { accessControl: false },
      // The build test writes to its own directory. Everything else uses `.output`.
      output: { dir: process.env.BUILD_OUTPUT_DIR ?? ".output" },
    }),
    viteReact(),
  ],
}));
