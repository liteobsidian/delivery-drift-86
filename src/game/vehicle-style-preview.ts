import type { HeroModelKey } from "./types";
import type { VehicleLook } from "./vehicle-customization";

const previews = import.meta.glob<string>("../assets/vehicle-previews/*.webp", {
  query: "?url&no-inline", import: "default", eager: true,
});

export function vehicleStylePreview(car: HeroModelKey, field: keyof VehicleLook, id: string): string | undefined {
  return previews[`../assets/vehicle-previews/${car}-${field}-${id}.webp`];
}
