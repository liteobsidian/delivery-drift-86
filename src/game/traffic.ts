import * as THREE from "three";
import { ROAD_W, LIGHT_CYCLE, LIGHT_YELLOW } from "./config";
import type { CityPoint, TrafficRoute } from "./map-layouts";
import { roadSupportAt } from "./road-support";
import type { World, LightVisual } from "./world";
import { contactDent, dentPanels, resetPanels } from "./vehicle/dents";
import { ContactEpisode, type ContactBody, type Position3 } from "./vehicle/contacts";

export interface RouteData {
  points: TrafficRoute["points"];
  cumulative: number[];
  tangents: CityPoint[];
  length: number;
}

interface Footprint {
  halfWidth: number;
  halfLength: number;
}

export interface TrafficPlayerFootprint extends Footprint {
  offsetX: number;
  offsetZ: number;
  heading: number;
  baseY: number;
  height?: number;
}

interface TrafficBounds extends Footprint {
  offsetX: number;
  offsetZ: number;
  height: number;
}

function trafficBounds(model: THREE.Object3D): TrafficBounds {
  const box = new THREE.Box3().setFromObject(model.name === "street-car" ? model.children[0] : model);
  return {
    halfWidth: (box.max.x - box.min.x) / 2,
    halfLength: (box.max.z - box.min.z) / 2,
    offsetX: (box.max.x + box.min.x) / 2,
    offsetZ: (box.max.z + box.min.z) / 2,
    height: box.max.y,
  };
}

// Keep transforms on the slot and measure each shared template in model space once.
function prepareTrafficModels(models: THREE.Group[]) {
  const bounds = models.map(trafficBounds);
  return (slot: THREE.Group, index: number) => {
    const i = index % models.length;
    slot.add(models[i].clone(true));
    return bounds[i];
  };
}

interface TrafficCar {
  mesh: THREE.Group;
  bounds: TrafficBounds;
  x: number;
  z: number;
  prevX: number;
  prevZ: number;
  dx: number;
  dz: number;
  prevDx: number;
  prevDz: number;
  axis: 0 | 1;
  dir: 1 | -1;
  routeIndex: number;
  progress: number;
  speed: number;
  actualSpeed: number;
  active: boolean;
  spawnId: number;
  nearCooldown: number;
  contact: ContactEpisode;
  offsetX: number;
  offsetZ: number;
  slipX: number;
  slipZ: number;
}

const MAX_CARS = 10;
const REPLAY_CAR_VALUES = 4;
const LANE = ROAD_W / 4;
const INITIAL_CARS = 6;
const SPAWN_INTERVAL = 6;
const SPAWN_GAP = 22;
const FOLLOWING_GAP = 20;
const SPAWN_CLEARANCE = 100;
const CORNER_BLEND_DISTANCE = 10;
const MAX_ACCELERATION = 4.5;
const MAX_BRAKING = 10;
const DEFAULT_PLAYER: TrafficPlayerFootprint = {
  halfWidth: 1.07, halfLength: 2.08, offsetX: 0, offsetZ: 0, heading: 0, baseY: 0,
};

/** Offset an NPC into the same relative lane side as its heading; reversing flips world-space lanes. */
export function trafficLanePosition(center: CityPoint, tangent: CityPoint, lane: number): CityPoint {
  return { x: center.x + tangent.z * lane, z: center.z - tangent.x * lane };
}

/** Blend route headings around a corner so a lane-offset vehicle never snaps sideways. */
export function smoothedRouteTangent(
  route: RouteData,
  segment: number,
  distance: number,
  direction: 1 | -1,
): CityPoint {
  const count = route.tangents.length;
  const startDistance = route.cumulative[segment];
  const endDistance = route.cumulative[segment + 1];
  const segmentLength = endDistance - startDistance;
  const previousLength = segment > 0
    ? route.cumulative[segment] - route.cumulative[segment - 1]
    : route.length - route.cumulative[route.cumulative.length - 2];
  const nextLength = segment + 2 < route.cumulative.length
    ? route.cumulative[segment + 2] - route.cumulative[segment + 1]
    : route.cumulative[1] - route.cumulative[0];
  // Keep the corner windows inside short segments. Otherwise two neighboring
  // blends overlap and the lane offset can jump at the segment midpoint.
  const startBlend = Math.min(CORNER_BLEND_DISTANCE, previousLength * 0.9, segmentLength * 0.9);
  const endBlend = Math.min(CORNER_BLEND_DISTANCE, segmentLength * 0.9, nextLength * 0.9);
  const fromStart = distance - startDistance;
  const fromEnd = endDistance - distance;
  let incoming: CityPoint | null = null;
  let outgoing: CityPoint | null = null;
  let blend = 0;
  if ((startBlend > 0 && fromStart < startBlend / 2) || (endBlend > 0 && fromEnd < endBlend / 2)) {
    if (fromStart <= fromEnd) {
      if (direction === 1) {
        incoming = route.tangents[(segment - 1 + count) % count];
        outgoing = route.tangents[segment];
        blend = 0.5 + fromStart / startBlend;
      } else {
        incoming = route.tangents[segment];
        outgoing = route.tangents[(segment - 1 + count) % count];
        blend = 0.5 - fromStart / startBlend;
      }
    } else if (direction === 1) {
      incoming = route.tangents[segment];
      outgoing = route.tangents[(segment + 1) % count];
      blend = 0.5 - fromEnd / endBlend;
    } else {
      incoming = route.tangents[(segment + 1) % count];
      outgoing = route.tangents[segment];
      blend = 0.5 + fromEnd / endBlend;
    }
  }
  if (!incoming || !outgoing) {
    const tangent = route.tangents[segment];
    return { x: tangent.x * direction, z: tangent.z * direction };
  }
  const t = Math.max(0, Math.min(1, blend));
  const smooth = t * t * (3 - 2 * t);
  const from = { x: incoming.x * direction, z: incoming.z * direction };
  const to = { x: outgoing.x * direction, z: outgoing.z * direction };
  const x = from.x + (to.x - from.x) * smooth;
  const z = from.z + (to.z - from.z) * smooth;
  const magnitude = Math.hypot(x, z) || 1;
  return { x: x / magnitude, z: z / magnitude };
}

export function buildRouteData(route: TrafficRoute): RouteData {
  const cumulative = [0];
  const tangents: CityPoint[] = [];
  for (let i = 0; i < route.points.length - 1; i++) {
    const a = route.points[i];
    const b = route.points[i + 1];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    cumulative.push(cumulative[i] + length);
    tangents.push({ x: length ? (b.x - a.x) / length : 0, z: length ? (b.z - a.z) / length : 0 });
  }
  return { points: route.points, cumulative, tangents, length: cumulative[cumulative.length - 1] };
}

export function routePose(route: RouteData, progress: number, direction: 1 | -1, lane: number) {
  const distance = ((progress % route.length) + route.length) % route.length;
  let low = 0;
  let high = route.cumulative.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >>> 1;
    if (route.cumulative[middle] <= distance) low = middle;
    else high = middle;
  }
  const segment = Math.min(low, route.tangents.length - 1);
  const a = route.points[segment];
  const b = route.points[segment + 1];
  const length = route.cumulative[segment + 1] - route.cumulative[segment] || 1;
  const t = Math.max(0, Math.min(1, (distance - route.cumulative[segment]) / length));
  const { x: dx, z: dz } = smoothedRouteTangent(route, segment, distance, direction);
  return { x: a.x + (b.x - a.x) * t + dz * lane, z: a.z + (b.z - a.z) * t - dx * lane, dx, dz };
}

/** City traffic follows authored closed routes, including their bends and cul-de-sacs. */
export class Traffic {
  readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private routes: RouteData[] = [];
  private spawnTimer = SPAWN_INTERVAL;
  private rngState = 12345;
  private fixedFleet = false;
  private spawnId = 0;
  private readonly slidePosition = new THREE.Vector3();
  private readonly slideVelocity = new THREE.Vector3();
  onLensBreak?: (at: THREE.Vector3, rear: boolean, velocity: THREE.Vector3) => void;

  private dent(car: TrafficCar, x: number, z: number, impact: number) {
    const { halfWidth, halfLength } = car.bounds;
    dentPanels(car.mesh, contactDent(Math.atan2(car.dx, car.dz), x, z, halfWidth, halfLength, impact), false,
      (at, rear) => this.onLensBreak?.(at, rear, this.slideVelocity.set(car.dx * car.actualSpeed + car.slipX,
        0, car.dz * car.actualSpeed + car.slipZ)));
  }

  /** Takes ownership of prepared models just like setCarModels. */
  constructor(private world: World, playerPosition = new THREE.Vector3(), private modelSources: THREE.Group[] = []) {
    this.lastPlayerX = playerPosition.x;
    this.lastPlayerZ = playerPosition.z;
    this.group.name = "city-traffic";
    const colors = [0x4a5568, 0x6b3a3a, 0x3a5a6b, 0x555f48, 0x777777, 0x3f3f5a];
    const install = modelSources.length ? prepareTrafficModels(modelSources) : undefined;
    for (let i = 0; i < MAX_CARS; i++) {
      const mesh = install ? new THREE.Group() : buildTrafficCarMesh(colors[i % colors.length]);
      const bounds = install ? install(mesh, i) : trafficBounds(mesh);
      mesh.visible = false;
      this.group.add(mesh);
      this.cars.push({ mesh, bounds, x: 0, z: 0, prevX: 0, prevZ: 0, dx: 1, dz: 0, prevDx: 1, prevDz: 0, axis: 0, dir: 1, routeIndex: 0, progress: 0, speed: 0, actualSpeed: 0, active: false, spawnId: 0, nearCooldown: 0, contact: new ContactEpisode(), offsetX: 0, offsetZ: 0, slipX: 0, slipZ: 0 });
    }
    this.rebuildRoutes();
    for (let i = 0; i < INITIAL_CARS; i++) this.spawn();
  }

  readonly hitDirection = new THREE.Vector2();
  private lastPlayerX = 0;
  private lastPlayerZ = 0;

  setWorld(world: World, playerPosition = new THREE.Vector3(this.lastPlayerX, 0, this.lastPlayerZ)): void {
    this.world = world;
    this.rebuildRoutes();
    this.resetForPlayer(playerPosition);
  }

  /** Reposition traffic around a new race start without rebuilding unchanged route data. */
  resetForPlayer(playerPosition: THREE.Vector3, fixedSeed?: number): void {
    this.fixedFleet = fixedSeed !== undefined;
    if (fixedSeed !== undefined) this.rngState = fixedSeed;
    this.lastPlayerX = playerPosition.x;
    this.lastPlayerZ = playerPosition.z;
    this.cars.forEach((car) => { car.active = false; car.mesh.visible = false; });
    this.spawnTimer = SPAWN_INTERVAL;
    for (let i = 0; i < INITIAL_CARS; i++) this.spawn();
  }

  private rebuildRoutes(): void {
    this.routes = this.world.layout.trafficRoutes.map(buildRouteData).filter((route) => route.length > 0);
  }

  private rnd(): number {
    this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff;
    return this.rngState / 0x7fffffff;
  }

  private pose(car: TrafficCar): void {
    const route = this.routes[car.routeIndex];
    if (!route) return;
    const { x, z, dx, dz } = routePose(route, car.progress, car.dir, this.world.layout.trafficSide === "left" ? -LANE : LANE);
    car.x = x + car.offsetX;
    car.z = z + car.offsetZ;
    car.dx = dx;
    car.dz = dz;
    car.axis = Math.abs(dx) >= Math.abs(dz) ? 0 : 1;
  }

  private ground(x: number, z: number) {
    return roadSupportAt(this.world.layout.roads, x, z, .25)?.height ?? 0;
  }

  private place(car: TrafficCar): void {
    this.pose(car);
    car.prevX = car.x;
    car.prevZ = car.z;
    car.prevDx = car.dx;
    car.prevDz = car.dz;
    car.mesh.position.set(car.x, this.ground(car.x, car.z), car.z);
    car.mesh.rotation.y = Math.atan2(-car.dx, -car.dz);
  }

  private spawn(isVisible?: (x: number, z: number) => boolean): void {
    const car = this.cars.find((c) => !c.active);
    if (!car || !this.routes.length) return;
    car.offsetX = car.offsetZ = car.slipX = car.slipZ = 0;
    car.contact.reset();
    resetPanels(car.mesh);
    let positionFound = false;
    for (let attempt = 0; attempt < 48; attempt++) {
      const routeIndex = Math.floor(this.rnd() * this.routes.length);
      const dir = this.rnd() < 0.5 ? 1 : -1;
      const progress = this.rnd() * this.routes[routeIndex].length;
      if (this.cars.some((other) => {
        if (!other.active || other.routeIndex !== routeIndex || other.dir !== dir) return false;
        const gap = this.forwardGap(progress, other.progress, dir, this.routes[routeIndex].length);
        return Math.min(gap, this.routes[routeIndex].length - gap) < SPAWN_GAP;
      })) continue;
      car.routeIndex = routeIndex;
      car.dir = dir;
      car.progress = progress;
      this.pose(car);
      const playerDx = car.x - this.lastPlayerX;
      const playerDz = car.z - this.lastPlayerZ;
      if (playerDx * playerDx + playerDz * playerDz < SPAWN_CLEARANCE * SPAWN_CLEARANCE) continue;
      if (isVisible?.(car.x, car.z)) continue;
      positionFound = true;
      break;
    }
    if (!positionFound) return;
    car.speed = 9 + this.rnd() * 5;
    car.actualSpeed = car.speed * 0.4;
    car.nearCooldown = 0;
    car.active = true;
    car.spawnId = ++this.spawnId;
    car.mesh.visible = true;
    this.place(car);
  }

  onNearMiss: (() => void) | null = null;

  /** swap placeholder boxes for loaded 3D car models (nose must face -z) */
  setCarModels(models: THREE.Group[]): void {
    if (models.length === 0) return;
    const sources = this.modelSources.length ? this.modelSources : [this.group];
    disposeTrafficMeshes(sources.filter(source => !models.includes(source)));
    const install = prepareTrafficModels(models);
    this.cars.forEach((car, index) => {
      resetPanels(car.mesh);
      car.mesh.clear();
      car.bounds = install(car.mesh, index);
    });
    this.modelSources = models;
  }

  // Authored lanes already clear street furniture. Only a vehicle pushed out
  // of its lane needs the same swept scenery contacts as the player.
  private sweepSlide(car: TrafficCar, dt: number) {
    if (dt <= 0 || !this.world.moveAgainstBuildings ||
      (Math.abs(car.offsetX) + Math.abs(car.offsetZ) < .02 && Math.abs(car.slipX) + Math.abs(car.slipZ) < .02)) return;
    const pos = this.slidePosition.set(car.prevX, 0, car.prevZ);
    const vx = (car.x - car.prevX) / dt, vz = (car.z - car.prevZ) / dt;
    const vel = this.slideVelocity.set(vx, 0, vz);
    const { halfWidth } = car.bounds;
    const impact = this.world.moveAgainstBuildings(pos, vel, Math.min(1.45, halfWidth + .4), 0, 0, dt);
    car.offsetX += pos.x - car.x;
    car.offsetZ += pos.z - car.z;
    car.x = pos.x;
    car.z = pos.z;
    if (!impact) return;
    car.actualSpeed = Math.max(0, vel.x * car.dx + vel.z * car.dz);
    car.slipX = vel.x - car.actualSpeed * car.dx;
    car.slipZ = vel.z - car.actualSpeed * car.dz;
    if (impact > 3) this.dent(car, vx - vel.x, vz - vel.z, impact);
  }

  /** advance traffic; returns closing speed if any car hit the player this step */
  update(
    dt: number, playerPos: THREE.Vector3, playerVel: THREE.Vector3, playerSpeed: number,
    isVisible?: (x: number, z: number) => boolean,
    player: TrafficPlayerFootprint = DEFAULT_PLAYER,
    previousPlayer?: Position3,
  ): number {
    this.lastPlayerX = playerPos.x;
    this.lastPlayerZ = playerPos.z;
    if (!this.fixedFleet) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = SPAWN_INTERVAL;
        this.spawn(isVisible);
      }
    }
    const laneLeaders = this.buildLaneLeaders();
    const playerDx = Math.sin(player.heading);
    const playerDz = Math.cos(player.heading);
    const playerOffsetX = -playerDz * player.offsetX - playerDx * player.offsetZ;
    const playerOffsetZ = playerDx * player.offsetX - playerDz * player.offsetZ;
    const previous = previousPlayer ?? { x: playerPos.x, y: player.baseY, z: playerPos.z };
    const physicalPlayer: ContactBody = {
      previous: { x: previous.x + playerOffsetX, y: previous.y, z: previous.z + playerOffsetZ },
      position: { x: playerPos.x + playerOffsetX, y: player.baseY, z: playerPos.z + playerOffsetZ },
      velocity: playerVel, forward: { x: playerDx, z: playerDz },
      halfWidth: player.halfWidth, halfLength: player.halfLength, height: player.height ?? 1.5, mass: 1,
    };
    let hit = 0;
    let contactResolved = false;
    for (const c of this.cars) {
      if (!c.active) continue;
      this.pose(c);
      c.prevX = c.x;
      c.prevZ = c.z;
      c.prevDx = c.dx;
      c.prevDz = c.dz;
      c.nearCooldown = Math.max(0, c.nearCooldown - dt);
      let wantSpeed = c.speed;
      const light = this.lightAhead(c);
      if (light) {
        const direction = c.axis === 0 ? Math.sign(c.dx) : Math.sign(c.dz);
        const stopAt = (c.axis === 0 ? light.cx : light.cz) - direction * (ROAD_W / 2 + 2.4);
        const coordinate = c.axis === 0 ? c.x : c.z;
        const dToStop = (stopAt - coordinate) * direction;
        if (dToStop > 0 && dToStop < ROAD_W * 2.2) {
          const brakingSpace = Math.max(0, dToStop - 2.2);
          wantSpeed = Math.min(wantSpeed, Math.sqrt(2 * MAX_BRAKING * brakingSpace));
        }
      }

      const leader = laneLeaders.get(c) ?? null;
      if (leader) {
        const safeGap = Math.max(0, leader.gap - FOLLOWING_GAP);
        const followingSpeed = Math.sqrt(leader.car.actualSpeed * leader.car.actualSpeed + 2 * MAX_BRAKING * safeGap);
        wantSpeed = Math.min(wantSpeed, followingSpeed);
      }

      const dx = playerPos.x - c.x;
      const dz = playerPos.z - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 100) {
        const ahead = dx * c.dx + dz * c.dz;
        const lateral = -dx * c.dz + dz * c.dx;
        if (ahead > -2 && Math.abs(lateral) < 3.4) {
          const brakingSpace = Math.max(0, Math.sqrt(d2) - 3.6);
          wantSpeed = Math.min(wantSpeed, Math.sqrt(2 * MAX_BRAKING * brakingSpace));
        }
      }
      const route = this.routes[c.routeIndex];
      const speedDelta = wantSpeed - c.actualSpeed;
      const maxSpeedDelta = (speedDelta < 0 ? MAX_BRAKING : MAX_ACCELERATION) * dt;
      c.actualSpeed += Math.max(-maxSpeedDelta, Math.min(maxSpeedDelta, speedDelta));
      c.progress = (c.progress + c.actualSpeed * dt * c.dir + route.length) % route.length;
      const laneReturn = Math.min(1, dt * (0.25 + c.actualSpeed * 0.08));
      c.offsetX = c.offsetX * (1 - laneReturn) + c.slipX * dt;
      c.offsetZ = c.offsetZ * (1 - laneReturn) + c.slipZ * dt;
      const slipDrag = Math.max(0, 1 - dt * 3);
      c.slipX *= slipDrag;
      c.slipZ *= slipDrag;
      this.pose(c);
      this.sweepSlide(c, dt);
      const offsetX = -c.dz * c.bounds.offsetX - c.dx * c.bounds.offsetZ;
      const offsetZ = c.dx * c.bounds.offsetX - c.dz * c.bounds.offsetZ;
      const cx = c.x + offsetX, cz = c.z + offsetZ;
      const reach = 6 + Math.hypot(
        physicalPlayer.position.x - physicalPlayer.previous.x,
        physicalPlayer.position.z - physicalPlayer.previous.z,
      ) + Math.hypot(c.x - c.prevX, c.z - c.prevZ);
      if (Math.abs(physicalPlayer.position.x - cx) > reach || Math.abs(physicalPlayer.position.z - cz) > reach) {
        c.contact.reset();
        continue;
      }
      const npc: ContactBody = {
        previous: { x: c.prevX - c.prevDz * c.bounds.offsetX - c.prevDx * c.bounds.offsetZ,
          y: this.ground(c.prevX, c.prevZ), z: c.prevZ + c.prevDx * c.bounds.offsetX - c.prevDz * c.bounds.offsetZ },
        position: { x: cx, y: this.ground(c.x, c.z), z: cz },
        velocity: { x: c.dx * c.actualSpeed + c.slipX, z: c.dz * c.actualSpeed + c.slipZ },
        forward: { x: c.dx, z: c.dz },
        halfWidth: c.bounds.halfWidth, halfLength: c.bounds.halfLength, height: c.bounds.height, mass: 1.15,
      };
      const impact = c.contact.resolve(physicalPlayer, npc);
      if (!impact) {
        if (c.nearCooldown === 0 && playerSpeed > 12 && d2 > 2.7 * 2.7 && d2 < 4.9 * 4.9) {
          c.nearCooldown = 3.5;
          this.onNearMiss?.();
        }
        continue;
      }
      contactResolved = true;
      const shiftX = npc.position.x - cx, shiftZ = npc.position.z - cz;
      c.offsetX += shiftX;
      c.offsetZ += shiftZ;
      c.x += shiftX;
      c.z += shiftZ;
      c.actualSpeed = Math.max(0, npc.velocity.x * c.dx + npc.velocity.z * c.dz);
      c.slipX = npc.velocity.x - c.actualSpeed * c.dx;
      c.slipZ = npc.velocity.z - c.actualSpeed * c.dz;
      if (impact.firstImpact && impact.closingSpeed > 3) {
        const x = physicalPlayer.position.x - cx, z = physicalPlayer.position.z - cz;
        if (impact.closingSpeed>hit) {
          this.hitDirection.set(-x,-z);
          hit=impact.closingSpeed;
        }
        this.dent(c, x, z, impact.closingSpeed);
        c.speed = Math.max(4,c.speed * (1-Math.min(.45,impact.closingSpeed*.018)));
      }
    }
    if (contactResolved) {
      playerPos.x = physicalPlayer.position.x - playerOffsetX;
      playerPos.z = physicalPlayer.position.z - playerOffsetZ;
    }
    this.lastPlayerX = playerPos.x;
    this.lastPlayerZ = playerPos.z;
    return hit;
  }

  readReplayFrame(): Float32Array {
    const frame = new Float32Array(this.cars.length * REPLAY_CAR_VALUES);
    for (const [index, car] of this.cars.entries()) {
      if (!car.active) continue;
      const offset = index * REPLAY_CAR_VALUES;
      frame[offset] = car.spawnId;
      frame[offset + 1] = car.x;
      frame[offset + 2] = car.z;
      frame[offset + 3] = Math.atan2(-car.dx, -car.dz);
    }
    return frame;
  }

  applyReplayFrame(frame: Float32Array, next: Float32Array, fraction: number): void {
    for (const [index, car] of this.cars.entries()) {
      const offset = index * REPLAY_CAR_VALUES;
      car.mesh.visible = frame[offset] > 0;
      if (!car.mesh.visible) continue;
      // A recycled slot belongs to a different car. Never interpolate between spawns.
      const blend = frame[offset] === next[offset] ? fraction : 0;
      const x = THREE.MathUtils.lerp(frame[offset + 1], next[offset + 1], blend);
      const z = THREE.MathUtils.lerp(frame[offset + 2], next[offset + 2], blend);
      const yaw = frame[offset + 3], turn = next[offset + 3] - yaw;
      car.mesh.position.set(x, this.ground(x, z), z);
      car.mesh.rotation.y = yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * blend;
    }
  }

  restoreReplayFrame(): void {
    for (const car of this.cars) car.mesh.visible = car.active;
    this.render(1);
  }

  /** Render the fixed-step simulation at the RAF accumulator fraction. */
  render(alpha: number): void {
    const t = Math.max(0, Math.min(1, alpha));
    for (const car of this.cars) {
      if (!car.active) continue;
      const x = car.prevX + (car.x - car.prevX) * t, z = car.prevZ + (car.z - car.prevZ) * t;
      car.mesh.position.set(x, this.ground(x, z), z);
      const previous = Math.atan2(-car.prevDx, -car.prevDz);
      const current = Math.atan2(-car.dx, -car.dz);
      const delta = Math.atan2(Math.sin(current - previous), Math.cos(current - previous));
      car.mesh.rotation.y = previous + delta * t;
    }
  }

  private lightAhead(c: TrafficCar): LightVisual | null {
    for (const l of this.world.lights) {
      const dx = l.cx - c.x;
      const dz = l.cz - c.z;
      const ahead = dx * c.dx + dz * c.dz;
      if (ahead < 0 || ahead > ROAD_W * 2.2) continue;
      const lateral = -dx * c.dz + dz * c.dx;
      if (Math.abs(lateral) > ROAD_W / 2 + 1) continue;
      const redForAxis = c.axis === 0
        ? l.timer >= LIGHT_CYCLE + LIGHT_YELLOW
        : l.timer < LIGHT_CYCLE + LIGHT_YELLOW;
      if (redForAxis) return l;
    }
    return null;
  }

  private forwardGap(from: number, to: number, direction: 1 | -1, routeLength: number): number {
    const signed = (to - from) * direction;
    return ((signed % routeLength) + routeLength) % routeLength;
  }

  /** Sort by lane once per tick instead of scanning the entire fleet for every car. */
  private buildLaneLeaders(): Map<TrafficCar, { car: TrafficCar; gap: number }> {
    const groups = new Map<number, TrafficCar[]>();
    for (const car of this.cars) {
      if (!car.active) continue;
      const laneKey = car.routeIndex * 2 + (car.dir === 1 ? 0 : 1);
      const group = groups.get(laneKey);
      if (group) group.push(car);
      else groups.set(laneKey, [car]);
    }
    const leaders = new Map<TrafficCar, { car: TrafficCar; gap: number }>();
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => a.progress - b.progress);
      const routeLength = this.routes[group[0].routeIndex]?.length ?? 0;
      if (!routeLength) continue;
      for (let i = 0; i < group.length; i++) {
        const car = group[i];
        const leaderIndex = car.dir === 1
          ? (i + 1) % group.length
          : (i - 1 + group.length) % group.length;
        const leader = group[leaderIndex];
        const gap = this.forwardGap(car.progress, leader.progress, car.dir, routeLength);
        if (gap > 0.1) leaders.set(car, { car: leader, gap });
      }
    }
    return leaders;
  }

  /** verification helper: active car positions, heading and route spacing */
  debugPositions(): { id: number; x: number; z: number; dx: number; dz: number; actualSpeed: number; axis: 0 | 1; dir: 1 | -1; routeIndex: number; progress: number; routeLength: number }[] {
    return this.cars.flatMap((c, id) => c.active ? [{
      id, x: c.x, z: c.z, dx: c.dx, dz: c.dz, actualSpeed: c.actualSpeed, axis: c.axis, dir: c.dir,
      routeIndex: c.routeIndex, progress: c.progress, routeLength: this.routes[c.routeIndex]?.length ?? 0,
    }] : []);
  }

  dispose(): void {
    for (const car of this.cars) resetPanels(car.mesh);
    disposeTrafficMeshes(this.modelSources.length ? this.modelSources : [this.group]);
    this.modelSources = [];
    for (const car of this.cars) car.mesh.clear();
    this.group.clear();
  }
}

function disposeTrafficMeshes(roots: THREE.Object3D[]): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  for (const root of roots) root.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    geometries.add(mesh.geometry);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

function buildTrafficCarMesh(color: number): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.5,
    metalness: 0.4,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x101820,
    roughness: 0.2,
    metalness: 0.7,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 4.1), bodyMat);
  body.position.y = 0.55;
  g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 2.2), glassMat);
  cabin.position.set(0, 1.05, 0.1);
  g.add(cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0c });
  for (const [x, z] of [
    [-0.92, -1.35],
    [0.92, -1.35],
    [-0.92, 1.35],
    [0.92, 1.35],
  ]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.position.set(x, 0.33, z);
    g.add(w);
  }
  const tl = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.12, 0.06),
    new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xaa1111,
      emissiveIntensity: 1.2,
    })
  );
  tl.position.set(0, 0.62, 2.06);
  g.add(tl);
  const lens = new THREE.MeshBasicMaterial({ color:0xfff1cc, toneMapped:false });
  for (const side of [-1,1]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(.37,.13,.04),lens);
    light.position.set(side*.61,.62,-2.05);
    g.add(light);
  }
  return g;
}
