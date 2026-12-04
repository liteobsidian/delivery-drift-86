import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import gameBuildOutput from "./scripts/build-output"
import { compressVehicleModels } from "./scripts/vehicles/compress-models"

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    { name: "vehicle-meshopt", buildStart: () => compressVehicleModels() },
    gameBuildOutput(),
  ],
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
