import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  server: {
    host: "127.0.0.1",
    port: 5173,
    // The preview is served through a reverse proxy under another host name. `hmr` stays unset on
    // purpose: the HMR client then connects to the origin that served the page.
    allowedHosts: true,
  },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    nitro({ preset: "bun", plugins: ["./src/startup.ts"] }),
    viteReact(),
  ],
});
