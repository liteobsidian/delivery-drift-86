import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import seasonContent from "./scripts/season-content.mjs"
import stagingPreview from "./scripts/staging-preview"
import gameBuildOutput from "./scripts/build-output"
import { compressVehicleModels } from "./scripts/vehicles/compress-models"

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => ({
  base: './',
  build: {
    license: { fileName: "dependency-licenses.md" },
    assetsInlineLimit(filePath) {
      if (filePath.includes("/assets/story/") || filePath.includes("/assets/map-previews/")) return false;
    },
  },
  plugins: [
    react(),
    seasonContent(),
    { name: "vehicle-meshopt", buildStart: () => compressVehicleModels() },
    gameBuildOutput(mode === "staging-preview" ? ".game-staging-build-files.json" : undefined),
    stagingPreview(command === "build" && mode === "staging-preview"),
  ],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
