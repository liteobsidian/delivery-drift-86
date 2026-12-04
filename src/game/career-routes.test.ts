import { scaleMoney } from "./economy";
import { expect, it } from "vitest";
import { careerDeliveries, careerDeliveryChoices, careerDriftRoutes, careerTimeAttackCourse, TOKYO_DELIVERY, TOKYO_DRIFT } from "./career-routes";
import { cityLayoutFor, isOnLayoutRoad } from "./map-layouts";
import { timeAttackCourse } from "./modes";
import { recordDetails, saveRecord } from "./retention";
import { defaultProfile, mergeProfileData } from "./storage";
import { PORT_DELIVERIES, PORT_DELIVERY_START, PORT_DRIFT } from "./port-career";
import { awardBridgeRim, BRIDGE_RIM, PETERBURG_DELIVERY, PETERBURG_DRIFT } from "./peterburg-career";
import { depotPremium } from "./final-chapters";
import type { MapId } from "./types";

function expectOnRoad(map: MapId, points: readonly { x: number; z: number }[]) {
  const layout = cityLayoutFor(map);
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], to = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z)));
    for (let step = 0; step <= steps; step++) {
      const fraction = step / steps;
      expect(isOnLayoutRoad(layout, from.x + (to.x - from.x) * fraction, from.z + (to.z - from.z) * fraction)).toBe(true);
    }
  }
}

it("keeps the opening delivery and the marked drift approach on connected Tokyo streets", () => {
  for (const route of [TOKYO_DELIVERY, TOKYO_DRIFT]) {
    expectOnRoad("tokyo", [route.start, ...route.line]);
  }
  expect(TOKYO_DELIVERY.line.at(-1)).toEqual(TOKYO_DELIVERY.dest);
  expect(TOKYO_DRIFT.line.length).toBeGreaterThan(6);
});

it("gives the career final its own ordered named gates and a separate best time", () => {
  const course = careerTimeAttackCourse("tokyo");
  const free = timeAttackCourse("tokyo");
  expect(course.checkpoints).toHaveLength(5);
  expect(course.checkpointNames).toHaveLength(5);
  expect(course.checkpoints.at(-1)).toEqual(course.start);
  expect(course.checkpoints).not.toEqual(free.checkpoints);
  expect(course.checkpoints.every(({ x, z }) => isOnLayoutRoad(cityLayoutFor("tokyo"), x, z))).toBe(true);

  const records: Record<string, number> = {};
  saveRecord(records, "tokyo", "time-attack", "ae86", 38);
  saveRecord(records, "tokyo", "time-attack", "ae86", 55, course.recordKey);
  saveRecord(records, "tokyo", "time-attack", "ae86", 58, course.recordKey);
  const key = `tokyo:${course.recordKey}:ae86`;
  expect(records).toEqual({ "tokyo:time-attack-course-v1:ae86": 38, [key]: 55 });
  expect(recordDetails(key)?.courseName).toBe(course.name);
  expect(recordDetails(`yokohama:${course.recordKey}:ae86`)).toBeUndefined();
  expect(mergeProfileData({ records }).records).toEqual(records);
});

it.each([
  ["kazan", "Въезд в Старый город", "career-kremlin-ring-v1"],
  ["sochi", "Морской променад", "career-black-sea-loop-v1"],
] as const)("connects the authored %s delivery, drift section and final to its own roads and records", (map, waypoint, recordKey) => {
  const delivery = careerDeliveries[map];
  expectOnRoad(map, [delivery.start, ...delivery.line]);
  expect(delivery.labels[0]).toBe(waypoint);
  expect(delivery.line).toContainEqual(delivery.stops[0]);
  expect(delivery.line.at(-1)).toEqual(delivery.stops.at(-1));
  const drift = careerDriftRoutes[map];
  expectOnRoad(map, [drift.start, ...drift.line]);
  expect(drift.line.length).toBeGreaterThan(10);
  const course = careerTimeAttackCourse(map);
  expect(course.recordKey).toBe(recordKey);
  expect(course.checkpointNames).toHaveLength(5);
  expect(course.checkpoints.at(-1)).toEqual(course.start);
  expect(course.checkpoints).not.toEqual(timeAttackCourse(map).checkpoints);
  expect(course.checkpoints.every(({x,z}) => isOnLayoutRoad(cityLayoutFor(map), x, z))).toBe(true);
  expect(recordDetails(`${map}:${recordKey}:ae86`)?.courseName).toBe(course.name);
  expect(recordDetails(`spb:${recordKey}:ae86`)).toBeUndefined();
});

it("keeps both Kazan routes connected and sends the depot route through its new lane", () => {
  const [market, depot] = careerDeliveryChoices.kazan;
  expect(market).toBe(careerDeliveries.kazan);
  expect(depot.start).toEqual(market.start);
  expect(depot.stops.at(-1)).toEqual(market.stops.at(-1));
  expect(depot.stops[0]).not.toEqual(market.stops[0]);
  expect(depot.distance).toBeLessThan(market.distance);
  expect(depot.timeLimit).toBeLessThan(market.timeLimit);
  expect(depot.reward).toBeLessThan(market.reward);
  expect(depot.reward + depotPremium(22, 99)).toBeGreaterThan(market.reward);
  const connection = cityLayoutFor("kazan").roads.find(({ id }) => id === "kazan-depot-link");
  expect(connection?.points).toContainEqual(depot.stops[0]);
  expectOnRoad("kazan", [depot.start, ...depot.line]);
});

it("only pays the depot premium for both the time and cargo targets", () => {
  expect(depotPremium(22, 99)).toBe(scaleMoney(190));
  expect(depotPremium(22.01, 100)).toBe(0);
  expect(depotPremium(18, 98.99)).toBe(0);
});

it("guides Petersburg delivery over the west bridge and gives the final its own gates", () => {
  const delivery = PETERBURG_DELIVERY;
  expectOnRoad("spb", [delivery.start, ...delivery.line]);
  expect(delivery.stops[0]).toEqual({ x: -116, z: 121 });
  expect(delivery.line.at(-1)).toEqual(delivery.stops.at(-1));
  expect(delivery.sector.entry.x).toBe(-116);
  expectOnRoad("spb", [PETERBURG_DRIFT.start, ...PETERBURG_DRIFT.line]);
  const course = careerTimeAttackCourse("spb");
  expect(course.checkpoints).toHaveLength(5);
  expect(course.checkpoints).not.toEqual(timeAttackCourse("spb").checkpoints);
  expect(course.checkpoints.every(({x,z}) => isOnLayoutRoad(cityLayoutFor("spb"), x, z))).toBe(true);
});

it("keeps the bridge wheel locked until a clean sector with the cargo target, then awards it once", () => {
  const profile = defaultProfile();
  expect(awardBridgeRim(profile, false, 100)).toBe(false);
  expect(awardBridgeRim(profile, true, BRIDGE_RIM.minCargo - 0.01)).toBe(false);
  expect(awardBridgeRim(profile, true, BRIDGE_RIM.minCargo)).toBe(true);
  expect(awardBridgeRim(profile, true, 100)).toBe(false);
  profile.vehicleLooks.ae86 = { paint: "red", wrap: "six-seven", rims: BRIDGE_RIM.id };
  expect(mergeProfileData(profile).vehicleLooks.ae86?.rims).toBe(BRIDGE_RIM.id);
  expect(mergeProfileData({ vehicleLooks: profile.vehicleLooks }).vehicleLooks.ae86).toEqual({
    paint: "red", wrap: "six-seven", rims: "factory",
  });
});

it("threads the terminal shortcut between container rows and gives both routes the full pier apron", () => {
  const layout = cityLayoutFor("yokohama");
  const road = layout.roads.find(({ id }) => id === "east-terminal-road")!;
  const apron = layout.roads.find(({ id }) => id === "east-loading-apron")!;
  const shortcut = PORT_DELIVERIES[1];
  const bends = road.points.filter(({ z }) => z > 0 && z < 40);
  expect(bends).toHaveLength(6);
  expect(Math.min(...bends.map(({ x }) => x))).toBeLessThan(118);
  expect(bends.slice(2, 5).some(({ x }) => x >= 120)).toBe(true);
  for (const point of bends) expect(shortcut.line).toContainEqual(point);
  expect(layout.portSites.filter(({ kind }) => kind === "container-row")).toHaveLength(3);
  expect(layout.portSites.find(({ id }) => id === "east-terminal-entry")?.kind).toBe("gantry-crane");
  expect(apron.width).toBeGreaterThanOrEqual(17);
  for (const route of PORT_DELIVERIES) {
    const finish = route.stops.at(-1)!;
    for (const side of [-1, 1]) expect(isOnLayoutRoad(layout, finish.x + side * 8, finish.z + 5)).toBe(true);
  }
});

it("builds two genuinely different port deliveries that reach the same pier", () => {
  const [wide, shortcut] = PORT_DELIVERIES;
  for (const route of PORT_DELIVERIES) {
    expectOnRoad("yokohama", [PORT_DELIVERY_START, ...route.line]);
    expect(route.line).toContainEqual(route.stops[0]);
  }
  expect(wide.stops.at(-1)).toEqual(shortcut.stops.at(-1));
  expect(wide.stops[0]).not.toEqual(shortcut.stops[0]);
  expect(shortcut.distance).toBeLessThan(wide.distance * 0.6);
  expect(shortcut.reward).toBeGreaterThan(wide.reward);
  expect(shortcut.timeLimit).toBeLessThan(wide.timeLimit);
  expectOnRoad("yokohama", [PORT_DRIFT.start, ...PORT_DRIFT.line]);
  const course = careerTimeAttackCourse("yokohama");
  expect(course.checkpointNames).toHaveLength(5);
  expect(course.checkpoints.at(-1)).toEqual(course.start);
  expect(course.checkpoints).not.toEqual(timeAttackCourse("yokohama").checkpoints);
  expect(course.checkpoints.every(({ x, z }) => isOnLayoutRoad(cityLayoutFor("yokohama"), x, z))).toBe(true);
  const key = `yokohama:${course.recordKey}:ae86`;
  expect(recordDetails(key)?.courseName).toBe(course.name);
  expect(recordDetails(`tokyo:${course.recordKey}:ae86`)).toBeUndefined();
});
