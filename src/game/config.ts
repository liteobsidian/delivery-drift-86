import { scaleMoney } from "./economy";
import type { CarSpec, MapId, UpgradeLevels } from "./types";

/** World layout constants. */
export const CELL = 58; // road pitch
export const ROAD_W = 14; // road width
export const GRID_N = 7; // road lines per axis (GRID_N-1 blocks)
export const WORLD_HALF = ((GRID_N - 1) * CELL) / 2; // 174

export const WORLD_MAPS: { id: MapId; name: string; description: string; unlockDeliveries: number; unlockMedalPoints: number }[] = [
  { id: "tokyo", name: "Неоновый Токио", description: "Неоновые высотки и дрифт-кольцо", unlockDeliveries: 0, unlockMedalPoints: 0 },
  { id: "yokohama", name: "Порт Ёкохама", description: "Морская башня, ангары и краны", unlockDeliveries: 8, unlockMedalPoints: 3 },
  { id: "spb", name: "Белые ночи · Петербург", description: "Набережные Невы, мосты и переулки", unlockDeliveries: 16, unlockMedalPoints: 6 },
  { id: "kazan", name: "Кремлёвский вираж · Казань", description: "Кремль, слобода и извилистые улицы", unlockDeliveries: 24, unlockMedalPoints: 9 },
  { id: "sochi", name: "Черноморский серпантин · Сочи", description: "Морской променад и горный серпантин", unlockDeliveries: 32, unlockMedalPoints: 12 },
];
export const SIDEWALK_W = 3.2;

// The city uses shorter distances than the real roads behind these specs.
const KMH_PER_SPEED_UNIT = 5.4;
const SPEED_AT_100 = 100 / KMH_PER_SPEED_UNIT;
const ARCADE_ACCELERATION_TIME_SCALE = 0.4;

export function speedKmh(speed: number): number {
  return Math.round(Math.abs(speed) * KMH_PER_SPEED_UNIT);
}

function accelerationIntegral(topSpeed: number): number {
  // Integral of the inverse acceleration curve from rest to 100 km/h.
  return -topSpeed * Math.log1p(-SPEED_AT_100 / topSpeed);
}

function roadPerformance(maxKmh: number, zeroToHundredSeconds: number): Pick<CarSpec, "topSpeed" | "accel"> {
  const topSpeed = maxKmh / KMH_PER_SPEED_UNIT;
  return { topSpeed, accel: accelerationIntegral(topSpeed) / (zeroToHundredSeconds * ARCADE_ACCELERATION_TIME_SCALE) };
}

export function timeTo100(car: CarSpec): number {
  return accelerationIntegral(car.topSpeed) / car.accel;
}

/** Fixed timestep. */
export const DT = 1 / 60;
export const MAX_STEPS = 5;

/** Economy / rules tuning. */
export const RED_LIGHT_FINE = scaleMoney(150);
export const RED_LIGHT_SCORE = 200; // score points lost
export const LIGHT_CYCLE = 7; // seconds per phase
export const LIGHT_YELLOW = 1.6;

export const UPGRADE_COST = [600, 1400, 3000].map(scaleMoney); // cost per level (level index 0..2)
export const UPGRADE_MAX = 3;

export const SUPRA_PRICE = 4_500_000;
export const SUPRA_UNLOCK_DELIVERIES = 8;

export interface UpgradeDef {
  key: keyof UpgradeLevels;
  name: string;
  desc: string;
}

export const UPGRADE_DEFS: UpgradeDef[] = [
  { key: "engine", name: "Двигатель", desc: "+разгон и макс. скорость" },
  { key: "tires", name: "Шины", desc: "+сцепление, стабильность" },
  { key: "suspension", name: "Подвеска", desc: "−повреждения груза" },
  { key: "turbo", name: "Турбина", desc: "+мощность на высокой скорости" },
];

export const STARTER_CAR: CarSpec = {
  id: "ae86",
  name: "Toyota AE86 Sprinter",
  drivetrain: "RWD",
  ...roadPerformance(200, 8.5),
  grip: 7.5,
  steerRate: 2.52,
  brake: 26,
  massFeel: 1,
  cargoProtect: 0.1,
  stability: 1.0,
  price: 900_000,
  color: 0xf2f2ee,
  accent: 0x14161c,
  body: "hatch",
  glb: "ae86",
};

// Garage display order. Prices follow the market snapshot in docs/vehicle-assets.md.
export const CARS: CarSpec[] = [
  {
    id: "vaz2107turbo",
    name: "LADA 2107 Turbo «Боевая классика»",
    drivetrain: "RWD",
    ...roadPerformance(180, 7.5),
    grip: 6.9,
    steerRate: 2.74,
    brake: 32,
    massFeel: 1.03,
    cargoProtect: 0.08,
    stability: 0.98,
    price: 200_000,
    unlockDeliveries: 70,
    unlockAchievement: "drifter",
    color: 0x2c75bc,
    accent: 0x182338,
    body: "sedan",
    glb: "vaz2107turbo",
    spoiler: "wing",
  },
  STARTER_CAR,
  {
    id: "350z",
    name: "Nissan 350Z",
    drivetrain: "RWD",
    ...roadPerformance(250, 5.7),
    grip: 8.5,
    steerRate: 2.48,
    brake: 32,
    massFeel: 1.14,
    cargoProtect: 0.1,
    stability: 1.15,
    price: 2_100_000,
    unlockDeliveries: 64,
    color: 0xe59a33,
    accent: 0x14161c,
    body: "coupe",
    glb: "350z",
  },
  {
    id: "r34",
    name: "Nissan Skyline GT-R R34",
    drivetrain: "AWD",
    ...roadPerformance(180, 4.9),
    grip: 9.5,
    steerRate: 2.58,
    brake: 34,
    massFeel: 1.22,
    cargoProtect: 0.16,
    stability: 1.43,
    price: 2_500_000,
    unlockDeliveries: 30,
    color: 0x4a3f8f,
    accent: 0x0c0f16,
    body: "sedan",
    glb: "r34",
    spoiler: "big",
  },
  {
    id: "evo",
    name: "Mitsubishi Lancer Evo IX",
    drivetrain: "AWD",
    ...roadPerformance(250, 5.4),
    grip: 9.9,
    steerRate: 2.74,
    brake: 34,
    massFeel: 1.1,
    cargoProtect: 0.2,
    stability: 1.47,
    price: 3_500_000,
    unlockDeliveries: 60,
    unlockAchievement: "time-attack-gold",
    color: 0xd7a21a,
    accent: 0x10131a,
    body: "sedan",
    glb: "evo",
    spoiler: "wing",
  },
  {
    id: "silvia",
    name: "Nissan Silvia S15",
    drivetrain: "RWD",
    ...roadPerformance(180, 5.6),
    grip: 8.15,
    steerRate: 2.68,
    brake: 30,
    massFeel: 1.03,
    cargoProtect: 0.12,
    stability: 1.1,
    price: 3_500_000,
    unlockDeliveries: 12,
    unlockAchievement: "drifter-silver",
    color: 0x2a52ff,
    accent: 0x0c0f16,
    body: "coupe",
    glb: "silvia",
    spoiler: "big",
  },
  {
    id: "subaru",
    name: "Subaru WRX STI VA",
    drivetrain: "AWD",
    ...roadPerformance(255, 5.2),
    grip: 9.7,
    steerRate: 2.5,
    brake: 34,
    massFeel: 1.17,
    cargoProtect: 0.18,
    stability: 1.46,
    price: 3_900_000,
    unlockDeliveries: 52,
    color: 0x1856ad,
    accent: 0x111722,
    body: "sedan",
    glb: "subaru",
    spoiler: "wing",
  },
  {
    id: "rx7",
    name: "Mazda RX-7 FD",
    drivetrain: "RWD",
    ...roadPerformance(250, 5.1),
    grip: 8.85,
    steerRate: 2.75,
    brake: 32,
    massFeel: 1.03,
    cargoProtect: 0.1,
    stability: 1.15,
    price: 4_000_000,
    unlockDeliveries: 20,
    color: 0xd21f2c,
    accent: 0x14161c,
    body: "low",
    glb: "rx7",
    spoiler: "duck",
  },
  {
    id: "supra",
    name: "Toyota Supra MK4",
    drivetrain: "RWD",
    ...roadPerformance(250, 5.1),
    grip: 8.55,
    steerRate: 2.35,
    brake: 30,
    massFeel: 1.2,
    cargoProtect: 0.12,
    stability: 1.28,
    glb: "supra",
    price: SUPRA_PRICE,
    unlockDeliveries: SUPRA_UNLOCK_DELIVERIES,
    color: 0xff7a1a,
    accent: 0x10131a,
    body: "coupe",
  },
  {
    id: "r32",
    name: "Nissan Skyline GT-R R32",
    drivetrain: "AWD",
    ...roadPerformance(180, 5.6),
    grip: 9.25,
    steerRate: 2.56,
    brake: 34,
    massFeel: 1.14,
    cargoProtect: 0.13,
    stability: 1.3,
    price: 5_500_000,
    unlockDeliveries: 72,
    color: 0x828995,
    accent: 0x14161c,
    body: "coupe",
    glb: "r32",
  },
  {
    id: "supra-a90",
    name: "Toyota GR Supra A90",
    drivetrain: "RWD",
    ...roadPerformance(250, 4.3),
    grip: 9.15,
    steerRate: 2.63,
    brake: 34,
    massFeel: 1.16,
    cargoProtect: 0.1,
    stability: 1.3,
    price: 7_000_000,
    unlockDeliveries: 58,
    color: 0xd82738,
    accent: 0x14161c,
    body: "coupe",
    glb: "supra-a90",
  },
  {
    id: "m4-g82",
    name: "BMW M4 Competition",
    drivetrain: "RWD",
    ...roadPerformance(250, 3.9),
    grip: 9.55,
    steerRate: 2.63,
    brake: 36,
    massFeel: 1.28,
    cargoProtect: 0.13,
    stability: 1.4,
    price: 8_100_000,
    unlockOwnedCar: "r32",
    color: 0xffffff,
    preserveFactoryMaterials: true,
    accent: 0x14161c,
    body: "coupe",
    glb: "m4-g82",
  },
  {
    id: "nsx",
    name: "Honda NSX",
    drivetrain: "RWD",
    ...roadPerformance(270, 6.0),
    grip: 9.15,
    steerRate: 2.64,
    brake: 33,
    massFeel: 1.07,
    cargoProtect: 0.1,
    stability: 1.22,
    price: 13_500_000,
    unlockDeliveries: 45,
    color: 0xe9eaf2,
    accent: 0x14161c,
    body: "low",
    glb: "nsx",
    spoiler: "none",
  },
];

/** Courier ranks by lifetime deliveries. */
export const SEASON_STARTER_CAR: CarSpec = {
  ...CARS[0],
  name: "ВАЗ-2107",
  color: 0x801d32,
  ...roadPerformance(150, 13.5),
  price: 0,
  spoiler: undefined,
};

export const LEVELS = [
  { name: "Новобранец", deliveries: 0 },
  { name: "Курьер", deliveries: 3 },
  { name: "Знающий курьер", deliveries: 8 },
  { name: "Ночной волк", deliveries: 15 },
  { name: "Дрифт-курьер", deliveries: 25 },
  { name: "Ас города", deliveries: 40 },
  { name: "Легенда Токио", deliveries: 60 },
  { name: "Живая легенда", deliveries: 90 },
];

export function courierLevel(deliveries: number): number {
  let lvl = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (deliveries >= LEVELS[i].deliveries) lvl = i;
  }
  return lvl;
}

export function tunedSpec(car: CarSpec, up: UpgradeLevels, mounts = 0): CarSpec {
  const engineBoost = 1 + up.engine * 0.09 + up.turbo * 0.12;
  return {
    ...car,
    topSpeed: car.topSpeed * (1 + up.engine * 0.05 + up.turbo * 0.07),
    accel: car.accel * engineBoost / (1 + mounts * 0.025),
    massFeel: car.massFeel * (1 + mounts * 0.025),
    grip: car.grip * (1 + up.tires * 0.12),
    steerRate: car.steerRate * (1 + up.tires * 0.03),
    cargoProtect: Math.min(0.7, car.cargoProtect + up.suspension * 0.13 + mounts * 0.07),
    stability: car.stability * (1 + up.suspension * 0.18 + up.tires * 0.05),
  };
}

export const CARGO_NAMES = [
  "Стеклянная ваза",
  "Суши-сет «Фудзи»",
  "Телевизор 4K",
  "Кофе для офиса",
  "Кошачий корм XL",
  "Гитара Fender",
  "Дрон DJI",
  "Краска «Неон Токио»",
  "Роллы «Гора Акаги»",
  "Призовой трофей",
];

export const ORDER_TITLES = [
  "Доставить бережно!",
  "Горячий заказ",
  "Хрупкий груз",
  "VIP-клиент",
  "Ночной экспресс",
  "Заказ горного прохода",
];
