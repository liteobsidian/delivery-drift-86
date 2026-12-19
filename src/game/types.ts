import type { VehicleLook } from "./vehicle-customization";

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export type GameScreen =
  | "season"
  | "season-work"
  | "season-club"
  | "season-career"
  | "season-phone"
  | "season-scene"
  | "season-epilogue"
  | "season-credits"
  | "season-brief"
  | "season-saving"
  | "season-school"
  | "season-garage-test"
  | "garage"
  | "cars"
  | "playing"
  | "paused"
  | "result"
  | "race-replay"
  | "settings";

export const MAP_IDS = ["tokyo", "yokohama", "spb", "kazan", "sochi"] as const;
export type MapId = (typeof MAP_IDS)[number];
export type WorldMapId = MapId | "krasnodar";
export type ActivityMode = "delivery" | "drift-trial" | "time-attack";

export interface UpgradeLevels {
  engine: number; // 0..3
  tires: number; // 0..3
  suspension: number; // 0..3
  turbo: number; // 0..3
}

export type HeroModelKey = "ae86" | "supra" | "silvia" | "rx7" | "r34" | "nsx" | "evo" | "vaz2107turbo" | "subaru" | "supra-a90" | "350z" | "r32" | "m4-g82";

export interface CarSpec {
  id: string;
  name: string;
  drivetrain?: "RWD" | "AWD";
  preserveFactoryMaterials?: boolean;
  topSpeed: number; // units/s
  accel: number; // units/s^2 at 0 speed
  grip: number; // lateral velocity kill rate (1/s)
  steerRate: number; // rad/s at standstill reference
  brake: number;
  massFeel: number; // inertia factor (higher = floatier)
  cargoProtect: number; // 0..1 base suspension protection
  stability: number; // multiplier for grip recovery after releasing the handbrake
  price: number;
  color: number;
  liveryColor?: number;
  vehicleLook?: VehicleLook;
  accent: number;
  /** silhouette style for the procedural body */
  body?: "hatch" | "coupe" | "low" | "sedan";
  spoiler?: "wing" | "big" | "duck" | "none";
  /** Detailed body shown in the showroom and on the road. */
  glb: HeroModelKey;
}

export interface TrafficLight {
  x: number;
  z: number;
  /** 0 = green for x-axis traffic, 1 = red for x-axis */
  state: number;
  timer: number;
  phaseId: number;
}

export interface DamageEvent {
  amount: number;
  cause: string;
}
