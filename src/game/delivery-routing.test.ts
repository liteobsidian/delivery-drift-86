import { describe, expect, it } from "vitest";
import { deliveryDistance, guideAlongMarkedRoute, guideAlongRoads, sampleDeliveryDestination } from "./delivery-routing";
import { cityLayoutFor, isOnLayoutRoad, type CityLayout } from "./map-layouts";
import { PORT_TERMINAL_CHICANE } from "./map-layouts";
import { MAP_IDS } from "./types";

describe("delivery route distance", () => {
  it("measures the detour to a Neva bridge and back to the destination", () => {
    const distance = deliveryDistance(cityLayoutFor("spb"), { x: 55, z: 145 });
    expect(distance).toBeGreaterThan(170);
    expect(distance).toBeLessThan(260);
  });

  it("finds distinct reachable destinations on all five maps", () => {
    let seed = 12345;
    const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (const mapId of MAP_IDS) {
      const layout = cityLayoutFor(mapId);
      const used = new Set<string>();
      for (let i = 0; i < 3; i++) {
        const route = sampleDeliveryDestination(layout, rng, used, 90, 300)!;
        expect(route, mapId).toBeDefined();
        expect(isOnLayoutRoad(layout, route.dest.x, route.dest.z)).toBe(true);
        expect(route.distance).toBeGreaterThanOrEqual(Math.hypot(route.dest.x, route.dest.z) - 0.01);
        expect(route.distance).toBeLessThanOrEqual(300);
      }
      expect(used.size).toBe(3);
    }
  });
});

describe("road guidance", () => {
  const corner: CityLayout = {
    ...cityLayoutFor("tokyo"),
    roads: [{ id: "bend", width: 8, points: [{ x: 0, z: 0 }, { x: 0, z: 55 }, { x: 35, z: 55 }] }],
  };

  it("points along the approach instead of cutting across the block", () => {
    const guide = guideAlongRoads(corner, { x: 34, z: 55 });
    expect(guide({ x: 0, z: 4 })).toEqual({ x: 0, z: 18 });
    const turn = guide({ x: 0, z: 44 });
    expect(turn.x).toBeCloseTo(3);
    expect(turn.z).toBeCloseTo(55);
    expect(guide({ x: 30, z: 55 })).toEqual({ x: 34, z: 55 });
  });

  it("guides an off-road driver to a connected street", () => {
    const guide = guideAlongRoads(corner, { x: 34, z: 55 });
    expect(guide({ x: 12, z: 11 }).x).toBe(0);
    expect(guide({ x: 12, z: 11 }).z).toBeCloseTo(11);
  });
});

describe("marked career route guidance", () => {
  const gate = { x: 130, z: -5 }, loading = { x: 91, z: 52.5 }, pierEnd = { x: 103, z: 85 };
  const terminal = {
    start: { x: 156, z: -26.84 }, stops: [gate, loading, pierEnd],
    line: [{ x: 139.34, z: -26.17 }, gate, ...PORT_TERMINAL_CHICANE, { x: 105, z: 42 }, { x: 94, z: 42.88 },
      { x: 90, z: 44 }, { x: 87.5, z: 46.5 }, { x: 88, z: 49.5 }, loading, { x: 103, z: 60 }, pierEnd],
  };
  const layout = cityLayoutFor("yokohama");

  it("steers through the marked terminal hairpin as the loading stop hands off to the pier", () => {
    const guide = guideAlongMarkedRoute(layout, [terminal.start, ...terminal.line]);
    const [, loadingStop, pier] = terminal.stops;
    guide({ x: 98.88, z: 43 }, loadingStop);
    for (const [point, waypoint] of [
      [{ x: 90.87, z: 43.85 }, loadingStop],
      [{ x: 89.96, z: 44.22 }, pier],
      [{ x: 89.16, z: 44.7 }, pier],
    ] as const) {
      const aim = guide(point, waypoint)!;
      expect(aim.x).toBeLessThan(point.x);
      expect(aim.z).toBeGreaterThan(point.z + 2);
    }

    const leavingTurn = guide({ x: 87.6, z: 46.6 }, pier)!;
    expect(leavingTurn.x).toBeGreaterThan(87.6);
    expect(leavingTurn.z).toBeGreaterThan(49);
  });

  it("keeps a nearby return leg from jumping ahead of the driver", () => {
    const line = [{ x: 0, z: 0 }, { x: 50, z: 0 }, { x: 50, z: 5 }, { x: 0, z: 5 }];
    const map: CityLayout = { ...layout, roads: [{ id: "hairpin", width: 10, points: line }] };
    const guide = guideAlongMarkedRoute(map, line);
    guide({ x: 21, z: 2 });
    expect(guide({ x: 22, z: 3 })!.x).toBeGreaterThan(22);
  });

  it("shortens the aim around a corner when a longer lookahead crosses off-road", () => {
    const line = [{ x: 0, z: 0 }, { x: 0, z: 8 }, { x: 8, z: 8 }];
    const map: CityLayout = { ...layout, roads: [{ id: "narrow-bend", width: 2, points: line }] };
    const guide = guideAlongMarkedRoute(map, line);
    expect(guide({ x: 0, z: 5.5 })).toEqual({ x: 1.5, z: 8 });
  });

  it("falls back to the required waypoint when the driver joins the marked line beyond it", () => {
    const guide = guideAlongMarkedRoute(layout, [terminal.start, ...terminal.line]);
    expect(guide({ x: 103, z: 72 }, terminal.stops[1])).toBeUndefined();
  });

  it("lets road navigation take over when the driver leaves the marks and resumes after rejoining", () => {
    const guide = guideAlongMarkedRoute(layout, [terminal.start, ...terminal.line]);
    expect(guide({ x: 73, z: 68 })).toBeUndefined();
    const aim = guide({ x: 103, z: 72 })!;
    expect(aim.x).toBe(103);
    expect(aim.z).toBeGreaterThan(72);
  });
});
