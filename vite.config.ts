import { defineConfig, type Plugin } from "vite";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

function bundlePdfJsAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const pdfJsDir = path.dirname(require.resolve("pdfjs-dist/package.json"));

  return {
    name: "bundle-pdfjs-assets",
    apply: "build",
    generateBundle() {
      for (const directory of ["cmaps", "standard_fonts"]) {
        const source = path.join(pdfJsDir, directory);
        for (const file of readdirSync(source)) {
          this.emitFile({
            type: "asset",
            fileName: `pdfjs/${directory}/${file}`,
            source: readFileSync(path.join(source, file)),
          });
        }
      }
    },
  };
}

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss(), bundlePdfJsAssets()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/pdfjs-dist")) return "vendor-pdfjs";
          if (id.includes("node_modules/docx-preview") || id.includes("node_modules/pptx-preview")) {
            return "vendor-office-preview";
          }
          if (id.includes("node_modules/react-markdown") || id.includes("node_modules/remark-")) {
            return "vendor-markdown";
          }
          if (id.includes("node_modules/@radix-ui")) return "vendor-radix";
        },
      },
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
