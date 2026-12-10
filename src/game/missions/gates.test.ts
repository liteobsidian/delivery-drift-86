import { describe, expect, it } from "vitest";
import { crossGate, GateProgress, type GateDef, type GatePoint, type GateProbes } from "./gates";
import { roadSupportAt } from "../road-support";
import { K01_ROUTE, K03_ROUTE, K05_ROUTE, KRASNODAR_LAYOUT } from "./content/krasnodar/layout";
import { cityLayoutFor } from "../map-layouts";
import { MAP_IDS } from "../types";

const supportAt = (point: GatePoint, edges: readonly string[]) =>
  roadSupportAt(KRASNODAR_LAYOUT.roads, point.x, point.z, point.y + 0.4, edges);
const motion = { tick: 40, kind: "drive", supportAt } as const;

function along(gate: GateDef, distance: number, lateral = 0, height = gate.center.y): GatePoint {
  return {
    x: gate.center.x + gate.forwardXZ.x * distance + gate.forwardXZ.z * lateral,
    y: height,
    z: gate.center.z + gate.forwardXZ.z * distance - gate.forwardXZ.x * lateral,
  };
}

function probes(at: GatePoint): GateProbes { return { center: at, nose: at }; }

describe("Краснодар", () => {
  it("loads separately from the legacy career sequence", () => {
    expect(MAP_IDS).toEqual(["tokyo", "yokohama", "spb", "kazan", "sochi"]);
    expect(cityLayoutFor("krasnodar")).toBe(KRASNODAR_LAYOUT);
  });

  it.each([...K01_ROUTE.gates, ...K03_ROUTE.gates, ...K05_ROUTE.gates])("checks actual road geometry at $id", gate => {
    const from = along(gate, -4), to = along(gate, 4);
    expect(crossGate(gate, from, to, motion)).toMatchObject({ gateId: gate.id, fraction: expect.closeTo(0.5), tick: 40 });
    expect(crossGate(gate, to, from, motion)).toBeNull();
    expect(crossGate(gate, to, to, motion)).toBeNull();
    expect(crossGate(gate, along(gate, 0), to, motion)).toBeNull();
    expect(crossGate(gate, from, to, { ...motion, kind: "correction" })).toBeNull();
    expect(crossGate(gate, along(gate, -1, gate.halfWidth + 0.1), along(gate, 1, gate.halfWidth + 0.1), motion)).toBeNull();
    expect(crossGate(gate, along(gate, -1, 0, 3), along(gate, 1, 0, 3), motion)).toBeNull();
  });

  it("requires branch exit, junction and bay in order, and accepts a return to the missed gate", () => {
    const progress = new GateProgress(K01_ROUTE.gates, K01_ROUTE.firstGates);
    const cross = (id: string) => {
      const gate = K01_ROUTE.gates.find(candidate => candidate.id === id)!;
      return progress.advance(probes(along(gate, -1)), probes(along(gate, 1)), motion).map(result => result.gateId);
    };
    expect(cross("k-yard-turn")).toEqual(["k-yard-turn"]);
    expect(cross("k-bakery-junction")).toEqual([]);
    expect(cross("k-bakery-bay")).toEqual([]);
    expect(cross("k-avenue-exit")).toEqual([]);
    expect(cross("k-yard-exit")).toEqual(["k-yard-exit"]);
    expect(cross("k-bakery-junction")).toEqual(["k-bakery-junction"]);
    expect(cross("k-bakery-bay")).toEqual(["k-bakery-bay"]);
    expect(progress.complete).toBe(true);
  });

  it("sorts directed crossings within a step and handles the shared end point only once", () => {
    const first = { ...K01_ROUTE.gates[0], center: { x: 0, y: 0, z: 0 }, successors: ["second"] };
    const second = { ...first, id: "second", center: { x: first.forwardXZ.x, y: 0, z: first.forwardXZ.z }, successors: [] };
    const nextMotion = { ...motion, supportAt: () => ({ height: 0, layerId: 0, edgeId: first.allowedEdges[0] }) };
    const progress = new GateProgress([second, first], [first.id]);
    expect(progress.advance(probes(along(first, -10)), probes(along(second, 0)), nextMotion).map(gate => gate.gateId))
      .toEqual([first.id, second.id]);
    expect(progress.advance(probes(along(second, 0)), probes(along(second, 3)), nextMotion)).toEqual([]);
  });

  it("distinguishes overlapping decks at the same coordinates", () => {
    const points = [{ x: 0, z: -10 }, { x: 0, z: 10 }];
    const roads = [{ id: "under", width: 10, points }, { id: "deck", width: 10, points, layerId: 1, elevations: [4, 4] }];
    const gate: GateDef = { id: "overpass", center: { x: 0, y: 4, z: 0 }, forwardXZ: { x: 0, z: 1 }, halfWidth: 4,
      heightBand: [3.7, 4.4], allowedEdges: ["deck"], layerId: 1, successors: [] };
    const segment = { ...motion, supportAt: (point: GatePoint, allowedEdges: readonly string[]) =>
      roadSupportAt(roads, point.x, point.z, point.y + 0.4, allowedEdges) };
    expect(roadSupportAt(roads, 0, 0, 0.4)).toMatchObject({ edgeId: "under", layerId: 0, height: 0 });
    expect(crossGate(gate, along(gate, -1), along(gate, 1), segment)).toMatchObject({ gateId: "overpass" });
    expect(crossGate(gate, along(gate, -1, 0, 0), along(gate, 1, 0, 0), segment)).toBeNull();
    expect(crossGate(gate, along(gate, -1), along(gate, 1), { ...segment, supportAt: () =>
      ({ edgeId: "deck", layerId: 0, height: 4 }) })).toBeNull();
  });

  it.each(K01_ROUTE.routes)("connects the entire legal delivery path at layer zero", (...route) => {
    for (let i = 1; i < route.length; i++) expect(route[i].points[0]).toEqual(route[i - 1].points.at(-1));
    for (const road of route) for (const point of road.points) {
      expect(roadSupportAt(KRASNODAR_LAYOUT.roads, point.x, point.z, 0.4, [road.id])).toMatchObject({ layerId: 0, edgeId: road.id });
    }
  });
});
