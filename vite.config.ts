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

// `.ts` tests that need a DOM (window, storage, timers bound to a document) or
// MSW. They run in the `ui` project; every other `src/**/*.test.ts` is pure Node
// and runs in `unit` with no setup file. A DOM-dependent test misrouted into
// `unit` fails with a ReferenceError, so the split cannot silently weaken it.
const domTsTests = [
  "src/api/apiHealth.test.ts",
  "src/api/axiosClient.test.ts",
  "src/auth/auth.api.test.ts",
  "src/auth/authSession.test.ts",
  "src/components/dashboard/dashboardPreferences.test.ts",
  "src/components/public/useAutoTour.test.ts",
  "src/components/ui/listPreferences.test.ts",
  "src/data/api/ApiDashboardRepository.test.ts",
  "src/data/api/ApiFieldSurveysRepository.test.ts",
  "src/data/api/ApiFieldValidationRepository.test.ts",
  "src/data/api/ApiNotificationsRepository.test.ts",
  "src/data/api/ApiReportsRepository.test.ts",
  "src/hooks/queryRefresh.test.ts",
  "src/hooks/useDebouncedValue.test.ts",
  "src/pages/todoLastLook.test.ts",
  "src/theme/publicThemePreference.test.ts",
  "src/theme/themePreference.test.ts",
];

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
    exclude: ["caneguard-mobile/**"],
    // Surface slow tests loudly in the run log (plan Phase 4 budget).
    slowTestThreshold: 300,
    projects: [
      {
        // Pure Node tier: no DOM, no MSW, no setup file.
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          // Same default the ui setup file stubs; keeps a developer's ignored
          // .env.local out of the pure tier without a setup file.
          env: { VITE_DATA_SOURCE: "api" },
          include: ["src/**/*.test.ts"],
          exclude: ["caneguard-mobile/**", ...domTsTests],
          pool: "threads",
          // Not `isolate: false`: the mock repositories mutate shared module data, so
          // a shuffled file order made mockOperationalQueues.test.ts fail. Per-file
          // isolation on threads keeps the tier deterministic and still ~2 s.
          isolate: true,
        },
      },
      {
        // DOM tier: every .tsx test plus the .ts tests that need `window`,
        // storage, MSW or timers bound to a document.
        extends: true,
        test: {
          name: "ui",
          environment: "happy-dom",
          setupFiles: "./src/test/setup.ts",
          include: ["src/**/*.test.tsx", ...domTsTests],
          exclude: ["caneguard-mobile/**"],
        },
      },
    ],
  },
});
