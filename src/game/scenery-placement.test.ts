import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoadSpatialIndex } from "./road-spatial-index";
import { SceneryPlacement } from "./scenery-placement";
import { World } from "./world";
import { CITY_LAYOUTS, distanceToRoadPath, type CityLayout } from "./map-layouts";
import { BuildingSpatialIndex } from "./building-spatial-index";
import { PUBLISHED_CONTENT } from "./missions/content/registry";
import { Roadside } from "./roadside";
import { circleOrientedRectContact } from "./city-building-layout";
import { Car } from "./car";
import { DT, ROAD_W, SEASON_STARTER_CAR } from "./config";
import { SeasonDriving } from "./missions/season-driving";
import type { Traffic } from "./traffic";
import { COAST } from "./vehicle/drive-command";
import { SceneryLamps } from "./scenery-lamps";

vi.mock("./glb", () => ({ loadGlbModel: async () => { throw Error("offline"); } }));

const plain: CityLayout = {
  ...CITY_LAYOUTS.tokyo,
  roads: [], landmarks: [], trafficRoutes: [], signalJunctions: [],
};

function fixture() {
  const roadIndex = new RoadSpatialIndex(plain);
  const scenery = new SceneryPlacement(plain, roadIndex, [], [], []);
  const lamp = scenery.place("lamp", 0, 12, 6.35)!;
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.17, 6), new THREE.MeshBasicMaterial(), 1);
  const tips = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4), new THREE.MeshBasicMaterial(), 1);
  const streetLights = new SceneryLamps(poles, tips, [lamp], 6, scenery);
  const world: World = Object.assign(Object.create(World.prototype), {
    scenery, streetLights, layout: plain, roadIndex, perimeter: plain.bounds,
    buildingIndex: new BuildingSpatialIndex([]), puddles: [], ramps: [], cobbles: [], deckSites: [],
  });
  return { scenery, world, lamp, poles, tips, streetLights };
}

describe("scenery footprint and car hull", () => {
  it("reserves across grid boundaries in either order, including negative coordinates", () => {
    for (const [a, b] of [["tree", "lamp"], ["lamp", "tree"], ["tree", "tree"], ["lamp", "lamp"]] as const) {
      const { scenery } = fixture();
      expect(scenery.place(a, -0.02, -0.01, 5)).toBeTruthy();
      expect(scenery.place(b, 2.95, 0.01, 5)).toBeFalsy();
      expect(scenery.place(b, 10, 0, 5)).toBeTruthy();
    }
  });

  it("blocks a fast car on a trunk, allows an overflight and resolves a centre spawn without NaN", () => {
    const { scenery, world } = fixture();
    scenery.place("tree", 0, 0, 5);
    const pos = new THREE.Vector3(-3, 0, 0), vel = new THREE.Vector3(42, 0, 0);
    expect(world.moveAgainstBuildings(pos, vel, 1.5, 0, 0, 0.2)).toBeCloseTo(42);
    expect(pos.x).toBeLessThan(-1.5);
    expect(vel.x).toBeLessThan(0);
    pos.set(-3, 0, 0);
    vel.set(42, 0, 0);
    expect(world.moveAgainstBuildings(pos, vel, 1.5, 5.1, 0, 0.2)).toBe(0);
    expect(pos.x).toBeGreaterThan(3);
    pos.set(0, 0, 0);
    world.collideBuildings(pos, 1.5, vel.set(0, 0, 0));
    expect(pos.length()).toBeGreaterThan(1.5);
  });

  it("blocks probes and slow cars, breaks once at speed and restores both lamp batches on reset", () => {
    const { world, lamp, poles, tips, streetLights } = fixture();
    const pos = new THREE.Vector3(-0.2, 0, 12), vel = new THREE.Vector3(30, 0, 0);
    world.collideBuildings(pos, 1.5, vel);
    expect(pos.x).toBeLessThan(-1);
    const drive = (speed: number, y = 0) =>
      world.moveAgainstBuildings(pos.set(-3, 0, 12), vel.set(speed, 0, 0), 1.5, y, 0, 6 / speed);
    expect(drive(3)).toBeCloseTo(3);
    expect(pos.x).toBeLessThan(-1);
    expect(drive(30, 7)).toBe(0);
    expect(lamp.down).toBe(false);
    streetLights.update(DT, 2);
    expect(drive(30)).toBeGreaterThan(3);
    expect(pos.x).toBeGreaterThan(1);
    expect(vel.x).toBeCloseTo(27);
    expect(lamp.down).toBe(true);
    expect(tips.instanceMatrix.array[0]).toBe(0);
    streetLights.update(0.6);
    expect(poles.instanceMatrix.array[13]).toBeLessThan(0.4);
    expect(drive(30)).toBe(0);
    expect(vel.x).toBe(30);
    world.resetScenery(3);
    expect(poles.instanceMatrix.array[13]).toBe(3);
    expect(tips.instanceMatrix.array[0]).toBe(1);
    expect(lamp.down).toBe(false);
    world.seekScenery(2.6);
    expect(poles.instanceMatrix.array[13]).toBeLessThan(0.4);
    expect(lamp.down).toBe(false);
    world.seekScenery(1);
    expect(tips.instanceMatrix.array[0]).toBe(1);
    world.seekScenery(2.25);
    expect(poles.instanceMatrix.array[13]).toBeLessThan(3);
    expect(poles.instanceMatrix.array[13]).toBeGreaterThan(0.4);
    expect(tips.instanceMatrix.array[0]).toBe(0);
    world.seekScenery(3);
    expect(tips.instanceMatrix.array[0]).toBe(1);
    expect(drive(30)).toBeGreaterThan(3);
    world.resetScenery();
    world.seekScenery(2.6);
    expect(tips.instanceMatrix.array[0]).toBe(1);
    expect(lamp.down).toBe(false);
  });

  it.each(["tree", "utility", "signal", "lamp"] as const)("applies one season damage event for a %s", kind => {
    const { world, scenery } = fixture();
    const z = kind === "lamp" ? 12 : 0;
    if (kind !== "lamp") scenery.place(kind, 0, z, 6);
    const car = new Car(SEASON_STARTER_CAR);
    try {
      car.resetPose(-2, z, Math.PI / 2);
      car.vel.x = 24;
      const driving = new SeasonDriving(), impact = vi.fn();
      const traffic = { update: () => 0 } as unknown as Traffic;
      for (let i = 0; i < 12; i++) driving.step(DT, COAST, car, world, traffic, () => true, impact);
      expect(impact).toHaveBeenCalledTimes(1);
      expect(car.hp).toBeLessThan(100);
      if (kind === "lamp") {
        expect(car.pos.x).toBeGreaterThan(1);
        expect(car.hp).toBeGreaterThan(94);
      } else {
        expect(car.pos.x).toBeLessThan(-1.5);
        expect(car.hp).toBeLessThan(82);
      }
    } finally {
      car.dispose();
    }
  });
});

// Exercise the actual World constructor, geometry and instance transforms
// without a WebGL context, image decoding, or drawing the canvas textures.
describe("generated streets", () => {
  beforeEach(() => {
    const draw = () => {};
    const gradient = () => ({ addColorStop: draw });
    const data = () => ({ data: new Uint8ClampedArray() });
    const ctx = new Proxy<Record<string, unknown>>({
      createLinearGradient: gradient, createRadialGradient: gradient, getImageData: data, createImageData: data,
    }, { get: (target, key: string) => target[key] ?? draw });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation(() => new THREE.Texture());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const layouts = [
    ...Object.values(CITY_LAYOUTS).map(layout => ({ name: "legacy " + layout.id, layout })),
    ...PUBLISHED_CONTENT.map(({ layout }) => ({ name: "season " + layout.id, layout })),
  ];
  it("rebuilds the same street on a fresh city load", () => {
    const layout = PUBLISHED_CONTENT[0].layout;
    const generate = () => {
      const world = new World(layout.id, layout);
      try {
        return world.scenery.posts;
      } finally {
        world.dispose();
      }
    };
    expect(generate()).toEqual(generate());
  });

  it.each(layouts)("keeps rendered posts and colliders clear in $name", ({ layout }) => {
    const world = new World(layout.id, layout);
    const roadside = new Roadside();
    try {
      const { posts } = world.scenery;
      const trees = posts.filter(p => p.kind === "tree");
      const lamps = posts.filter(p => p.kind === "lamp");
      const signals = posts.filter(p => p.kind === "signal");
      expect(signals).toHaveLength(layout.signalJunctions.length);
      expect(lamps.length).toBeGreaterThan(10);
      if (layout.id !== "yokohama") expect(trees.length).toBeGreaterThan(10);
      const civilianRoutes = layout.trafficRoutes.map(route => ({ ...route, width: ROAD_W / 2 }));
      for (const [i, p] of posts.entries()) {
        const radius = { tree: 0.21, signal: 0.18, utility: 0.11, lamp: 0.25, palm: 0.72 }[p.kind];
        const clearance = Math.min(...layout.roads.map(road => distanceToRoadPath(road, p.x, p.z) - road.width / 2));
        if (clearance < 1.5 + radius) throw Error(JSON.stringify({ p, clearance }));
        for (const route of civilianRoutes) {
          if (distanceToRoadPath(route, p.x, p.z) < ROAD_W / 4 + 2.5 + radius) throw Error(JSON.stringify({ p, route: route.id }));
        }
        if (world.isOpenWater(p.x, p.z) || world.rampAt(p.x, p.z)) throw Error(JSON.stringify(p));
        for (const b of world.buildings) {
          const overlaps = b.collisionRect ? circleOrientedRectContact(p.x, p.z, 0.5, b.collisionRect)
            : p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ;
          if (overlaps) throw Error(JSON.stringify({ p, b }));
        }
        for (const item of world.roadworks.items) {
          if (Math.hypot(p.x - item.x, p.z - item.z) < radius + (item.barrier ? 1.1 : 0.38))
            throw Error(JSON.stringify({ p, item }));
        }
        for (let j = 0; j < i; j++) {
          const q = posts[j];
          const min = p.kind === "tree" || q.kind === "tree" ? 5.85 : 3.3;
          if (Math.hypot(p.x - q.x, p.z - q.z) < min) throw Error(JSON.stringify({ p, q }));
        }
      }

      const bases: number[][] = [], matrix = new THREE.Matrix4();
      for (const child of world.group.getObjectByName("boulevard")!.children) {
        if (!(child instanceof THREE.InstancedMesh)) continue;
        for (let i = 0; i < child.count; i++) {
          child.getMatrixAt(i, matrix);
          const m = matrix.elements;
          if (child.geometry instanceof THREE.CylinderGeometry && m[13] === m[5] / 2) bases.push([m[12], m[14]]);
          if (child.geometry instanceof THREE.PlaneGeometry &&
            !trees.some(t => Math.hypot(t.x - m[12], t.z - m[14]) <= 1.61)) throw Error("orphaned foliage");
        }
      }
      expect(bases).toEqual(posts.filter(p => p.kind === "tree" || p.kind === "utility").map(p => [p.x, p.z]));
      const poles = world.group.getObjectByName("street-lamp-poles") as THREE.InstancedMesh;
      expect(poles.count).toBe(lamps.length);
      lamps.forEach((lamp, i) => {
        poles.getMatrixAt(i, matrix);
        expect(matrix.elements[12]).toBe(Math.fround(lamp.x));
        expect(matrix.elements[14]).toBe(Math.fround(lamp.z));
      });
      const reset = () => {
        roadside.reset(world, layout.roads[0].points[0], 0);
        return roadside.group.children.map(o => [o.name, o.position.x, o.position.z, o.rotation.y]);
      };
      const first = reset();
      expect(first.length).toBeGreaterThan(2);
      expect(reset()).toEqual(first);
      const feet: THREE.Vector3[] = [];
      roadside.group.traverse(o => {
        if (o instanceof THREE.Sprite || (o instanceof THREE.Mesh && o.geometry instanceof THREE.BoxGeometry)) {
          const point = o.getWorldPosition(new THREE.Vector3());
          if (!world.scenery.clear("sign", point.x, point.z)) throw Error("blocked roadside support");
          if (feet.some(f => Math.hypot(f.x - point.x, f.z - point.z) < 7)) throw Error("overlapping roadside supports");
          feet.push(point);
        }
      });
      if (layout === CITY_LAYOUTS.tokyo) {
        expect(feet.length).toBeGreaterThan(first.length);
        const overhead = roadside.group.children.find(o => o.children.length === 3)!;
        const far = overhead.children[1].getWorldPosition(new THREE.Vector3());
        const before = { x: far.x - 2, z: far.z }, after = { x: far.x + 2, z: far.z };
        expect(roadside.update(DT, before, after, false)).toBe(0);
        expect(roadside.update(DT, before, after, true)).toBe(1);
        expect(roadside.update(0.5, before, after, true)).toBe(0);
        expect(overhead.visible).toBe(false);
        expect(reset()).toEqual(first);
      }
    } finally {
      roadside.dispose();
      world.dispose();
    }
  });
});
