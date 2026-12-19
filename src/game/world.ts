import { VisibleScenery } from "./visible-scenery";
import { caucasus } from "./coast";
import { Shopfronts } from "./shopfronts";
import { ribbons } from "./road-finish";
import { StreetStops } from "./street-stops";
import { Guardrails } from "./guardrails";
import { lampGlow, paintSky } from "./lighting";
import { boulevard } from "./boulevard";
import { Pavement, REFLECTED } from "./pavement";
import { SPB_WET_PATCHES } from "./missions/content/spb/weather";
import { SPB_LAYOUT } from "./missions/content/spb/layout";
import { MovableBridge } from "./movable-bridge";
import * as THREE from "three";
import {
  CELL,
  ROAD_W,
  GRID_N,
  WORLD_HALF,
  LIGHT_CYCLE,
  LIGHT_YELLOW,
} from "./config";
import type { WorldMapId } from "./types";
import { buildPortWayfinding } from "./missions/content/yokohama/scenery";
import { TerminalWindow } from "./missions/content/yokohama/terminal";
import { RailwayCrossing } from "./railway-crossing";
import { roadSupportAt } from "./road-support";
import { buildElevatedRoads } from "./elevated-road-visuals";
import { SOCHI_LAYOUT } from "./missions/content/sochi/layout";
import { buildSochiWayfinding, SOCHI_WET_PATCHES } from "./missions/content/sochi/terrain";
import { K01_COBBLES, K01_ROUTE, K03_ROUTE, K05_ROUTE } from "./missions/content/krasnodar/layout";
import { buildKrasnodarScenery } from "./missions/content/krasnodar/scenery";
import { CITY_STYLE } from "./city-style";
import { createBuildingGeometry, createCityFacade, TOKYO_TOWER_WIDTH } from "./city-architecture";
import { buildCityLandmarks } from "./city-landmarks";
import { circleOrientedRectContact, cityBuildingMeshYaw, generateCityBuildingSites, type CityBuildingSite } from "./city-building-layout";
import { BuildingSpatialIndex } from "./building-spatial-index";
import { cityLayoutFor, distanceToRoad, distanceToRoadPath, gantrySupports, worldLengthToTexturePixels, worldToTextureCoordinate, type CityParcel, type CityPoint } from "./map-layouts";
import { RoadSpatialIndex } from "./road-spatial-index";
import { perimeterBounds, buildPerimeter } from "./city-perimeter";
import { SceneryPlacement, type SceneryPost } from "./scenery-placement";
import { fitBoulevard } from "./scenery-boulevard";
import { SceneryLamps } from "./scenery-lamps";
import { paintRoadSurface, transverseMarking } from "./road-surface";
import { Roadworks, streetObjects } from "./roadworks";
import { rampEdges, stuntRamps, buildRampArrows, buildRampSurface, rampProfileHeight, RAMP_ARROW_LEAD, RAMP_HEIGHT, type Ramp } from "./ramps";
import { isOpenWater } from "./water-hazard";
import { loadGlbModel } from "./glb";
import terminalContainerUrl from "../assets/props/port-meshopt/shipping-container.glb?url";

export type { Ramp } from "./ramps";

/** Central drift ring (radius) at map center. */
export const RING_R = 44;
/** Cloverleaf-style arcs: quarter circles tangent to the ring, one per
 *  central block, merging the grid roads into the ring with long sweepers. */
export const ARC_R = 38;
export interface DriftArc {
  cx: number;
  cz: number;
  a0: number;
  a1: number;
}
export const DRIFT_ARCS: DriftArc[] = [
  { cx: CELL, cz: CELL, a0: Math.PI, a1: Math.PI * 1.5 }, // NE (58,58)
  { cx: -CELL, cz: CELL, a0: -Math.PI / 2, a1: 0 }, // NW (-58,58)
  { cx: CELL, cz: -CELL, a0: Math.PI / 2, a1: Math.PI }, // SE (58,-58)
  { cx: -CELL, cz: -CELL, a0: 0, a1: Math.PI / 2 }, // SW (-58,-58)
];

/** Deterministic PRNG so the city is identical every session. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY?: number;
  collisionRect?: { x: number; z: number; width: number; depth: number; rotation: number; cosRotation?: number; sinRotation?: number };
}

export interface Puddle {
  x: number;
  z: number;
  r: number;
  height?: number;
}

export interface Cobble {
  x: number;
  z: number;
  w: number;
  h: number;
}

export interface RampLaunch {
  fraction: number;
  height: number;
  alongSpeed: number;
}

export interface LightVisual {
  cx: number; // intersection center
  cz: number;
  state: number; // 0: x-axis green, 1: x-axis red
  timer: number;
  phaseId: number;
  /** glowing stop-line strips on the road, [+x, -x, +z, -z]; x entries follow
   * the x-road lamp state, z entries the z-road state */
  strips: THREE.MeshBasicMaterial[];
  /** per-head lamp materials, index 0 = red, 1 = yellow, 2 = green */
  lampsX: THREE.MeshStandardMaterial[];
  lampsZ: THREE.MeshStandardMaterial[];
}

const GS = WORLD_HALF * 2 + ROAD_W * 2 + 60; // ground plane size
const ROAD_DECK_Y = 0.09;
const RAMP_LENGTH = 7;
const RAMP_MODEL_WIDTH = 6.4;
const RAMP_MIN_LAUNCH_SPEED = 4;
const RAMP_ARROW_CYCLES_PER_SECOND = 1.65;

export class World {
  readonly mapId: WorldMapId;
  readonly layout;
  readonly perimeter;
  readonly buildingSites: CityBuildingSite[];
  readonly railway?: RailwayCrossing;
  readonly terminal?: TerminalWindow;
  readonly bridge?: MovableBridge;
  readonly group = new THREE.Group();
  readonly buildings: AABB[] = [];
  readonly puddles: Puddle[] = [];
  readonly cobbles: Cobble[] = [];
  private rails?: Guardrails;
  private cameraRay = new THREE.Raycaster();
  private cameraSolids: THREE.Object3D[] = [];

  // Shorten the boom when a bridge, an uphill turn or a retaining wall
  // would otherwise cut between the car and the camera.
  clipChaseCamera(eye: THREE.Vector3, x:number, y:number, z:number) {
    if (!this.cameraSolids.length) return;
    const ray=this.cameraRay;
    ray.ray.origin.set(x,y+1.12,z);
    ray.ray.direction.copy(eye).sub(ray.ray.origin);
    ray.far=ray.ray.direction.length()+.28;
    ray.ray.direction.normalize();
    const hit=ray.intersectObjects(this.cameraSolids,false)[0];
    if(hit) ray.ray.at(Math.max(.45,hit.distance-.36),eye);
  }

  get guardrails() {
    return this.rails ??= new Guardrails(this.layout, this.bridge);
  }
  private visibility?: VisibleScenery;
  prepareView(camera: THREE.PerspectiveCamera, shadow: boolean) {
    this.shops.update(camera.position.x, camera.position.z, this.pavement.night);
    (this.visibility ??= new VisibleScenery(this.group)).update(camera, shadow);
  }
  readonly shops: Shopfronts;
  readonly streetStops: StreetStops;
  readonly roadworks: Roadworks;
  readonly ramps: Ramp[] = [];
  readonly lights: LightVisual[] = [];
  readonly lightGrid = new Map<string, LightVisual>(); // "i,j" -> light (enforced only)

  private rampArrowTexture!: THREE.Texture;
  private heroSpots: { x: number; z: number; w: number; h: number; d: number }[] =
    [];
  /** AABBs reserved for real mid-rise models — no neon/signs placed there */
  private heroAABBs: AABB[] = [];
  private heroBuildings = new THREE.Group();
  private heroFallbacks: { mesh: THREE.InstancedMesh; index: number }[] = [];
  /** tall buildings that get rooftop billboards */
  private roofSpots: { x: number; z: number; w: number; h: number; d: number }[] =
    [];
  private billboardTex: THREE.Texture[] = [];
  private flickerMats: THREE.MeshBasicMaterial[] = [];
  private chevronMats: THREE.Matrix4[] = [];
  private buildingIndex!: BuildingSpatialIndex;
  readonly scenery: SceneryPlacement;
  private streetLights!: SceneryLamps;
  private readonly signalCorners: (CityPoint | undefined)[] = [];
  private readonly roadIndex: RoadSpatialIndex;
  private readonly groundMaterial: THREE.MeshStandardMaterial;
  private readonly deckSites: readonly Pick<CityParcel, "x" | "z" | "width" | "depth" | "rotation">[];
  private flickerT = 0;
  private marker = new THREE.Group();
  private markerRing!: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private markerStopDisk!: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private markerStopSign!: THREE.Sprite;
  private markerFinish!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private markerBeam!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private markerScale = 1;
  private time = 0;
  private krasnodarScenery?: ReturnType<typeof buildKrasnodarScenery>;
  skyNight = { value: 0 };
  readonly pavement = new Pavement();
  private skyDome?: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;

  constructor(mapId: WorldMapId = "tokyo", layout = cityLayoutFor(mapId)) {
    this.mapId = mapId;
    this.layout = layout;
    if (mapId === "krasnodar") this.cobbles.push(K01_COBBLES);
    this.perimeter = perimeterBounds(this.layout);
    this.group.add(buildPerimeter(this.layout, this.perimeter));
    this.roadIndex = new RoadSpatialIndex(this.layout);
    this.deckSites = [
      ...this.layout.landmarks.filter((site) => site.kind === "bridge"),
      ...this.layout.portSites.filter((site) => site.kind === "pier"),
    ];
    this.buildingSites = generateCityBuildingSites(this.layout, this.roadIndex);
    this.group.name = `world-${mapId}`;
    const sky = this.buildSky();
    sky.traverse(node => node.layers.enable(REFLECTED));
    this.group.add(sky);
    const ground = this.buildGround();
    this.groundMaterial = ground.material;
    const raised = buildElevatedRoads(this.layout.roads.filter(road => road.id !== layout.movableBridge?.roadId), this.groundMaterial, GS);
    this.cameraSolids = raised.children.filter(mesh => mesh.name !== "road-shoulder-lines");
    this.group.add(ground, raised, ribbons(layout,this.roadIndex));
    if (this.layout.waterAreas.length) this.group.add(this.buildWater());
    const blocks = this.buildBuildings();
    blocks.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      node.layers.enable(REFLECTED);
      node.castShadow = node.receiveShadow = true;
    });
    this.shops = new Shopfronts(mapId,this.buildingSites,this.roadIndex);
    this.group.add(this.shops.group, blocks);
    if (this.layout.terminalWindow) {
      this.terminal = new TerminalWindow(this.layout.terminalWindow);
      this.group.add(this.terminal.group);
    }
    if (this.layout.railwayCrossing) {
      this.railway = new RailwayCrossing(this.layout.railwayCrossing);
      this.group.add(this.railway.group);
    }
    if (layout.movableBridge) {
      this.bridge = new MovableBridge(layout.movableBridge);
      this.group.add(this.bridge.group);
    }
    for (const wall of this.layout.barriers ?? []) {
      const { x, z, width, depth, rotation } = wall;
      const height = 1.35;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth),
        new THREE.MeshStandardMaterial({ color: 0xa39e91 }));
      mesh.position.set(x, height / 2, z);
      mesh.rotation.y = -rotation;
      mesh.castShadow = true;
      this.group.add(mesh);
      const radius = Math.hypot(width, depth) / 2;
      this.buildings.push({ minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius,
        topY: height, collisionRect: wall });
    }
    // Reserve fixed geometry before allocating any of the shared sidewalk.
    if (mapId === "yokohama") this.group.add(this.buildPortCranes());
    this.group.add(this.buildRamps());
    this.roadworks = new Roadworks(streetObjects(this.layout, this.roadIndex, this.ramps));
    this.scenery = new SceneryPlacement(layout, this.roadIndex, this.buildings, this.ramps, this.roadworks.items);
    if (this.terminal) this.addStreetDetails(buildPortWayfinding());
    if (this.layout === SOCHI_LAYOUT) this.addStreetDetails(buildSochiWayfinding());
    if (mapId === "krasnodar") {
      this.krasnodarScenery = buildKrasnodarScenery();
      this.addStreetDetails(this.krasnodarScenery.group);
    }
    this.group.add(this.roadworks.group, this.guardrails.mesh, this.buildLights());
    if (mapId === "tokyo") this.group.add(this.buildRoadSigns());
    this.streetStops = new StreetStops(mapId);
    const sidewalks = boulevard(layout, this.roadIndex, (x, z, yaw) => {
      if (!this.scenery.clear("stop", x, z) || !this.streetStops.place(x, z, yaw)) return false;
      this.addBuildingCollider(x, z, 4.15, 1.2, -yaw, 2.9);
      this.scenery.block({ x, z, width: 4.25, depth: 1.58, rotation: -yaw });
      return true;
    });
    this.group.add(fitBoulevard(sidewalks, this.scenery), this.streetStops.finish(), this.buildStreetProps());
    if (mapId === "tokyo") {
      this.group.add(this.buildBladeSigns());
      this.group.add(this.buildNeonColumns());
      this.group.add(this.buildBillboards());
      this.group.add(this.buildNeonStrips());
    }
    const landmarks = buildCityLandmarks(this.layout.landmarks);
    landmarks.name = `landmarks-${mapId}`;
    for (const site of this.layout.landmarks) {
      if (site.kind === "bridge") landmarks.getObjectByName(site.id)!.add(this.buildRoadDeck(site));
    }
    landmarks.traverse(node => {
      if (!(node instanceof THREE.Mesh) || node.material === this.groundMaterial) return;
      node.castShadow = node.receiveShadow = true;
      node.layers.enable(REFLECTED);
    });
    this.group.add(landmarks);
    this.buildPuddles();
    this.pavement.paintWetAreas(this.puddles, GS);
    this.buildMarker();
    this.group.add(this.marker);
    this.buildingIndex = new BuildingSpatialIndex(this.buildings);
  }

  // ---------- queries ----------

  get crossing() { return this.terminal ?? this.bridge ?? this.railway; }

  get navigationLayout() {
    return this.crossing?.navigationLayout(this.layout) ?? this.layout;
  }

  roadCoord(i: number): number {
    return -WORLD_HALF + i * CELL;
  }

  /** true when the point is over a road surface (not inside a block) */
  isOnRoad(x: number, z: number, y?: number): boolean {
    if (y !== undefined && this.layout?.roads.some(road => road.elevations)) {
      const support = this.roadSupportAt(x, z, y);
      return support !== null && Math.abs(y - support.height) < 0.7;
    }
    return this.roadIndex.covers(x, z);
  }

  isOpenWater(x: number, z: number): boolean {
    return isOpenWater(this.layout.waterAreas, this.deckSites, x, z);
  }

  nearestRoadDist(x: number, z: number): number {
    return Math.max(0, Math.min(...this.layout.roads.map((road) => distanceToRoadPath(road, x, z) - road.width / 2)));
  }

  /** distance to the drift ring + cloverleaf arcs (the central plaza). */
  private driftRoadDist(x: number, z: number): number {
    let d = Math.abs(Math.hypot(x, z) - RING_R);
    for (const a of DRIFT_ARCS) {
      const dd = this.arcDist(x, z, a);
      if (dd < d) d = dd;
    }
    return d;
  }

  /** distance to one arc segment; points outside the angle window measure
   *  to the nearest endpoint, so spurs don't read as road. */
  private arcDist(x: number, z: number, a: DriftArc): number {
    const dx = x - a.cx;
    const dz = z - a.cz;
    const ang = Math.atan2(dz, dx);
    if (ang >= a.a0 && ang <= a.a1) {
      return Math.abs(Math.hypot(dx, dz) - ARC_R);
    }
    const x0 = a.cx + ARC_R * Math.cos(a.a0);
    const z0 = a.cz + ARC_R * Math.sin(a.a0);
    const x1 = a.cx + ARC_R * Math.cos(a.a1);
    const z1 = a.cz + ARC_R * Math.sin(a.a1);
    return Math.min(
      Math.hypot(x - x0, z - z0),
      Math.hypot(x - x1, z - z1)
    );
  }

  /** would a w×d rect centered at (x,z) overlap the drift road corridor? */
  private rectHitsDriftRoad(x: number, z: number, w: number, d: number): boolean {
    const hw = w / 2;
    const hd = d / 2;
    const half = 0.8;
    const samples: [number, number][] = [
      [x, z],
      [x - hw, z - hd], [x + hw, z - hd], [x - hw, z + hd], [x + hw, z + hd],
      [x, z - hd], [x, z + hd], [x - hw, z], [x + hw, z],
    ];
    return samples.some(([sx, sz]) => this.layout.roads.some((road) =>
      distanceToRoadPath(road, sx, sz) <= road.width / 2 + half));
  }

  roadSupportAt(x: number, z: number, y: number, allowedEdges?: readonly string[]) {
    return roadSupportAt(this.bridge?.navigationLayout(this.layout).roads ?? this.layout.roads, x, z, y + 0.4, allowedEdges);
  }

  surfaceHeightAt(x: number, z: number, y: number): number {
    const ramp = this.rampHeightAt(x, z);
    if (!this.layout?.roads.some(road => road.elevations)) return ramp;
    return Math.max(ramp, this.roadSupportAt(x, z, y)?.height ?? 0);
  }

  shadowHeightAt(x: number, z: number, y: number): number {
    return Math.min(y, this.surfaceHeightAt(x, z, y));
  }

  rampAt(x: number, z: number): Ramp | null {
    for (const r of this.ramps) {
      const dx = x - r.x;
      const dz = z - r.z;
      if (Math.abs(dx * r.dx + dz * r.dz) <= r.length / 2
        && Math.abs(dx * r.dz - dz * r.dx) <= r.width / 2) return r;
    }
    return null;
  }

  rampHeightAt(x: number, z: number): number {
    const ramp = this.rampAt(x, z);
    if (!ramp) return 0;
    const along = (x - ramp.x) * ramp.dx + (z - ramp.z) * ramp.dz;
    return rampProfileHeight(along, ramp.length);
  }

  rampLaunchAt(fromX: number, fromZ: number, toX: number, toZ: number, dt: number): RampLaunch | null {
    if (dt <= 0) return null;
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    let launch: RampLaunch | null = null;
    for (const ramp of this.ramps) {
      const travelAlong = dx * ramp.dx + dz * ramp.dz;
      const alongSpeed = Math.abs(travelAlong) / dt;
      if (alongSpeed < RAMP_MIN_LAUNCH_SPEED) continue;
      const startX = fromX - ramp.x;
      const startZ = fromZ - ramp.z;
      const fraction = -(startX * ramp.dx + startZ * ramp.dz) / travelAlong;
      if (fraction <= 0 || fraction > 1 || (launch && fraction >= launch.fraction)) continue;
      const crestX = startX + dx * fraction;
      const crestZ = startZ + dz * fraction;
      if (Math.abs(crestX * ramp.dz - crestZ * ramp.dx) > ramp.width / 2) continue;
      launch = { fraction, height: RAMP_HEIGHT, alongSpeed };
    }
    return launch;
  }

  isCobble(x: number, z: number): boolean {
    for (const c of this.cobbles) {
      if (
        x >= c.x - c.w / 2 &&
        x <= c.x + c.w / 2 &&
        z >= c.z - c.h / 2 &&
        z <= c.z + c.h / 2
      )
        return true;
    }
    return false;
  }

  knockStreetLamp(fromX: number, fromZ: number, x: number, z: number, elevation: number, dt: number) {
    return this.streetLights.knock(fromX, fromZ, x, z, elevation, dt);
  }

  resetScenery(passTime?: number) {
    this.streetLights.reset(passTime);
  }

  seekScenery(time: number) {
    this.streetLights.seek(time);
  }

  puddleAt(x: number, z: number, elevation = 0): Puddle | null {
    for (const p of this.puddles) {
      if (p.height !== undefined && Math.abs(elevation - p.height) > 0.95) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz <= p.r * p.r) return p;
    }
    return null;
  }

  /** keep a circle (the car) out of building footprints; returns impact speed or 0 */
  collideBuildings(
    pos: THREE.Vector3,
    radius: number,
    vel: THREE.Vector3,
    baseY = 0,
  ): number {
    const candidates = this.buildingIndex.query(pos.x, pos.z, radius);
    let impact = this.buildingIndex.resolve(candidates, pos, radius, vel, baseY);
    impact = Math.max(impact, this.crossing?.collide(pos, radius, vel, baseY) ?? 0);
    if (this.layout) impact = Math.max(impact, this.guardrails.resolve(pos,radius,vel,baseY));
    if (this.scenery) impact = Math.max(impact, this.scenery.resolve(pos, radius, vel, baseY));
    // The car's hull touches the rendered inner face before its centre reaches it.
    const minX = this.perimeter.minX + radius, maxX = this.perimeter.maxX - radius;
    const minZ = this.perimeter.minZ + radius, maxZ = this.perimeter.maxZ - radius;
    if (pos.x < minX || pos.x > maxX) {
      impact = Math.max(impact, Math.abs(vel.x));
      pos.x = Math.max(minX, Math.min(maxX, pos.x));
      vel.x *= -0.3;
    }
    if (pos.z < minZ || pos.z > maxZ) {
      impact = Math.max(impact, Math.abs(vel.z));
      pos.z = Math.max(minZ, Math.min(maxZ, pos.z));
      vel.z *= -0.3;
    }
    return impact;
  }

  moveAgainstBuildings(pos: THREE.Vector3, vel: THREE.Vector3, radius: number, baseY: number, airV: number, dt: number): number {
    const slices = Math.max(1, Math.ceil(Math.hypot(vel.x, vel.z) * dt / (radius * 0.45)));
    const slice = dt / slices;
    let impact = 0;
    for (let i = 1; i <= slices; i++) {
      const fromX = pos.x, fromZ = pos.z, y = baseY + airV * i * slice;
      pos.addScaledVector(vel, slice);
      // Only real motion may break a post. Camera, spawn and replay probes
      // also call collideBuildings, and must never knock anything over.
      if (this.streetLights && this.knockStreetLamp(fromX, fromZ, pos.x, pos.z, y, slice)) {
        // A yielding pole should dent the car once, without a wall-speed stop.
        impact = Math.max(impact, Math.min(6, 3 + vel.length() * 0.12));
        vel.multiplyScalar(0.9);
      }
      impact = Math.max(impact, this.collideBuildings(pos, radius, vel, y));
    }
    return impact;
  }

  // ---------- marker ----------

  setDestination(x: number, z: number, color = 0x22ffcc, radius = 3.1, height = 0,
    style?: "stop" | { halfWidth: number; forwardXZ: { x: number; z: number } }): void {
    this.marker.position.set(x, height, z);
    const stop = style === "stop";
    const finish = style !== undefined && style !== "stop";
    this.markerStopDisk.visible = this.markerStopSign.visible = stop;
    this.markerRing.visible = this.markerBeam.visible = !finish;
    this.markerFinish.visible = finish;
    this.markerBeam.material.opacity = stop ? 0.14 : 0.35;
    this.markerStopDisk.scale.set(radius, radius, 1);
    if (finish) {
      this.markerFinish.scale.set(style.halfWidth * 2, 1, 1);
      this.markerFinish.rotation.y = Math.atan2(style.forwardXZ.x, style.forwardXZ.z);
    }
    this.markerScale = radius / 3.1;
    this.markerRing.scale.set(this.markerScale, this.markerScale, 1);
    this.markerRing.material.color.setHex(color);
    this.markerBeam.material.color.setHex(color);
    this.marker.visible = true;
  }

  hideDestination(): void {
    this.marker.visible = false;
  }

  // ---------- per-frame ----------

  update(dt: number, sceneryTime?: number): void {
    this.time += dt;
    this.pavement.tide.value = this.time;
    this.roadworks.update(dt);
    this.krasnodarScenery?.update(this.time);
    this.crossing?.update(dt);
    this.guardrails.update(dt);
    this.streetStops.update(this.time);
    this.streetLights.update(dt, sceneryTime);
    // traffic lights cycle
    for (const l of this.lights) {
      l.timer += dt;
      const period = (LIGHT_CYCLE + LIGHT_YELLOW) * 2;
      if (l.timer >= period) {
        l.timer -= period;
        l.phaseId++;
        l.state = 0;
      }
      const t = l.timer;
      const xGreen = t < LIGHT_CYCLE;
      const xYellow = t >= LIGHT_CYCLE && t < LIGHT_CYCLE + LIGHT_YELLOW;
      const zPhase = t >= LIGHT_CYCLE + LIGHT_YELLOW;
      // lamp index: 0 red, 1 yellow, 2 green — exactly one lamp lit per head
      const xLamp = xGreen ? 2 : xYellow ? 1 : 0;
      const zLamp = zPhase
        ? t < LIGHT_CYCLE * 2 + LIGHT_YELLOW
          ? 2
          : 1
        : 0;
      const LAMP_COLORS = [0xff2233, 0xffcc22, 0x22ff66];
      for (let k = 0; k < 3; k++) {
        const mx = l.lampsX[k];
        const mz = l.lampsZ[k];
        // one lens blazes in its color; the other two are dark glass —
        // a traffic light must never read as "all colors at once"
        const xOn = k === xLamp;
        const zOn = k === zLamp;
        mx.color.setHex(xOn ? LAMP_COLORS[k] : 0x14161c);
        mx.emissive.setHex(LAMP_COLORS[k]);
        mx.emissiveIntensity = xOn ? 5.2 : 0;
        mz.color.setHex(zOn ? LAMP_COLORS[k] : 0x14161c);
        mz.emissive.setHex(LAMP_COLORS[k]);
        mz.emissiveIntensity = zOn ? 5.2 : 0;
      }
      // paint the stop line with the active color; green = strip off
      const paint = (lamp: number, mat: THREE.MeshBasicMaterial) => {
        if (lamp === 0) {
          mat.color.setHex(0xff2a2a);
          mat.opacity = 0.62;
        } else if (lamp === 1) {
          mat.color.setHex(0xffc22a);
          mat.opacity = 0.62;
        } else {
          mat.opacity = 0;
        }
      };
      paint(xLamp, l.strips[0]);
      paint(xLamp, l.strips[1]);
      paint(zLamp, l.strips[2]);
      paint(zLamp, l.strips[3]);
    }
    // destination marker pulse + spin
    this.markerRing.rotation.z += dt * 1.5;
    const s = this.markerScale * (this.markerStopDisk.visible ? 1 : 1 + Math.sin(this.time * 4) * 0.12);
    this.markerRing.scale.set(s, s, 1);
    // rooftop billboards scroll their text
    for (const t of this.billboardTex) {
      t.offset.x = (t.offset.x + dt * 0.018) % 1;
    }
    this.rampArrowTexture.offset.y = -(this.time * RAMP_ARROW_CYCLES_PER_SECOND % 1);
    // neon signs buzz and occasionally drop out
    this.flickerT += dt;
    for (let i = 0; i < this.flickerMats.length; i++) {
      const m = this.flickerMats[i];
      const base = m.userData.base as THREE.Color;
      const t = this.flickerT;
      const buzz = 0.82 + 0.18 * Math.sin(t * 29 + i * 7.3) * Math.sin(t * 7.1 + i);
      const gate = Math.sin(t * 1.4 + i * 2.6) > -0.985 ? 1 : 0.08;
      m.color.copy(base).multiplyScalar(buzz * gate);
    }
  }

  // ---------- builders ----------

  setSkyPalette(horizonColor: number, domeColor: number): void {
    const geometry = this.skyDome?.geometry;
    if (!geometry) return;
    const positions = geometry.attributes.position;
    const colors = geometry.attributes.color;
    const horizon = new THREE.Color(horizonColor);
    const sky = new THREE.Color(domeColor);
    const color = new THREE.Color();
    for (let i = 0; i < positions.count; i++) {
      const mix = THREE.MathUtils.smoothstep(positions.getY(i) / 940, -0.035, 0.56);
      color.copy(horizon).lerp(sky, mix);
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    colors.needsUpdate = true;
  }

  private buildSky(): THREE.Group {
    const g = new THREE.Group();
    const style = CITY_STYLE[this.mapId];
    const rng = mulberry32(style.seed);
    const sphere = new THREE.SphereGeometry(940, 20, 14);
    sphere.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(sphere.attributes.position.count * 3), 3));
    const dome = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({
      side: THREE.BackSide, vertexColors: true, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.skyDome = dome;
    this.skyNight = paintSky(dome);
    this.setSkyPalette(style.horizon, style.sky);
    dome.renderOrder = -10;
    g.add(dome);
    if (this.mapId === "sochi") {
      g.add(caucasus(this.skyNight));
    } else if (this.mapId === "tokyo") {
      const mat = new THREE.MeshBasicMaterial({ color: 0x161c3f, fog: false });
      const geo = new THREE.ConeGeometry(1, 1, 5);
      const inst = new THREE.InstancedMesh(geo, mat, 40);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2 + rng() * 0.1;
        const r = 480 + rng() * 120;
        const h = 70 + rng() * 95;
        const w = 120 + rng() * 140;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * Math.PI);
        m.compose(
          new THREE.Vector3(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r),
          q,
          new THREE.Vector3(w, h, w)
        );
        inst.setMatrixAt(i, m);
      }
      g.add(inst);
    } else if (this.mapId === "yokohama") {
      // Distant harbor cranes break the mountain silhouette on the coastline.
      const craneMat = new THREE.MeshBasicMaterial({ color: 0x172c3c, fog: false });
      const craneGeo = new THREE.BoxGeometry(1, 1, 1);
      const cranes = new THREE.InstancedMesh(craneGeo, craneMat, 24);
      const matrix = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      let index = 0;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const r = 440 + rng() * 40;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        const span = 70 + rng() * 35;
        const height = 80 + rng() * 45;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a + Math.PI / 2);
        const sideX = Math.cos(a + Math.PI / 2);
        const sideZ = Math.sin(a + Math.PI / 2);
        for (const side of [-1, 1]) {
          matrix.compose(new THREE.Vector3(x + sideX * span * 0.45 * side, height / 2, z + sideZ * span * 0.45 * side), q, new THREE.Vector3(3, height, 3));
          cranes.setMatrixAt(index++, matrix);
        }
        matrix.compose(new THREE.Vector3(x, height, z), q, new THREE.Vector3(span, 3, 3));
        cranes.setMatrixAt(index++, matrix);
        matrix.compose(new THREE.Vector3(x, height * 0.55, z), q, new THREE.Vector3(1, height * 0.8, 1));
        cranes.setMatrixAt(index++, matrix);
      }
      g.add(cranes);
    } else {
      // Low city silhouettes give the historic districts a horizon without repeating Tokyo's peaks.
      const skyline = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial({ color: this.mapId === "spb" ? 0x625a6a : 0x48474e, fog: false }),
        36,
      );
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < 36; i++) {
        const angle = (i / 36) * Math.PI * 2;
        const radius = 430 + rng() * 70;
        const height = 10 + rng() * (this.mapId === "spb" ? 17 : 29);
        const width = 22 + rng() * 38;
        matrix.compose(
          new THREE.Vector3(Math.cos(angle) * radius, height / 2 - 5, Math.sin(angle) * radius),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
          new THREE.Vector3(width, height, width),
        );
        skyline.setMatrixAt(i, matrix);
      }
      g.add(skyline);
    }
    if (this.mapId === "sochi" || this.mapId === "spb") return g;
    // stars
    const starGeo = new THREE.BufferGeometry();
    const n = 350;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const e = rng() * Math.PI * 0.45 + 0.05;
      const r = 700;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pos[i * 3 + 1] = Math.sin(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xaabbee,
        size: 1.6,
        sizeAttenuation: false,
        fog: false,
      })
    );
    stars.name = "stars";
    g.add(stars);
    // moon
    const moon = new THREE.Mesh(
      new THREE.CircleGeometry(26, 24),
      new THREE.MeshBasicMaterial({ color: 0xe8ecff, fog: false })
    );
    moon.position.set(-320, 330, -520);
    moon.lookAt(0, 0, 0);
    moon.name = "moon";
    g.add(moon);
    const glow = new THREE.Mesh(
      new THREE.CircleGeometry(48, 24),
      new THREE.MeshBasicMaterial({
        color: 0x8899dd,
        transparent: true,
        opacity: 0.25,
        fog: false,
      })
    );
    glow.position.set(-320, 330, -521);
    glow.lookAt(0, 0, 0);
    glow.name = "lunar-halo";
    g.add(glow);
    return g;
  }

  private buildGround(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> {
    const tex = this.makeGroundTexture();
    const geo = new THREE.PlaneGeometry(GS, GS);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: this.mapId === "yokohama" ? 0.72 : this.mapId === "sochi" ? 0.82 : 0.92,
      metalness: this.mapId === "yokohama" ? 0.14 : this.mapId === "sochi" ? 0.1 : 0.08,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.pavement.install(mat);
    mesh.name = "city-ground";
    mesh.rotation.x = -Math.PI / 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildRoadDeck(site: Pick<CityParcel, "x" | "z" | "width" | "depth" | "rotation">): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(site.width, site.depth).rotateX(-Math.PI / 2);
    const uv = geometry.getAttribute("uv");
    const positions = geometry.getAttribute("position");
    const c = Math.cos(site.rotation);
    const s = Math.sin(site.rotation);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      const worldX = site.x + c * x - s * z;
      const worldZ = site.z + s * x + c * z;
      uv.setXY(i, worldX / GS + 0.5, 0.5 - worldZ / GS);
    }
    const deck = new THREE.Mesh(geometry, this.groundMaterial);
    deck.name = "road-deck";
    deck.position.y = ROAD_DECK_Y;
    deck.receiveShadow = true;
    return deck;
  }

  private buildWater(): THREE.Group {
    const group = new THREE.Group();
    const port = this.mapId === "yokohama";
    group.name = port ? "harbor-water" : `water-${this.mapId}`;
    const palette = CITY_STYLE[this.mapId];
    const water = this.pavement.water(palette.water);
    if (port) {
      const { minX, maxX, minZ, maxZ } = this.layout.bounds;
      const coastGap = 36;
      const centerX = (minX + maxX) / 2;
      const centerZ = (minZ + maxZ) / 2;
      const strip = (width: number, depth: number, x: number, z: number) => {
        const geometry = new THREE.PlaneGeometry(width, depth);
        const uv = geometry.getAttribute("uv");
        const pos = geometry.getAttribute("position");
        for (let i = 0; i < uv.count; i++) uv.setXY(i, x + pos.getX(i), -z + pos.getY(i));
        const mesh = new THREE.Mesh(geometry, water);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, 0.025, z);
        group.add(mesh);
      };
      strip(maxX - minX + coastGap, coastGap, centerX, minZ - coastGap / 2);
      strip(maxX - minX + coastGap, coastGap, centerX, maxZ + coastGap / 2);
      strip(coastGap, maxZ - minZ, minX - coastGap / 2, centerZ);
      strip(coastGap, maxZ - minZ, maxX + coastGap / 2, centerZ);
    }

    const shoreline = new THREE.LineBasicMaterial({ color: palette.shore, transparent: true, opacity: 0.52 });
    for (const area of this.layout.waterAreas) {
      const shape = new THREE.Shape();
      shape.moveTo(area.points[0].x, -area.points[0].z);
      for (const point of area.points.slice(1)) shape.lineTo(point.x, -point.z);
      shape.closePath();
      const surface = new THREE.Mesh(new THREE.ShapeGeometry(shape), water);
      surface.rotation.x = -Math.PI / 2;
      surface.position.y = 0.04;
      surface.name = `water-area-${area.id}`;
      group.add(surface);
      const edge = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(area.points.map(({ x, z }) => new THREE.Vector3(x, 0.075, z))),
        shoreline,
      );
      edge.name = `shoreline-${area.id}`;
      group.add(edge);
    }
    group.userData.interiorWater = this.layout.waterAreas.length;
    return group;
  }

  private makeGroundTexture(): THREE.CanvasTexture {
    const S = 2048;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    const u = (x: number) => worldToTextureCoordinate(x, GS, S);
    const v = (z: number) => worldToTextureCoordinate(z, GS, S);
    const w = (value: number) => worldLengthToTexturePixels(value, GS, S);

    const theme = CITY_STYLE[this.mapId];
    g.fillStyle = theme.ground;
    g.fillRect(0, 0, S, S);
    if (this.mapId === "sochi") {
      g.fillStyle = "#d0af83";
      g.fillRect(0, v(-160), S, w(15));
    }
    const speckle = mulberry32(theme.seed + 13);
    for (let i = 0; i < 3800; i++) {
      g.fillStyle = speckle() > 0.5 ? "rgba(220,207,165,.13)" : "rgba(21,34,35,.14)";
      const size = 1 + speckle() * 3.5;
      g.fillRect(speckle() * S, speckle() * S, size, size * 0.6);
    }
    for (const area of this.layout.waterAreas) {
      g.beginPath();
      area.points.forEach((point, i) => i === 0 ? g.moveTo(u(point.x), v(point.z)) : g.lineTo(u(point.x), v(point.z)));
      g.closePath();
      g.fillStyle = theme.water;
      g.fill();
      g.strokeStyle = "rgba(133,177,184,.5)";
      g.lineWidth = w(0.7);
      g.stroke();
    }
    for (const parcel of this.layout.parcels) {
      g.save();
      g.translate(u(parcel.x), v(parcel.z));
      g.rotate(parcel.rotation);
      g.fillStyle = parcel.zone === "port" ? "#35434c" : "#30394a";
      g.fillRect(-w(parcel.width / 2), -w(parcel.depth / 2), w(parcel.width), w(parcel.depth));
      g.restore();
    }
    for (const site of this.buildingSites) {
      g.save();
      g.translate(u(site.x), v(site.z));
      g.rotate(site.rotation);
      // Two widths of ambient occlusion hide the seam at the foot of the walls.
      g.fillStyle = "#151926";
      g.globalAlpha = 0.25;
      g.fillRect(-w(site.width/2+1.06),-w(site.depth/2+1.06),w(site.width+2.12),w(site.depth+2.12));
      g.globalAlpha = 0.48;
      g.fillRect(-w(site.width / 2 + 0.46), -w(site.depth / 2 + 0.46), w(site.width + 0.92), w(site.depth + 0.92));
      g.restore();
    }
    for (const site of this.layout.portSites) {
      if (site.kind === "cargo-ship" || site.kind === "gantry-crane") continue;
      g.save();
      g.translate(u(site.x), v(site.z));
      g.rotate(site.rotation);
      g.fillStyle = site.kind === "pier" ? "#59676b" : (site.kind === "container-yard" || site.kind === "container-row") ? "#3c4a50" : site.kind === "tank-farm" ? "#454d4c" : "#4a5559";
      g.fillRect(-w(site.width / 2), -w(site.depth / 2), w(site.width), w(site.depth));
      g.strokeStyle = site.kind === "container-yard" ? "rgba(237,181,81,.74)" : "rgba(157,180,178,.48)";
      g.lineWidth = w(0.65);
      g.setLineDash([]);
      g.strokeRect(-w(site.width / 2), -w(site.depth / 2), w(site.width), w(site.depth));
      if (site.kind === "container-yard") {
        g.strokeStyle = "rgba(235,192,103,.55)";
        g.lineWidth = w(0.5);
        g.setLineDash([w(2), w(2)]);
        for (let i = -1; i <= 1; i++) {
          const x = i * site.width * 0.22;
          g.beginPath();
          g.moveTo(w(x), -w(site.depth * 0.4));
          g.lineTo(w(x), w(site.depth * 0.4));
          g.stroke();
        }
      }
      g.restore();
    }

    // Pack the wet surface mask into the opaque material's unused texture alpha.
    // Roads painted below restore full alpha. Grass and yards retain their colour.
    g.save();
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0,0,0,.5)";
    g.fillRect(0, 0, S, S);
    g.restore();
    paintRoadSurface(g, this.layout, this.roadIndex, GS, S);
    if (this.mapId === "krasnodar") {
      const cobbles = K01_COBBLES;
      g.fillStyle = "#77746b";
      g.fillRect(u(cobbles.x - cobbles.w / 2), v(cobbles.z - cobbles.h / 2), w(cobbles.w), w(cobbles.h));
      for (let row = 0; row < 20; row++) {
        const offset = row % 2 ? 0.3 : 0;
        for (let col = 0; col < 27; col++) {
          g.fillStyle = (row + col) % 4 ? "#8f8b80" : "#767269";
          g.fillRect(u(cobbles.x - cobbles.w / 2 + col * 0.6 + offset),
            v(cobbles.z - cobbles.h / 2 + row * 0.4), w(0.52), w(0.32));
        }
      }
      const bay = K01_ROUTE.bay;
      g.strokeStyle = "#fae7ad";
      g.lineWidth = w(0.17);
      g.strokeRect(u(bay.x - bay.radius), v(bay.z - 2.45), w(bay.radius * 2), w(4.9));
      for (const gate of [...K03_ROUTE.gates, ...K05_ROUTE.gates]) {
        const { center, forwardXZ, halfWidth, probe } = gate;
        const x = forwardXZ.z * halfWidth, z = -forwardXZ.x * halfWidth;
        g.strokeStyle = probe === "nose" ? "#f5ebd6" : "rgba(248,191,102,.72)";
        g.lineWidth = w(probe === "nose" ? 0.34 : 0.17);
        g.beginPath();
        g.moveTo(u(center.x - x), v(center.z - z));
        g.lineTo(u(center.x + x), v(center.z + z));
        g.stroke();
      }
    }

    // Deterministic asphalt wear sampled along the same centerlines as driving.
    const rng = mulberry32(CITY_STYLE[this.mapId].seed);
    for (let n = 0; n < 2300; n++) {
      const road = this.layout.roads[Math.floor(rng() * this.layout.roads.length)];
      const segment = Math.floor(rng() * (road.points.length - 1));
      const a = road.points[segment];
      const b = road.points[segment + 1];
      const t = rng();
      const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const lateral = (rng() - 0.5) * Math.max(0, road.width - 2);
      const px = a.x + (b.x - a.x) * t - (b.z - a.z) / length * lateral;
      const pz = a.z + (b.z - a.z) * t + (b.x - a.x) / length * lateral;
      g.fillStyle = rng() < 0.5 ? "rgba(16,19,26,.22)" : "rgba(166,158,143,.22)";
      const size = 0.05 + rng() * 0.23;
      g.fillRect(u(px - size / 2), v(pz - size / 2), w(size), w(size));
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  private buildBuildings(): THREE.Group {
    const g = new THREE.Group();
    g.name = "city-buildings";
    const rng = mulberry32(CITY_STYLE[this.mapId].seed + 1);
    const material = createCityFacade(this.mapId);
    const placements = this.buildingSites.map((site) => ({
      x: site.x,
      z: site.z,
      w: site.width,
      h: site.height,
      d: site.depth,
      rotation: site.rotation,
      variant: site.variant,
    }));
    for (const site of this.buildingSites) this.addBuildingCollider(site.x, site.z, site.width, site.depth, site.rotation, site.height);
    for (const site of this.layout.landmarks) {
      if (site.kind === "bridge" || site.kind === "palm-row") continue;
      this.addBuildingCollider(site.x, site.z, site.width, site.depth, site.rotation,
        site.kind === "spectator-stand" ? 1.5 : site.kind === "depot" ? 6.6 : undefined);
    }
    const batches: [(typeof placements)[number][], (typeof placements)[number][]] = [[], []];
    for (const [index, p] of placements.entries()) {
      if (this.mapId === "tokyo" && this.heroSpots.length < 8 && index % 73 === 2) {
        this.heroSpots.push(p);
        this.heroAABBs.push(this.buildings[index]);
      }
      // Retain the procedural body until the optional Tokyo GLB is available.
      batches[p.variant].push(p);
      if (this.mapId === "tokyo" && p.h > 31) this.roofSpots.push(p);
    }
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    for (const variant of [0, 1] as const) {
      const sites = batches[variant];
      if (!sites.length) continue;
      const mesh = new THREE.InstancedMesh(createBuildingGeometry(this.mapId, variant), material, sites.length);
      mesh.name = `architecture-${this.mapId}-${variant}`;
      for (const [index, site] of sites.entries()) {
        rotation.setFromAxisAngle(up, cityBuildingMeshYaw(site.rotation));
        matrix.compose(pos.set(site.x, 0, site.z), rotation, scale.set(site.w, site.h, site.d));
        mesh.setMatrixAt(index, matrix);
        const tone = rng();
        if (this.mapId === "spb") color.setHex([0xfffff2, 0xe3d3c8, 0xf4dfcc, 0xe7ece5][Math.floor(tone * 4)]);
        else if (this.mapId === "kazan") color.setHex([0xffffee, 0xf3dfbc, 0xc8e4cd, 0xddbbaa][Math.floor(tone * 4)]);
        else if (this.mapId === "sochi") color.setHex([0xf8e3cc, 0xe7ab87, 0xefeeee, 0x94c1c6][Math.floor(tone * 4)]);
        else if (this.mapId==="krasnodar") color.setHex([0xffdbbf,0xeca78a,0xdedbd2,0xa9d0cc][Math.floor(tone*4)]);
        else color.setScalar(0.64 + tone * 0.36);
        mesh.setColorAt(index, color);
        if (this.heroSpots.includes(site)) this.heroFallbacks.push({ mesh, index });
      }
      g.add(mesh);
    }
    if (this.mapId === "yokohama") g.add(this.buildPortBuildings());
    return g;
  }

  private addBuildingCollider(x: number, z: number, width: number, depth: number, rotation: number, topY = 12): void {
    const c = Math.cos(rotation), s = Math.sin(rotation);
    const ex = Math.abs(c) * width / 2 + Math.abs(s) * depth / 2;
    const ez = Math.abs(s) * width / 2 + Math.abs(c) * depth / 2;
    this.buildings.push({
      minX: x - ex, maxX: x + ex, minZ: z - ez, maxZ: z + ez, topY,
      collisionRect: { x, z, width, depth, rotation, cosRotation: c, sinRotation: s },
    });
  }

  private buildPortBuildings(): THREE.Group {
    const group = new THREE.Group();
    group.name = "port-warehouses-and-containers";
    const stats = { warehouses: 0, containerStacks: 0, containerInstances: 0, piers: 0, cargoShips: 0, tankFarms: 0 };
    const terminalRows: { place: THREE.Group; fallback: THREE.Group; width: number; depth: number }[] = [];
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const cranePaint = new THREE.MeshStandardMaterial({ color: 0xd7ded7, roughness: 0.82, metalness: 0.16, map: this.makeWarehouseTexture() });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x48555a, roughness: 0.76, metalness: 0.28 });
    const gable = new THREE.Shape();
    gable.moveTo(-0.5, 0);
    gable.lineTo(0.5, 0);
    gable.lineTo(0.5, 0.14);
    gable.lineTo(0, 1);
    gable.lineTo(-0.5, 0.14);
    gable.closePath();
    const warehouseRoof = new THREE.ExtrudeGeometry(gable, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x17252a, emissive: 0x10232a, emissiveIntensity: 0.55, roughness: 0.65 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd6ab57, emissive: 0x593b0e, emissiveIntensity: 0.35, roughness: 0.58, metalness: 0.28 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x64757a, roughness: 0.42, metalness: 0.72 });
    const tankMat = new THREE.MeshStandardMaterial({ color: 0x71838a, roughness: 0.34, metalness: 0.66, emissive: 0x0b1a20 });
    const tankBandMat = new THREE.MeshStandardMaterial({ color: 0xe0a94b, emissive: 0x422907, emissiveIntensity: 0.45, metalness: 0.34 });
    const containerMat = new THREE.MeshStandardMaterial({ map: this.makeContainerTexture(), color: 0xffffff, roughness: 0.72, metalness: 0.28 });
    const containerPaint = [0xc74c3e, 0x2297a5, 0xd39632, 0x5c75a1, 0x71834c, 0xb8b9aa];
    const tint = new THREE.Color();
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const addBox = (parent: THREE.Group, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const mesh = new THREE.Mesh(unitBox, material);
      mesh.position.set(x, y, z);
      mesh.scale.set(w, h, d);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const addSite = (site: (typeof this.layout.portSites)[number], name: string) => {
      const siteGroup = new THREE.Group();
      siteGroup.name = `${name}-${site.id}`;
      siteGroup.position.set(site.x, 0, site.z);
      siteGroup.rotation.y = -site.rotation;
      siteGroup.userData.siteId = site.id;
      group.add(siteGroup);
      return siteGroup;
    };
    const addBuildingBounds = (site: (typeof this.layout.portSites)[number], x: number, z: number, w: number, d: number) => {
      const c = Math.cos(site.rotation);
      const s = Math.sin(site.rotation);
      const worldX = site.x + x * c - z * s;
      const worldZ = site.z + x * s + z * c;
      const ex = Math.abs(c) * w / 2 + Math.abs(s) * d / 2;
      const ez = Math.abs(s) * w / 2 + Math.abs(c) * d / 2;
      this.buildings.push({ minX: worldX - ex, maxX: worldX + ex, minZ: worldZ - ez, maxZ: worldZ + ez });
    };

    for (const [siteIndex, site] of this.layout.portSites.entries()) {
      if (site.kind === "warehouse") {
        const place = addSite(site, "warehouse");
        const width = site.width * 0.9;
        const depth = site.depth * 0.82;
        const height = 11;
        addBox(place, cranePaint, 0, height / 2, 0, width, height, depth);
        const roof = new THREE.Mesh(warehouseRoof, roofMat);
        roof.position.y = height;
        roof.scale.set(width + 1.8, 3.05, depth + 1.4);
        place.add(roof);
        addBox(place, steelMat, 0, height - 0.3, -depth * 0.32, width * 0.82, 0.32, 0.48);
        for (const x of [-0.28, 0, 0.28]) {
          const doorX = x * width;
          const faceZ = depth / 2 + 0.08;
          addBox(place, doorMat, doorX, 3.05, faceZ, 4.5, 5.5, 0.16);
          for (const side of [-1, 1]) addBox(place, trimMat, doorX + side * 2.4, 3.05, faceZ + 0.12, 0.18, 6, 0.16);
          addBox(place, trimMat, doorX, 6.05, faceZ + 0.12, 4.9, 0.2, 0.16);
          addBox(place, trimMat, doorX, 6.55, faceZ + 0.26, 0.8, 0.12, 0.22);
        }
        for (const x of [-width * 0.36, width * 0.36]) {
          addBox(place, roofMat, x, height + 1.5, -depth * 0.18, 2.4, 1.4, 2.6);
          const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffbd55 }));
          beacon.position.set(x, height + 2.35, depth * 0.2);
          place.add(beacon);
        }
        addBuildingBounds(site, 0, 0, width, depth);
        stats.warehouses++;
        continue;
      }

      if (site.kind === "container-row") {
        const place = addSite(site, "container-row");
        const fallback = new THREE.Group();
        place.add(fallback);
        for (const y of [1.4, 4.2]) addBox(fallback, containerMat, 0, y, 0, site.width, 2.8, site.depth);
        this.addBuildingCollider(site.x, site.z, site.width, site.depth, site.rotation);
        terminalRows.push({ place, fallback, width: site.width, depth: site.depth });
        stats.containerStacks++;
        stats.containerInstances += 2;
        continue;
      }

      if (site.kind === "container-yard") {
        const place = addSite(site, "container-yard");
        const containerW = 9.2;
        const containerD = 3.2;
        const containerH = 2.8;
        const cols = Math.max(2, Math.floor((site.width - 2) / 9.5));
        const rows = Math.max(2, Math.floor((site.depth - 2) / 4.2));
        const positions: { x: number; z: number; level: number; color: number }[] = [];
        for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
          const x = (col - (cols - 1) / 2) * ((site.width - 3) / cols);
          const z = (row - (rows - 1) / 2) * ((site.depth - 2) / rows);
          const levels = (row + col + siteIndex) % 3 === 0 ? 2 : 1;
          for (let level = 0; level < levels; level++) {
            positions.push({ x, z, level, color: containerPaint[(row * cols + col + siteIndex) % containerPaint.length] });
          }
          addBuildingBounds(site, x, z, containerW, containerD);
        }
        const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), containerMat, positions.length);
        positions.forEach((item, i) => {
          matrix.compose(new THREE.Vector3(item.x, item.level * containerH + containerH / 2, item.z), rotation.identity(), new THREE.Vector3(containerW, containerH, containerD));
          instanced.setMatrixAt(i, matrix);
          tint.setHex(item.color);
          instanced.setColorAt(i, tint);
        });
        instanced.castShadow = true;
        instanced.receiveShadow = true;
        place.add(instanced);
        stats.containerStacks++;
        stats.containerInstances += positions.length;
        continue;
      }

      if (site.kind === "tank-farm") {
        const place = addSite(site, "fuel-tank-farm");
        const radius = 3.1;
        const height = 8.8;
        const tank = new THREE.CylinderGeometry(radius, radius, height, 20);
        const lid = new THREE.CylinderGeometry(radius, radius, 0.48, 20);
        const band = new THREE.TorusGeometry(radius + 0.04, 0.16, 6, 20);
        for (const x of [-7, 0, 7]) {
          const body = new THREE.Mesh(tank, tankMat);
          body.position.set(x, height / 2, 0);
          body.castShadow = true;
          place.add(body);
          const top = new THREE.Mesh(lid, steelMat);
          top.position.set(x, height + 0.18, 0);
          place.add(top);
          const stripe = new THREE.Mesh(band, tankBandMat);
          stripe.rotation.x = Math.PI / 2;
          stripe.position.set(x, 2.2, 0);
          place.add(stripe);
          addBox(place, steelMat, x + 1.1, height + 0.9, -0.9, 0.45, 1.8, 0.45);
          addBuildingBounds(site, x, 0, radius * 2, radius * 2);
        }
        stats.tankFarms++;
        continue;
      }

      if (site.kind === "pier") {
        const place = addSite(site, "cargo-pier");
        const deckMat = new THREE.MeshStandardMaterial({ color: 0x59676b, roughness: 0.88, metalness: 0.12 });
        addBox(place, deckMat, 0, -0.37, 0, site.width, 0.85, site.depth);
        place.add(this.buildRoadDeck(site));
        const pylonGeo = new THREE.CylinderGeometry(0.5, 0.7, 5.8, 8);
        const pylons = Math.max(3, Math.floor(site.depth / 12));
        for (let i = 0; i <= pylons; i++) {
          const z = -site.depth / 2 + 2 + (site.depth - 4) * i / pylons;
          for (const x of [-site.width * 0.38, site.width * 0.38]) {
            const pylon = new THREE.Mesh(pylonGeo, steelMat);
            pylon.position.set(x, -2.9, z);
            place.add(pylon);
          }
          if (i === 0 || i === pylons) {
            for (const side of [-1, 1]) {
              const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.9, 8), trimMat);
              bollard.position.set(side * (site.width * 0.38), ROAD_DECK_Y + 0.45, z);
              place.add(bollard);
            }
          }
        }
        for (const x of [-site.width / 2 + 0.5, site.width / 2 - 0.5]) {
          addBox(place, trimMat, x, ROAD_DECK_Y + 0.015, 0, 0.24, 0.03, site.depth * 0.92);
        }
        if (site.id === "east-loading-pier") {
          const apron = new THREE.Group();
          apron.name = "east-loading-apron-markings";
          place.add(apron);
          const paint = new THREE.MeshBasicMaterial({ color: 0xd8bc80 });
          const deckHeight = ROAD_DECK_Y + 0.023;
          for (const side of [-1, 1]) {
            addBox(apron, paint, side * 7.8, deckHeight, 3, 0.18, 0.018, 19);
            const x = side * 10;
            for (const z of [-5, 6, 12]) {
              addBox(apron, trimMat, x, 0.38, z, 0.18, 0.76, 0.18);
              addBox(apron, paint, x, 0.8, z, 0.28, 0.13, 0.27);
              addBuildingBounds(site, x, z, 0.28, 0.27);
            }
          }
          addBox(apron, paint, 0, deckHeight, 9.5, 15.6, 0.018, 0.25);
        }
        stats.piers++;
        continue;
      }

      if (site.kind === "cargo-ship") {
        const place = addSite(site, "cargo-ship");
        const hullShape = new THREE.Shape();
        hullShape.moveTo(-site.width * 0.48, -site.depth * 0.42);
        hullShape.lineTo(site.width * 0.3, -site.depth * 0.42);
        hullShape.lineTo(site.width * 0.5, 0);
        hullShape.lineTo(site.width * 0.3, site.depth * 0.42);
        hullShape.lineTo(-site.width * 0.48, site.depth * 0.42);
        hullShape.closePath();
        const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 2.6, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.35, bevelThickness: 0.24 });
        hullGeo.rotateX(-Math.PI / 2);
        const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: 0x273c4d, roughness: 0.42, metalness: 0.54 }));
        hull.position.y = -1.2;
        hull.castShadow = true;
        place.add(hull);
        addBox(place, roofMat, -site.width * 0.05, 1.55, 0, site.width * 0.74, 0.5, site.depth * 0.64);
        const shipContainerGeo = new THREE.BoxGeometry(1, 1, 1);
        const shipContainerMat = new THREE.MeshStandardMaterial({ color: 0xc44d3b, roughness: 0.72, metalness: 0.32, map: this.makeContainerTexture() });
        for (const x of [-site.width * 0.2, 0, site.width * 0.2]) for (const z of [-site.depth * 0.17, site.depth * 0.17]) {
          const cargo = new THREE.Mesh(shipContainerGeo, shipContainerMat);
          cargo.position.set(x, 3.25, z);
          cargo.scale.set(site.width * 0.17, 3, site.depth * 0.27);
          cargo.castShadow = true;
          place.add(cargo);
        }
        addBox(place, cranePaint, -site.width * 0.28, 4.4, 0, site.width * 0.16, 5.5, site.depth * 0.72);
        addBox(place, doorMat, -site.width * 0.195, 4.5, site.depth * 0.37, 0.18, 3.7, site.depth * 0.32);
        addBox(place, steelMat, -site.width * 0.31, 7.4, 0, 0.7, 1.1, 0.7);
        for (const [x, color] of [[-site.width * 0.38, 0xff433d], [site.width * 0.42, 0x55ffb7]] as const) {
          const light = new THREE.Mesh(new THREE.SphereGeometry(0.48, 8, 6), new THREE.MeshBasicMaterial({ color }));
          light.position.set(x, 4.8, 0);
          place.add(light);
        }
        stats.cargoShips++;
      }
    }
    if (terminalRows.length) {
      void loadGlbModel(terminalContainerUrl, { noseRotY: 0, targetLength: 1 }).then(({ root, size }) => {
        if (!this.group.getObjectByName(group.name)) {
          root.traverse((node) => {
            if (!(node instanceof THREE.Mesh)) return;
            node.geometry.dispose();
            const material = node.material as THREE.MeshStandardMaterial;
            material.map?.dispose();
            material.dispose();
          });
          return;
        }
        root.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          node.castShadow = true;
          node.receiveShadow = true;
        });
        for (const { place, fallback, width, depth } of terminalRows) {
          for (const y of [0, 2.8]) {
            const container = root.clone(true);
            container.name = "kenney-terminal-container";
            container.scale.multiply(new THREE.Vector3(width / size.x, 2.8 / size.y, depth / size.z));
            container.position.y = y;
            place.add(container);
          }
          fallback.visible = false;
        }
      }).catch(() => { /* Keep the same solid footprints when the visual asset is unavailable. */ });
    }
    group.userData.portStats = stats;
    return group;
  }

  private buildPortCranes(): THREE.Group {
    const group = new THREE.Group();
    group.name = "port-gantry-cranes";
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xffa63d, emissive: 0x75340b, emissiveIntensity: 0.36, roughness: 0.54, metalness: 0.38 });
    const braceMat = new THREE.MeshStandardMaterial({ color: 0x29363a, roughness: 0.52, metalness: 0.46 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffcc68 });
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    let craneCount = 0;
    for (const site of this.layout.portSites.filter(({ kind }) => kind === "gantry-crane")) {
      const crane = new THREE.Group();
      crane.name = `gantry-crane-${site.id}`;
      crane.position.set(site.x, 0, site.z);
      crane.rotation.y = -site.rotation;
      crane.userData.siteId = site.id;
      group.add(crane);
      const w = site.width;
      const d = site.depth;
      const h = 16;
      const addBeam = (x: number, y: number, z: number, width: number, height: number, depth: number, material: THREE.Material = frameMat, zRotation = 0) => {
        const mesh = new THREE.Mesh(unitBox, material);
        mesh.position.set(x, y, z);
        mesh.scale.set(width, height, depth);
        mesh.rotation.z = zRotation;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        crane.add(mesh);
        return mesh;
      };
      for (const support of gantrySupports(site)) {
        addBeam(support.localX, h / 2, support.localZ, 1.25, h, 1.1);
        addBeam(support.localX, 1.1, support.localZ, support.width, 0.7, support.depth, braceMat);
        this.addBuildingCollider(support.x, support.z, support.width, support.depth, support.rotation);
      }
      for (const z of [-d * 0.38, d * 0.38]) {
        addBeam(0, h, z, w + 3.2, 1.4, 1.5);
        addBeam(0, h - 1.25, z, w + 3.2, 0.42, 2.1, braceMat);
        addBeam(0, h - 0.58, z + Math.sign(z) * 0.8, w * 0.72, 0.16, 0.12, lightMat);
      }
      for (const x of [-w * 0.42, w * 0.42]) addBeam(x, h - 0.15, 0, 1.3, 1.4, d * 0.9);
      addBeam(0, h - 2.1, 0, 6.6, 1.2, 5.8, braceMat);
      addBeam(0, h - 2.85, 0, 4.7, 0.55, 4.2, frameMat);
      for (const x of [-1.35, 1.35]) addBeam(x, h - 6.8, 0, 0.2, 10, 0.2, braceMat);
      addBeam(0, h - 11.6, 0, 8, 0.45, 3.2, frameMat);
      for (const [x, color] of [[-w * 0.42, 0xff463c], [w * 0.42, 0x52ffbd]] as const) {
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ color }));
        lamp.position.set(x, h + 1.15, 0);
        crane.add(lamp);
      }
      if (site.id === "east-terminal-entry" || site.id === "east-gantry-crane") {
        const sign = this.buildTerminalSign(site.id === "east-terminal-entry" ? "ТЕРМИНАЛ 03  ↑" : "ПРИЧАЛ 03");
        // Keep the approach board beside the route marker in the chase camera.
        const entry = site.id === "east-terminal-entry";
        sign.position.set(entry ? w * 0.24 : 0, h - (entry ? 5 : 2.1), -d * 0.38 - 0.84);
        crane.add(sign);
      }
      craneCount++;
    }
    group.userData.gantryCranes = craneCount;
    return group;
  }

  private buildTerminalSign(label: string): THREE.Mesh {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#18232b";
    context.fillRect(0, 0, 256, 64);
    context.strokeStyle = "#e7af60";
    context.lineWidth = 3;
    context.strokeRect(4, 4, 248, 56);
    context.font = "bold 28px sans-serif";
    context.fillStyle = "#fff1d2";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, 128, 33);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), new THREE.MeshBasicMaterial({ map }));
    sign.name = "east-terminal-wayfinding";
    sign.rotation.y = Math.PI;
    return sign;
  }

  private makeContainerTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#d8dcda";
    ctx.fillRect(0, 0, 128, 64);
    for (let x = 3; x < 128; x += 7) {
      ctx.fillStyle = "rgba(18,28,34,0.24)";
      ctx.fillRect(x, 0, 2, 64);
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(x + 2, 0, 1, 64);
    }
    ctx.fillStyle = "rgba(12,20,26,0.68)";
    ctx.fillRect(7, 48, 50, 9);
    ctx.fillStyle = "#f5edda";
    ctx.font = "bold 7px sans-serif";
    ctx.fillText("YOKOHAMA · CARGO", 10, 55);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  private makeWarehouseTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#69777c";
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 5; y < 128; y += 8) {
      ctx.fillStyle = "rgba(230,238,235,0.11)";
      ctx.fillRect(0, y, 128, 2);
    }
    ctx.fillStyle = "#26333a";
    ctx.fillRect(28, 48, 72, 72);
    ctx.strokeStyle = "#b9c3c0";
    ctx.lineWidth = 2;
    for (let y = 55; y < 118; y += 9) {
      ctx.beginPath();
      ctx.moveTo(31, y);
      ctx.lineTo(97, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#e5b64d";
    ctx.fillRect(5, 15, 21, 7);
    ctx.fillStyle = "#f5edda";
    ctx.font = "bold 7px sans-serif";
    ctx.fillText("DOCK 86", 5, 32);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  /** drop loaded mid-rise models onto the reserved spots (call once, after assets load) */
  setHeroBuildings(model: THREE.Group, modelSize: THREE.Vector3): void {
    const rng = mulberry32(4242);
    this.clearHeroBuildings();
    if (!this.heroSpots.length) return;
    this.heroBuildings.name = "tokyo-midrise-models";
    const hidden = new THREE.Matrix4().makeScale(1e-4, 1e-4, 1e-4).setPosition(0, -20, 0);
    if(this.visibility){
      this.visibility.update(new THREE.PerspectiveCamera(),true);
      this.visibility=undefined;
    }
    for (const { mesh, index } of this.heroFallbacks) {
      mesh.setMatrixAt(index, hidden);
      mesh.instanceMatrix.needsUpdate = true;
    }
    const transforms = this.heroSpots.map(s => {
      const placement = new THREE.Object3D();
      const fit = Math.min(
        (s.h * 1.05) / modelSize.y,
        (s.w * 0.94) / modelSize.x,
        (s.d * 0.94) / modelSize.z
      );
      placement.scale.setScalar(fit);
      placement.position.set(s.x, 0, s.z);
      placement.rotation.y = Math.floor(rng() * 4) * (Math.PI / 2);
      placement.updateMatrix();
      return placement.matrix;
    });
    model.updateMatrixWorld(true);
    model.traverseVisible(node => {
      if (!(node instanceof THREE.Mesh)) return;
      const buildings = new THREE.InstancedMesh(node.geometry, node.material, transforms.length);
      const matrix = new THREE.Matrix4();
      transforms.forEach((transform, index) => {
        buildings.setMatrixAt(index, matrix.multiplyMatrices(transform, node.matrixWorld));
      });
      this.heroBuildings.add(buildings);
    });
    this.group.add(this.heroBuildings);
  }

  private clearHeroBuildings(): void {
    // The world owns the instance buffers. The model library owns geometry and materials.
    for (const mesh of this.heroBuildings.children) {
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    }
    this.heroBuildings.clear();
  }

  dispose(): void {
    this.heroBuildings.removeFromParent();
    this.clearHeroBuildings();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    this.group.traverse((node) => {
      if (node instanceof THREE.InstancedMesh) node.dispose();
      const mesh = node as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      if (!mesh.material) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        materials.add(material);
      }
    });
    for (const material of materials) {
      for (const property of Object.values(material)) {
        if (property instanceof THREE.Texture) textures.add(property);
      }
      material.dispose();
    }
    for (const texture of textures) texture.dispose();
    for (const geometry of geometries) geometry.dispose();
    this.pavement.dispose();
    this.group.clear();
  }

  heroCount(): number {
    return this.heroSpots.length;
  }

  buildingCount(): number {
    return this.buildingSites.length;
  }

  /** Reserve the authored sign boards, shelter and arch supports, including
   * instanced details. Ignore flat paint and keep the driving surface intact. */
  private addStreetDetails(group: THREE.Group) {
    group.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4(), bounds = new THREE.Box3();
    group.traverse(mesh => {
      if (!(mesh instanceof THREE.Mesh)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const count = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
      for (let i = 0; i < count; i++) {
        if (mesh instanceof THREE.InstancedMesh) {
          mesh.getMatrixAt(i, matrix);
          matrix.premultiply(mesh.matrixWorld);
        } else matrix.copy(mesh.matrixWorld);
        const { min, max } = bounds.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix);
        if (max.y - min.y < 0.1) continue;
        this.scenery.block({ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2,
          width: max.x - min.x, depth: max.z - min.z, rotation: 0 });
      }
    });
    this.group.add(group);
  }

  private buildStreetProps(): THREE.Group {
    const g = new THREE.Group();
    const rng = mulberry32(31337);
    // Lamp poles and emissive fixtures share two instanced batches.
    const height = this.mapId === "spb" ? 4.6 : this.mapId === "sochi" ? 5.3 : 6.5;
    const poleGeo = new THREE.CylinderGeometry(0.10, this.mapId === "spb" ? 0.25 : 0.17, height, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: this.mapId === "sochi" ? 0xa8a8a0 : 0x353b40 });
    const tipGeo = this.mapId === "tokyo" ? new THREE.SphereGeometry(0.42, 8, 6)
      : new THREE.CylinderGeometry(0.19, 0.33, 0.61, this.mapId === "spb" ? 4 : 6);
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0xffd9a0,
      emissive: 0xffc070,
      emissiveIntensity: 2.4,
    });
    const positions: SceneryPost[] = [];
    for (const road of this.layout.roads) for (let i = 0; i < road.points.length - 1; i++) {
      if (road.elevations?.[i] || road.elevations?.[i + 1]) continue;
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz) || 1;
      const count = Math.floor(length / 17);
      for (let j = 1; j <= count; j++) {
        if (rng() < 0.12) continue;
        const along = length * j / (count + 1);
        const side = j % 2 === 0 ? 1 : -1;
        // Try the opposite verge and a short shift before dropping a lamp.
        search: for (const shift of [0, -4, 4]) for (const sign of [side, -side]) {
          const offset = (road.width / 2 + 1.85) * sign;
          const x = a.x + (dx * (along + shift) - dz * offset) / length;
          const z = a.z + (dz * (along + shift) + dx * offset) / length;
          const lamp = this.scenery.place("lamp", x, z, height + 0.35);
          if (!lamp) continue;
          positions.push(lamp);
          break search;
        }
      }
    }
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, positions.length);
    const tips = new THREE.InstancedMesh(tipGeo, tipMat, positions.length);
    this.streetLights = new SceneryLamps(poles, tips, positions, height, this.scenery);
    tips.layers.enable(REFLECTED);
    g.add(poles, tips, lampGlow(tips));

    if (this.mapId === "tokyo") {
      // Neon signs belong to the downtown skyline, not the cargo terminal.
      const signTex = this.makeNeonTexture();
      for (let k = 0; k < 22; k++) {
        const b = this.buildings[Math.floor(rng() * this.buildingSites.length)];
        if (!b) continue;
        const hue = rng();
        const color = new THREE.Color().setHSL(hue, 1, 0.6);
        const mat = new THREE.MeshBasicMaterial({
          map: signTex,
          transparent: true,
          opacity: 0.9,
          color,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const w = 3 + rng() * 3;
        const h = w * 2;
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
        const side = Math.floor(rng() * 4);
        const y = 5 + rng() * 12;
        if (side === 0) {
          sign.position.set((b.minX + b.maxX) / 2, y, b.minZ - 0.15);
        } else if (side === 1) {
          sign.position.set((b.minX + b.maxX) / 2, y, b.maxZ + 0.15);
        } else if (side === 2) {
          sign.position.set(b.minX - 0.15, y, (b.minZ + b.maxZ) / 2);
          sign.rotation.y = -Math.PI / 2;
        } else {
          sign.position.set(b.maxX + 0.15, y, (b.minZ + b.maxZ) / 2);
          sign.rotation.y = Math.PI / 2;
        }
        g.add(sign);
      }
    }
    return g;
  }

  private makeNeonTexture(): THREE.CanvasTexture {
    const cv = document.createElement("canvas");
    cv.width = 64;
    cv.height = 128;
    const g = cv.getContext("2d")!;
    g.clearRect(0, 0, 64, 128);
    g.strokeStyle = "#ffffff";
    g.lineWidth = 3;
    g.strokeRect(4, 4, 56, 120);
    // glyph-like strokes
    const rng = mulberry32(555);
    for (let i = 0; i < 4; i++) {
      const y = 16 + i * 26;
      g.beginPath();
      g.moveTo(14 + rng() * 8, y);
      g.lineTo(50 - rng() * 8, y);
      g.moveTo(20 + rng() * 10, y + 4);
      g.lineTo(20 + rng() * 10, y + 18);
      if (rng() < 0.7) {
        g.moveTo(14, y + 12 + rng() * 6);
        g.lineTo(50, y + 12 + rng() * 6);
      }
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // ---------- city dressing: neon / signs / road signs ----------

  private static readonly NEON = [0xff2d95, 0x00e5ff, 0x22ff88, 0xffd24a, 0xb14aff];

  private isHeroSpot(b: AABB): boolean {
    for (const h of this.heroAABBs)
      if (b.minX === h.minX && b.minZ === h.minZ) return true;
    return false;
  }

  /** stroke-cluster glyphs, drawn by hand so no font/CJK support is needed */
  private drawGlyphStrokes(
    g: CanvasRenderingContext2D,
    rng: () => number,
    x: number,
    y: number,
    w: number,
    h: number
  ): void {
    g.save();
    g.translate(x, y);
    g.lineWidth = Math.max(2, w * 0.09);
    g.lineCap = "round";
    const cols = Math.max(1, Math.round(w / 26));
    for (let c = 0; c < cols; c++) {
      const cw = w / cols;
      const ox = c * cw + cw * 0.18;
      const iw = cw * 0.64;
      const n = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < n; k++) {
        const yy = h * (0.12 + 0.76 * rng());
        g.beginPath();
        g.moveTo(ox, yy);
        g.lineTo(ox + iw * (0.5 + rng() * 0.5), yy);
        g.stroke();
        if (rng() < 0.65) {
          const xx = ox + iw * rng();
          g.beginPath();
          g.moveTo(xx, yy + 2);
          g.lineTo(xx, yy + h * (0.1 + rng() * 0.18));
          g.stroke();
        }
      }
    }
    g.restore();
  }

  /** vertical blade sign face (128x256) */
  private makeBladeTexture(kind: number): THREE.CanvasTexture {
    const cv = document.createElement("canvas");
    cv.width = 128;
    cv.height = 256;
    const g = cv.getContext("2d")!;
    const rng = mulberry32(6000 + kind * 77);
    g.strokeStyle = "#ffffff";
    g.fillStyle = "#ffffff";
    // rounded frame
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(7, 7, 114, 242, 14);
    g.stroke();
    if (kind === 0) {
      // steaming bowl
      g.beginPath();
      g.arc(64, 150, 30, 0, Math.PI);
      g.stroke();
      g.beginPath();
      g.moveTo(30, 150);
      g.lineTo(98, 150);
      g.stroke();
      for (const sx of [-16, 0, 16]) {
        g.beginPath();
        g.moveTo(64 + sx, 128);
        g.quadraticCurveTo(64 + sx + 8, 108, 64 + sx, 88);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(42, 108);
      g.lineTo(86, 108);
      g.stroke();
    } else if (kind === 1) {
      // bottle
      g.beginPath();
      g.moveTo(56, 60);
    g.lineTo(56, 96);
        g.lineTo(44, 116);
        g.lineTo(44, 200);
        g.lineTo(84, 200);
        g.lineTo(84, 116);
        g.lineTo(72, 96);
        g.lineTo(72, 60);
        g.closePath();
        g.stroke();
      g.beginPath();
      g.moveTo(44, 150);
      g.lineTo(84, 150);
      g.stroke();
    } else if (kind === 2) {
      g.font = "900 64px sans-serif";
      g.textAlign = "center";
      g.fillText("24H", 64, 128);
      g.font = "900 34px sans-serif";
      g.fillText("OPEN", 64, 178);
    } else {
      // music note
      g.beginPath();
      g.ellipse(52, 186, 16, 12, -0.3, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(66, 182);
      g.lineTo(66, 84);
      g.lineTo(96, 96);
      g.stroke();
    }
    this.drawGlyphStrokes(g, rng, 24, 208, 80, 36);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** projecting vertical neon signs on building walls, plus a few flickering ones */
  private buildBladeSigns(): THREE.Group {
    const g = new THREE.Group();
    const rng = mulberry32(80808);
    const geo = new THREE.PlaneGeometry(1.15, 3.6);
    const kinds = [0, 1, 2, 3].map((k) => this.makeBladeTexture(k));
    const perKind: THREE.Matrix4[][] = [[], [], [], []];
    const placements: { x: number; z: number; ry: number; y: number }[] = [];
    for (let index = 0; index < this.buildingSites.length; index++) {
      const b = this.buildings[index];
      if (this.isHeroSpot(b) || rng() < 0.42) continue;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      const cands = [
        { d: this.nearestRoadDist(b.minX - 0.5, cz), x: b.minX - 0.5, z: cz, ry: -Math.PI / 2 },
        { d: this.nearestRoadDist(b.maxX + 0.5, cz), x: b.maxX + 0.5, z: cz, ry: Math.PI / 2 },
        { d: this.nearestRoadDist(cx, b.minZ - 0.5), x: cx, z: b.minZ - 0.5, ry: Math.PI },
        { d: this.nearestRoadDist(cx, b.maxZ + 0.5), x: cx, z: b.maxZ + 0.5, ry: 0 },
      ];
      cands.sort((a, bb) => a.d - bb.d);
      const c = cands[0];
      if (c.d > 11) continue;
      placements.push({ x: c.x, z: c.z, ry: c.ry, y: 3.4 + rng() * 4.6 });
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const col = new THREE.Color();
    for (const p of placements) {
      const k = Math.floor(rng() * 4);
      eul.set(0, p.ry, 0);
      q.setFromEuler(eul);
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1));
      perKind[k].push(m.clone());
    }
    for (let k = 0; k < 4; k++) {
      const list = perKind[k];
      if (!list.length) continue;
      const mat = new THREE.MeshBasicMaterial({
        map: kinds[k],
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((mm, i) => {
        inst.setMatrixAt(i, mm);
        col.setHex(World.NEON[Math.floor(rng() * World.NEON.length)]);
        inst.setColorAt(i, col);
      });
      g.add(inst);
    }
    // individually flickering signs
    for (let i = 0; i < 5 && i < placements.length; i++) {
      const p = placements[Math.floor(rng() * placements.length)];
      const kind = Math.floor(rng() * 4);
      const base = new THREE.Color(
        World.NEON[Math.floor(rng() * World.NEON.length)]
      );
      const mat = new THREE.MeshBasicMaterial({
        map: kinds[kind],
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        color: base.clone(),
      });
      mat.userData.base = base;
      const sign = new THREE.Mesh(geo, mat);
      sign.position.set(p.x, p.y + 0.4, p.z);
      sign.rotation.y = p.ry;
      g.add(sign);
      this.flickerMats.push(mat);
    }
    return g;
  }

  /** vertical kanji-style neon columns (white glyph art, tinted per instance) */
  private makeColumnTexture(): THREE.CanvasTexture {
    const cv = document.createElement("canvas");
    cv.width = 96;
    cv.height = 384;
    const g = cv.getContext("2d")!;
    const rng = mulberry32(5150);
    g.strokeStyle = "#ffffff";
    g.lineCap = "round";
    // stacked signboard cells with a glyph each
    for (let k = 0; k < 4; k++) {
      const y = 8 + k * 94;
      g.lineWidth = 5;
      g.strokeRect(8, y, 80, 82);
      this.drawGlyphStrokes(g, rng, 18, y + 8, 60, 66);
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** tall vertical neon glyph columns on facades + a few flickering */
  private buildNeonColumns(): THREE.Group {
    const g = new THREE.Group();
    const rng = mulberry32(31337);
    const tex = this.makeColumnTexture();
    const geo = new THREE.PlaneGeometry(1.35, 5.4);
    const mats: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const col = new THREE.Color();
    const picked: { x: number; z: number; ry: number; y: number }[] = [];
    for (let index = 0; index < this.buildingSites.length; index++) {
      const b = this.buildings[index];
      if (this.isHeroSpot(b) || rng() < 0.5) continue;
      const cx = (b.minX + b.maxX) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      const cands = [
        { d: this.nearestRoadDist(b.minX - 0.45, cz), x: b.minX - 0.45, z: cz, ry: -Math.PI / 2 },
        { d: this.nearestRoadDist(b.maxX + 0.45, cz), x: b.maxX + 0.45, z: cz, ry: Math.PI / 2 },
        { d: this.nearestRoadDist(cx, b.minZ - 0.45), x: cx, z: b.minZ - 0.45, ry: Math.PI },
        { d: this.nearestRoadDist(cx, b.maxZ + 0.45), x: cx, z: b.maxZ + 0.45, ry: 0 },
      ];
      cands.sort((a, bb) => a.d - bb.d);
      const c = cands[0];
      if (c.d > 11) continue;
      const y = 4.6 + rng() * 6.5;
      eul.set(0, c.ry, 0);
      q.setFromEuler(eul);
      m.compose(new THREE.Vector3(c.x, y, c.z), q, new THREE.Vector3(1, 1, 1));
      mats.push(m.clone());
      picked.push({ x: c.x, z: c.z, ry: c.ry, y });
    }
    if (mats.length) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const inst = new THREE.InstancedMesh(geo, mat, mats.length);
      mats.forEach((mm, i) => {
        inst.setMatrixAt(i, mm);
        col.setHex(World.NEON[Math.floor(rng() * World.NEON.length)]);
        inst.setColorAt(i, col);
      });
      g.add(inst);
    }
    // flickering columns
    for (let i = 0; i < 4 && i < picked.length; i++) {
      const p = picked[Math.floor(rng() * picked.length)];
      const base = new THREE.Color(World.NEON[Math.floor(rng() * World.NEON.length)]);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        color: base.clone(),
      });
      mat.userData.base = base;
      const sign = new THREE.Mesh(geo, mat);
      sign.position.set(p.x, p.y + 1.2, p.z);
      sign.rotation.y = p.ry;
      g.add(sign);
      this.flickerMats.push(mat);
    }
    return g;
  }

  /** scrolling text texture for rooftop billboards */
  private makeBillboardTexture(seed: number): THREE.CanvasTexture {
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 128;
    const g = cv.getContext("2d")!;
    const rng = mulberry32(seed);
    g.fillStyle = "#0a0616";
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = "#ffffff";
    g.fillStyle = "#ffffff";
    this.drawGlyphStrokes(g, rng, 10, 14, 236, 44);
    g.font = "900 30px sans-serif";
    g.textAlign = "center";
    g.fillText(seed % 2 ? "DRIFT 86" : "NIGHT CITY", 128, 96);
    g.strokeRect(4, 4, 248, 120);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    return tex;
  }

  /** bright rooftop billboards on the tallest buildings */
  private buildBillboards(): THREE.Group {
    const g = new THREE.Group();
    const rng = mulberry32(515151);
    const texA = this.makeBillboardTexture(11);
    const texB = this.makeBillboardTexture(22);
    this.billboardTex.push(texA, texB);
    const boardGeo = new THREE.PlaneGeometry(9, 4.5);
    const legGeo = new THREE.BoxGeometry(0.25, 2.6, 0.25);
    const legMat = new THREE.MeshStandardMaterial({ color: 0x2a3040 });
    const spots = [...this.roofSpots].sort(() => rng() - 0.5).slice(0, 6);
    spots.forEach((s, i) => {
      const grp = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        map: i % 2 ? texA : texB,
        side: THREE.DoubleSide,
        fog: false,
      });
      const board = new THREE.Mesh(boardGeo, mat);
      board.position.y = 3.4;
      grp.add(board);
      for (const lx of [-3.4, 3.4]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(lx, 1.3, 0);
        grp.add(leg);
      }
      grp.position.set(s.x, s.h, s.z);
      grp.rotation.y = Math.floor(rng() * 4) * (Math.PI / 2);
      g.add(grp);
    });
    return g;
  }

  /** neon edge strips on building corners and rooflines */
  private buildNeonStrips(): THREE.Group {
    const g = new THREE.Group();
    const rng = mulberry32(919191);
    const mats: { m: THREE.Matrix4; c: number }[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const position = new THREE.Vector3(), size = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const [index, site] of this.buildingSites.entries()) {
      if (this.heroAABBs.includes(this.buildings[index]) || rng() < 0.73) continue;
      q.setFromAxisAngle(up, cityBuildingMeshYaw(site.rotation));
      const width = site.width * TOKYO_TOWER_WIDTH[site.variant];
      const depth = site.depth * TOKYO_TOWER_WIDTH[site.variant];
      const color = World.NEON[Math.floor(rng() * World.NEON.length)];
      const side = rng() < 0.5 ? -1 : 1;
      const append = (x: number, y: number, z: number, w: number, h: number, d: number) => {
        position.set(x, y, z).applyQuaternion(q);
        position.x += site.x;
        position.z += site.z;
        m.compose(position, q, size.set(w, h, d));
        mats.push({ m: m.clone(), c: color });
      };
      for (const sign of [-1, 1]) append(sign * width / 2, site.height * 0.535, side * depth / 2, 0.12, site.height * 0.67, 0.12);
      append(0, site.height * 0.87, side * depth / 2, width, 0.12, 0.12);
    }
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({});
    const inst = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((e, i) => {
      inst.setMatrixAt(i, e.m);
      col.setHex(e.c);
      inst.setColorAt(i, col);
    });
    g.add(inst);
    return g;
  }

  /** Japanese-style direction guide sign face (256x128) */
  private makeGuideTexture(dir: "left" | "right" | "up"): THREE.CanvasTexture {
    const cv = document.createElement("canvas");
    cv.width = 256;
    cv.height = 128;
    const g = cv.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, "#1557b0");
    grad.addColorStop(1, "#0d3a8a");
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(2, 2, 252, 124, 18);
    g.fill();
    g.strokeStyle = "#ffffff";
    g.lineWidth = 5;
    g.beginPath();
    g.roundRect(6, 6, 244, 116, 14);
    g.stroke();
    // white arrow
    g.fillStyle = "#ffffff";
    g.save();
    g.translate(150, 64);
    if (dir === "left") g.rotate(Math.PI);
    else if (dir === "up") g.rotate(-Math.PI / 2);
    g.beginPath();
    g.moveTo(52, 0);
    g.lineTo(18, -26);
    g.lineTo(18, -10);
    g.lineTo(-52, -10);
    g.lineTo(-52, 10);
    g.lineTo(18, 10);
    g.lineTo(18, 26);
    g.closePath();
    g.fill();
    g.restore();
    // destination glyph strokes + route number
    g.strokeStyle = "#ffffff";
    const rng = mulberry32(dir === "left" ? 31 : dir === "right" ? 32 : 33);
    this.drawGlyphStrokes(g, rng, 20, 30, 66, 66);
    g.font = "900 26px sans-serif";
    g.textAlign = "center";
    g.fillStyle = "#0d3a8a";
    g.fillStyle = "#ffffff";
    g.fillText(dir === "left" ? "R 17" : dir === "right" ? "R 58" : "R 86", 58, 112);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** direction guide signs on light poles + chevron boards on the other corners */
  private buildRoadSigns(): THREE.Group {
    const g = new THREE.Group();
    const guideGeo = new THREE.PlaneGeometry(1.7, 0.85);
    const kinds = {
      left: this.makeGuideTexture("left"),
      right: this.makeGuideTexture("right"),
      up: this.makeGuideTexture("up"),
    } as const;
    const per: Record<"left" | "right" | "up", THREE.Matrix4[]> = {
      left: [],
      right: [],
      up: [],
    };
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const dirs = ["left", "right", "up"] as const;
    let k = 0;
    for (const [index, { x: cx, z: cz }] of this.layout.signalJunctions.entries()) {
        const corner = this.signalCorners[index];
        if (!corner) continue;
        const { x: px, z: pz } = corner;
        // guide sign for the x-road, mounted on the light pole below the heads
        const d1 = dirs[k % 3];
        k++;
        eul.set(0, Math.PI / 2, 0);
        q.setFromEuler(eul);
        m.compose(new THREE.Vector3(px, 4.6, pz - Math.sign(pz - cz) * 0.3), q, new THREE.Vector3(1, 1, 1));
        per[d1].push(m.clone());
        // guide sign for the z-road
        const d2 = dirs[k % 3];
        k++;
        eul.set(0, 0, 0);
        q.setFromEuler(eul);
        m.compose(new THREE.Vector3(px - Math.sign(px - cx) * 0.3, 5.5, pz), q, new THREE.Vector3(1, 1, 1));
        per[d2].push(m.clone());
        // chevron boards on the three plain corners
        for (const [sx, sz] of [
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ] as const) {
          if (sx === Math.sign(px - cx) && sz === Math.sign(pz - cz)) continue;
          const x = cx + sx * (ROAD_W / 2 + 1.8);
          const z = cz + sz * (ROAD_W / 2 + 1.8);
          if (!this.scenery.clear("sign", x, z)) continue;
          const yaw = Math.atan2(sx, sz);
          this.scenery.block({ x, z, width: 1.15, depth: 0.1, rotation: -yaw });
          eul.set(0, yaw, 0);
          q.setFromEuler(eul);
          m.compose(new THREE.Vector3(x, 1.15, z), q, new THREE.Vector3(1, 1, 1));
          this.chevronMats.push(m.clone());
        }
    }
    for (const d of dirs) {
      const list = per[d];
      if (!list.length) continue;
      const mat = new THREE.MeshBasicMaterial({
        map: kinds[d],
        side: THREE.DoubleSide,
      });
      const inst = new THREE.InstancedMesh(guideGeo, mat, list.length);
      list.forEach((mm, i) => inst.setMatrixAt(i, mm));
      g.add(inst);
    }
    // chevron instanced mesh
    const chevTex = this.makeChevronTexture();
    const chevGeo = new THREE.PlaneGeometry(1.15, 0.6);
    const chevMat = new THREE.MeshBasicMaterial({
      map: chevTex,
      side: THREE.DoubleSide,
    });
    const chev = new THREE.InstancedMesh(chevGeo, chevMat, this.chevronMats.length);
    this.chevronMats.forEach((mm, i) => chev.setMatrixAt(i, mm));
    g.add(chev);
    return g;
  }

  /** yellow curve-warning chevron board */
  private makeChevronTexture(): THREE.CanvasTexture {
    const cv = document.createElement("canvas");
    cv.width = 128;
    cv.height = 64;
    const g = cv.getContext("2d")!;
    g.fillStyle = "#ffd24a";
    g.fillRect(0, 0, 128, 64);
    g.strokeStyle = "#16181d";
    g.lineWidth = 10;
    g.lineCap = "round";
    for (let x = 18; x < 128; x += 30) {
      g.beginPath();
      g.moveTo(x - 10, 10);
      g.lineTo(x + 10, 32);
      g.lineTo(x - 10, 54);
      g.stroke();
    }
    g.strokeStyle = "#16181d";
    g.lineWidth = 4;
    g.strokeRect(2, 2, 124, 60);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildPuddles(): void {
    const rng = mulberry32(2024);
    const authoredPuddles = this.layout === SOCHI_LAYOUT ? SOCHI_WET_PATCHES
      : this.layout === SPB_LAYOUT ? SPB_WET_PATCHES : undefined;
    if (authoredPuddles) {
      this.puddles.push(...authoredPuddles);
      return;
    }
    for (let k = 0; k < 12; k++) {
      // scatter on road segments
      const road = this.layout.roads[Math.floor(rng() * this.layout.roads.length)];
      const segment = Math.floor(rng() * (road.points.length - 1));
      const a = road.points[segment];
      const b = road.points[segment + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz) || 1;
      const t = rng();
      const off = (rng() - 0.5) * (road.width - 6);
      const x = a.x + dx * t - dz / length * off;
      const z = a.z + dz * t + dx / length * off;
      const r = 2.2 + rng() * 1.8;
      if (this.deckSites.some((site) => circleOrientedRectContact(x, z, r * 1.05, site))) continue;
      this.puddles.push({ x, z, r });
    }
  }

  private buildRamps(): THREE.Group {
    const g = new THREE.Group();
    const rng = mulberry32(9090);
    const footprintLength = RAMP_LENGTH / 2 + RAMP_ARROW_LEAD;
    let guard = 0;
    while (this.mapId !== "krasnodar" && this.layout === cityLayoutFor(this.mapId) && this.ramps.length < 6 && guard++ < 180) {
      const road = this.layout.roads[Math.floor(rng() * this.layout.roads.length)];
      const segment = Math.floor(rng() * (road.points.length - 1));
      const a = road.points[segment];
      const b = road.points[segment + 1];
      const segX = b.x - a.x;
      const segZ = b.z - a.z;
      const segLength = Math.hypot(segX, segZ);
      const along = 0.2 + rng() * 0.6;
      const side = rng() < 0.5 ? -1 : 1;
      if (Math.min(along, 1 - along) * segLength < footprintLength) continue;
      const lane = road.width / 4;
      const width = Math.min(RAMP_MODEL_WIDTH, road.width / 2 - 0.9);
      const x = a.x + segX * along - segZ / segLength * side * lane;
      const z = a.z + segZ * along + segX / segLength * side * lane;
      if (this.ramps.some((ramp) => Math.hypot(ramp.x - x, ramp.z - z) < footprintLength * 2 + 0.8)) continue;
      if (this.deckSites.some((site) => circleOrientedRectContact(x, z, footprintLength + 0.8, site))) continue;
      const dx = -side * segX / segLength;
      const dz = -side * segZ / segLength;
      const footprintWidth = width / 2 + 0.18;
      const { minX, maxX, minZ, maxZ } = this.layout.bounds;
      const obstructsRoad = [-footprintLength, 0, footprintLength].some((length) =>
        [-footprintWidth, 0, footprintWidth].some((lateral) => {
          const px = x + dx * length - dz * lateral;
          const pz = z + dz * length + dx * lateral;
          return px < minX || px > maxX || pz < minZ || pz > maxZ || this.roadIndex.covers(px, pz, 0.8, road);
        }));
      if (obstructsRoad) continue;
      this.ramps.push({ x, z, width, length: RAMP_LENGTH, dx, dz });
    }
    this.ramps.push(...stuntRamps(this.layout.roads));
    if(this.ramps.length) g.add(rampEdges(this.ramps));
    const arrows = buildRampArrows(this.ramps);
    this.rampArrowTexture = arrows.texture;
    g.add(buildRampSurface(this.ramps), arrows.mesh);
    return g;
  }

  /** one traffic-light head: housing + red/yellow/green lenses (lit one glows) */
  private makeLightHead(axis: "x" | "z"): {
    group: THREE.Group;
    mats: THREE.MeshStandardMaterial[];
  } {
    const group = new THREE.Group();
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(axis === "x" ? 0.5 : 0.34, 1.7, axis === "x" ? 0.34 : 0.5),
      new THREE.MeshStandardMaterial({ color: 0x2a3242, roughness: 0.7 })
    );
    group.add(housing);
    const lampGeo = new THREE.SphereGeometry(0.22, 12, 10);
    const off = 0.5; // vertical spacing between lamps
    const mats: THREE.MeshStandardMaterial[] = [];
    const colors = [0xff2233, 0xffcc22, 0x22ff66];
    // lenses bulge out of both faces so the head reads from either direction
    const nudge = axis === "x" ? 0.16 : 0; // along the facing axis
    const nudgeZ = axis === "z" ? 0.16 : 0;
    for (let k = 0; k < 3; k++) {
      const mat = new THREE.MeshStandardMaterial({
        color: colors[k],
        emissive: colors[k],
        emissiveIntensity: 0.22, // dim lens when off
        roughness: 0.35,
      });
      mats.push(mat);
      for (const s of [-1, 1]) {
        const lamp = new THREE.Mesh(lampGeo, mat);
        lamp.position.set(s * nudge, (1 - k) * off, s * nudgeZ);
        group.add(lamp);
      }
    }
    // hoods above each lamp like a real signal head
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x232a38 });
    for (let k = 0; k < 3; k++) {
      const hood = new THREE.Mesh(
        new THREE.BoxGeometry(
          axis === "x" ? 0.56 : 0.3,
          0.1,
          axis === "x" ? 0.3 : 0.56
        ),
        hoodMat
      );
      hood.position.set(0, (1 - k) * off + 0.24, 0);
      group.add(hood);
    }
    return { group, mats };
  }

  private buildLights(): THREE.Group {
    const g = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x39404f });
    const stripThickness = 0.42;
    const stripGeo = new THREE.PlaneGeometry(1, stripThickness);
    this.layout.signalJunctions.forEach(({ x: cx, z: cz }, index) => {
      const corner = this.signalCorner(cx, cz);
      this.signalCorners.push(corner);
      const headX = this.makeLightHead("x");
      const headZ = this.makeLightHead("z");
      if (corner) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.4, 6), poleMat);
        pole.position.set(corner.x, 3.2, corner.z);
        headX.group.position.set(corner.x, 6.7, corner.z - Math.sign(corner.z - cz) * 0.8);
        headZ.group.position.set(corner.x - Math.sign(corner.x - cx) * 0.8, 6.7, corner.z);
        g.add(pole, headX.group, headZ.group);
      }
      const stop = ROAD_W / 2 + 1.6;
      const strips: THREE.MeshBasicMaterial[] = [];
      for (const alongX of [true, false]) for (const sign of [1, -1]) {
        const x = cx + (alongX ? stop * sign : 0);
        const z = cz + (alongX ? 0 : stop * sign);
        const fit = transverseMarking(this.roadIndex, x, z, alongX, stripThickness);
        const sm = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0, depthWrite: false });
        const strip = new THREE.Mesh(stripGeo, sm);
        strip.rotation.x = -Math.PI / 2;
        strip.rotation.z = alongX ? Math.PI / 2 : 0;
        strip.position.set(fit?.x ?? x, 0.04, fit?.z ?? z);
        strip.scale.x = fit?.width ?? 1;
        strip.visible = fit !== null;
        g.add(strip);
        strips.push(sm);
      }
      const light: LightVisual = {
        cx, cz, state: 0,
        timer: (index * 1.7) % ((LIGHT_CYCLE + LIGHT_YELLOW) * 2),
        phaseId: 0, strips, lampsX: headX.mats, lampsZ: headZ.mats,
      };
      this.lights.push(light);
      this.lightGrid.set(`${index}`, light);
    });
    return g;
  }

  private signalCorner(cx: number, cz: number) {
    const base = ROAD_W / 2 + 1.8;
    for (const offset of [base, base + 1.6, base + 3.2, base + 4.8]) {
      for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x = cx + sx * offset;
        const z = cz + sz * offset;
        if (this.scenery.place("signal", x, z, 7.55)) return { x, z };
      }
    }
  }

  private buildMarker(): void {
    this.marker.name = "destination-marker";
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x22ffcc,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.markerBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 2.2, 40, 16, 1, true),
      beamMat
    );
    this.markerBeam.position.y = 20;
    this.marker.add(this.markerBeam);
    this.markerRing = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.1, 32),
      new THREE.MeshBasicMaterial({
        color: 0x22ffcc,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.06;
    this.marker.add(this.markerRing);

    this.markerStopDisk = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({
      color: 0xffc64c, transparent: true, opacity: 0.23, depthWrite: false,
    }));
    this.markerStopDisk.rotation.x = -Math.PI / 2;
    this.markerStopDisk.position.y = 0.045;
    this.marker.add(this.markerStopDisk);

    const sign = document.createElement("canvas");
    sign.width = 256;
    sign.height = 96;
    const label = sign.getContext("2d")!;
    label.fillStyle = "#ffc64c";
    label.beginPath();
    label.moveTo(20, 0);
    label.lineTo(236, 0);
    label.lineTo(256, 20);
    label.lineTo(256, 65);
    label.lineTo(236, 85);
    label.lineTo(144, 85);
    label.lineTo(128, 96);
    label.lineTo(112, 85);
    label.lineTo(20, 85);
    label.lineTo(0, 65);
    label.lineTo(0, 20);
    label.closePath();
    label.fill();
    label.textAlign = "center";
    label.textBaseline = "middle";
    label.font = "900 55px system-ui";
    label.fillStyle = "#221600";
    label.fillText("СТОП", 128, 43);
    const signTexture = new THREE.CanvasTexture(sign);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    this.markerStopSign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture, depthWrite: false }));
    this.markerStopSign.position.y = 4;
    this.markerStopSign.scale.set(6, 2.25, 1);
    this.marker.add(this.markerStopSign);

    const checker = document.createElement("canvas");
    checker.width = 256;
    checker.height = 32;
    const pattern = checker.getContext("2d")!;
    for (let row = 0; row < 2; row++) for (let col = 0; col < 16; col++) {
      pattern.fillStyle = (row + col) % 2 ? "#111927" : "#eefaff";
      pattern.fillRect(col * 16, row * 16, 16, 16);
    }
    const checkerTexture = new THREE.CanvasTexture(checker);
    checkerTexture.colorSpace = THREE.SRGBColorSpace;
    this.markerFinish = new THREE.Mesh(new THREE.PlaneGeometry(1, 1.2), new THREE.MeshBasicMaterial({
      map: checkerTexture,
    }));
    this.markerFinish.rotation.order = "YXZ";
    this.markerFinish.rotation.x = -Math.PI / 2;
    this.markerFinish.position.y = 0.07;
    this.marker.add(this.markerFinish);
    this.marker.visible = false;
  }
}
