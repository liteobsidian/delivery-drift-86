import { BLUEPRINT_PARTS } from "./blueprints";
import { BRIDGE_RIM } from "./peterburg-career";
import type { HeroModelKey } from "./types";

export interface VehicleLook {
  paint: string;
  wrap: string;
  rims: string;
}

export const FACTORY_LOOK: Readonly<VehicleLook> = { paint: "factory", wrap: "none", rims: "factory" };

interface PaintOption { id: string; name: string; color: number }
interface WrapOption extends PaintOption { url: string }
interface RimOption { id: string; name: string }
interface VehicleCatalog {
  material: string;
  paints: readonly PaintOption[];
  wraps: readonly WrapOption[];
  rims: readonly RimOption[];
  factoryRimName?: string;
  paintMask?: string;
  rewardWraps?: Readonly<Record<number, WrapOption>>;
}

const ATLAS_PAINTS = [
  { id: "silver", name: "Серебро", color: 0xb9cbe1 },
  { id: "red", name: "Гранат", color: 0xa92b3e },
  { id: "jade", name: "Нефрит", color: 0x28a899 },
];

export const VEHICLE_CATALOG: Partial<Record<HeroModelKey, VehicleCatalog>> = {
  ae86: {
    material: "material_fd41c581-4839-4537-9de4-ec14a7e6dde8",
    paints: [
      { id: "ivory", name: "Слоновая кость", color: 0xe7d8bd },
      { id: "red", name: "Гранат", color: 0xa92b3e },
      { id: "jade", name: "Нефрит", color: 0x28a899 },
    ],
    wraps: [
      { id: "six-seven", name: "Six Seven", color: 0xa58af8, url: new URL("../assets/vehicle-liveries/ae86-six-seven.webp", import.meta.url).href },
    ],
    factoryRimName: "Графит · 5",
    rims: [...BLUEPRINT_PARTS, BRIDGE_RIM],
    paintMask: new URL("../assets/vehicle-liveries/ae86-paint-mask.webp", import.meta.url).href,
    rewardWraps: {
      0xf3a648: { id: "amber-port", name: "Янтарь порта", color: 0xf3a648, url: new URL("../assets/vehicle-liveries/ae86-amber-port.webp", import.meta.url).href },
      0x45d3c7: { id: "pier-neon", name: "Неон причала", color: 0x45d3c7, url: new URL("../assets/vehicle-liveries/ae86-pier-neon.webp", import.meta.url).href },
      0xb48cff: { id: "midnight-pearl", name: "Полночный перламутр", color: 0xb48cff, url: new URL("../assets/vehicle-liveries/ae86-midnight-pearl.webp", import.meta.url).href },
    },
  },
  supra: {
    material: "supra_atlas",
    paints: ATLAS_PAINTS,
    paintMask: new URL("../assets/vehicle-liveries/supra-paint-mask.webp", import.meta.url).href,
    wraps: [
      { id: "six-seven", name: "Six Seven", color: 0x6754a8, url: new URL("../assets/vehicle-liveries/supra-six-seven.webp", import.meta.url).href },
      { id: "apex-signal", name: "Apex Signal", color: 0x176b83, url: new URL("../assets/vehicle-liveries/supra-apex-signal.webp", import.meta.url).href },
    ],
    factoryRimName: "Графит",
    rims: [{ id: "mesh", name: "Титан · 12" }],
  },
  silvia: {
    material: "silvia_atlas",
    paints: ATLAS_PAINTS,
    paintMask: new URL("../assets/vehicle-liveries/silvia-paint-mask.webp", import.meta.url).href,
    wraps: [
      { id: "cheremsha", name: "Черемша", color: 0x641f28, url: new URL("../assets/vehicle-liveries/silvia-cheremsha.webp", import.meta.url).href },
      { id: "night-relay", name: "Night Relay", color: 0x254557, url: new URL("../assets/vehicle-liveries/silvia-night-relay.webp", import.meta.url).href },
    ],
    factoryRimName: "Серебро",
    rims: [{ id: "mesh", name: "Бронза" }],
  },
  rx7: {
    material: "rx7_atlas",
    paints: ATLAS_PAINTS,
    paintMask: new URL("../assets/vehicle-liveries/rx7-paint-mask.webp", import.meta.url).href,
    wraps: [
      { id: "lightning", name: "Гроза", color: 0x28245e, url: new URL("../assets/vehicle-liveries/rx7-lightning.webp", import.meta.url).href },
      { id: "nefor", name: "Нефор", color: 0x211b27, url: new URL("../assets/vehicle-liveries/rx7-nefor.webp", import.meta.url).href },
      { id: "solar-sprint", name: "Solar Sprint", color: 0x25354f, url: new URL("../assets/vehicle-liveries/rx7-solar-sprint.webp", import.meta.url).href },
    ],
    factoryRimName: "Серебро · 5",
    rims: [{ id: "mesh", name: "Бронза" }],
  },
  r34: {
    material: "r34_atlas",
    paints: ATLAS_PAINTS,
    paintMask: new URL("../assets/vehicle-liveries/skyline-paint-mask.webp", import.meta.url).href,
    wraps: [
      { id: "street-graffiti", name: "Шум граффити", color: 0x713a67, url: new URL("../assets/vehicle-liveries/r34-street-graffiti.webp", import.meta.url).href },
      { id: "ice-party", name: "Ледяная ночь", color: 0x142953, url: new URL("../assets/vehicle-liveries/r34-ice-party.webp", import.meta.url).href },
      { id: "rainline-86", name: "Rainline 86", color: 0xaabbd3, url: new URL("../assets/vehicle-liveries/skyline-rainline-86.webp", import.meta.url).href },
      { id: "ghost-grid", name: "Ghost Grid", color: 0xe0d4f1, url: new URL("../assets/vehicle-liveries/skyline-ghost-grid.webp", import.meta.url).href },
    ],
    factoryRimName: "Серебро · 6",
    rims: [{ id: "mesh", name: "Бронза · 12" }],
  },
  nsx: {
    material: "nsx_atlas",
    paints: ATLAS_PAINTS,
    paintMask: new URL("../assets/vehicle-liveries/nsx-paint-mask.webp", import.meta.url).href,
    wraps: [
      { id: "wolf", name: "Волк · Ауф", color: 0x19142a, url: new URL("../assets/vehicle-liveries/nsx-wolf.webp", import.meta.url).href },
      { id: "vector-six", name: "Vector Six", color: 0xc9cadb, url: new URL("../assets/vehicle-liveries/nsx-vector-six.webp", import.meta.url).href },
    ],
    factoryRimName: "Графит · 6",
    rims: [{ id: "mesh", name: "Бронза · 12" }],
  },
  evo: {
    material: "evo_atlas",
    paints: ATLAS_PAINTS,
    paintMask: new URL("../assets/vehicle-liveries/evo-paint-mask.webp", import.meta.url).href,
    wraps: [
      { id: "gift-run", name: "Подарочный", color: 0x8e132b, url: new URL("../assets/vehicle-liveries/evo-gift-run.webp", import.meta.url).href },
      { id: "stage-19", name: "Stage 19", color: 0x237874, url: new URL("../assets/vehicle-liveries/evo-stage-19.webp", import.meta.url).href },
    ],
    factoryRimName: "Золото · 6",
    rims: [{ id: "mesh", name: "Бронза · 12" }],
  },
  vaz2107turbo: {
    material: "bodypaint",
    paints: [
      { id: "ivory", name: "Слоновая кость", color: 0xe7d8bd },
      { id: "red", name: "Ралли-красный", color: 0xb42b45 },
      { id: "ice", name: "Ледяной синий", color: 0x3492c7 },
    ],
    wraps: [{ id: "neva-rally", name: "Нева Ралли", color: 0xffffff, url: new URL("../assets/vehicle-liveries/lada-neva-rally.webp", import.meta.url).href }],
    rims: [],
  },
};

export function readVehicleLooks(value: Record<string, unknown>): Partial<Record<HeroModelKey, VehicleLook>> {
  const result: Partial<Record<HeroModelKey, VehicleLook>> = {};
  for (const [id, catalog] of Object.entries(VEHICLE_CATALOG)) {
    const saved = value[id] as Partial<VehicleLook> | undefined;
    if (!saved || typeof saved !== "object") continue;
    result[id as HeroModelKey] = {
      paint: catalog.paints.find((option) => option.id === saved.paint)?.id ?? FACTORY_LOOK.paint,
      wrap: catalog.wraps.find((option) => option.id === saved.wrap)?.id ?? FACTORY_LOOK.wrap,
      rims: catalog.rims.find((option) => option.id === saved.rims)?.id ?? FACTORY_LOOK.rims,
    };
  }
  return result;
}
