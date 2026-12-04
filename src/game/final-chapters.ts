import { scaleMoney } from "./economy";
import { formatCompactNumber } from "./number-format";
import { cityLayoutFor, KAZAN_DEPOT_LINK, type CityPoint } from "./map-layouts";

const OLD_TOWN = { x: -50, z: 62.125 };
const KAZAN_FINISH = { x: 73, z: 57 };

export const KAZAN_DELIVERY = {
  id: "old-town", title: "Через рынок", start: { x: -129, z: -8.302, heading: Math.atan2(37, -0.698) },
  detail: "Через рынок и Старый город. На главной улице светофор.",
  reward: scaleMoney(760), timeLimit: 62, distance: 258, trafficSeed: 86401,
  stops: [OLD_TOWN, KAZAN_FINISH], labels: ["Въезд в Старый город", "Финиш в слободе"],
  line: [{ x: -92, z: -9 }, { x: -78, z: 28 }, { x: -64.234, z: 67.463 }, OLD_TOWN,
    { x: -39, z: 58 }, { x: 0, z: 58 }, { x: 24, z: 55 }, KAZAN_FINISH],
};

const DEPOT_GATE = KAZAN_DEPOT_LINK[3];
const depotLine = [{ x: -92, z: -9 }, { x: -58, z: 0 }, { x: 0, z: 0 }, ...KAZAN_DEPOT_LINK];
export const DEPOT_PREMIUM = { amount: scaleMoney(190), time: 22, cargo: 99 };
export const KAZAN_DEPOT_DELIVERY = {
  id: "depot", title: "Служебный проезд", start: KAZAN_DELIVERY.start,
  detail: `Узкая связка у склада. Премия ₽${formatCompactNumber(DEPOT_PREMIUM.amount)} за ≤${DEPOT_PREMIUM.time} с и ≥${DEPOT_PREMIUM.cargo}% груза.`,
  reward: scaleMoney(700), timeLimit: 48, trafficSeed: 86401,
  distance: depotLine.reduce((sum, point, index) => {
    const previous = depotLine[index - 1] ?? KAZAN_DELIVERY.start;
    return sum + Math.hypot(point.x - previous.x, point.z - previous.z);
  }, 0),
  stops: [DEPOT_GATE, KAZAN_FINISH], labels: ["Служебный проезд", "Финиш в слободе"], line: depotLine,
};

export function depotPremium(seconds: number, cargo: number): number {
  return seconds <= DEPOT_PREMIUM.time && cargo >= DEPOT_PREMIUM.cargo ? DEPOT_PREMIUM.amount : 0;
}

const kazanRing = cityLayoutFor("kazan").roads.find(({ id }) => id === "kazan-central-ring")!;
export const KAZAN_DRIFT = {
  start: { x: 37, z: -16, heading: 0 }, line: kazanRing.points.slice(0, 17), trafficSeed: 86402,
  hint: "Войди в центральное кольцо. На диагональном перекрёстке держись розовой дуги до золотой линии.",
};

export const KAZAN_FINAL = {
  recordKey: "career-kremlin-ring-v1", name: "Кремлёвское кольцо · карьера", trafficSeed: 86403,
  hint: "Длинные прямые чередуются с тесными краями кольца. Тормози до южных ворот.",
  gates: [{ x: 145, z: -125 }, { x: 120, z: 145 }, { x: -145, z: 118 }, { x: -145, z: -55 }],
  gateNames: ["Восточная прямая", "Южный вираж", "Краевая улица", "Западная прямая", "Финиш"],
};

const PROMENADE = { x: 16, z: -151 };
const SOCHI_FINISH = { x: -90, z: -121.931 };

export const SOCHI_DELIVERY = {
  id: "promenade", start: { x: 126, z: -122, heading: Math.atan2(-62, -16) },
  detail: "На узком променаде сбавь ход перед лужами и поворотом у морского вокзала, чтобы сохранить груз.",
  reward: scaleMoney(880), timeLimit: 66, distance: 278, trafficSeed: 86501,
  stops: [PROMENADE, SOCHI_FINISH], labels: ["Морской променад", "Финиш у морского вокзала"],
  line: [{ x: 64, z: -138 }, { x: 45, z: -147 }, PROMENADE, { x: -30, z: -152 }, { x: -70, z: -151 },
    { x: -99, z: -147 }, { x: -109, z: -135 }, { x: -103, z: -117 }, SOCHI_FINISH],
};

const between = (from: CityPoint, to: CityPoint, fraction: number): CityPoint => ({
  x: from.x + (to.x - from.x) * fraction, z: from.z + (to.z - from.z) * fraction,
});

function roundedBend(previous: CityPoint, corner: CityPoint, next: CityPoint): CityPoint[] {
  const bendRadius = 8;
  const from = between(corner, previous, bendRadius / Math.hypot(corner.x - previous.x, corner.z - previous.z));
  const to = between(corner, next, bendRadius / Math.hypot(corner.x - next.x, corner.z - next.z));
  return Array.from({ length: 9 }, (_, index) => {
    const fraction = index / 8;
    return between(between(from, corner, fraction), between(corner, to, fraction), fraction);
  });
}

const [foot, firstBend, secondBend, onward] = cityLayoutFor("sochi").roads.find(({ id }) => id === "sochi-mountain-switchbacks")!.points;
export const SOCHI_DRIFT = {
  start: { ...between(foot, firstBend, 0.24), heading: Math.atan2(36, -23) },
  line: [between(foot, firstBend, 0.47), ...roundedBend(foot, firstBend, secondBend),
    ...roundedBend(firstBend, secondBend, onward), between(secondBend, onward, 0.48)],
  trafficSeed: 86502,
  hint: "От 0,4 с чистого заноса в каждой дуге. От жёлтой линии до следующего голубого входа есть 6 с.",
};

export const SOCHI_FINAL = {
  recordKey: "career-black-sea-loop-v1", name: "Черноморский финал · карьера", trafficSeed: 86503,
  hint: "Пройди побережье и горные ворота, вернись к старту по приморской дуге.",
  gates: [{ x: 148, z: -66 }, { x: 88.05, z: 94.6 }, { x: -78.1, z: 109.9 }, { x: -146.6, z: -53.75 }],
  gateNames: ["Курортный вираж", "Горный подъём", "Западный гребень", "Прибрежная дуга", "Финиш"],
};
