/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const qaApiProxyTarget = process.env.QA_API_PROXY_TARGET;
const qaPublicHost = process.env.QA_PUBLIC_URL
  ? new URL(process.env.QA_PUBLIC_URL).hostname
  : undefined;
const qaApiProxy = qaApiProxyTarget
  ? Object.fromEntries(
      ["/api", "/sanctum", "/login", "/logout"].map((path) => [
        path,
        {
          target: qaApiProxyTarget,
          changeOrigin: false,
          secure: false,
        },
      ]),
    )
  : undefined;

// Vitest never renders CSS output; the Tailwind plugin is build/dev-only.
// `?raw` stylesheet imports keep working through `test.css.include` below.
const isVitest = Boolean(process.env.VITEST);

export default defineConfig({
  plugins: [react(), ...(isVitest ? [] : [tailwindcss()])],
  build: {
    rollupOptions: {
      output: {
        // Overhaul P1: keep the chart vendor out of the initial chunk so
        // every route stops shipping Recharts before any chart mounts.
        manualChunks: (id) => {
          if (id.includes("node_modules/recharts")) return "chart-vendor";
          return undefined;
        },
      },
    },
  },
  optimizeDeps: {
    exclude: ["maplibre-gl"],
  },
  server: {
    allowedHosts: qaPublicHost ? [qaPublicHost] : undefined,
    proxy: qaApiProxy,
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/auth.json",
        "**/api/.env*",
        "**/api/config/**",
        "**/api/storage/**",
        "**/api/bootstrap/cache/**",
      ],
    },
  },
  test: {
    // `src/styles/tokens.test.ts` reads the two declarative stylesheets through
    // Vite `?raw` imports. Vitest replaces CSS imports with empty strings unless
    // the file is listed here, so only those two sheets are processed.
    css: { include: [/src\/(?:index|styles\/tokens)\.css/] },
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["caneguard-mobile/**"],
  },
});
