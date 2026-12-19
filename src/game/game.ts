import { backMarkup } from "./ui/elements";
import { instrumentIcon } from "./ui/instruments";
import { extendSettings } from "virtual:settings-extension";
import { GARAGE_ROLES, GARAGE_TRIALS, runGarageTrial, type GarageTrial } from "./garage/trials";
import { TIMUR_LESSONS, practiceForSeasonResult, schoolDriver, SCHOOL_FINISH, SCHOOL_FOLLOW, SCHOOL_LEAD, type TimurLessonId } from "./timur-school";
import { RaceReplay, SeasonReplay, type ReplayView } from "./race-replay";
import { formatCompactNumber } from "./number-format";
import { vehicleStylePreview } from "./vehicle-style-preview";
import { RaceNotices } from "./race-notices";
import * as THREE from "three";
import {
  CARS,
  STARTER_CAR,
  SEASON_STARTER_CAR,
  tunedSpec,
  UPGRADE_DEFS,
  UPGRADE_MAX, ROAD_W,
  LIGHT_CYCLE,
  LIGHT_YELLOW, WORLD_MAPS,
  speedKmh,
  timeTo100
} from "./config";
import { type ActivityMode, type CarSpec, type GameScreen, type HeroModelKey, type UpgradeLevels, type WorldMapId } from "./types";
import { ProfileStore, type SaveStatus } from "./storage";
import { CAR_CATALOG, STARTER_CAR_ID, catalogCar } from "./garage/catalog";
import {
  buyCar as purchaseCommand, buyUpgrade as upgradeCommand, selectCar as selectCommand, repairCar as repairCommand,
  isWrecked, needsRental, quotePurchase, quoteRepair, quoteUpgrade, type GarageCommand, type RepairKind,
} from "./garage/commands";
import { operationId, type ActiveSeasonAttempt, type ProfileEnvelope } from "./profile/repository";
import { type BodyState, type UpgradeGroup } from "./profile/model";
import { AudioSystem } from "./audio";
import { Input, type InputState } from "./input";
import { isControlledDrift } from "./drift-pay";
import { TOKYO_DRIFT } from "./practice-course";
import { buildPracticeMarkings } from "./practice-markings";
import { describePracticeAttempt, DriftPractice, PRACTICE_LIMIT, type PracticePhase } from "./drift-practice";
import { FACTORY_LOOK, VEHICLE_CATALOG, type VehicleLook } from "./vehicle-customization";
import { studioProbe } from "./lighting";
import { Roadside } from "./roadside";
import { World } from "./world";
import { CITY_STYLE } from "./city-style";
import { Car, disposeCarVisual, getCarGlowTexture } from "./car";
import { Traffic } from "./traffic";
import { loadGameAssets, loadHeroModel, loadOptionalMidrise, type LoadedModel } from "./assets";
import { Effects } from "./effects";
import { guideAlongMarkedRoute, guideAlongRoads, lineAlongRoads } from "./delivery-routing";
import { cityLayoutFor, type CityLayout, type CityPoint } from "./map-layouts";
import { createShowroom } from "./showroom";

import { activeDeliveryStops, TICKS_PER_SECOND } from "./missions/delivery";
import { compileRunPlan, publishedCity, rentalCard, RENTAL_PAY, getStoryCard as getArchiveCard } from "./missions/content/registry";
import { GateProgress } from "./missions/gates";
import type { SeasonLobby } from "./ui/lobby";
import { isSeasonPage, SeasonNavigation, type SeasonNavigationPort } from "./ui/navigation";
import { bindSeasonHud, currentStopGatesCleared, resolveSeasonMarker } from "./ui/season-hud";
import type { SeasonPreferences } from "./profile/model";
import { resolveStartSheet } from "./story/resolve";
import type { SeasonCard } from "./missions/season-entry";
import { SeasonRun } from "./missions/season-run";
import { hasReward } from "./missions/settle";
import { closeSeasonAttempt, reserveSeasonAttempt, abandonSeasonAttempt, commitSeasonAttempt } from "./missions/season-storage";
import type { PilotCar } from "./race/rivals";
import type { GateDef } from "./missions/gates";
import { CompetitionDriving } from "./race/competition-driving";
import { SeasonDriving } from "./missions/season-driving";
import { renderSeasonBrief, renderSeasonPaused, renderSeasonResult, renderSeasonSaving, showBriefAssistance, showSeasonOperation } from "./missions/season-view";
import { pauseAttempt, resumeAttempt } from "./missions/session";
import type { AttemptAssistance, RaceResult, RunPlan, Violation } from "./missions/types";
import type { ConfirmedReceipt } from "./profile/settlement";

const VERIFICATION = import.meta.env.DEV || import.meta.env.MODE === "verification";
interface SeasonPilotFrame {
  tick: number;
  car: PilotCar;
  rival?: PilotCar;
  nextGate?: GateDef;
  chasing: boolean;
  stopIndex: number;
  signals: readonly { x: number; z: number; timer: number }[];
  terminalClosed?: boolean;
}

function pilotCarSnapshot(car: Car): PilotCar {
  const { x, z } = car.pos;
  const { x: vx, z: vz } = car.vel;
  return { pos: { x, z }, vel: { x: vx, z: vz, length: () => Math.hypot(vx, vz) },
    heading: car.heading, speed: car.speed, hp: car.hp, airY: car.airY, spec: { brake: car.spec.brake },
    trafficFootprint: { halfLength: car.trafficFootprint.halfLength } };
}

const COUNTDOWN_BEAT_MS = 1000;
const PRACTICE_TITLE = "Тренировка дрифта";
const PRACTICE_STEP_NAMES = { approach: "Вход", hold: "Удержание", exit: "Выход" } as const;
const PRACTICE_STEP_STATES = { done: "пройден", retry: "повтори", waiting: "впереди" } as const;
type PracticeAttempt = { number: number; phase: PracticePhase; seconds: number; ok: boolean };
const PRACTICE_PHASES = { approach: "Вход · разгон до линии", hold: "Удержание · держи занос", exit: "Выход · выпрями машину" };
const WORLD_CACHE_LIMIT = 2;
const STOCK_UPGRADES: UpgradeLevels = { engine: 0, tires: 0, turbo: 0, suspension: 0 };
const SD = ROAD_W / 2 + 1.6; // stop-line distance from intersection center
const shortSeconds = (seconds: number) => seconds.toFixed(1).replace(".", ",");
const SHOWROOM_SCREENS = new Set<GameScreen>(["garage", "cars"]);

function el(tag: string, cls: string, html = ""): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
}

export class Game {
  private renderer: THREE.WebGLRenderer;
  private activeShowroom?: ReturnType<typeof createShowroom>;
  private get showroom() { return this.activeShowroom ??= createShowroom(true); }
  private readonly heroModels = new Map<HeroModelKey, LoadedModel | "loading" | "failed">();
  private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly showroomObserver = new ResizeObserver(() => this.frameShowroom());
  private showroomStage: HTMLElement | null = null;
  private showroomViewport: THREE.Vector4 | null = null;
  private showroomDrag: { pointer: number; x: number; time: number; speed: number } | null = null;
  private viewportWidth = 1;
  private viewportHeight = 1;
  private garageIndex = 0;
  private garageReturn: "season" | "garage" = "season";
  private readonly roadside = new Roadside();
  private scene = new THREE.Scene();
  private readonly ambientLight = new THREE.HemisphereLight(0xffffff, 0xffffff, 1.5);
  private readonly keyLight = new THREE.DirectionalLight();
  private readonly accentLight = new THREE.DirectionalLight();
  private camera: THREE.PerspectiveCamera;
  private spawnFrustum = new THREE.Frustum();
  private spawnViewProjection = new THREE.Matrix4();
  private spawnSphere = new THREE.Sphere(new THREE.Vector3(), 3);
  private spawnCameraFrame = -1;
  /** verification-only free camera override [px,py,pz, tx,ty,tz] */
  private freeCam: number[] | null = null;
  private clock = new THREE.Clock();
  private raf = 0;
  private acc = 0;
  private running = false;
  private disposed = false;
  private tickCount = 0;

  private readonly profileStore: ProfileStore;
  readonly profile: ProfileStore["profile"];
  private garagePending?: GarageCommand;
  private garageWriting = false;
  private saveStatus: SaveStatus = "saved";
  readonly audio: AudioSystem;
  private input!: Input;
  private worldCache = new Map<CityLayout, World>();
  private activeWorld?: World;
  get world(): World {
    if (!this.activeWorld) this.useWorld("krasnodar");
    return this.activeWorld!;
  }
  car: Car;
  private readonly careerCar: Car;
  private practiceCar: Car | null = null;
  private practiceRun: DriftPractice | null = null;
  private schoolLesson?: TimurLessonId;
  private schoolBack: "garage" | "season" = "garage";
  private schoolDemo = false;
  private schoolTicks = 0;
  private schoolLead?: Car;
  private schoolAutopilot?: ReturnType<typeof schoolDriver>;
  private schoolLeadPilot?: ReturnType<typeof schoolDriver>;
  private testDrive?: { car: CarSpec; back: "season" | "garage" };
  private practiceAttempts: PracticeAttempt[] = [];
  private practiceAttemptNumber = 0;
  private practiceSeenHelp = false;
  private activeTraffic?: Traffic;
  // Models can finish downloading during the briefing, before a city exists.
  // Never create a default world just to install the fleet.
  private pendingFleet?: THREE.Group[];
  get traffic(): Traffic {
    if (this.activeTraffic) return this.activeTraffic;
    this.activeTraffic = new Traffic(this.world, this.car.pos, this.pendingFleet);
    this.pendingFleet = undefined;
    this.activeTraffic.onLensBreak = (at, rear, velocity) => this.effects.breakLens(at, rear, 0, velocity);
    this.scene.add(this.activeTraffic.group);
    return this.activeTraffic;
  }
  private midriseAsset: { root: THREE.Group; size: THREE.Vector3 } | null = null;
  effects = new Effects();

  screen: GameScreen = "season";
  mode: ActivityMode = "delivery";
  private practiceMarkings?: THREE.Group;
  private practiceMarkingsMap?: WorldMapId;
  private practiceMarkingsLine?: readonly CityPoint[];
  private get practiceRoute() {
    if (this.practiceRun) {
      const school = this.schoolLesson && TIMUR_LESSONS[this.schoolLesson];
      return school ? { ...school.course, hint: school.cue } : TOKYO_DRIFT;
    }
    return undefined;
  }
  private get practiceTitle(): string {
    if (this.schoolLesson) {
      return `${this.schoolDemo ? "Показ" : "Школа Сани"} · ${TIMUR_LESSONS[this.schoolLesson].title}`;
    }
    return this.testDrive ? "Пробный заезд" : PRACTICE_TITLE;
  }
  timeLeft = 0;
  private elapsed = 0;
  private wasInPuddle = false;
  private lastResult!: {
    ok: boolean;
    title: string;
    lines: string[];
    metric: { label: string; value: string };
    practice: { steps: ReturnType<typeof describePracticeAttempt>["steps"]; attempts: PracticeAttempt[] };
  };
  private readonly finishReplay = new RaceReplay();
  private readonly seasonReplay = new SeasonReplay();
  private seasonReplayTime = 0;
  private seasonReplayPaused = false;
  private previewPaused = false;
  private redFinedX = new Map<World["lights"][number], number>();
  private debris: THREE.Mesh[] = [];
  private shake = 0;
  private wreckTimer = -1; // >=0 while the burning wreck is counting down to order fail
  readonly initialModels: Promise<void>;
  private worldModels?: Promise<boolean>;
  private midriseRequested = false;
  assetsReady = false; // downloaded models swapped in
  private camPos = new THREE.Vector3(0, 5, 55);
  private camForward = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private readonly notices = new RaceNotices();
  private hudTimer = 0;
  private readonly seasonNavigation: SeasonNavigation;
  private rotationSuspended = false;
  private seasonCard?: SeasonCard;
  private seasonAid?: AttemptAssistance;
  private seasonAidSelected = false;
  private seasonGuide?: { destination: CityPoint; layout: CityLayout; trace: ReturnType<typeof lineAlongRoads> };
  private seasonRun?: SeasonRun;
  private paintSeasonHud!: ReturnType<typeof bindSeasonHud>;
  private seasonCompetition?: CompetitionDriving;
  private seasonPilot?: (frame: SeasonPilotFrame) => InputState;
  private seasonDriving = new SeasonDriving();
  private seasonRunPlan?: RunPlan;
  private seasonGates?: GateProgress;
  private seasonReceipt?: ConfirmedReceipt;
  private seasonHistoryResult?: RaceResult;
  private seasonOperation = false;
  private finishStart?: number;
  private seasonError = "";
  private countdownLeft = 0;
  private countdownFrameTime?: number;
  nitroFuel = 100;
  private hNitro!: HTMLElement;
  private readyFlagged = false;

  // DOM refs
  private overlay: HTMLElement;
  private screenEl: HTMLElement;
  private hudEl: HTMLElement;
  private countdownEl!: HTMLElement;
  private countdownDigit!: HTMLElement;
  private countdownPulse!: Animation;
  private toastEl!: HTMLElement;
  private mmCanvas!: HTMLCanvasElement;
  private mmBase!: HTMLCanvasElement;
  private hOrder!: HTMLElement;
  private hTimer!: HTMLElement;
  private hCargoBar!: HTMLElement;
  private hCargoText!: HTMLElement;
  private hCargo!: HTMLElement;
  private hSpeed!: HTMLElement;
  private hMoney!: HTMLElement;
  private hDrift!: HTMLElement;
  private hNavigation!: HTMLElement;
  private hArrow!: HTMLElement;
  private hTargetDistance!: HTMLElement;
  private hCombo!: HTMLElement;
  private hComboTotal!: HTMLElement;
  private hComboMultiplier!: HTMLElement;
  private hComboStatus!: HTMLElement;
  private markedDeliveryGuide?: ReturnType<typeof guideAlongMarkedRoute>;
  private routeGuide: { layout: CityLayout; x: number; z: number; aim: (point: CityPoint) => CityPoint } | null = null;
  private arrowAngle: number | null = null;
  private tutorialEl!: HTMLDialogElement;
  private saveNotice: HTMLElement;

  constructor(canvas: HTMLCanvasElement, onLoadingProgress: (finished: number, total: number) => void, profileStore: ProfileStore, lobby?: SeasonLobby) {
    this.audio = lobby?.audio ?? new AudioSystem();
    this.profileStore = profileStore;
    this.profile = profileStore.profile;
    // Some mobile GPUs refuse the multisampled buffer under memory pressure.
    // Negotiate before constructing Three so a retry doesn't leak its listeners.
    const options: WebGLContextAttributes = { alpha: true, preserveDrawingBuffer: VERIFICATION };
    const context = canvas.getContext("webgl2", { ...options, antialias: true, powerPreference: "high-performance" })
      ?? canvas.getContext("webgl2", { ...options, antialias: false });
    if (!context || context.isContextLost()) throw new Error("WebGL2 unavailable");
    this.renderer = new THREE.WebGLRenderer({ canvas, context });
    this.renderer.setClearAlpha(1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.48;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1600);
    this.resize();
    window.addEventListener("resize", this.resize);

    this.keyLight.position.set(276, 132, -127);
    this.keyLight.castShadow = true;
    const shadow = this.keyLight.shadow;
    shadow.autoUpdate = false;
    shadow.mapSize.set(2048,2048);
    Object.assign(shadow.camera, {left:-258,right:258,top:215,bottom:-215,near:1,far:720});
    shadow.camera.updateProjectionMatrix();
    shadow.bias = -.00025;
    shadow.normalBias = .12;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.accentLight.position.set(100, 60, 120);
    this.scene.add(this.ambientLight, this.keyLight, this.accentLight);

    const upgrades = this.currentUpgrades();
    this.careerCar = new Car(this.tunedOwnedSpec(this.withGaragePaint(this.currentCarSpec())));
    this.careerCar.setUpgrades(upgrades);
    this.syncCareerBody();
    this.configureCar(this.careerCar);
    this.car = this.careerCar;
    this.scene.add(this.car.group);
    this.scene.add(this.effects.group);
    this.initialModels = Promise.resolve();
    // --- UI ---
    this.overlay = document.getElementById("ui-overlay")!;
    this.screenEl = lobby?.root ?? el("div", "screen-wrap");
    if (!lobby) this.overlay.appendChild(this.screenEl);
    this.hudEl = el("div", "hud");
    this.hudEl.style.display = "none";
    this.overlay.appendChild(this.hudEl);
    this.saveNotice = el("section", "save-notice");
    this.saveNotice.hidden = true;
    this.saveNotice.setAttribute("aria-live", "polite");
    this.overlay.appendChild(this.saveNotice);
    window.addEventListener("focus", this.refreshProfile);
    document.addEventListener("visibilitychange", this.visibilityChanged);
    window.addEventListener("blur", this.pauseForBackground);

    this.input = new Input();
    {
      const port: SeasonNavigationPort = {
        screen: () => this.screen,
        go: screen => this.showScreen(screen),
        brief: card => this.openSeasonBrief(card),
        restartAttempt: attempt => this.startSeasonAttempt(false, attempt),
        receipt: ({ result, receipt }) => {
          this.clearSeasonAttempt();
          this.seasonCard = undefined;
          this.seasonHistoryResult = result;
          this.seasonReceipt = receipt;
          this.showScreen("result");
        },
        displayError: message => this.renderSeasonOperation(message),
        storyCue: id => this.audio.storyCue(id),
        storyAmbience: id => this.audio.startStoryAmbience(id),
      };
      if (lobby) {
        this.seasonNavigation = lobby.navigation;
        lobby.connect(port);
      } else {
        this.seasonNavigation = new SeasonNavigation(this.screenEl, profileStore, port);
      }
    }
    this.buildHud();
    this.input.onPause = () => this.togglePause();
    this.input.onMute = () => { if (this.tickCount > 0) this.toggleMute(); };
    this.input.onConfirm = () => {
      if (this.tickCount === 0 || this.tutorialEl.open || this.saveStatus === "conflict") return;
      if (this.screen === "result") {
        if (this.seasonRun || this.seasonHistoryResult) { if (this.seasonCard) void this.startSeasonAttempt(true); }
        else if (this.practiceRun) {
          if (this.schoolDemo && this.lastResult.ok) this.schoolDemo = false;
          this.startPractice();
        }
      }
    };
    this.audio.muted = this.profile.muted;
    this.audio.volume = this.profile.volume;
    this.applySeasonPreferences();

    if (lobby) this.screen = lobby.screen;
    else this.showScreen("season");
    if (VERIFICATION) {
      (window as unknown as { __gameProbe: () => { x: number; y: number; z: number } }).__gameProbe =
        () => ({ x: this.car.pos.x, y: this.car.pos.y, z: this.car.pos.z });
      // verification hook (not user-facing)
      (window as unknown as { __gameDebug: unknown }).__gameDebug = {
        mapId: () => this.activeWorld?.mapId ?? "krasnodar",
        setSeasonPilot: (pilot: Game["seasonPilot"]) => { this.seasonPilot = pilot; },
        railwayState: () => {
          const railway = this.activeWorld?.railway;
          const train = railway?.group.getObjectByName("railway-train");
          return railway && { ...railway.status, trainX: train?.position.x, trainVisible: train?.visible };
        },
        seasonDrivingState: () => this.seasonRun && ({
          phase: this.seasonRun.state.phase, heading: this.car.heading,
          speed: Math.hypot(this.car.vel.x, this.car.vel.z),
          x: this.car.pos.x, z: this.car.pos.z, gates: this.seasonGates?.nextGateIds ?? [],
        }),
        roadProbe: (x: number, z: number) => ({
          onRoad: this.world.isOnRoad(x, z),
          nearestRoadDist: this.world.nearestRoadDist(x, z),
          bounds: { ...this.world.perimeter },
        }),
        layoutSnapshot: () => ({
          roads: this.world.layout.roads.map((road) => ({ id: road.id, points: road.points.map(({ x, z }) => ({ x, z })) })),
          signals: this.world.layout.signalJunctions.map(({ x, z }) => ({ x, z })),
        }),
        resolveBoundary: (x: number, z: number) => {
          const pos = new THREE.Vector3(x, 0, z);
          this.world.collideBuildings(pos, 1, new THREE.Vector3());
          return { x: pos.x, z: pos.z };
        },
        mode: () => this.mode,
        practice: () => this.practiceRun && ({ phase: this.practiceRun.phase, seconds: this.practiceRun.driftSeconds, car: this.car.spec.id }),
        nitroFuel: () => this.nitroFuel,
        cityBuildingCount: () => this.world.buildingCount(),
        savedProfile: () => this.profileStore.savedProfileForTest(),
        worldCacheSize: () => this.worldCache.size,
        setCargoForTest: (cargo: number) => { this.car.cargo = cargo; },
        portVisuals: () => {
          if (this.world.mapId !== "yokohama") return null;
          const port = this.world.group.getObjectByName("port-warehouses-and-containers");
          const water = this.world.group.getObjectByName("harbor-water");
          const cranes = this.world.group.getObjectByName("port-gantry-cranes");
          const stats = port?.userData.portStats ?? {};
          return {
            interiorWater: water?.userData.interiorWater ?? 0,
            warehouses: stats.warehouses ?? 0,
            containerStacks: stats.containerStacks ?? 0,
            containerInstances: stats.containerInstances ?? 0,
            gantryCranes: cranes?.userData.gantryCranes ?? 0,
            piers: stats.piers ?? 0,
            cargoShips: stats.cargoShips ?? 0,
            tankFarms: stats.tankFarms ?? 0,
          };
        },
        scene: this.scene,
        teleport: (x: number, z: number, heading?: number, speed = 0) => {
          this.car.pos.set(x, 0, z);
          if (heading !== undefined) this.car.heading = heading;
          this.car.forward(this.car.vel).multiplyScalar(speed);
        },
        cargo: () => this.car.cargo,
        carVisualHeight: () => this.car.group.position.y,
        carVisualPosition: () => this.car.group.position.toArray(),
        screen: () => this.screen,
        destinationVisible: () => this.world.group.getObjectByName("destination-marker")?.visible ?? false,
        // feature test hooks (verification only)
        damageTest: () => {
          this.car.damageCar(75);
        },
        hp: () => this.car.hp,
        ticks: () => this.tickCount,
        keys: () => [...this.input.keys],
        wrecked: () => this.car.wrecked,
        wreckTimer: () => this.wreckTimer,
        partsLost: () => ({
          spoiler: this.car.spoilerLost,
          bumper: this.car.bumperLost,
          wheel: this.car.wheelLost,
        }),
        assetsReady: () => this.assetsReady,
        showroom: () => ({
          key: this.showroomStage?.dataset.car,
          state: this.showroomStage?.dataset.model,
          detailed: this.showroom.carGroup.children.length === 1,
          angle: this.showroom.carGroup.rotation.y,
        }),
        turboVisual: () => ({
          wheels: ["FL", "FR", "RL", "RR"].map((corner) => {
            const wheel = this.car.group.getObjectByName(`hub_center_${corner}`);
            return wheel ? { spin: wheel.rotation.x, steer: wheel.parent?.rotation.y } : null;
          }),
          wing: this.car.group.getObjectByName("rear_spoiler") !== undefined,
        }),
        heroCount: () => this.world.heroCount(),
        trafficPos: () => this.traffic.debugPositions(),
        ramps: () => this.world.ramps.map((r) => ({ x: r.x, z: r.z, dx: r.dx, dz: r.dz })),
        air: () => ({ airY: this.car.airY, airV: this.car.airV }),
        freeCam: (a: number[] | null) => {
          this.freeCam = a;
        },
        lightState: () =>
          this.world.lights.map((l) => ({
            t: Math.round(l.timer * 100) / 100,
            xLit: l.lampsX.findIndex((m) => m.emissiveIntensity > 2),
            zLit: l.lampsZ.findIndex((m) => m.emissiveIntensity > 2),
          })),
        speed: () => Math.hypot(this.car.vel.x, this.car.vel.z),
        tris: () => {
          let n = 0;
          this.scene.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh || !mesh.geometry) return;
            const geo = mesh.geometry;
            n += (geo.index ? geo.index.count : geo.attributes.position?.count ?? 0) / 3;
          });
          return Math.round(n);
        },
      };
    }
  }

  private configureCar(car: Car): void {
    car.onSmoke = (x, z, strong) => this.effects.spawnSmoke(x, z, strong, car.airY);
    car.onLensBreak = (at, rear) => {
      this.effects.breakLens(at, rear, car.airY, car.vel);
      this.audio.glassBreak();
    };
    car.onImpact = (x,y,z,amount) => this.effects.impact(x,y,z,amount);
    car.onWheelLost = (x, z) => {
      const geo = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12);
      geo.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ color: 0x0a0a0c })
      );
      m.position.set(x, 0.34, z);
      this.scene.add(m);
      this.debris.push(m);
      this.toast("Отвалилось колесо! Машина ведёт в сторону", true);
      this.audio.thud(0.7);
    };
    car.onPartLost = (x, z, kind) => {
      const dark = new THREE.MeshStandardMaterial({ color: 0x17191f });
      const part =
        kind === "spoiler"
          ? new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 0.4), dark)
          : new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.2, 0.34), dark);
      part.position.set(x, kind === "spoiler" ? 0.5 : 0.36, z);
      part.rotation.y = Math.random() * Math.PI;
      this.scene.add(part);
      this.debris.push(part);
      this.toast(kind === "spoiler" ? "Отвалился спойлер!" : "Отвалился бампер!", true);
      this.audio.thud(0.5);
    };

    // blob shadow under car
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(3.9, 6.7),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        map: getCarGlowTexture(),
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      })
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    blob.userData.ownCarGeometry = true;
    blob.name = "blob-shadow";
    car.group.add(blob);
  }

  // ================= screens =================

  private clearScreen(): void {
    this.screenEl.innerHTML = "";
    this.screenEl.style.display = "none";
  }

  private showroomStatus(): string {
    return `<p class="showroom-message" role="status">Загрузка модели…</p>
      <button type="button" class="btn small showroom-retry" hidden>Повторить загрузку</button>`;
  }

  private mountShowroomStage(): void {
    this.showroomObserver.disconnect();
    this.showroomDrag = null;
    const stage = this.screenEl.querySelector<HTMLElement>("[data-showroom-stage]");
    this.showroomStage = stage;
    this.frameShowroom();
    if (!stage) return;
    this.showroomObserver.observe(stage);
    stage.querySelector(".showroom-retry")!.addEventListener("click", () => {
      const { glb } = this.showroomSpec();
      if (this.heroModels.get(glb) === "failed") this.heroModels.delete(glb);
      this.refreshShowroom();
    });
    if (this.screen !== "cars" && this.screen !== "garage") return;
    for (const control of this.screenEl.querySelectorAll(".pit-head, .pit-car, .pit-rack, .garage-identity, .garage-detail, .garage-picker")) {
      this.showroomObserver.observe(control);
    }
    stage.addEventListener("pointerdown", (event) => {
      if (this.showroomDrag || stage.dataset.model === "covered" || !event.isPrimary || event.button !== 0 || (event.target as Element).closest("button")) return;
      this.showroom.setMomentum(0);
      this.showroomDrag = { pointer: event.pointerId, x: event.clientX, time: event.timeStamp, speed: 0 };
      stage.setPointerCapture(event.pointerId);
    });
    stage.addEventListener("pointermove", (event) => {
      const drag = this.showroomDrag;
      if (drag?.pointer !== event.pointerId) return;
      const radians = (event.clientX - drag.x) * .013;
      const ms = Math.max(1, event.timeStamp - drag.time);
      const speed = THREE.MathUtils.clamp(radians * 1000 / ms, -6, 6);
      drag.speed += (speed - drag.speed) * (1 - Math.exp(-ms / 36));
      this.showroom.rotate(radians);
      drag.x = event.clientX;
      drag.time = event.timeStamp;
    });
    const endDrag = (event: PointerEvent) => {
      const drag = this.showroomDrag;
      if (drag?.pointer !== event.pointerId) return;
      this.showroomDrag = null;
      const age = Math.max(0, event.timeStamp - drag.time);
      if (event.type === "pointerup" && age < 90 && !this.reducedMotion.matches) {
        this.showroom.setMomentum(drag.speed * Math.exp(-age / 50));
      }
    };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);
    stage.addEventListener("lostpointercapture", endDrag);
    stage.addEventListener("keydown", (event) => {
      if (stage.dataset.model === "covered" || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      this.showroom.rotate(event.key === "ArrowLeft" ? -0.32 : 0.32);
    });
  }

  private showroomSpec(): CarSpec {
    if (this.screen === "cars") return this.withGaragePaint(this.garageCarSpec(CAR_CATALOG[this.garageIndex].id));
    const car = this.withGaragePaint(this.currentCarSpec());
    return car;
  }

  private refreshShowroom(): void {
    if (!SHOWROOM_SCREENS.has(this.screen) || (!this.showroomStage)) return;
    const car = this.showroomSpec();
    this.requestHero(car.glb);
    const hero = this.heroFor(car);
    const body = (this.screen === "garage" || this.screen === "cars")
      ? this.profileStore.snapshot.garage.ownedById[car.glb]?.body : undefined;
    if (hero) this.showroom.setCar(car, this.profile.upgrades[car.id] ?? STOCK_UPGRADES, hero, body);
    else this.showroom.clearCar();
    if (this.showroomStage) {
      const failed = this.heroModels.get(car.glb) === "failed";
      this.showroomStage.dataset.car = car.id;
      if (this.screen === "cars") {
        this.showroomStage.tabIndex = 0;
        this.showroomStage.setAttribute("aria-label", "Осмотр машины");
      }
      this.showroomStage.dataset.model = hero ? "ready" : failed ? "failed" : "loading";
      const message = this.showroomStage.querySelector<HTMLElement>(".showroom-message")!;
      message.hidden = !!hero;
      message.textContent = failed ? "Модель не загрузилась" : "Загрузка модели…";
      this.showroomStage.querySelector<HTMLElement>(".showroom-retry")!.hidden = !failed;
    }
  }

  showScreen(s: GameScreen): void {
    if (s === "playing" && this.rotationSuspended) s = "paused";
    if (this.screen === "season-scene" && s !== "season-scene") this.audio.stopStoryAmbience();
    if (this.screen === "race-replay" && s !== "race-replay") {
      this.seasonReplay.stop();
      this.effects.group.visible = true;
    }
    if (this.screen === "result" && s !== "result") {
      this.stopResultPreview();
      this.finishReplay.stop();
      this.renderer.domElement.style.opacity = "";
    }
    if (this.screen === "playing" && s === "result" && !this.seasonRun) {
      this.shake = 0;
      if (!this.reducedMotion.matches) {
        const world = this.world;
        this.finishReplay.begin(this.car, this.elapsed, this.lastResult.ok, {
          coastAt: (position, velocity) =>
            !world.isOpenWater(position.x, position.z) && world.collideBuildings(position, 1.15, velocity) === 0,
          cameraAt: (x, z) => world.isOnRoad(x, z),
        });
      }
    }
    const finishedTestDrive = s === "cars" ? this.testDrive : undefined;
    if (s !== "playing" && s !== "paused" && s !== "settings" && s !== "result") {
      if (this.practiceRun) this.exitPractice();
    }
    if (s === "cars" && this.screen !== "cars") {
      this.garageReturn = finishedTestDrive?.back ?? (this.screen === "garage" ? "garage" : "season");
      const carId = finishedTestDrive?.car.id ?? this.profile.carId;
      this.garageIndex = Math.max(0, CAR_CATALOG.findIndex(car => car.id === carId));
    }
    if (this.seasonRun) {
      if (s === "paused") pauseAttempt(this.seasonRun.state);
      else if (s === "playing") resumeAttempt(this.seasonRun.state);
      {
        if (s === "playing") this.startDrivingMusic();
        else this.audio.silenceDriving();
      }
    } else {
      if (this.screen === "playing" && s !== "playing") this.audio.silenceDriving();
      if (this.screen === "paused" && s === "playing") this.startDrivingMusic();
    }
    if (this.practiceMarkings) {
      this.practiceMarkings.visible = s === "playing" && !!this.practiceRoute;
    }
    this.screen = s;
    if (s === "playing" || (s === "season-brief" && !this.seasonCard?.route.competition)) {
      void this.prepareWorldModels();
    }
    this.screenEl.dataset.screen = s;
    if (s !== "playing" && s !== "paused") this.tutorialEl.close();
    this.hudEl.style.display = s === "playing" ? "block" : "none";
    if (s !== "playing" && s !== "paused" && s !== "settings") this.countdownLeft = 0;
    this.updateCountdown();
    if (s === "playing" && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.input.setDriving(s === "playing" && !this.tutorialEl.open && this.saveStatus !== "conflict");
    if (isSeasonPage(s)) {
      this.seasonNavigation.render(s);
    }
    else if (s === "season-brief") this.renderSeasonBrief();
    else if (s === "season-saving") this.renderSeasonSaving();
    else if (s === "garage") this.renderGarage();
    else if (s === "season-school") this.renderSchool();
    else if (s === "season-garage-test") this.renderGarageTest();
    else if (s === "cars") this.renderCars();
    else if (s === "paused") this.seasonRun ? this.renderSeasonPaused() : this.renderPaused();
    else if (s === "result") this.seasonReceipt ? this.renderSeasonResult() : this.renderResult();
    else if (s === "race-replay") this.renderSeasonReplay();
    else if (s === "settings") this.renderSettings();
    else this.clearScreen();
    this.mountShowroomStage();
    this.refreshShowroom();
    if (s !== "playing" && s !== "season-scene") {
      (this.screenEl.querySelector<HTMLButtonElement>("button.is-primary, button.btn.primary")
        ?? this.screenEl.querySelector<HTMLButtonElement>("button"))?.focus({ preventScroll: true });
    }
    if (finishedTestDrive) this.screenEl.querySelector<HTMLButtonElement>('[data-a="test-drive"]')?.focus({ preventScroll: true });
  }

  private async persistProfile(): Promise<SaveStatus> {
    const status = await this.profileStore.save();
    if (!this.disposed) this.showSaveStatus(status);
    return status;
  }

  private showSaveStatus(status: SaveStatus): void {
    if (status === this.saveStatus) return;
    this.saveStatus = status;
    this.saveNotice.hidden = status === "saved";
    this.saveNotice.classList.toggle("save-conflict", status === "conflict");
    this.saveNotice.replaceChildren();
    if (status === "saved") return;

    const conflict = status === "conflict";
    this.saveNotice.append(
      el("span", "", conflict
        ? "Сохранение изменилось в другой вкладке. Загрузи последнюю версию, чтобы продолжить."
        : "Прогресс пока не сохранился. Разреши сохранение данных сайта или освободи место."),
      el("button", "btn small", conflict ? "Загрузить сохранение" : "Повторить сохранение"),
    );
    const button = this.saveNotice.querySelector("button")!;
    button.addEventListener("click", () => {
      if (conflict) window.location.reload();
      else if (this.garagePending) void this.runGarageCommand(this.garagePending);
      else void this.persistProfile();
    });
    if (conflict) {
      this.tutorialEl.close();
      this.updateCountdown();
      this.input.setDriving(false);
      this.audio.silenceDriving();
      this.screenEl.inert = true;
      this.hudEl.inert = true;
      button.focus();
    }
  }

  private refreshProfile = (): void => {
    void this.profileStore.refresh().then(conflict => {
      if (conflict && !this.disposed && !this.garageWriting) this.showSaveStatus("conflict");
    });
  };

  private visibilityChanged = (): void => {
    if (document.hidden) this.pauseForBackground();
    if (document.hidden && this.screen === "playing" && !this.tutorialEl.open) this.togglePause();
  };

  private pauseForBackground = (): void => {
    if (this.screen === "race-replay") this.seasonReplayPaused = true;
    if (this.screen === "season-scene") this.audio.stopStoryAmbience();
    if (this.screen === "playing" && this.seasonRun) this.showScreen("paused");
  };

  private get carWrecked(): boolean {
    const { selectedCarId, ownedById } = this.profileStore.snapshot.garage;
    return isWrecked(ownedById[selectedCarId]?.body);
  }

  private openBodyShop(): void {
    this.clearSeasonAttempt();
    this.garagePart = "body";
    this.seasonNavigation.openOffice("garage", "season");
  }

  private openSeasonBrief(card: SeasonCard): void {
    if (this.carWrecked && card.launch !== "rental") return this.openBodyShop();
    if (this.seasonRun?.state.phase === "result") this.clearSeasonAttempt();
    this.seasonCard = card;
    this.seasonError = "";
    this.seasonAid = undefined;
    this.seasonAidSelected = false;
    this.showScreen("season-brief");
    // Run the one-time reflection pass after the brief has painted. This overlaps
    // the downloads and keeps the first visible frame free of PMREM setup.
    if (!this.probe) requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!this.disposed && this.screen === "season-brief" && !this.probe) this.probe = studioProbe(this.renderer);
    }));
    void this.profileStore.repository.availableAssistance(card.mission, card.launch).then(aid => {
      if (this.disposed || this.seasonCard !== card || this.screen !== "season-brief" || this.seasonOperation) return;
      this.seasonAid = aid === "calmer-pace" && !card.route.competition?.calmerPace ? undefined : aid;
      showBriefAssistance(this.screenEl, this.seasonAid, this.seasonAidSelected);
    }).catch(error => console.error("Could not read mission assistance", error));
  }

  private renderSeasonBrief(): void {
    const card = this.seasonCard;
    if (!card) return this.showScreen("season");
    const nav = this.seasonNavigation;
    const vehicle = card.launch === "rental" ? SEASON_STARTER_CAR : this.currentCarSpec();
    this.requestHero(vehicle.glb);
    if (card.route.competition) this.requestHero(card.route.competition.rivalSpec.glb);
    renderSeasonBrief(this.screenEl, card, this.seasonOperation, this.seasonError, {
      car: vehicle.name,
      carId: vehicle.id,
      garage: card.launch !== "rental" && this.profileStore.snapshot.career.completedMissionIds.includes("K01"),
      reply: card.mission.missionId === "T03" ? resolveStartSheet(this.profileStore.snapshot) : undefined,
      assistance: this.seasonAid, aidSelected: this.seasonAidSelected,
    });
    const checkbox = this.screenEl.querySelector<HTMLInputElement>("[name=season-assistance]");
    if (checkbox) checkbox.onchange = () => { this.seasonAidSelected = checkbox.checked; };
    this.bindScreen({
      "season-start": () => {
        if (window.matchMedia("(orientation: portrait)").matches) {
          this.renderSeasonOperation("Поверни устройство горизонтально, чтобы начать заезд.");
          return;
        }
        void this.startSeasonAttempt();
      },
      "season-garage": () => nav.openOffice("garage"),
      back: () => card.launch === "rental" ? this.openBodyShop() : this.showScreen(nav.backFromBrief ?? "season"),
    });
  }

  private renderSeasonOperation(message: string): void {
    if (this.screen === "season") {
      const status = this.screenEl.querySelector("[data-season-status]");
      if (status) status.textContent = message;
      return;
    }
    showSeasonOperation(this.screenEl, this.seasonOperation, message);
  }

  private renderSeasonPaused(): void {
    const nav = this.seasonNavigation;
    renderSeasonPaused(this.screenEl, this.seasonOperation, this.seasonError, this.input.isTouch);
    this.bindScreen({
      resume: () => this.togglePause(), retry: () => {
        if (window.matchMedia("(orientation: portrait)").matches) {
          this.renderSeasonOperation("Поверни устройство горизонтально, чтобы повторить заезд.");
          return;
        }
        void this.startSeasonAttempt(true);
      },
      "season-settings": () => { this.settingsFrom = "paused"; nav.openOffice("settings"); },
      quit: () => { void this.leaveSeasonAttempt(); },
    });
  }

  private renderSeasonSaving(): void {
    renderSeasonSaving(this.screenEl, this.seasonOperation, this.seasonError);
    this.bindScreen({ "season-save": () => { void this.saveSeasonResult(); } });
  }

  private renderSeasonResult(): void {
    const result = this.seasonRun?.result ?? this.seasonHistoryResult;
    const receipt = this.seasonReceipt;
    if (!result || !receipt) return;
    const nav = this.seasonNavigation;
    const history = !!this.seasonHistoryResult;
    const success = result.status === "completed" || result.status === "won";
    const story = this.seasonCard?.launch === "story";
    const rental = this.seasonCard?.launch === "rental";
    const garage = !history && (rental ? success : this.carWrecked);
    const repeatable = !garage && !!this.seasonCard && !(success && (this.seasonCard.launch === "free" || this.seasonCard.launch === "rematch"));
    renderSeasonResult(this.screenEl, result, receipt, this.profile.money, repeatable, this.seasonOperation, this.seasonError, {
      garage, next: !history && !garage && success && story,
      fromPhone: history && nav.backFromResult === "season-phone",
      fromCareer: nav.backFromResult === "season-career",
      careerCard: this.seasonCard?.launch === "story" || this.seasonCard?.launch === "archive" ? this.seasonCard : undefined,
      canSeeBoards: !history && !garage && !rental, school: !history && !garage && !rental && !success,
    });
    if (!history && this.seasonReplay.available) {
      if (!this.reducedMotion.matches && this.startReplay(true)) {
        const panel = this.screenEl.querySelector<HTMLElement>(".dispatch-receipt")!;
        panel.classList.add("with-preview");
        this.previewPaused = false;
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "preview-toggle";
        toggle.textContent = "Повтор";
        toggle.setAttribute("aria-label", "Пауза фонового повтора");
        toggle.onclick = () => {
          this.previewPaused = !this.previewPaused;
          toggle.classList.toggle("stopped", this.previewPaused);
          toggle.setAttribute("aria-label", this.previewPaused ? "Продолжить фоновый повтор" : "Пауза фонового повтора");
        };
        panel.append(toggle);
      }
      const watch = el("button", "btn", "Смотреть повтор") as HTMLButtonElement;
      watch.type = "button";
      watch.dataset.a = "season-watch";
      const actions = this.screenEl.querySelector(".shift-actions");
      actions?.append(watch);
    }
    this.bindScreen({
      "repair-garage": () => this.openBodyShop(),
      "season-watch": () => this.openSeasonReplay(),
      "season-repeat": () => {
        if (window.matchMedia("(orientation: portrait)").matches) {
          this.renderSeasonOperation("Поверни устройство горизонтально, чтобы повторить заезд.");
          return;
        }
        void this.startSeasonAttempt(true);
      },
      "season-next": () => nav.continueAfterResult(result.missionId),
      "season-school": () => {
        this.clearSeasonAttempt();
        this.openSchool("season", practiceForSeasonResult(result.family, result.reason, result.metrics));
      },
      "season-work": () => { this.clearSeasonAttempt(); nav.go("season-work"); },
      "season-club": () => { this.clearSeasonAttempt(); nav.go("season-club"); },
      "season-phone": () => { this.clearSeasonAttempt(); nav.selectPhone("receipts"); },
      quit: () => { this.clearSeasonAttempt(); this.showScreen(nav.backFromResult); },
    });
  }

  private startReplay(preview: boolean): boolean {
    const probe = new THREE.Vector3();
    const velocity = new THREE.Vector3();
    const sight = new THREE.Line3();
    const centre = new THREE.Vector3();
    const obscuresFront = (vehicle: THREE.Object3D) => {
      if (!vehicle.visible) return false;
      centre.copy(vehicle.position);
      centre.y += 0.8;
      sight.closestPointToPoint(centre, true, probe);
      return centre.distanceToSquared(probe) < 1.8 * 1.8;
    };
    const clear = (position: THREE.Vector3, front: boolean) => {
      if (front) {
        sight.start.copy(this.car.group.position);
        sight.start.y += 0.8;
        sight.end.copy(position);
        if (this.seasonCompetition && obscuresFront(this.seasonCompetition.rival.group)) return false;
        const traffic = this.activeTraffic?.group;
        if (traffic?.visible && traffic.children.some(obscuresFront)) return false;
      }
      probe.copy(position);
      this.world.collideBuildings(probe, 0.35, velocity.set(1, 0, 1), position.y);
      const { x, y, z } = this.car.group.position;
      this.world.clipChaseCamera(probe, x, y, z);
      return probe.distanceToSquared(position) < 0.0001;
    };
    const started = preview ? this.seasonReplay.beginPreview(clear) : this.seasonReplay.begin(clear);
    if (!started) return false;
    this.world.hideDestination();
    return true;
  }

  private stopResultPreview(): void {
    if (!this.seasonReplay.previewing) return;
    this.seasonReplay.stop();
    this.camera.clearViewOffset();
    this.renderer.domElement.style.opacity = "";
    this.effects.group.visible = true;
    this.screenEl.querySelector(".with-preview")?.classList.remove("with-preview");
    this.screenEl.querySelector(".preview-toggle")?.remove();
  }

  private openSeasonReplay(): void {
    if (!this.seasonRun?.result || !this.seasonReceipt || this.seasonOperation) return;
    this.stopResultPreview();
    if (!this.startReplay(false)) return;
    this.seasonReplayPaused = this.reducedMotion.matches;
    this.effects.group.visible = false;
    this.showScreen("race-replay");
  }

  private closeSeasonReplay(): void {
    this.showScreen("result");
    this.screenEl.querySelector<HTMLButtonElement>('[data-a="season-watch"]')?.focus({ preventScroll: true });
  }

  private renderSeasonReplay(): void {
    this.screenEl.style.display = "flex";
    this.screenEl.innerHTML = `<section class="replay-player" aria-labelledby="replay-title">
      <header class="replay-heading">
        <h2 id="replay-title">Повтор заезда</h2>
        <div class="replay-angles" role="group" aria-label="Ракурс камеры">
          <button type="button" data-a="view-auto" aria-pressed="true">Авто</button>
          <button type="button" data-a="view-front" aria-pressed="false">Спереди</button>
          <button type="button" data-a="view-rear" aria-pressed="false">Сзади</button>
        </div>
        <button type="button" class="btn small" data-a="season-replay-close">К результату</button>
      </header>
      <div class="replay-controls">
        <button type="button" class="btn small" data-a="season-replay-toggle"></button>
        <input type="range" min="0" max="${this.seasonReplay.duration}" step="any" value="0" aria-label="Позиция в повторе">
        <output></output>
      </div>
    </section>`;
    const selectView = (view: ReplayView) => {
      this.seasonReplay.setView(view);
      for (const button of this.screenEl.querySelectorAll<HTMLButtonElement>(".replay-angles button")) {
        button.setAttribute("aria-pressed", String(button.dataset.a === `view-${view}`));
      }
    };
    this.bindScreen({
      "view-auto": () => selectView("auto"),
      "view-front": () => selectView("front"),
      "view-rear": () => selectView("rear"),
      "season-replay-close": () => this.closeSeasonReplay(),
      "season-replay-toggle": () => {
        if (this.seasonReplay.time >= this.seasonReplay.duration) {
          this.seasonReplay.seek(0);
          this.seasonReplayPaused = false;
        } else this.seasonReplayPaused = !this.seasonReplayPaused;
        this.updateSeasonReplayControls();
      },
    });
    const range = this.screenEl.querySelector("input")!;
    range.addEventListener("input", () => {
      this.seasonReplay.seek(range.valueAsNumber);
      this.updateSeasonReplayControls();
    });
    range.addEventListener("keydown", event => {
      if (event.key === "Escape") this.closeSeasonReplay();
    });
    this.updateSeasonReplayControls();
  }

  private updateSeasonReplayControls(): void {
    const { time, duration } = this.seasonReplay;
    const seek = this.screenEl.querySelector<HTMLInputElement>('.replay-controls input')!;
    const label = this.screenEl.querySelector('.replay-controls output')!;
    const toggle = this.screenEl.querySelector('[data-a="season-replay-toggle"]')!;
    const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
    const timestamp = `${clock(time)} / ${clock(duration)}`;
    const action = time >= duration ? "Сначала" : this.seasonReplayPaused ? "Смотреть" : "Пауза";
    seek.value = String(time);
    if (label.textContent !== timestamp) {
      label.textContent = timestamp;
      seek.setAttribute("aria-valuetext", timestamp);
    }
    if (toggle.textContent !== action) toggle.textContent = action;
  }

  private clearSeasonAttempt(): void {
    this.stopResultPreview();
    this.seasonReplay.reset();
    if (this.activeWorld) this.world.hideDestination();
    this.seasonRun = undefined;
    this.seasonCompetition?.rival.group.removeFromParent();
    this.seasonCompetition?.rival.dispose();
    this.seasonCompetition = undefined;
    if (this.activeTraffic) this.activeTraffic.group.visible = true;
    this.seasonDriving = new SeasonDriving();
    this.seasonRunPlan = undefined;
    this.seasonGuide = undefined;
    this.seasonReceipt = undefined;
    this.seasonHistoryResult = undefined;
    this.seasonGates = undefined;
    this.seasonError = "";
    delete this.hudEl.dataset.season;
  }

  private async startSeasonAttempt(retry = false, recovery?: ActiveSeasonAttempt): Promise<void> {
    const openCard = recovery ? recovery.card : this.seasonCard;
    const repository = this.profileStore.repository;
    if (!openCard || this.seasonOperation || this.seasonRun?.state.phase === "settling") return;
    if (!recovery && (openCard.launch === "rental"
      ? !needsRental(this.profileStore.snapshot) : this.carWrecked)) return this.openBodyShop();
    const previousResult = this.seasonRun?.result ?? this.seasonHistoryResult;
    const completed = previousResult?.status === "completed" || previousResult?.status === "won";
    if (retry && completed && (openCard.launch === "free" || openCard.launch === "rematch")) return;
    const archive = retry && completed && openCard.launch === "story"
      ? getArchiveCard(openCard.mission.missionId, "archive") : undefined;
    const card = archive ?? openCard;
    const assistance = retry ? previousResult?.assistance : this.seasonAidSelected ? this.seasonAid : undefined;
    if (!repository) {
      this.renderSeasonOperation("Хранилище недоступно. Перезагрузи игру для повтора.");
      return;
    }
    const old = this.seasonRun;
    this.seasonOperation = true;
    this.audio.ensure();
    this.renderSeasonOperation("Готовим заезд…");
    try {
      if (await this.profileStore.flush() !== "saved") {
        this.seasonError = "Сначала сохрани настройки и гараж.";
        return;
      }
      if (!card.route.competition && !(await this.prepareWorldModels())) {
        this.seasonError = "Машины трафика не загрузились. Попробуй начать заезд ещё раз.";
        return;
      }
      if (this.disposed) return;
      const recoveredPlan = recovery?.plan;
      const revisedRoute = recoveredPlan && recoveredPlan.routeVersion < card.mission.routeVersion;
      const retryPlan = retry && !archive ? this.seasonRunPlan : undefined;
      const plan = revisedRoute ? compileRunPlan(card, recoveredPlan.vehicle, recoveredPlan.assistance)
        : recoveredPlan ?? retryPlan ?? compileRunPlan(card, {
          carId: this.profile.carId, tune: {
            ...this.currentUpgrades(),
            mounts: this.profileStore.snapshot.garage.ownedById[this.currentCarSpec().glb]?.tuning.mounts ?? 0,
          },
        }, assistance);
      const replacement = recovery?.attemptId ?? (old && old.state.phase !== "result" ? old.state.attemptId : undefined);
      const started = await reserveSeasonAttempt(repository, plan, replacement);
      if (this.disposed) return;
      if (started.kind !== "started") {
        if (started.kind === "wrecked" || started.kind === "rentalUnavailable") {
          if (recovery) await closeSeasonAttempt(repository, recovery.attemptId);
          this.profileStore.acceptSnapshot(started.snapshot);
          return this.openBodyShop();
        }
        if (started.kind === "activeAttempt") {
          this.showScreen("season");
          return;
        }
        this.seasonError = started.kind === "notOwned" ? "Этой машины нет в гараже."
          : started.kind === "locked" ? "Этот заезд сейчас закрыт. Проверь карту сезона и приглашения."
            : "Заезд не начат. Попробуй ещё раз.";
        return;
      }
      old?.abandon();
      this.profileStore.acceptSnapshot(started.snapshot);
      this.clearSeasonAttempt();
      const reservedPlan = started.plan;
      this.seasonRun = new SeasonRun(started.attemptId, reservedPlan, { carId: reservedPlan.vehicle.carId, maxHp: 100, ...started.body });
      this.seasonRunPlan = reservedPlan;
      this.seasonCard = card;
      this.attachSeasonWorld(card, started.body);
      if (reservedPlan.assistance !== plan.assistance) this.toast("Сохранена настройка помощи из предыдущего старта");
    } catch (error) {
      console.error("Could not begin the season attempt", error);
      this.seasonError = "Не удалось начать заезд. Попробуй ещё раз.";
    } finally {
      this.seasonOperation = false;
      if (!this.disposed) this.renderSeasonOperation(this.seasonError);
    }
  }

  private async leaveSeasonAttempt(): Promise<void> {
    const run = this.seasonRun;
    const repository = this.profileStore.repository;
    if (!run || !repository || this.seasonOperation || run.state.phase === "settling") return;
    this.seasonOperation = true;
    this.renderSeasonOperation("Отменяем заезд…");
    try {
      const abandoned = await abandonSeasonAttempt(repository, run);
      if (this.disposed) return;
      if (!abandoned) {
        this.seasonError = "Заезд пока не отменён. Попробуй ещё раз.";
        return;
      }
      if (run.state.plan.launch === "rental") return this.openBodyShop();
      this.clearSeasonAttempt();
      this.showScreen(this.seasonNavigation.backFromResult === "season-career" ? "season-career" : "season");
    } catch (error) {
      console.error("Could not abandon the season attempt", error);
      this.seasonError = "Заезд пока не отменён. Попробуй ещё раз.";
    } finally {
      this.seasonOperation = false;
      if (!this.disposed) this.renderSeasonOperation(this.seasonError);
    }
  }

  private attachSeasonWorld(card: SeasonCard, body: BodyState): void {
    const { route } = card;
    this.car = this.careerCar;
    this.scene.add(this.car.group);
    const plan = this.seasonRun!.state.plan;
    const spec = plan.launch === "rental" ? { ...SEASON_STARTER_CAR, color: 0xf2ab35 } : this.withGaragePaint(this.garageCarSpec(plan.vehicle.carId));
    const { engine = 0, tires = 0, turbo = 0, suspension = 0, mounts = 0 } = plan.vehicle.tune;
    const upgrades = { engine, tires, turbo, suspension };
    this.careerCar.setSpec(tunedSpec(spec, upgrades, mounts), this.heroFor(spec) ?? null);
    this.careerCar.setUpgrades(upgrades);
    this.careerCar.restoreBody(body);
    this.requestHero(spec.glb);
    this.useWorld(route.mapId, publishedCity(route.mapId)?.layout, plan.timeOfDay);
    this.resetStreet();
    this.car.resetPose(route.spawn.x, route.spawn.z, route.spawn.heading, route.competition?.playerSpawn.elevation);
    this.car.cargo = 100;
    this.traffic.resetForPlayer(this.car.pos, plan.trafficSeed ?? route.trafficSeed);
    if (route.competition) {
      const rival = new Car(route.competition.rivalSpec);
      const rivalModel = this.heroFor(route.competition.rivalSpec);
      if (rivalModel) rival.setHeroModel(rivalModel);
      this.seasonCompetition = new CompetitionDriving(route.competition, this.car, rival, plan.rivalPace);
      this.seasonCompetition.onPassReset = () => {
        this.seasonReplay.capture(this.seasonReplayTime - 1e-6, this.car, rival, { force: true });
      };
      this.seasonCompetition.rival.group.name = "season-rival";
      rival.onSmoke = (x,z,strong) => this.effects.spawnSmoke(x,z,strong,rival.airY);
      rival.onLensBreak = (at, rear) => this.effects.breakLens(at, rear, rival.airY, rival.vel);
      rival.onImpact = (x,y,z,amount) => this.effects.impact(x,y,z,amount);
      this.scene.add(this.seasonCompetition.rival.group);
      this.traffic.group.visible = false;
    }
    this.seasonReplay.reset(this.seasonCompetition ? undefined : this.traffic);
    this.seasonReplayTime = 0;
    this.seasonReplay.capture(0, this.car, this.seasonCompetition?.rival);
    this.seasonGates = route.gates && route.firstGates ? new GateProgress(route.gates, route.firstGates) : undefined;
    for (const [index, light] of this.world.lights.entries()) {
      light.timer = 2 + index * 0.5;
      light.phaseId = 0;
    }
    this.world.crossing?.reset();
    this.world.update(0);
    this.redFinedX.clear();
    this.wasInPuddle = false;
    this.elapsed = 0;
    this.nitroFuel = 100;
    this.shake = 0;
    this.roadside.group.removeFromParent();
    this.routeGuide = null;
    this.markedDeliveryGuide = undefined;
    this.arrowAngle = null;
    this.notices.reset();
    this.updateToast();
    this.mode = card.mission.family === "delivery" ? "delivery" : "time-attack";
    this.hDrift.textContent = "";
    Object.assign(this.hudEl.dataset, { mode: this.mode, season: "true", practice: "false",
      sochiDrift: "false", depot: "false", cleanSector: "false" });
    this.countdownLeft = 1000 * this.seasonRun!.countdownTicks / TICKS_PER_SECOND;
    this.updateSeasonDestination();
    this.audio.ensure();
    this.showScreen("playing");
    this.updateHud();
  }

  private async saveSeasonResult(): Promise<void> {
    const run = this.seasonRun;
    const repository = this.profileStore.repository;
    if (!run || !repository || this.seasonOperation || run.state.phase !== "settling") return;
    this.seasonOperation = true;
    this.seasonError = "";
    const animate = this.screen === "playing" && !this.reducedMotion.matches;
    this.finishStart = animate ? performance.now() : undefined;
    this.showScreen("season-saving");
    this.screenEl.classList.toggle("finishing",animate);
    try {
      // Persist immediately, even if the player backgrounds the game mid-fade.
      const [saved] = await Promise.all([
        commitSeasonAttempt(repository, run),
        animate ? new Promise(resolve => setTimeout(resolve, 620)) : undefined,
      ]);
      if (this.disposed) return;
      if (!saved) {
        this.seasonError = "Не удалось сохранить результат. Повтори сохранение.";
        return;
      }
      this.seasonReceipt = saved.receipt;
      this.profileStore.acceptSnapshot(saved.snapshot);
      if (run.result?.status === "completed" || run.result?.status === "won") this.audio.success();
      else this.audio.fail();
      this.showScreen("result");
    } catch (error) {
      console.error("Could not save the season attempt", error);
      this.seasonError = "Не удалось сохранить результат. Повтори сохранение.";
    } finally {
      this.finishStart = undefined;
      this.screenEl.classList.remove("finishing");
      this.seasonOperation = false;
      if (!this.disposed) {
        if (this.screen === "season-saving") this.renderSeasonSaving();
        else this.renderSeasonOperation(this.seasonError);
      }
    }
  }

  private renderCars(): void {
    const roster = CAR_CATALOG.map(({ id }) => {
      const car = this.garageCarSpec(id);
      const owned = this.profile.ownedCars.includes(id);
      const locked = !owned && quotePurchase(this.profileStore.snapshot, id).reason;
      const badge = id === this.profile.carId ? "car" : owned ? "garage" : locked ? "lock" : null;
      const label = car.name.split(" «")[0];
      return `<button type="button" class="garage-tab" data-a="inspect:${car.id}" aria-label="${label}" aria-pressed="false" style="--car-paint:#${car.color.toString(16).padStart(6, "0")}">
        <img src="${new URL(`../assets/ui/roster/${car.id}.webp`, import.meta.url).href}" alt="">
        ${badge ? instrumentIcon(badge).outerHTML : ""}
        <span class="garage-tab-name">${label.replace(/^[^ ]+ /, "")}</span></button>`;
    }).join("");
    this.screenEl.style.display = "grid";
    this.screenEl.innerHTML = `
      <section class="motor-garage dispatch-roster" aria-labelledby="garage-title">
        <header class="garage-header">
          ${backMarkup("Назад", "back", "btn small")}
          <h2 id="garage-title">Выбор машины</h2>
          <span class="garage-balance" aria-label="Баланс">₽${formatCompactNumber(this.profile.money)}</span>
        </header>
        <div class="garage-identity" aria-live="polite"></div>
        <div class="garage-display">
          <div class="showroom-stage garage-stage" data-showroom-stage tabindex="0" role="region" aria-label="Осмотр машины">
            ${this.showroomStatus()}
          </div>
          <article class="garage-detail" aria-labelledby="garage-car-name"></article>
        </div>
        <nav class="garage-picker" aria-label="Выбор машины">
          <button type="button" class="garage-arrow" data-a="car-prev" aria-label="Предыдущая машина">‹</button>
          <div class="garage-roster">${roster}</div>
          <button type="button" class="garage-arrow" data-a="car-next" aria-label="Следующая машина">›</button>
        </nav>
      </section>`;
    const actions = Object.fromEntries(CAR_CATALOG.map(({ id }, index) => [`inspect:${id}`, () => this.inspectCar(index)]));
    this.bindScreen({
      ...actions,
      "car-prev": () => this.moveCarInspection(-1),
      "car-next": () => this.moveCarInspection(1),
      back: () => this.showScreen(this.garageReturn),
    });
    const picker = this.screenEl.querySelector<HTMLElement>(".garage-picker")!;
    picker.addEventListener("keydown", event => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      switch (event.key) {
        case "ArrowLeft": this.moveCarInspection(-1); break;
        case "ArrowRight": this.moveCarInspection(1); break;
        case "Home": this.inspectCar(0); break;
        case "End": this.inspectCar(CAR_CATALOG.length - 1); break;
        default: return;
      }
      event.preventDefault();
      picker.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
    this.renderCarDetails();
  }

  private moveCarInspection(direction: -1 | 1): void {
    this.inspectCar((this.garageIndex + CAR_CATALOG.length + direction) % CAR_CATALOG.length);
  }

  private inspectCar(index: number): void {
    if (!CAR_CATALOG[index] || this.garageIndex === index) return;
    this.garageIndex = index;
    this.renderCarDetails();
    this.refreshShowroom();
  }

  private markInspectedCar(action: string): void {
    for (const tab of this.screenEl.querySelectorAll<HTMLButtonElement>(".garage-tab[aria-pressed]")) {
      const active = tab.dataset.a === action;
      tab.setAttribute("aria-pressed", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) tab.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }

  private garageTest?: { first: CarSpec; second: CarSpec; labels: readonly [string, string]; back: "garage" | "cars"; garageBack: "garage" | "season"; trial: GarageTrial };

  private openGarageTest(first: CarSpec, second: CarSpec, labels: readonly [string, string], back: "garage" | "cars"): void {
    this.garageTest = { first, second, labels, back, garageBack: this.garageReturn, trial: "slalom" };
    this.showScreen("season-garage-test");
  }

  private renderGarageTest(): void {
    const test = this.garageTest;
    if (!test) return;
    const def = GARAGE_TRIALS[test.trial];
    const results = [runGarageTrial(test.first, test.trial), runGarageTrial(test.second, test.trial)];
    const number = (value: number) => value.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
    this.screenEl.style.display = "flex";
    this.screenEl.innerHTML = `<section class="shift-panel garage-test dispatch-sheet" aria-labelledby="garage-test-heading">
      <header class="board-heading">${backMarkup("Назад", "garage-test-back")}<h2 id="garage-test-heading">Сравнение на полигоне</h2></header>
      <div class="shift-actions">${Object.entries(GARAGE_TRIALS).map(([id, trial]) =>
        `<button type="button" class="btn${id === test.trial ? " primary" : ""}" data-a="garage-trial:${id}"
          aria-pressed="${id === test.trial}">${trial.title}</button>`).join("")}</div>
      <p class="shift-copy">${def.cue}</p>
      <table class="garage-test-table">
        <thead><tr><th scope="col">Измерение</th>${test.labels.map(label => `<th scope="col">${label}</th>`).join("")}</tr></thead>
        <tbody>
          <tr><th scope="row">${def.metric}</th>${results.map(result => `<td>${number(result.value)} ${def.unit}</td>`).join("")}</tr>
          <tr><th scope="row">${def.secondary}</th>${results.map(result => `<td>${number(result.secondary)} ${def.secondaryUnit}</td>`).join("")}</tr>
        </tbody>
      </table>
    </section>`;
    this.bindScreen({
      ...Object.fromEntries((Object.keys(GARAGE_TRIALS) as GarageTrial[]).map(id => [`garage-trial:${id}`, () => {
        test.trial = id;
        this.renderGarageTest();
        this.screenEl.querySelector<HTMLButtonElement>(`[data-a="garage-trial:${id}"]`)?.focus();
      }])),
      "garage-test-back": () => {
        const picked = this.garageIndex;
        this.garageTest = undefined;
        this.showScreen(test.back);
        if (test.back === "cars") {
          this.garageReturn = test.garageBack;
          this.inspectCar(picked);
        }
      },
    });
  }

  private renderCarDetails(): void {
    const p = this.profile;
    const car = this.garageCarSpec(CAR_CATALOG[this.garageIndex].id);
    const detail = this.screenEl.querySelector<HTMLElement>(".garage-detail")!;
    const quote = quotePurchase(this.profileStore.snapshot, car.id);
    const tuned = this.tunedOwnedSpec(car);
    const owned = p.ownedCars.includes(car.id);
    const current = p.carId === car.id;
    const price = quote.priceRub.toLocaleString("ru-RU");
    const action = current ? '<button class="btn primary" data-a="tune-car">К тюнингу</button>'
      : owned ? `<button class="btn primary" data-a="select:${car.id}">Выбрать</button>`
      : `<button class="btn primary" data-a="buy:${car.id}" ${quote.reason ? "disabled" : ""}>Купить · ${price} ₽</button>`;
    const predecessor = quote.requiredCarId && this.garageCarSpec(quote.requiredCarId);
    const notes = [
      predecessor ? `Предыдущая машина · ${predecessor.name}${quote.ownsPredecessor ? " (твоя)" : ""}` : "Стартовая машина",
      `Цена ${price} ₽ · Доступно ${quote.balanceRub.toLocaleString("ru-RU")} ₽`,
      !owned && (quote.missingRub > 0 ? `Не хватает ${quote.missingRub.toLocaleString("ru-RU")} ₽`
        : `Остаток после покупки ${(quote.balanceRub - quote.priceRub).toLocaleString("ru-RU")} ₽`),
    ];
    const credits: Record<string, [string, string]> = {
      [STARTER_CAR_ID]: ["https://sketchfab.com/3d-models/lada-2107-low-poly-5959908e4e304234b22f3436291cb588", "Кузов · Name’s_Been_Classified · CC BY 4.0"],
      "350z": ["https://github.com/liteobsidian/delivery-drift-86/blob/main/docs/vehicle-assets.md#openx-assets", "Модель · Blue3D и OpenX Assets"],
      r32: ["https://github.com/liteobsidian/delivery-drift-86/blob/main/docs/vehicle-assets.md#openx-assets", "Модель · Blue3D и OpenX Assets"],
      "m4-g82": ["https://github.com/liteobsidian/delivery-drift-86/blob/main/docs/vehicle-assets.md#bmw-m4-competition-g82", "Модель · SRT Performance · CC BY 4.0"],
      "supra-a90": ["https://sketchfab.com/3d-models/toyota-supra-mk5-a90-30528ef37af844919074498f979b9515", "Кузов · pryanex · CC BY 4.0 · доработан"],
    };
    const credit = credits[car.id];
    const drivetrain = car.drivetrain === "RWD" ? "Задний привод" : car.drivetrain === "AWD" ? "Полный привод" : "";
    const status = current ? "Выбрана" : owned ? "В гараже" : quote.reason ? "Закрыта" : "Доступна";
    const reason = !owned && (predecessor && !quote.ownsPredecessor
      ? `Сначала купи ${predecessor.name}` : quote.missingRub > 0 && `Не хватает ${quote.missingRub.toLocaleString("ru-RU")} ₽`);
    const identity = `<div class="garage-ingress"><span class="car-counter">${String(this.garageIndex + 1).padStart(2, "0")} / ${String(CAR_CATALOG.length).padStart(2, "0")}</span><p class="garage-status">${drivetrain ? `${status} · ${drivetrain}` : status}</p></div>
      <h3 id="garage-car-name">${car.name}</h3>
      ${reason ? `<p class="garage-reason">${reason}</p>` : ""}`;
    this.screenEl.querySelector(".garage-identity")!.innerHTML = identity;
    detail.innerHTML = `
      <div class="garage-inspection">
      <dl class="garage-specs">
        <div class="garage-speed"><dt>Скорость</dt><dd>${speedKmh(tuned.topSpeed)} <small>км/ч</small></dd></div>
        <div class="garage-accel"><dt>0–100</dt><dd>${timeTo100(tuned).toFixed(1).replace(".", ",")} <small>с</small></dd></div>
        <div class="garage-grip"><dt>Сцепление</dt><dd>${tuned.grip.toFixed(1).replace(".", ",")}</dd></div>
      </dl>
      <div id="garage-car-notes" class="dispatch-car-notes" hidden><p class="garage-role">${GARAGE_ROLES[car.glb]}</p>
      ${notes.filter(Boolean).map(note => `<p class="garage-unlock">${note}</p>`).join("")}
      ${credit ? `<a class="garage-credit" href="${credit[0]}" target="_blank" rel="noopener">${credit[1]}</a>` : ""}
      </div><button type="button" class="btn small dispatch-car-info" data-a="car-notes" aria-expanded="false" aria-controls="garage-car-notes">Подробнее</button></div>
      <div class="garage-purchase" ${owned ? "" : 'data-test-drive="true"'}>${action}
        ${owned ? "" : '<button type="button" class="btn test-drive" data-a="test-drive" aria-label="Пробный заезд">Тест-драйв</button>'}
        <button type="button" class="btn test-drive garage-compare" data-a="garage-compare" aria-label="Сравнить на полигоне">Сравнить</button>
      </div>`;
    {
      // The reference is the best stock value in the showroom. Shorter sprint times are better.
      const fleet = CAR_CATALOG.map(({ id }) => this.garageCarSpec(id));
      const scores = [
        tuned.topSpeed / Math.max(...fleet.map(spec => spec.topSpeed)),
        Math.min(...fleet.map(timeTo100)) / timeTo100(tuned),
        tuned.grip / Math.max(...fleet.map(spec => spec.grip)),
      ];
      detail.querySelectorAll<HTMLElement>(".garage-specs > div").forEach((stat, index) => {
        stat.style.setProperty("--score", Math.min(100, scores[index] * 100) + "%");
      });
    }
    this.bindScreen({
      "tune-car": () => this.showScreen("garage"),
      "test-drive": () => this.startTestDrive(car),
      "car-notes": () => {
        const toggle = detail.querySelector<HTMLButtonElement>('[data-a="car-notes"]')!;
        const text = detail.querySelector<HTMLElement>("#garage-car-notes")!;
        const specs = detail.querySelector<HTMLElement>(".garage-specs")!;
        const showNotes = text.hidden;
        toggle.setAttribute("aria-expanded", String(showNotes));
        toggle.textContent = showNotes ? "Характеристики" : "Подробнее";
        text.hidden = !showNotes;
        specs.hidden = showNotes;
      },
      "garage-compare": () => {
        const baseline = this.tunedOwnedSpec(this.currentCarSpec());
        this.openGarageTest(baseline, tuned, [`Текущая · ${baseline.name}`, `Кандидат · ${car.name}`], "cars");
      },
    }, detail);
    this.markInspectedCar(`inspect:${car.id}`);
  }

  private garagePart: UpgradeGroup | "body" | "appearance" = "engine";
  private stylePicker?: { field: keyof VehicleLook; start: number };

  private renderGarage(): void {
    this.stylePicker = undefined;
    const model = this.currentCarSpec().glb;
    const customizable = !!VEHICLE_CATALOG[model];
    if ((this.carWrecked) || (!customizable && this.garagePart === "appearance")) {
      this.garagePart = "body";
    }
    const parts = [...UPGRADE_DEFS.flatMap(part => part.key === "turbo" ? [] : [{ ...part, key: part.key as UpgradeGroup }]),
      { key: "mounts" as const, name: "Крепления" }, { key: "body" as const, name: "Кузов" },
      ...(customizable ? [{ key: "appearance" as const, name: "Стиль" }] : [])];
    this.screenEl.style.display = "grid";
    this.screenEl.innerHTML = `
      <section class="garage pit dispatch-pit">
        <div class="showroom-stage pit-stage garage-stage" data-showroom-stage tabindex="0" role="region" aria-label="Осмотр машины">${this.showroomStatus()}</div>
        <header class="pit-head">
          ${backMarkup("Назад в меню", "back", "")}
          <strong>ГАРАЖ</strong><span>₽ ${formatCompactNumber(this.profile.money)}</span>
        </header>
        <div class="pit-car"><h2>${this.currentCarSpec().name}</h2><button data-a="cars">Сменить машину ${instrumentIcon("go").outerHTML}</button>
          <button type="button" data-a="school">Школа Сани</button></div>
        <article class="pit-detail" aria-live="polite"></article>
        <nav class="pit-rack" data-style="${customizable}" aria-label="Оборудование машины">${parts.map(part => `
          <button data-a="part:${part.key}" data-part="${part.key}">${instrumentIcon(part.key).outerHTML}<span>${part.name}</span></button>`).join("")}</nav>
      </section>`;
    this.bindScreen({
      back: () => this.showScreen(this.seasonNavigation.backFromOffice ?? "season"),
      cars: () => this.showScreen("cars"),
      school: () => this.openSchool("garage"),
      ...Object.fromEntries(parts.map(part => [`part:${part.key}`, () => {
        this.garagePart = part.key;
        this.renderGaragePart();
        this.refreshShowroom();
      }])),
    });
    this.renderGaragePart();
  }

  private renderGaragePart(): void {
    const key = this.garagePart;
    if (key !== "appearance") this.stylePicker = undefined;
    for (const tab of this.screenEl.querySelectorAll<HTMLButtonElement>(".pit-rack button")) {
      const selected = tab.dataset.a === `part:${key}`;
      tab.setAttribute("aria-pressed", String(selected));
      if (selected) tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (key === "appearance") {
      this.renderVehicleStyle();
      return;
    }
    const body = key === "body";
    const snapshot = this.profileStore.snapshot;
    const car = this.currentCarSpec();
    const garageCar = catalogCar(car.id)!;
    const owned = snapshot.garage.ownedById[garageCar.id]!;
    const quote = body ? quoteRepair(snapshot, car.id, "full") : quoteUpgrade(snapshot, car.id, key);
    const level = body ? 0 : owned.tuning[key];
    const complete = quote.reason === "bodyIntact" || quote.reason === "maxLevel";
    const up = this.currentUpgrades();
    const current = this.tunedOwnedSpec(car);
    const next = tunedSpec(car, key === "mounts" || body ? up : { ...up, [key]: Math.min(level + 1, UPGRADE_MAX) },
      owned.tuning.mounts + (key === "mounts" && !complete ? 1 : 0));
    const values = {
      engine: [speedKmh(current.topSpeed), speedKmh(next.topSpeed), "км/ч", "Макс. скорость"],
      tires: [current.grip.toFixed(1), next.grip.toFixed(1), "", "Сцепление"],
      suspension: [Math.round(current.cargoProtect * 100), Math.round(next.cargoProtect * 100), "%", "Защита груза"],
      mounts: [Math.round(current.cargoProtect * 100), Math.round(next.cargoProtect * 100), "%", "Защита груза"],
      body: [Math.round(owned.body.hp), 100, "%", "Состояние кузова"],
    };
    const partRole = {
      engine: "Быстрее разгон на прямой.",
      tires: "Больше бокового сцепления на входе и на выходе из дуги.",
      suspension: "Стабильнее кузов на неровностях и меньше ударов по грузу.",
      mounts: "Крепления защищают груз и немного замедляют разгон.",
      body: "Исправный кузов сохраняет ровный ход после контакта.",
    }[key];
    const [from, to, unit, metric] = values[key];
    const detail = this.screenEl.querySelector<HTMLElement>(".pit-detail")!;
    detail.dataset.part = key;
    const wrecked = body && isWrecked(owned.body);
    const rental = wrecked && needsRental(snapshot);
    const canPrepare = body && !quoteRepair(snapshot, car.id, "minimum").reason;
    detail.innerHTML = `
      <div class="pit-readout"><small>${body ? "ОБСЛУЖИВАНИЕ" : `ТЮНИНГ / УРОВЕНЬ ${level} ИЗ ${UPGRADE_MAX}`}</small>
      <h3>${wrecked ? "Машина разбита" : body ? "Кузов" : key === "mounts" ? "Крепления" : UPGRADE_DEFS.find(def => def.key === key)?.name}</h3>
      <div class="pit-level" aria-hidden="true" style="--completed:${body ? owned.body.hp : 100 * level / UPGRADE_MAX}%"></div>
      <div class="pit-stat"><span>${metric}</span><b>${from}${complete ? "" : ` <em>→ ${to}</em>`} ${unit}</b></div>
      <p class="pit-part-role">${rental ? "Пекарня даст семёрку без залога." : wrecked ? "Для выезда почини машину или выбери другую." : partRole}</p>
      ${quote.missingRub ? `<span class="pit-missing">Не хватает ${quote.missingRub.toLocaleString("ru-RU")} ₽</span>` : ""}</div>
      <div class="dispatch-pit-operations">
      ${rental ? `<button class="pit-install" data-a="rental">Заказ на прокатной <b>+${RENTAL_PAY.toLocaleString("ru-RU")} ₽</b></button>` : `
      <button class="pit-install" data-a="${body ? "repair" : `up:${key}`}" ${quote.reason ? "disabled" : ""}>
        ${complete ? (body ? "Кузов исправен" : "Макс. уровень") : `${body ? "Ремонт" : "Установить"} <b>${quote.priceRub.toLocaleString("ru-RU")} ₽</b>`}</button>`}
      ${canPrepare ? '<button type="button" class="btn small" data-a="prepare">Подготовить до 65% бесплатно</button>' : ""}
      ${!body && !complete
        ? '<button type="button" class="btn small" data-a="garage-compare">Сравнить до и после</button>' : ""}
      </div>`;
    this.bindScreen({
      rental: () => this.openSeasonBrief(rentalCard()),
      repair: () => this.repairCar("full"),
      prepare: () => this.repairCar("minimum"),
      "garage-compare": () => this.openGarageTest(current, next, ["Текущая настройка", "Следующая ступень"], "garage"),
    }, detail);
  }

  private renderVehicleStyle(): void {
    const car = this.currentCarSpec();
    const model = car.glb;
    const catalog = VEHICLE_CATALOG[model]!;
    const look = this.profile.vehicleLooks[model] ?? FACTORY_LOOK;
    const detail = this.screenEl.querySelector<HTMLElement>(".pit-detail")!;
    detail.dataset.part = "appearance";
    const options = {
      paint: [{ id: "factory", name: "Заводская", color: car.color }, ...catalog.paints],
      wrap: [{ id: "none", name: "Без ливреи", color: car.color }, ...catalog.wraps],
      rims: [{ id: "factory", name: catalog.factoryRimName ?? "Заводские" }, ...catalog.rims],
    };
    const selected = look;
    const groups = {
      paint: { title: "Краска", action: "paint" },
      wrap: { title: "Ливреи", action: "livery" },
      rims: { title: "Диски", action: "rims" },
    };
    const swatch = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
    const art = (field: keyof VehicleLook, item: { id: string; color?: number }) => {
      const url = field === "paint" ? undefined : vehicleStylePreview(model, field, item.id);
      if (url) return `<img alt="" src="${url}" decoding="async" draggable="false">`;
      return `<i aria-hidden="true" style="--style-ink:${swatch(item.color ?? 0x9295a5)}"></i>`;
    };
    const setLook = (field: keyof VehicleLook, value: string) => {
      if (this.saveStatus === "conflict") return;
      const next = { ...(this.profile.vehicleLooks[model] ?? FACTORY_LOOK), [field]: value };
      // The Lada's wrap is its entire color texture, including the base paint.
      if (!catalog.paintMask && catalog.wraps.length && field === "paint") next.wrap = "none";
      this.profile.vehicleLooks[model] = next;
      this.careerCar.setVehicleLook(next);
      this.refreshShowroom();
      this.persistProfile();
    };
    const focusStyle = (action: string) => {
      [...detail.querySelectorAll<HTMLButtonElement>("button:enabled")]
        .find(button => button.dataset.a === action)?.focus({ preventScroll: true });
    };
    const renderPicker = (picker: typeof this.stylePicker, action: string) => {
      this.stylePicker = picker;
      this.renderVehicleStyle();
      focusStyle(action);
    };
    const pageSize = (field: keyof VehicleLook) => field === "paint" ? 4 : this.viewportHeight <= 325 ? 2 : 4;
    detail.onkeydown = null;
    if (this.stylePicker) {
      const { field, start } = this.stylePicker;
      const { title, action } = groups[field];
      const size = pageSize(field);
      const maximumPage = Math.ceil(options[field].length / size) - 1;
      const page = Math.min(maximumPage, Math.floor(start / size));
      const visible = options[field].slice(page * size, (page + 1) * size);
      detail.innerHTML = `<section class="style-picker" data-style-field="${field}" data-pages="${maximumPage > 0}" aria-labelledby="style-picker-heading">
        <header>${backMarkup("Назад к стилю", `${action}-back`, "")}
          <div class="style-picker-title"><h3 id="style-picker-heading">${title}</h3>
            ${maximumPage ? `<small>${page + 1} / ${maximumPage + 1}</small>` : ""}</div>
          ${maximumPage ? `<button type="button" data-a="${action}-prev" aria-label="Предыдущие варианты" ${!page ? "disabled" : ""}>‹</button>
            <button type="button" data-a="${action}-next" aria-label="Следующие варианты" ${page === maximumPage ? "disabled" : ""}>›</button>` : ""}
        </header>
        <div class="style-options" role="group" aria-label="${title}">
          ${visible.map(item => `<button type="button" data-a="${action}:${item.id}" aria-pressed="${item.id === selected[field]}" aria-label="${item.name}">
            ${art(field, item)}<span>${item.name}</span>
          </button>`).join("")}
        </div>
      </section>`;
      const close = () => renderPicker(undefined, `${action}-open`);
      detail.onkeydown = event => {
        if (event.key === "Escape" && event.target instanceof Element && event.target.closest(".style-picker")) {
          event.preventDefault();
          close();
        }
      };
      this.bindScreen({
        [`${action}-back`]: close,
        [`${action}-prev`]: () => renderPicker({ field, start: (page - 1) * size }, page === 1 ? `${action}-next` : `${action}-prev`),
        [`${action}-next`]: () => renderPicker({ field, start: (page + 1) * size }, page + 1 === maximumPage ? `${action}-prev` : `${action}-next`),
        ...Object.fromEntries(visible.map(item => [`${action}:${item.id}`, () => {
          setLook(field, item.id);
          renderPicker({ field, start: page * size }, `${action}:${item.id}`);
        }])),
      }, detail);
      return;
    }
    const fields: (keyof VehicleLook)[] = ["paint"];
    if (options.wrap.length > 1) fields.push("wrap");
    if (catalog.rims.length) fields.push("rims");
    const rows = fields.map(field => {
      const { title, action } = groups[field];
      const item = options[field].find(entry => entry.id === selected[field]) ?? options[field][0];
      return `<button type="button" data-a="${action}-open" aria-label="${title} · ${item.name}">
        ${art(field, item)}<span><small>${title}</small>${item.name}</span><b aria-hidden="true">›</b></button>`;
    });
    detail.innerHTML = `<div class="vehicle-style-controls">${rows.join("")}</div>`;
    this.bindScreen(Object.fromEntries(fields.map(field => {
      const { action } = groups[field];
      const index = Math.max(0, options[field].findIndex(item => item.id === selected[field]));
      return [`${action}-open`, () => renderPicker({ field, start: index }, `${action}:${selected[field]}`)];
    })), detail);
  }

  private repairCar(kind: RepairKind): void {
    const carId = this.profile.carId;
    const quote = quoteRepair(this.profileStore.snapshot, carId, kind);
    if (!quote.reason) void this.runGarageCommand(repairCommand({ ...quote, carId, kind, commandId: operationId() }));
  }

  private renderPaused(): void {
    this.screenEl.style.display = "flex";
    renderSeasonPaused(this.screenEl, false, "", this.input.isTouch);
    const help = this.screenEl.querySelector(".pause-help")!;
    const destination = this.schoolLesson ? "К упражнениям" : this.testDrive ? "К машине" : "К смене";
    help.classList.add("pause-tools");
    help.innerHTML = `<strong>${this.practiceTitle}</strong>
      <button class="btn" data-a="help">Как играть</button>
      <button class="btn" data-a="sound">${this.profile.muted ? "Включить звук" : "Выключить звук"}</button>`;
    this.screenEl.querySelector<HTMLElement>('[data-a="season-settings"]')!.dataset.a = "settings";
    this.screenEl.querySelector('[data-a="quit"]')!.innerHTML = instrumentIcon("quit").outerHTML + destination;
    this.bindScreen({
      resume: () => this.togglePause(),
      retry: () => this.startPractice(),
      help: () => this.showTutorial(),
      settings: () => {
        this.settingsFrom = "paused";
        this.showScreen("settings");
      },
      sound: () => {
        this.toggleMute();
        this.renderPaused();
      },
      quit: () => {
        this.world.hideDestination();
        this.showScreen(this.schoolLesson ? "season-school" : this.testDrive ? "cars" : "season");
      },
    });
  }

  private settingsFrom: GameScreen = "season";

  private renderSettings(): void {
    const p = this.profile;
    this.screenEl.style.display = "flex";
    this.screenEl.innerHTML = `
      <section class="driver-hub dh-settings dispatch-settings" aria-labelledby="dh-title">
        <header class="dh-header">${backMarkup("Назад", "back", "dh-back")}<h2 id="dh-title">Настройки</h2></header>
        <div class="dh-scroll dh-soundroom">
          <div class="dh-mixer"><div class="dispatch-volume"><label for="vol-slider">Общая громкость <output id="vol-label">${Math.round(p.volume * 100)}%</output></label><input type="range" id="vol-slider" min="0" max="100" value="${Math.round(p.volume * 100)}"><div class="dh-limits" aria-hidden="true"><span>0%</span><span>100%</span></div>
          <button class="sound-switch dh-switch" role="switch" aria-checked="${!p.muted}" data-a="sound"><span>Звук</span><b>${p.muted ? "Выкл" : "Вкл"}</b><i aria-hidden="true"></i></button>
          </div>${this.seasonPreferencesMarkup()}<div class="dispatch-profile">
          <button type="button" class="btn small" data-a="export-profile">Скачать профиль</button>
          ${this.settingsFrom === "season" && this.profileStore.snapshot.revision === 0 && !this.profileStore.snapshot.garage.ownedById.ae86
            ? '<button type="button" class="btn small" data-a="import-profile">Загрузить профиль из файла</button><input id="profile-file" type="file" accept=".json,application/json" hidden>' : ""}
          <p data-profile-file-status role="status" hidden></p></div></div></div>
      </section>`;
    if (this.settingsFrom !== "paused") extendSettings(this.screenEl, this.profileStore);
    this.bindScreen({
      back: () => {
        const previous = this.settingsFrom === "paused" ? "paused" : this.seasonNavigation.backFromOffice ?? "season";
        this.settingsFrom = "season";
        this.showScreen(previous);
      },
      "export-profile": () => { void this.exportProfile(); },
      "import-profile": () => this.screenEl.querySelector<HTMLInputElement>("#profile-file")?.click(),
      sound: () => {
        this.toggleMute();
        this.renderSettings();
      },
    });
    this.screenEl.querySelector<HTMLInputElement>("#profile-file")?.addEventListener("change", event => {
      const file = (event.currentTarget as HTMLInputElement).files?.[0];
      if (file) void this.importProfile(file);
    });
    for (const control of this.screenEl.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-season-pref]")) {
      control.addEventListener("change", () => { void this.saveSeasonPreference(control); });
    }
    const slider = this.screenEl.querySelector<HTMLInputElement>("#vol-slider");
    slider?.addEventListener("input", () => {
      const v = Number(slider.value) / 100;
      this.profile.volume = v;
      this.audio.setVolume(v);
      const label = this.screenEl.querySelector("#vol-label");
      if (label) label.textContent = `${slider.value}%`;
      if (this.profile.muted && v > 0) {
        this.profile.muted = false;
        this.audio.setMuted(false);
        const toggle = this.screenEl.querySelector(".sound-switch");
        toggle?.setAttribute("aria-checked", "true");
        if (toggle) toggle.querySelector("b")!.textContent = "Вкл";
      }
      this.persistProfile();
    });
  }

  private startDrivingMusic(): void {
    const choice = this.profileStore.snapshot.settings.soundtrack;
    const drift = this.seasonRun?.state.plan.family === "tandem" || this.mode === "drift-trial";
    this.audio.startMusic(choice && choice !== "auto" ? choice : drift ? "phonk" : "rock");
  }

  private seasonPreferencesMarkup(): string {
    const soundtrack = this.profileStore.snapshot.settings.soundtrack ?? "auto";
    const { largeSubtitles, mirrorTouch, engineVolume, musicVolume, storyVolume } = this.profileStore.snapshot.settings;
    const levels = [["engineVolume", "Двигатель", engineVolume], ["musicVolume", "Музыка", musicVolume], ["storyVolume", "Звуки сцен", storyVolume]] as const;
    return `<fieldset class="shift-preferences">
      <legend>Управление и звук</legend>
      <label><input type="checkbox" data-season-pref="mirrorTouch" ${mirrorTouch ? "checked" : ""}> Кнопки слева</label>
      <label><input type="checkbox" data-season-pref="largeSubtitles" ${largeSubtitles ? "checked" : ""}> Крупные субтитры</label>
      ${levels.map(([key, title, value]) => `<label>${title}<input type="range" min="0" max="100" value="${Math.round((value ?? 1) * 100)}" data-season-pref="${key}"></label>`).join("")}
      <label>Саундтрек<select data-season-pref="soundtrack">
        <option value="auto" ${soundtrack === "auto" ? "selected" : ""}>По типу заезда</option>
        <option value="rock" ${soundtrack === "rock" ? "selected" : ""}>Альт-метал</option>
        <option value="phonk" ${soundtrack === "phonk" ? "selected" : ""}>Фонк</option>
      </select></label>
      <p role="status" data-pref-status></p>
    </fieldset>`;
  }

  private async saveSeasonPreference(control: HTMLInputElement | HTMLSelectElement): Promise<void> {
    const key = control.dataset.seasonPref as keyof SeasonPreferences;
    const patch: SeasonPreferences = control instanceof HTMLSelectElement
      ? { soundtrack: control.value as SeasonPreferences["soundtrack"] }
      : control.type === "checkbox"
      ? { [key]: control.checked }
      : { [key]: Number(control.value) / 100 };
    const status = this.screenEl.querySelector("[data-pref-status]");
    if (status) status.textContent = "";
    const saved = await this.profileStore.savePreferences(patch);
    if (saved === "saved") this.applySeasonPreferences();
    if (status) status.textContent = saved === "saved" ? "Настройки сохранены." : "Не удалось сохранить настройку. Повтори действие.";
  }

  private applySeasonPreferences(): void {
    const { mirrorTouch, engineVolume, musicVolume, storyVolume } = this.profileStore.snapshot.settings;
    this.input.mirrorTouch(!!mirrorTouch);
    this.audio.engineVolume = engineVolume ?? 1;
    this.audio.musicVolume = musicVolume ?? 1;
    this.audio.storyVolume = storyVolume ?? 1;
  }

  private profileFileStatus(text: string): void {
    const status = this.screenEl.querySelector<HTMLElement>("[data-profile-file-status]");
    if (status) {
      status.hidden = false;
      status.textContent = text;
    }
  }

  private async exportProfile(): Promise<void> {
    try {
      await this.profileStore.flush();
      const envelope = await this.profileStore.repository.exportSnapshot();
      if (!envelope) { this.profileFileStatus("Профиль не прочитан"); return; }
      const url = URL.createObjectURL(new Blob([JSON.stringify(envelope)], { type: "application/json" }));
      const download = document.createElement("a");
      download.href = url;
      download.download = "delivery-drift-profile.json";
      download.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      this.profileFileStatus("Профиль не прочитан");
    }
  }

  private async importProfile(file: File): Promise<void> {
    try {
      const envelope: ProfileEnvelope = JSON.parse(await file.text());
      await this.profileStore.flush();
      const result = await this.profileStore.repository.importSnapshot(envelope);
      if (result.kind === "saved") window.location.reload();
      else this.profileFileStatus(result.kind === "conflict" ? "В игре уже есть сохранение" : "Файл профиля не прочитан");
    } catch {
      this.profileFileStatus("Файл профиля не прочитан");
    }
  }

  private renderResult(): void {
    const r = this.lastResult;
    const title = r.title;
    const district = { name: this.worldName };
    const school = this.schoolLesson && this.practiceRun;
    const primaryLabel = school && this.schoolDemo ? r.ok ? "Попробовать самому" : "Повторить показ" : school ? "Повторить тренировку" : "Повторить заезд";
    const detailRows = r.lines.map(line => {
      const divider = line.indexOf(": ");
      if (divider < 0 || line.includes("<")) return `<li>${line}</li>`;
      return `<li class="finish-split"><span>${line.slice(0, divider + 1)}</span> <strong>${line.slice(divider + 2)}</strong></li>`;
    }).join("");
    const practice = r.practice;
    const practiceStages = practice ? `<ol class="practice-stages" aria-label="Фазы тренировки">
      ${Object.values(PRACTICE_STEP_NAMES).map((name, index) => {
        const state = practice.steps[index];
        return `<li data-state="${state}" aria-label="${name} · ${PRACTICE_STEP_STATES[state]}">
          <span aria-hidden="true">${state === "done" ? "✓" : state === "retry" ? "↻" : "·"}</span>${name}</li>`;
      }).join("")}</ol>` : "";
    const practiceHistory = practice && practice.attempts.length > 1 ? `<section class="practice-history">
      <h4>Последние попытки</h4>
      <ol>${practice.attempts.map(({number,phase,seconds,ok}) =>
        `<li><span>Попытка ${number}</span><b>${ok ? "Пройдена" : PRACTICE_STEP_NAMES[phase]} · ${shortSeconds(seconds)} с</b></li>`).join("")}</ol>
    </section>` : "";
    const metric = `<strong>${r.metric.value}</strong>`;
    this.screenEl.style.display = "flex";
    this.screenEl.innerHTML = `
      <section class="race-finish result ${r.ok ? "ok" : "bad"}" aria-labelledby="finish-heading">
        <div class="finish-poster">
          <div class="finish-location"><i aria-hidden="true"></i>${district.name}</div>
          <div class="finish-hero">
            <span class="finish-status">${this.practiceTitle}</span>
            <h2 id="finish-heading">${title}</h2>
            <div class="finish-metric">${metric}<span>${r.metric.label}</span></div>
          </div>
        </div>
        <div class="finish-report">
          <h3>Итоги заезда</h3>
          <div class="finish-scroll" tabindex="0" aria-label="Подробности заезда">
            ${practiceStages}<ul class="result-lines">${detailRows}</ul>${practiceHistory}
          </div>
        </div>
        <footer class="finish-actions">
          ${backMarkup(school ? "К упражнениям" : "В меню", "menu", "finish-back")}
          ${this.testDrive ? '<button type="button" data-a="test-drive-return">К машине</button>' : '<button type="button" data-a="garage">В гараж</button>'}
          <button type="button" class="finish-next" data-a="replay">${primaryLabel}<i class="career-arrow" aria-hidden="true"></i></button>
        </footer>
      </section>`;
    this.bindScreen({
      replay: () => {
        if (school && this.schoolDemo && r.ok) {
          this.schoolDemo = false;
          this.startPractice();
        } else if (this.practiceRun) this.startPractice();
      },
      garage: () => {
        this.schoolLesson = undefined;
        this.showScreen("garage");
      },
      "test-drive-return": () => this.showScreen("cars"),
      menu: () => this.showScreen(school ? "season-school" : "season"),
    });
  }

  private bindScreen(actions: Record<string, () => void>, scope = this.screenEl): void {
    scope.querySelectorAll("[data-a]").forEach((n) => {
      n.addEventListener("click", (e) => {
        e.preventDefault();
        if (this.saveStatus === "conflict") return;
        this.audio.ensure();
        this.audio.uiClick();
        const a = (n as HTMLElement).dataset.a!;
        const [act, arg] = a.split(":");
        if (act === "buy" && arg) {
          this.buyCar(arg);
          return;
        }
        if (act === "select" && arg) {
          this.selectCar(arg);
          return;
        }
        if (act === "up" && arg) {
          if (arg === "tires" || arg === "engine" || arg === "suspension" || arg === "mounts") this.buyUpgrade(arg);
          return;
        }
        actions[a]?.();
      });
    });
  }

  private get worldName(): string {
    return this.world.mapId === "krasnodar" ? "Краснодар" : WORLD_MAPS.find(map => map.id === this.world.mapId)!.name;
  }

  private applyCityLight(mapId: WorldMapId, timeOfDay?: string): void {
    const base = CITY_STYLE[mapId];
    const style = timeOfDay === "night"
      ? { ...base, horizon: 0x182338, sky: 0x070b20, fill: 0x849dd9, bounce: 0x3e4543,
        sun: 0xa9c5ff, sunIntensity: 1.05, accent: 0xffc777, accentIntensity: 0.62 }
      : base;
    this.scene.background = new THREE.Color(style.horizon);
    const night = timeOfDay === "night" || (!timeOfDay && (mapId === "tokyo" || mapId === "yokohama"));
    this.scene.fog = new THREE.FogExp2(timeOfDay === "night" ? 0x294363 : style.horizon, night ? .012 : .0078);
    this.keyLight.shadow.needsUpdate = true;
    if (this.activeWorld) {
      this.activeWorld.pavement.night = night;
      this.activeWorld.skyNight.value = Number(night);
      const glow = this.activeWorld.group.getObjectByName("street-glow");
      if (glow) glow.visible = night;
      this.activeWorld.group.traverse(node => {
        if (node.name.startsWith("architecture-") && node instanceof THREE.Mesh) {
          node.material.emissiveIntensity = night ? .86 : .05;
        }
      });
      for (const name of ["stars","moon","lunar-halo"]) {
        const node = this.activeWorld.group.getObjectByName(name);
        if (node) node.visible = night;
      }
    }
    this.activeWorld?.setSkyPalette(style.horizon, style.sky);
    this.ambientLight.intensity = night ? 1.24 : 1.03;
    this.ambientLight.color.setHex(style.fill);
    this.ambientLight.groundColor.setHex(style.bounce);
    this.keyLight.color.setHex(style.sun);
    this.keyLight.intensity = style.sunIntensity * (night ? 1.15 : 1.85);
    this.accentLight.color.setHex(mapId === "tokyo" && timeOfDay !== "night" ? 0xb9cbd0 : style.accent);
    this.accentLight.intensity = style.accentIntensity;
  }

  private useWorld(mapId: WorldMapId, layout = cityLayoutFor(mapId), timeOfDay?: string): void {
    if (this.activeWorld?.layout !== layout) {
      let nextWorld = this.worldCache.get(layout);
      if (!nextWorld) {
        nextWorld = new World(mapId, layout);
        if (this.midriseAsset) nextWorld.setHeroBuildings(this.midriseAsset.root, this.midriseAsset.size);
      }
      this.activeWorld?.group.removeFromParent();
      this.worldCache.delete(layout);
      this.worldCache.set(layout, nextWorld);
      if (this.worldCache.size > WORLD_CACHE_LIMIT) {
        const oldest = this.worldCache.keys().next().value!;
        this.worldCache.get(oldest)!.dispose();
        this.worldCache.delete(oldest);
      }
      this.activeWorld = nextWorld;
      if (mapId === "tokyo") this.requestSeasonMidrise();
      this.applyCityLight(mapId, timeOfDay);
      this.scene.add(this.world.group);
      this.redFinedX.clear();
      this.world.hideDestination();
      this.car.resetPose(0, 0, Math.PI);
      this.activeTraffic?.setWorld(nextWorld, this.car.pos);
    } else if (timeOfDay) this.applyCityLight(mapId, timeOfDay);
    this.buildMinimapBase();
  }

  private prepareWorldModels(): Promise<boolean> {
    this.worldModels ??= loadGameAssets().then(assets => {
      if (this.disposed) {
        for (const model of assets.traffic) {
          if (model) disposeCarVisual(model.root);
        }
        return false;
      }
      const hasTrafficModels = assets.traffic.length > 0;
      if (hasTrafficModels) {
        const fleet = assets.traffic.map(model => model.root);
        if (this.activeTraffic) this.activeTraffic.setCarModels(fleet);
        else this.pendingFleet = fleet;
      }
      this.assetsReady = hasTrafficModels;
      return this.assetsReady;
    }).catch(error => {
      console.warn("Could not prepare world models", error);
      return false;
    }).then(ready => {
      if (!ready) this.worldModels = undefined;
      return ready;
    });
    return this.worldModels;
  }

  private requestSeasonMidrise(): void {
    if (this.midriseRequested) return;
    this.midriseRequested = true;
    void loadOptionalMidrise().then(model => {
      if (!model) return;
      if (this.disposed) disposeCarVisual(model.root);
      else this.installMidrise(model);
    });
  }

  private installMidrise(model: LoadedModel): void {
    this.midriseAsset = model;
    for (const world of this.worldCache.values()) world.setHeroBuildings(model.root, model.size);
  }

  // ================= profile / economy =================

  private garageCarSpec(id: string): CarSpec {
    const entry = catalogCar(id);
    const car = CARS.find(spec => spec.id === id) ?? STARTER_CAR;
    if (entry?.id === STARTER_CAR_ID && this.profileStore.snapshot.garage.ownedById[entry.id]?.variant !== "legacyTurbo") {
      return SEASON_STARTER_CAR;
    }
    return car;
  }

  private currentCarSpec(): CarSpec {
    return this.garageCarSpec(this.profile.carId);
  }

  private tunedOwnedSpec(car: CarSpec): CarSpec {
    const entry = catalogCar(car.id);
    const owned = entry && this.profileStore.snapshot.garage.ownedById[entry.id];
    return tunedSpec(car, this.profile.upgrades[car.id] ?? STOCK_UPGRADES, owned?.tuning.mounts);
  }

  private syncCareerBody(): void {
    const entry = catalogCar(this.profile.carId);
    const body = entry && this.profileStore.snapshot.garage.ownedById[entry.id]?.body;
    if (body) this.careerCar.restoreBody(body);
  }

  private withGaragePaint(car: CarSpec): CarSpec {
    const look = this.profile.vehicleLooks[car.glb];
    return look ? { ...car, vehicleLook: look } : car;
  }

  private heroFor(car: CarSpec): LoadedModel | undefined {
    const model = this.heroModels.get(car.glb);
    return typeof model === "object" ? model : undefined;
  }

  private requestHero(key: HeroModelKey): Promise<void> | undefined {
    if (this.heroModels.has(key)) return;
    this.heroModels.set(key, "loading");
    return loadHeroModel(key).then((model) => {
      if (this.disposed) {
        disposeCarVisual(model.root);
        return;
      }
      this.heroModels.set(key, model);
      if (this.careerCar.spec.glb === key && (this.screen === "playing" || this.screen === "paused" || this.seasonRun)) this.careerCar.setHeroModel(model);
      if (this.seasonCompetition?.rival.spec.glb === key) this.seasonCompetition.rival.setHeroModel(model);
      if (this.practiceCar?.spec.glb === key) this.practiceCar.setHeroModel(model);
    }, () => {
      if (!this.disposed) this.heroModels.set(key, "failed");
    }).then(() => {
      if (!this.disposed && this.showroomSpec().glb === key) this.refreshShowroom();
    });
  }

  private currentUpgrades() {
    // create + persist the per-car entry: returning a throwaway object
    // here means buyUpgrade writes into the void (money gone, level lost)
    const id = this.profile.carId;
    if (!this.profile.upgrades[id]) {
      this.profile.upgrades[id] = {
        engine: 0,
        tires: 0,
        suspension: 0,
        turbo: 0,
      };
    }
    return this.profile.upgrades[id];
  }

  private buyCar(carId: string): void {
    const quote = quotePurchase(this.profileStore.snapshot, carId);
    if (!quote.reason) void this.runGarageCommand(purchaseCommand({ ...quote, carId, commandId: operationId() }));
  }

  private selectCar(carId: string): void {
    const { profileId, revision } = this.profileStore.snapshot;
    void this.runGarageCommand(selectCommand({ carId, expectedRevision: revision, expectedProfileId: profileId, commandId: operationId() }));
  }

  private buyUpgrade(group: UpgradeGroup): void {
    const carId = this.profile.carId;
    const quote = quoteUpgrade(this.profileStore.snapshot, carId, group);
    if (!quote.reason) void this.runGarageCommand(upgradeCommand({ ...quote, carId, group, commandId: operationId() }));
  }

  private async runGarageCommand(command: GarageCommand): Promise<void> {
    if (this.garageWriting || (this.garagePending && this.garagePending !== command)) return;
    if (!this.garagePending && this.saveStatus !== "saved") return;
    this.garageWriting = true;
    const previousCar = this.profile.carId;
    const result = await this.profileStore.applyGarage(command);
    this.garageWriting = false;
    if (this.disposed) return;
    if (result.kind === "unavailable") {
      this.garagePending = command;
      this.showSaveStatus("unavailable");
      return;
    }
    this.garagePending = undefined;
    this.showSaveStatus("saved");
    if (result.kind === "activeAttempt") {
      this.showScreen("season");
      return;
    }
    if (result.kind !== "committed" && result.kind !== "alreadyCommitted") {
      this.applyCarSpec();
      this.syncCareerBody();
      this.showScreen(this.screen);
      this.toast("Условия гаража изменились. Проверь цену и повтори выбор.");
      return;
    }
    this.applyCarSpec();
    this.syncCareerBody();
    if (previousCar !== this.profile.carId) this.garagePart = "engine";
    if (result.receipt.walletDelta < 0 && result.kind === "committed") this.audio.cash();
    this.showScreen(this.screen);
  }

  private applyCarSpec(): void {
    const up = this.currentUpgrades();
    const car = this.withGaragePaint(this.currentCarSpec());
    this.careerCar.setSpec(this.tunedOwnedSpec(car), this.heroFor(car) ?? null);
    this.careerCar.setUpgrades(up);
    this.requestHero(car.glb);
    this.refreshShowroom();
  }

  // ================= driving school and test drives =================

  private openSchool(back: "garage" | "season", lesson?: TimurLessonId): void {
    this.schoolBack = back;
    this.schoolLesson = lesson;
    this.showScreen("season-school");
  }

  private renderSchool(): void {
    const lesson = this.schoolLesson && TIMUR_LESSONS[this.schoolLesson];
    this.screenEl.style.display = "flex";
    this.screenEl.innerHTML = `<section class="shift-panel dispatch-sheet" aria-labelledby="school-heading">
      <header class="board-heading">${backMarkup(this.schoolBack === "garage" ? "В гараж" : "К смене", "school-back")}<h2 id="school-heading">Школа Сани</h2></header>
      <div class="shift-actions">${Object.entries(TIMUR_LESSONS).map(([id, exercise]) =>
        `<button type="button" class="btn${id === this.schoolLesson ? " primary" : ""}" data-a="school:${id}"
          aria-pressed="${id === this.schoolLesson}">${exercise.title}</button>`).join("")}</div>
      ${lesson ? `<p class="shift-copy">${lesson.cue}</p>` : ""}
      <div class="shift-actions">
        ${lesson ? '<button type="button" class="btn primary" data-a="school-demo">Смотреть показ</button>' : ""}
      </div>
    </section>`;
    this.bindScreen({
      ...Object.fromEntries((Object.keys(TIMUR_LESSONS) as TimurLessonId[]).map(id => [`school:${id}`, () => {
        this.schoolLesson = id;
        this.renderSchool();
        this.screenEl.querySelector<HTMLButtonElement>('[data-a="school-demo"]')?.focus();
      }])),
      "school-demo": () => {
        this.schoolDemo = true;
        this.startPractice();
      },
      "school-back": () => {
        this.schoolLesson = undefined;
        this.showScreen(this.schoolBack);
      },
    });
  }

  private startTestDrive(car: CarSpec): void {
    if (this.screen !== "cars" || this.profile.ownedCars.includes(car.id)) return;
    this.schoolLesson = undefined;
    this.testDrive = { car, back: this.garageReturn };
    this.startPractice();
  }

  private startPractice(): void {
    const school = this.schoolLesson && TIMUR_LESSONS[this.schoolLesson];
    const following = this.schoolLesson === "follow";
    const schoolSpec = school && (this.schoolDemo ? SEASON_STARTER_CAR : this.tunedOwnedSpec(this.withGaragePaint(this.currentCarSpec())));
    if (!this.practiceCar) {
      this.practiceAttempts = [];
      this.practiceAttemptNumber = 0;
      const stock = schoolSpec || this.testDrive?.car || STARTER_CAR;
      this.practiceCar = new Car(stock);
      this.configureCar(this.practiceCar);
      const hero = this.heroFor(stock);
      if (hero) this.practiceCar.setHeroModel(hero);
      else this.requestHero(stock.glb);
      this.careerCar.group.removeFromParent();
      this.car = this.practiceCar;
      this.scene.add(this.car.group);
      if (school) {
        this.useWorld("krasnodar", publishedCity("krasnodar")?.layout);
        this.applyCityLight("krasnodar", "evening");
      } else this.useWorld("tokyo");
    }
    if (schoolSpec && this.practiceCar.spec !== schoolSpec) {
      this.practiceCar.setSpec(schoolSpec, this.heroFor(schoolSpec) ?? null);
      this.requestHero(schoolSpec.glb);
    }
    const route = school ? school.course : TOKYO_DRIFT;
    if (school) this.practiceSeenHelp = true;
    this.practiceRun = new DriftPractice(route.line, school ? { minimumSeconds: school.minSeconds,
      oppositeDirections: this.schoolLesson === "transition", followLead: following } : undefined);
    this.schoolAutopilot = school && this.schoolDemo ? schoolDriver(following) : undefined;
    this.schoolTicks = 0;
    this.beginPracticeRun(route, school ? school.timeLimit : PRACTICE_LIMIT);
    if (following) {
      this.schoolLead ??= new Car({ ...SEASON_STARTER_CAR, color: 0xeead43 });
      this.schoolLeadPilot = schoolDriver(false);
      this.schoolLead.resetPose(SCHOOL_LEAD.x, SCHOOL_LEAD.z, SCHOOL_LEAD.heading);
      this.car.resetPose(SCHOOL_FOLLOW.x, SCHOOL_FOLLOW.z, SCHOOL_FOLLOW.heading);
      this.scene.add(this.schoolLead.group);
    }
    this.traffic.group.visible = false;
    this.roadside.group.visible = false;
  }

  private exitPractice(): void {
    this.practiceRun = null;
    this.schoolDemo = false;
    this.schoolAutopilot = undefined;
    this.schoolLeadPilot = undefined;
    this.schoolLead?.group.removeFromParent();
    this.schoolLead?.dispose();
    this.schoolLead = undefined;
    this.testDrive = undefined;
    this.practiceAttempts = [];
    this.practiceAttemptNumber = 0;
    this.practiceCar?.group.removeFromParent();
    this.practiceCar?.dispose();
    this.practiceCar = null;
    this.car = this.careerCar;
    this.scene.add(this.car.group);
    this.traffic.group.visible = true;
    this.roadside.group.visible = true;
    delete this.hudEl.dataset.practice;
  }

  private beginPracticeRun(driftRoute: Pick<typeof TOKYO_DRIFT, "start" | "line">, limit: number): void {
    this.finishReplay.reset();
    this.mode = "drift-trial";
    this.hudEl.dataset.mode = this.mode;
    this.hudEl.dataset.practice = "true";
    this.hudEl.dataset.season = "false";
    this.timeLeft = limit;
    this.elapsed = 0;
    this.car.cargo = 100;
    const { x, z, heading } = driftRoute.start;
    this.car.resetPose(x, z, heading);
    if (!this.practiceMarkings || this.practiceMarkingsMap !== this.world.mapId || this.practiceMarkingsLine !== driftRoute.line) {
      if (this.practiceMarkings) {
        disposeCarVisual(this.practiceMarkings);
        this.practiceMarkings.removeFromParent();
      }
      this.practiceMarkings = buildPracticeMarkings(driftRoute.line);
      this.practiceMarkingsMap = this.world.mapId;
      this.practiceMarkingsLine = driftRoute.line;
      this.scene.add(this.practiceMarkings);
    }
    this.resetStreet();
    this.shake = 0;
    this.wreckTimer = -1;
    this.routeGuide = null;
    this.arrowAngle = null;
    this.notices.reset();
    this.updateToast();
    this.redFinedX.clear();
    this.world.hideDestination();
    this.setTutorialContent();
    this.hCargo.style.display = "none";
    this.audio.ensure();
    this.countdownLeft = 3 * COUNTDOWN_BEAT_MS;
    this.showScreen("playing");
    this.updateHud();
    const seenHelp = this.practiceSeenHelp;
    if (!seenHelp) this.showTutorial();
    else this.startDrivingMusic();
  }

  private updateCountdown(now?: number): void {
    const active = this.screen === "playing" && !this.tutorialEl.open && this.saveStatus !== "conflict";
    if (!this.seasonRun && active && now !== undefined && this.countdownFrameTime !== undefined) {
      // A stalled frame must not skip an entire digit.
      const step = Math.min(now - this.countdownFrameTime, COUNTDOWN_BEAT_MS / 2);
      this.countdownLeft = Math.max(0, this.countdownLeft - step);
    }
    this.countdownFrameTime = active ? now : undefined;
    this.countdownEl.hidden = !active || this.countdownLeft === 0;
    if (this.countdownEl.hidden) return;

    const digit = Math.ceil(this.countdownLeft / COUNTDOWN_BEAT_MS);
    const label = String(digit);
    if (this.countdownDigit.textContent !== label) this.countdownDigit.textContent = label;
    // Scrub the pulse with the race countdown so pausing also freezes the animation.
    this.countdownPulse.currentTime = digit * COUNTDOWN_BEAT_MS - this.countdownLeft;
  }

  private togglePause(): void {
    if (this.tutorialEl.open || this.saveStatus === "conflict" || this.seasonOperation) return;
    if (this.screen === "race-replay") this.closeSeasonReplay();
    else if (this.screen === "playing") this.showScreen("paused");
    else if (this.screen === "paused") {
      if (this.seasonRun && window.matchMedia("(orientation: portrait)").matches) {
        this.renderSeasonOperation("Поверни устройство горизонтально, чтобы продолжить заезд.");
        return;
      }
      this.showScreen("playing");
    }
  }

  private toggleMute(): void {
    if (this.tutorialEl.open || this.saveStatus === "conflict") return;
    this.profile.muted = !this.profile.muted;
    this.audio.ensure();
    this.audio.setMuted(this.profile.muted);
    this.persistProfile();
  }

  // ================= HUD =================

  private buildHud(): void {
    const heading = el("div", "hud-heading");
    const top = el("div", "hud-top");
    this.hOrder = el("span", "hud-order");
    this.hTimer = el("span", "hud-timer");
    const cargoWrap = el("div", "hud-cargo");
    this.hCargo = cargoWrap;
    this.hCargoBar = el("div", "hud-cargo-bar");
    cargoWrap.appendChild(this.hCargoBar);
    this.hCargoText = el("span", "hud-cargo-text");
    cargoWrap.appendChild(this.hCargoText);
    top.appendChild(this.hOrder);
    top.appendChild(this.hTimer);
    top.appendChild(cargoWrap);
    heading.appendChild(top);
    this.hNavigation = el("div", "hud-navigation");
    this.hNavigation.hidden = true;
    this.hNavigation.setAttribute("role", "img");
    this.hNavigation.setAttribute("aria-label", "Направление к цели");
    this.hArrow = el("span", "hud-arrow");
    this.hNavigation.appendChild(this.hArrow);
    const routeData = el("span", "hud-route-data");
    this.hTargetDistance = el("span", "hud-route-distance");
    routeData.append(this.hTargetDistance, el("small", "hud-route-caption", "по прямой"));
    this.hNavigation.appendChild(routeData);
    heading.appendChild(this.hNavigation);
    this.hCombo = el("div", "hud-combo");
    this.hCombo.hidden = true;
    this.hCombo.setAttribute("role", "group");
    this.hCombo.setAttribute("aria-label", "Очки дрифта");
    this.hComboTotal = el("strong", "hud-combo-total");
    this.hComboMultiplier = el("b", "hud-combo-multiplier");
    this.hComboStatus = el("span", "hud-combo-status");
    this.hCombo.append(this.hComboTotal, this.hComboMultiplier, this.hComboStatus);
    heading.appendChild(this.hCombo);
    heading.appendChild(el("div", "hud-season-objective"));
    this.hudEl.appendChild(heading);

    const right = el("div", "hud-right");
    this.hSpeed = el("div", "hud-speed", "0");
    this.hMoney = el("div", "hud-money", "₽0");
    this.hDrift = el("div", "hud-drift", "");
    this.hNitro = el("div", "hud-nitro", "НИТРО <span class='nitro-track'><i></i></span>");
    {
      right.append(el("div","speed-band","<i></i>"),el("div","hud-condition"));
      this.hudEl.append(el("div","hud-slip"));
    }
    right.appendChild(this.hSpeed);
    right.appendChild(this.hMoney);
    right.appendChild(this.hDrift);
    right.appendChild(this.hNitro);
    this.hudEl.appendChild(right);
    this.paintSeasonHud = bindSeasonHud(this.hudEl);

    this.mmCanvas = document.createElement("canvas");
    this.mmCanvas.id = "minimap";
    this.mmCanvas.width = this.mmCanvas.height = 150;
    this.hudEl.appendChild(this.mmCanvas);

    this.toastEl = el("div", "toast");
    this.toastEl.hidden = true;
    this.toastEl.setAttribute("role", "status");
    heading.appendChild(this.toastEl);

    const pauseBtn = el("button", "hud-pause");
    pauseBtn.setAttribute("type", "button");
    pauseBtn.setAttribute("aria-label", "Пауза");
    pauseBtn.title = "Пауза";
    pauseBtn.addEventListener("click", () => this.togglePause());
    this.hudEl.appendChild(pauseBtn);

    this.countdownEl = el("div", "race-countdown");
    this.countdownEl.hidden = true;
    this.countdownEl.setAttribute("aria-hidden", "true");
    this.countdownDigit = el("span", "race-countdown-digit");
    this.countdownEl.appendChild(this.countdownDigit);
    this.hudEl.appendChild(this.countdownEl);
    this.countdownPulse = this.countdownDigit.animate([
      { opacity: 0, transform: "scale(1.45)", offset: 0, easing: "ease-out" },
      { opacity: 1, transform: "scale(1)", offset: 0.2 },
      { opacity: 1, transform: "scale(1)", offset: 0.78, easing: "ease-in" },
      { opacity: 0, transform: "scale(0.92)", offset: 1 },
    ], { duration: COUNTDOWN_BEAT_MS, fill: "both" });
    this.countdownPulse.pause();

    this.tutorialEl = document.createElement("dialog");
    this.tutorialEl.className = "tutorial";
    this.tutorialEl.setAttribute("aria-labelledby", "tutorial-title");
    this.tutorialEl.addEventListener("cancel", (event) => event.preventDefault());
    this.tutorialEl.addEventListener("click", (event) => {
      if (!(event.target as HTMLElement).closest("[data-a='tut-ok']")) return;
      this.audio.uiClick();
      if (this.practiceRun) this.practiceSeenHelp = true;
      this.tutorialEl.close();
      this.updateCountdown();
      if (this.screen === "playing" && this.saveStatus !== "conflict") {
        this.input.setDriving(true);
        this.startDrivingMusic();
      }
    });
    this.overlay.appendChild(this.tutorialEl);
  }

  private showTutorial(): void {
    if (this.tutorialEl.open || this.saveStatus === "conflict") return;
    this.input.setDriving(false);
    this.tutorialEl.showModal();
    this.updateCountdown();
  }

  private setTutorialContent(): void {
    const controls = this.input.isTouch
      ? "Джойстик вверх — газ, в стороны — поворот. Для торможения и ручника есть отдельные кнопки."
      : "W / ↑ — газ, S / ↓ — тормоз. A / D или ← / → рулят. Пробел включает ручник, Esc ставит игру на паузу.";
    const lesson = this.schoolLesson && TIMUR_LESSONS[this.schoolLesson];
    const activity = [
      ["Дуга", lesson ? lesson.cue : TOKYO_DRIFT.hint],
      ["Цель", `Удерживай занос между линиями ${shortSeconds(this.practiceRun!.minimumSeconds)} с и выезжай вперёд без касаний. Время на попытку ${lesson ? lesson.timeLimit : PRACTICE_LIMIT} с.`],
    ];
    const hints = [
      ["Управление", controls],
      ["Ручник", "На скорости поверни руль и держи ручник. Занос засчитывается, пока машина скользит боком."],
      ...activity,
    ];
    this.tutorialEl.innerHTML = `<div class="tutorial-box pit-guide">
      <header><span>${this.practiceTitle}</span><h3 id="tutorial-title">Как играть</h3></header>
      <div class="pit-guide-scroll" tabindex="0" aria-label="Управление и цели заезда">
        ${hints.map(([title, hint]) => `<section class="pit-hint"><h4>${title}</h4><p>${hint}</p></section>`).join("")}
      </div>
      <button class="pit-primary" data-a="tut-ok" autofocus>ПОНЯТНО!</button>
    </div>`;
  }

  private buildMinimapBase(): void {
    this.mmBase = document.createElement("canvas");
    this.mmBase.width = this.mmBase.height = 150;
    const g = this.mmBase.getContext("2d")!;
    const S = 150;
    const bounds = this.world.perimeter;
    const scale = S / Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
    const u = (x: number) => S / 2 + (x - (bounds.minX + bounds.maxX) / 2) * scale;
    const v = (z: number) => S / 2 + (z - (bounds.minZ + bounds.maxZ) / 2) * scale;
    g.fillStyle = this.world.layout.waterAreas.length ? "#102d39" : "rgba(10,14,28,0.75)";
    g.fillRect(0, 0, S, S);
    for (const area of this.world.layout.waterAreas) {
      g.beginPath();
      area.points.forEach((point, i) => i === 0 ? g.moveTo(u(point.x), v(point.z)) : g.lineTo(u(point.x), v(point.z)));
      g.closePath();
      g.fillStyle = "#0b3444";
      g.fill();
      g.strokeStyle = "rgba(115,174,184,.62)";
      g.lineWidth = 0.75;
      g.stroke();
    }
    const siteColors: Record<string, string> = {
      warehouse: "#7b8c8d",
      "container-yard": "#c48242",
      "gantry-crane": "#ffd273",
      pier: "#889295",
      "cargo-ship": "#b7d4d3",
      "tank-farm": "#83a4a6",
    };
    for (const site of this.world.layout.portSites) {
      g.save();
      g.translate(u(site.x), v(site.z));
      g.rotate(site.rotation);
      g.fillStyle = siteColors[site.kind] ?? "#89949a";
      const width = Math.max(1.3, site.width * scale * 0.65);
      const depth = Math.max(1.2, site.depth * scale * 0.65);
      g.fillRect(-width / 2, -depth / 2, width, depth);
      g.restore();
    }
    g.lineCap = "round";
    g.lineJoin = "round";
    const railway = this.world.layout.railwayCrossing;
    if (railway) {
      g.beginPath();
      g.moveTo(u(railway.minX), v(railway.z));
      g.lineTo(u(railway.maxX), v(railway.z));
      g.setLineDash([2, 2]);
      g.strokeStyle = "#a9a0a1";
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    }
    for (const road of this.world.layout.roads) {
      g.beginPath();
      road.points.forEach((point, i) => i === 0 ? g.moveTo(u(point.x), v(point.z)) : g.lineTo(u(point.x), v(point.z)));
      g.strokeStyle = "#3a4152";
      g.lineWidth = road.width * scale;
      g.stroke();
    }
    g.strokeStyle = "#ecc87e";
    g.lineWidth = 1.3;
    g.strokeRect(u(bounds.minX), v(bounds.minZ), (bounds.maxX-bounds.minX)*scale, (bounds.maxZ-bounds.minZ)*scale);
  }

  private drawMinimap(): void {
    const g = this.mmCanvas.getContext("2d")!;
    g.clearRect(0, 0, 150, 150);
    g.drawImage(this.mmBase, 0, 0);
    const S = 150;
    const bounds = this.world.perimeter;
    const scale = S / Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
    const u = (x: number) => S / 2 + (x - (bounds.minX + bounds.maxX) / 2) * scale;
    const v = (z: number) => S / 2 + (z - (bounds.minZ + bounds.maxZ) / 2) * scale;
    const driftRoute = this.practiceRoute;
    const markedRoute = driftRoute;
    if (this.seasonCompetition) {
      const scenario = this.seasonCompetition.scenario;
      const lines = [this.seasonCompetition.line.points, scenario.family === "sprint" ? scenario.alternativeLine : undefined];
      for (const line of lines) {
        if (!line) continue;
        g.beginPath();
        for (const [index, point] of line.entries()) {
          if (index === 0) g.moveTo(u(point.x), v(point.z));
          else g.lineTo(u(point.x), v(point.z));
        }
        g.strokeStyle = "#77f3dc";
        g.lineWidth = 2.2;
        g.stroke();
      }
    }
    const show = this.seasonRun?.state;
    if (show?.plan.family === "delivery") {
      for (const [index, zone] of show.plan.rules.showZones.entries()) {
        if (show.shows[index].phase === "finished") continue;
        g.beginPath();
        zone.line.forEach((point, index) => index ? g.lineTo(u(point.x), v(point.z)) : g.moveTo(u(point.x), v(point.z)));
        g.setLineDash([2, 2]);
        g.strokeStyle = "#ffcc72";
        g.lineWidth = 2;
        g.stroke();
        g.setLineDash([]);
      }
    }
    const crossing = this.world.crossing;
    if (crossing && this.seasonCard?.route.crossingAlternatives) {
      const rail = this.world.layout.railwayCrossing, bridge = this.world.layout.movableBridge;
      const span = bridge
        ? [{ x: bridge.centerX, z: bridge.minZ }, { x: bridge.centerX, z: bridge.maxZ }]
        : rail ? [{ x: rail.x - rail.width / 2, z: rail.z }, { x: rail.x + rail.width / 2, z: rail.z }] : undefined;
      if (span) {
        g.strokeStyle = crossing.status.closed ? "#ff6166" : "#7fffbd";
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(u(span[0].x), v(span[0].z));
        g.lineTo(u(span[1].x), v(span[1].z));
        g.stroke();
      }
    }
    if (markedRoute) {
      g.beginPath();
      const start = driftRoute?.line[0] ?? markedRoute.start;
      g.moveTo(u(start.x), v(start.z));
      for (const point of markedRoute.line) g.lineTo(u(point.x), v(point.z));
      g.strokeStyle = "#ff92d6";
      g.lineWidth = 3;
      g.stroke();
    }
    const seasonTarget = this.seasonRun ? this.seasonMarker() : undefined;
    const marker = seasonTarget?.point;
    if (marker && this.seasonRun?.state.plan.assistance === "navigation") {
      const layout = this.world.navigationLayout;
      let guide = this.seasonGuide;
      if (!guide || guide.destination !== marker || guide.layout !== layout) {
        guide = { destination: marker, layout, trace: lineAlongRoads(layout, marker) };
        this.seasonGuide = guide;
      }
      const line = guide.trace(this.car.pos);
      g.beginPath();
      for (const [index, point] of line.entries()) {
        if (index === 0) g.moveTo(u(point.x), v(point.z));
        else g.lineTo(u(point.x), v(point.z));
      }
      g.strokeStyle = "#ffcc72";
      g.lineWidth = 2.5;
      g.stroke();
    }
    if (marker) {
      const pulse = 3 + Math.sin(performance.now() / 200) * 1;
      g.fillStyle = seasonTarget?.kind === "stop" ? "#ffc64c" : seasonTarget?.kind === "finish" ? "#fff"
        : "#22ffcc";
      g.beginPath();
      g.arc(u(marker.x), v(marker.z), pulse + 1.5, 0, Math.PI * 2);
      g.fill();
    }
    if (this.seasonCompetition) {
      const { rival } = this.seasonCompetition;
      g.fillStyle = "#ffca62";
      g.beginPath();
      g.arc(u(rival.pos.x), v(rival.pos.z), 3, 0, Math.PI * 2);
      g.fill();
    }
    g.save();
    g.translate(u(this.car.pos.x), v(this.car.pos.z));
    g.rotate(-this.car.heading + Math.PI);
    g.fillStyle = "#f0fbfc";
    g.beginPath();
    g.moveTo(0, -5.5);
    g.lineTo(3.6, 4);
    g.lineTo(-3.6, 4);
    g.closePath();
    g.fill();
    g.restore();
  }

  private toast(msg: string, bad = false, channel?: string): void {
    const before = this.notices.current;
    this.notices.show(msg, bad, channel);
    if (this.notices.current !== before) this.updateToast();
  }

  private updateToast(): void {
    const notice = this.notices.current;
    this.toastEl.hidden = !notice;
    this.toastEl.textContent = notice?.text ?? "";
    this.toastEl.classList.toggle("bad", !!notice?.urgent);
  }

  // ================= main loop =================

  start(): void {
    this.renderFrame(0);
    this.running = true;
    this.clock.start();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      this.tickCount++;
      const dt = Math.min(this.clock.getDelta(), 0.1);
      this.acc += dt;
      const step = 1 / 60;
      let n = 0;
      while (this.acc >= step && n < 5) {
        this.fixedStep(step);
        this.acc -= step;
        n++;
      }
      if (this.acc >= step) this.acc = 0;
      if (this.countdownLeft > 0) this.updateCountdown(now);
      this.renderFrame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  suspendForRotation(): void {
    this.rotationSuspended = true;
    if (this.screen === "playing") this.showScreen("paused");
    if (this.screen === "season-scene") this.audio.stopStoryAmbience();
    this.input.setDriving(false);
    this.audio.updateEngine(0, 0, 0);
    this.stop();
  }

  resumeAfterRotation(): void {
    this.rotationSuspended = false;
    this.input.setDriving(this.screen === "playing" && !this.tutorialEl.open && this.saveStatus !== "conflict");
    this.acc = 0;
    this.start();
  }

  stop(): void {
    this.running = false;
    this.countdownFrameTime = undefined;
    cancelAnimationFrame(this.raf);
  }

  private spendNitro(dt: number): void {
    if (this.car.boosting) this.nitroFuel = Math.max(0, this.nitroFuel - dt * 28);
  }

  private fixedStep(dt: number): void {
    if (this.seasonRun) {
      if (this.screen !== "playing" || document.hidden || this.saveStatus === "conflict") {
        return;
      }
      this.seasonReplayTime += dt;
      if (this.seasonRun.state.phase === "countdown") {
        const input = this.input.update(this.car.speed);
        const startGate = this.seasonCompetition?.nextGate;
        this.seasonCompetition?.step(dt, { ...input, nitro: false }, this.world, true);
        if (this.seasonCompetition?.scenario.family === "sprint") {
          if (startGate !== this.seasonCompetition.nextGate) this.updateSeasonDestination();
          this.tickHud(dt);
        }
        this.seasonReplay.capture(this.seasonReplayTime, this.car, this.seasonCompetition?.rival);
        this.seasonRun.tickCountdown();
        this.countdownLeft = 1000 * this.seasonRun.countdownTicks / TICKS_PER_SECOND;
        if (this.countdownLeft === 0) this.updateCountdown();
      } else if (this.seasonRun.state.phase === "running") {
        if (this.seasonCompetition && this.countdownLeft > 0) {
          this.seasonCompetition.step(dt, { ...this.input.update(this.car.speed), nitro: false }, this.world, true);
          this.seasonReplay.capture(this.seasonReplayTime, this.car, this.seasonCompetition.rival);
          this.countdownLeft = Math.max(0, this.countdownLeft - dt * 1000);
          if (this.countdownLeft < 1e-8) {
            this.countdownLeft = 0;
            this.updateCountdown();
          }
        } else this.stepSeasonAttempt(dt, this.seasonRun);
      }
      return;
    }
    if (this.screen !== "playing" || !this.practiceRun || this.countdownLeft > 0 || this.tutorialEl.open || this.saveStatus === "conflict") {
      this.audio.updateEngine(0, 0, 0);
      return;
    }
    this.elapsed += dt;
    if (!this.reducedMotion.matches) this.finishReplay.capture(this.car, this.elapsed);
    const notice = this.notices.current;
    this.notices.update(dt);
    if (this.notices.current !== notice) this.updateToast();
    this.world.update(dt);
    const inp = this.input.update(this.car.speed);
    this.stepPractice(this.practiceRun, inp, dt);
    this.shake = Math.max(0, this.shake - dt * 2.2);
  }

  private onLevelCrossingApproach(): boolean {
    const obstacle = this.world.crossing;
    return !!(obstacle?.definition.levelRoadId && obstacle.onApproach(this.car.pos)
      && this.world.roadSupportAt(this.car.pos.x, this.car.pos.z, this.car.airY, [obstacle.definition.levelRoadId]));
  }

  private seasonMarker(): ReturnType<typeof resolveSeasonMarker> {
    const card = this.seasonCard;
    const expected = this.seasonGates?.nextGateIds;
    const crossing = card?.route.crossingAlternatives;
    const obstacle = this.world.crossing;
    if (obstacle?.status.closed && crossing && expected?.includes(crossing.level)
      && !expected?.includes(crossing.bypass) && obstacle.onApproach(this.car.pos)) {
      return { point: obstacle.waitPoint, radius: 2 };
    }
    const onBypass = crossing && !this.onLevelCrossingApproach()
      && this.world.roadSupportAt(this.car.pos.x, this.car.pos.z, this.car.airY, [crossing.bypassEdge]);
    const bypass = crossing && expected?.includes(crossing.bypass) && (obstacle?.status.closed || onBypass) ? crossing.bypass : undefined;
    return resolveSeasonMarker({
      attempt: card ? this.seasonRun?.state : undefined,
      gates: card?.route.gates,
      nextGateId: bypass ?? expected?.[0],
      competition: this.seasonCompetition,
    });
  }

  private updateSeasonDestination(): void {
    const target = this.seasonMarker();
    if (!target) {
      this.world.hideDestination();
      return;
    }
    const { x, z, y, edgeId } = target.point;
    const height = y ?? this.world.roadSupportAt(x, z, Infinity, edgeId ? [edgeId] : undefined)?.height ?? 0;
    this.world.setDestination(x, z, target.kind === "stop" ? 0xffc64c : 0x22ffcc, target.radius, height,
      target.kind === "stop" ? "stop" : target.finishGate);
  }

  private stepSeasonAttempt(dt: number, run: SeasonRun): void {
    this.elapsed = run.state.elapsedTicks / TICKS_PER_SECOND;
    const notice = this.notices.current;
    this.notices.update(dt);
    if (this.notices.current !== notice) this.updateToast();
    if (Math.abs(this.car.speed)<1 && !this.car.replayAirborne && this.car.airY<.3) {
      const secret = this.world.streetStops.visit(this.car.pos.x,this.car.pos.z);
      if (secret) this.toast(secret);
    }
    const crossingWasClosed = this.world.crossing?.status.closed;
    this.world.update(dt, this.seasonReplayTime);
    if (this.seasonCard?.route.crossingAlternatives && this.world.crossing?.status.closed !== crossingWasClosed) {
      this.updateSeasonDestination();
    }
    const competition = this.seasonCompetition;
    if(this.car.hp<44 && run.state.elapsedTicks%7===0) {
      const car=this.car;
      this.effects.spawnSmoke(car.pos.x+Math.sin(car.heading)*1.44, car.pos.z+Math.cos(car.heading)*1.44,
        car.hp<22, car.airY+.47,true);
    }
    const input = VERIFICATION && this.seasonPilot ? this.seasonPilot({
      tick: run.state.elapsedTicks,
      car: pilotCarSnapshot(this.car),
      rival: competition && pilotCarSnapshot(competition.rival),
      nextGate: competition?.nextGate && structuredClone(competition.nextGate),
      chasing: competition?.hudText.includes("Преследующий") ?? false,
      stopIndex: run.state.delivery?.stopIndex ?? 0,
      signals: this.world.lights.map(light => ({ x: light.cx, z: light.cz, timer: light.timer })),
      terminalClosed: this.world.terminal?.status.closed,
    }) : this.input.update(this.car.speed);
    input.nitro = input.nitro && input.throttle > 0 && this.nitroFuel > 0;
    if (this.seasonCompetition) return this.stepSeasonCompetition(dt, run, this.seasonCompetition, input);
    const { car, world } = this;
    const { before, afterMovement, res, trafficHit, flooded, wrongWay } = this.seasonDriving.step(
      dt, input, car, world, this.traffic, this.trafficSpawnVisible,
      (loudness, shake) => {
        this.audio.thud(loudness);
        this.shake = Math.min(1, this.shake + shake);
      },
      this.seasonCard?.route.wrongWayCorridor,
    );
    this.spendNitro(dt);
    this.strikeStreet(car, before.center.x, before.center.z);
    this.effects.trails.step(car,dt,!this.reducedMotion.matches);
    if(res.inPuddle && !this.wasInPuddle && car.speed>6) {
      this.audio.splash();
      this.effects.spawnSplash(car.pos.x,car.pos.z);
    }
    this.wasInPuddle=res.inPuddle;
    if(res.landing>6) {
      this.shake=Math.min(1,res.landing/26);
      this.audio.thud(this.shake);
      if(res.landing>15) car.damageCar((res.landing-15)*.55);
    }
    if (car.hp <= 0 && !car.wrecked) this.startWreck();
    const contactMovedCar = car.pos.x !== afterMovement.center.x || car.pos.z !== afterMovement.center.z;
    const supported = !res.airborne && !car.isFlipping;
    const gateCrossings = supported && !flooded && car.hp > 0 && !contactMovedCar && res.motion
      ? this.seasonGates?.advance(res.motion.from, res.motion.to, {
        tick: run.state.elapsedTicks + 1, kind: "drive", gear: car.speed < -0.5 ? "reverse" : "forward",
        supportAt: (point, allowed) => {
          const terminal = world.terminal;
          if (terminal?.status.closed && allowed.includes(terminal.definition.levelRoadId)) return null;
          return world.roadSupportAt(point.x, point.z, point.y, allowed);
        },
      }) : undefined;
    const gates = gateCrossings?.map(crossing => crossing.gateId);
    const violations: Violation[] = [];
    if (trafficHit > 0 && !run.state.violations.some(event => event.kind === "traffic-contact")) {
      violations.push({ kind: "traffic-contact", source: "civilian" });
    }
    if (res.offRoad && !run.state.violations.some(event => event.kind === "off-road")) violations.push({ kind: "off-road", source: "road-boundary" });
    if (wrongWay && !run.state.violations.some(event => event.kind === "wrong-way")) violations.push({ kind: "wrong-way", source: wrongWay });
    if (supported && run.state.plan.family === "delivery") this.checkRedLight(before.center.x, before.center.z, (source) => {
      const fine = hasReward(run.state.plan) ? 800 : undefined;
      violations.push({ kind: "red-light", source, fine });
      this.audio.fine();
      this.toast(fine ? `Проезд на красный · −${fine} ₽` : "Проезд на красный", true);
    });
    const { plan } = run.state;
    const stop = plan.family === "delivery"
      ? activeDeliveryStops(plan.rules, run.state.delivery?.gates)[run.state.delivery?.stopIndex ?? 0] : undefined;
    const support = supported ? world.roadSupportAt(car.pos.x, car.pos.z, car.airY, stop?.bay.edgeId ? [stop.bay.edgeId] : undefined) : null;
    const slipAngle = Math.atan2(res.drift, Math.max(0.001, Math.abs(car.speed))) * 180 / Math.PI;
    const stopIndex = run.state.delivery?.stopIndex;
    const result = run.step({
      vehicle: { carId: plan.vehicle.carId, maxHp: 100, hp: car.hp, wrecked: car.wrecked,
        bumperLost: car.bumperLost, spoilerLost: car.spoilerLost, wheelLost: car.wheelLost },
      position: { x: car.pos.x, z: car.pos.z, layerId: support?.layerId ?? null, edgeId: support?.edgeId },
      speed: car.vel.length(), cargo: plan.family === "delivery"
        ? Object.fromEntries(plan.rules.items.map(({ id }) => [id, car.cargo / 100])) : undefined,
      flooded, gates, gateCrossings, violations,
      optionalSectorSupported: plan.family === "delivery" && plan.rules.optionalSector && supported
        ? !!world.roadSupportAt(car.pos.x, car.pos.z, car.airY, [plan.rules.optionalSector.edgeId]) : undefined,
      show: { x: car.pos.x, z: car.pos.z, slipAngle, supported, gates,
        controlled: supported && car.speed > 5 && slipAngle >= 10 && slipAngle <= 55 && trafficHit <= 0 && res.impact === 0 },
    });
    this.seasonReplay.capture(this.seasonReplayTime, car, undefined, { force: !!result });
    if (result) {
      this.audio.updateEngine(0, 0, 0);
      void this.saveSeasonResult();
      return;
    }
    if (stopIndex !== run.state.delivery?.stopIndex || gates?.length) this.updateSeasonDestination();
    this.audio.updateEngine(car.speed / car.spec.topSpeed, car.speed < 0 ? input.reverse : input.throttle, Math.min(1, res.drift / 14), car.boosting);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.tickHud(dt);
  }

  private resetStreet(passTime?: number) {
    this.world.resetScenery(passTime);
    this.effects.reset();
    this.world.roadworks.reset();
    this.world.guardrails.reset();
    for (const part of this.debris) {
      this.scene.remove(part);
      part.geometry.dispose();
      (part.material as THREE.Material).dispose();
    }
    this.debris = [];
  }

  private strikeStreet(car: Car, x:number,z:number) {
    const item = this.world.roadworks.strike(car,x,z);
    if (!item || car!==this.car) return;
    this.audio.thud(item.barrier ? .63 : .2);
    this.shake=Math.max(this.shake,item.barrier ? .38 : .08);
    if(item.barrier) this.effects.spawnFlash(item.x,item.z);
  }

  private stepSeasonCompetition(dt: number, run: SeasonRun, competition: CompetitionDriving, input: Parameters<Car["step"]>[1]): void {
    const { car, world } = this;
    const previousGate = competition.nextGate;
    const px=car.pos.x,pz=car.pos.z,rx=competition.rival.pos.x,rz=competition.rival.pos.z;
    const { judge, restartCountdown, impact = 0 } = competition.step(dt, input, world, false);
    this.spendNitro(dt);
    if (restartCountdown) this.resetStreet(this.seasonReplayTime);
    else {
      this.effects.trails.step(car,dt,!this.reducedMotion.matches);
      this.strikeStreet(car,px,pz);
      this.strikeStreet(competition.rival,rx,rz);
    }
    if (impact >= 3) {
      this.audio.thud(Math.min(1, impact / 16));
      this.shake = Math.min(1, this.shake + impact * 0.05);
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const support = world.roadSupportAt(car.pos.x, car.pos.z, car.airY);
    const result = run.step({
      vehicle: { carId: run.state.plan.vehicle.carId, maxHp: 100, ...competition.body },
      position: { x: car.pos.x, z: car.pos.z, layerId: support?.layerId ?? null, edgeId: support?.edgeId },
      speed: car.vel.length(), judge, deferCompetitionFailure: true,
    });
    this.seasonReplay.capture(this.seasonReplayTime, car, competition.rival, { cut: !!restartCountdown, force: !!result });
    if (result) {
      this.audio.updateEngine(0, 0, 0);
      void this.saveSeasonResult();
      return;
    }
    if (restartCountdown) {
      this.countdownLeft = 3000;
      this.nitroFuel = 100;
      this.toast(restartCountdown);
      this.updateCountdown();
      this.updateHud();
    }
    if (restartCountdown || competition.nextGate !== previousGate) this.updateSeasonDestination();
    this.audio.updateEngine(car.speed / car.spec.topSpeed, car.speed < 0 ? input.reverse : input.throttle, Math.min(1,Math.abs(car.vel.x*Math.cos(car.heading)-car.vel.z*Math.sin(car.heading))/14), car.boosting);
    this.tickHud(dt);
  }

  private updateSeasonHud(run: SeasonRun): void {
    const marker = this.seasonMarker();
    const target = marker?.point;
    const stop = run.state.plan.family === "delivery"
      ? activeDeliveryStops(run.state.plan.rules, run.state.delivery?.gates)[run.state.delivery?.stopIndex ?? 0] : undefined;
    const { car, world } = this;
    const { x, z } = car.pos;
    const support = !car.replayAirborne && !car.isFlipping
      ? world.roadSupportAt(x, z, car.airY, stop?.bay.edgeId ? [stop.bay.edgeId] : undefined) : null;
    const route = this.seasonCard?.route.crossingAlternatives;
    const activeCrossing = route && this.seasonGates?.nextGateIds.includes(route.level) ? this.world.crossing?.status : undefined;
    const slip = Math.atan2(Math.abs(car.vel.x*Math.cos(car.heading)-car.vel.z*Math.sin(car.heading)),Math.max(1,car.speed));
    this.input.showNitroFuel(this.nitroFuel);
    this.paintSeasonHud({
      condition: car.hp, speedRatio: Math.abs(car.speed)/car.spec.topSpeed,
      angle: car.speed > 5 ? Math.round(slip*180/Math.PI) : 0,
      airborne: car.replayAirborne, boosting: car.boosting && !this.reducedMotion.matches,
      attempt: run.state, title: this.seasonCard?.title ?? "",
      gatesComplete: currentStopGatesCleared(run.state) || this.seasonGates?.complete, competition: this.seasonCompetition,
      speed: car.speed, cargo: car.cargo, nitro: this.nitroFuel,
      countdown: this.countdownLeft > 0,
      finish: marker?.kind === "finish",
      touch: this.input.isTouch,
      location: { x, z, layerId: support?.layerId ?? null, edgeId: support?.edgeId,
        speed: car.vel.length(), heading: car.heading, brakeDeceleration: car.spec.brake * 0.68 },
      reverseGate: this.seasonCard?.route.gates?.some(gate => gate.gear === "reverse"
        && this.seasonGates?.nextGateIds.includes(gate.id)),
      balance: this.profile.money, hasTarget: !!target,
      crossing: activeCrossing && {
        ...activeCrossing,
        kind: this.world.crossing?.kind,
        canBypass: !!(route && this.seasonGates?.nextGateIds.includes(route.bypass)),
        onApproach: this.onLevelCrossingApproach(),
      },
    });
    if (target) this.updateNavigation(target);
    this.drawMinimap();
  }

  private tickHud(dt: number): void {
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.updateHud();
    }
  }

  private stepPractice(practice: DriftPractice, input: InputState, dt: number): void {
    const school = this.schoolLesson && TIMUR_LESSONS[this.schoolLesson];
    const lead = this.schoolLead;
    const tick = this.schoolTicks++;
    if (lead && this.schoolLeadPilot) {
      lead.step(dt, this.schoolLeadPilot.command(lead, this.car, tick, SCHOOL_FINISH, false, 1), this.world);
    }
    if (this.schoolAutopilot) input = this.schoolAutopilot.command(this.car, lead ?? this.car, tick, SCHOOL_FINISH, false, 1);
    const from = { x: this.car.pos.x, z: this.car.pos.z };
    const result = this.car.step(dt, { ...input, nitro: false }, this.world);
    this.effects.trails.step(this.car,dt,!this.reducedMotion.matches);
    const clean = !result.airborne && !result.offRoad && !result.rolled && !this.car.isFlipping && result.impact === 0;
    const controlled = isControlledDrift(input.handbrake, input.steer, result.drift, result.speed, clean);
    this.timeLeft -= dt;
    const dx = lead ? lead.pos.x - this.car.pos.x : 0;
    const dz = lead ? lead.pos.z - this.car.pos.z : 0;
    const gap = Math.hypot(dx, dz);
    const following = !!lead && clean && gap >= 5 && gap <= 15
      && dx * Math.sin(this.car.heading) + dz * Math.cos(this.car.heading) >= gap * 0.53;
    const direction = Math.sign(this.car.vel.x * Math.cos(this.car.heading) - this.car.vel.z * Math.sin(this.car.heading));
    const outcome = practice.update(from, this.car.pos, { clean, controlled, dt, direction, following });
    this.audio.updateEngine(this.car.speed / this.car.spec.topSpeed, this.car.speed < 0 ? input.reverse : input.throttle, Math.min(1, result.drift / 14), this.car.boosting);
    if (!outcome && this.timeLeft > 0) {
      this.tickHud(dt);
      return;
    }
    const ok = outcome === "passed";
    const description = describePracticeAttempt(practice.phase, outcome ?? "timeout",
      result.offRoad ? "off-road" : result.airborne ? "flight" : "contact");
    const seconds = practice.driftSeconds;
    this.practiceAttempts = [...this.practiceAttempts.slice(-2),
      { number: ++this.practiceAttemptNumber, phase: practice.phase, seconds, ok }];
    const demo = !!school && this.schoolDemo;
    const title = demo ? ok ? "ПОКАЗ ЗАВЕРШЁН" : "ПОКАЗ ПРЕРВАН" : ok ? "УПРАЖНЕНИЕ ПРОЙДЕНО" : "ЕЩЁ ПОПЫТКА";
    const hint = school && (demo || !outcome) ? school.cue : description.message;
    this.lastResult = { ok, title: school ? title : ok ? "ДУГА ПРОЙДЕНА" : "ЕЩЁ ПОПЫТКА", lines: [hint],
      practice: { steps: description.steps, attempts: this.practiceAttempts },
      metric: { label: this.schoolLesson === "follow" ? "На линии лидера" : "Чистый занос", value: `${shortSeconds(seconds)} с` } };

    this.audio.stopMusic();
    this.audio.updateEngine(0, 0, 0);
    if (ok) this.audio.success();
    else this.audio.fail();
    this.showScreen("result");
  }

  private trafficSpawnVisible = (x: number, z: number): boolean => {
    if (this.spawnCameraFrame !== this.tickCount) {
      this.spawnViewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this.spawnFrustum.setFromProjectionMatrix(this.spawnViewProjection);
      this.spawnCameraFrame = this.tickCount;
    }
    this.spawnSphere.center.set(x, 1, z);
    if (this.spawnFrustum.intersectsSphere(this.spawnSphere)) return true;
    // Keep clear of the new driving direction while the chase camera catches up after a turn.
    const dx = x - this.car.pos.x;
    const dz = z - this.car.pos.z;
    const heading = this.car.heading;
    return dx * Math.sin(heading) + dz * Math.cos(heading) > Math.hypot(dx, dz) * 0.7;
  };

  private checkRedLight(prevX: number, prevZ: number, onViolation: (source: string) => void): void {
    if (this.car.isFlipping) return;
    const x = this.car.pos.x;
    const z = this.car.pos.z;
    for (const l of this.world.lights) {
      const t = l.timer;
      const redX = t >= LIGHT_CYCLE + LIGHT_YELLOW;
      const redZ = t < LIGHT_CYCLE + LIGHT_YELLOW;
      const fined = this.redFinedX.get(l) ?? -1;
      if (fined === l.phaseId) continue;
      const tryCross = (crossedIn: boolean, isRed: boolean) => {
        if (!crossedIn) return;
        if (isRed) {
          this.redFinedX.set(l, l.phaseId);
          onViolation(`signal:${l.cx},${l.cz}:${l.phaseId}`);
        }
      };
      if (Math.abs(z - l.cz) < ROAD_W / 2 - 1) {
        tryCross(
          (prevX < l.cx - SD && x >= l.cx - SD) ||
            (prevX > l.cx + SD && x <= l.cx + SD),
          redX
        );
      }
      if (Math.abs(x - l.cx) < ROAD_W / 2 - 1) {
        tryCross(
          (prevZ < l.cz - SD && z >= l.cz - SD) ||
            (prevZ > l.cz + SD && z <= l.cz + SD),
          redZ
        );
      }
    }
  }

  private startWreck(): void {
    this.car.wrecked = true;
    this.wreckTimer = 1.6;
    this.shake = 1;
    const { x, z } = this.car.pos;
    this.effects.spawnFlash(x, z, 0xff8822);
    this.effects.spawnFlash(x, z, 0xffcc44);
    this.effects.spawnFlash(x, z, 0xff3300);
    for (let i = 0; i < 8; i++) {
      this.effects.spawnSmoke(
        x + (Math.random() - 0.5) * 2,
        z + (Math.random() - 0.5) * 2,
        true
      );
    }
    this.audio.thud(1);
    this.audio.crack();
    this.toast("Машина взорвалась!", true);
  }

  private updateNavigation(dest: CityPoint): void {
    this.hNavigation.hidden = this.mode === "drift-trial";
    if (this.hNavigation.hidden) return;
    const distance = Math.round(Math.hypot(dest.x - this.car.pos.x, dest.z - this.car.pos.z));
    this.hTargetDistance.textContent = `${distance} м`;
    this.hNavigation.setAttribute("aria-label", `Направление к цели, ${distance} м по прямой`);
    let point = this.markedDeliveryGuide?.(this.car.pos, dest);
    if (!point) {
      const layout = this.world.navigationLayout;
      let guide = this.routeGuide;
      if (!guide || guide.layout !== layout || guide.x !== dest.x || guide.z !== dest.z) {
        guide = { layout, ...dest, aim: guideAlongRoads(layout, dest) };
        this.routeGuide = guide;
      }
      point = guide.aim(this.car.pos);
    }
    const dx = point.x - this.car.pos.x;
    const dz = point.z - this.car.pos.z;
    if (dx * dx + dz * dz < 0.1) return;
    const angle = this.car.heading - Math.atan2(dx, dz);
    const previous = this.arrowAngle ?? 0;
    const change = angle - previous;
    this.arrowAngle = previous + Math.atan2(Math.sin(change), Math.cos(change));
    this.hArrow.style.transform = `rotate(${this.arrowAngle}rad)`;
  }

  private updateDriftHud(): void {
    this.hCombo.hidden = this.mode !== "drift-trial";
    if (this.hCombo.hidden) return;
    if (this.practiceRun) {
      const time = this.practiceRun.driftSeconds;
      const target = this.practiceRun.minimumSeconds;
      const reached = time + 1e-9 >= target;
      this.hCombo.setAttribute("aria-label", "Подсказка тренировки дрифта");
      this.hComboTotal.textContent = `${(Math.floor(time * 10 + 1e-6) / 10).toFixed(1).replace(".", ",")} с`;
      this.hComboMultiplier.textContent = reached ? "✓" : `/ ${shortSeconds(target)} с`;
      this.hComboStatus.textContent = this.schoolLesson === "follow" ? "Держи 5–15 м за Саней" : PRACTICE_PHASES[this.practiceRun.phase];
      this.hCombo.dataset.state = reached ? "banked" : this.practiceRun.phase === "hold" ? "live" : "ready";
      this.hCombo.style.setProperty("--combo-progress", String(Math.min(1, time / target)));
    }
  }

  private updateHud(): void {
    if (this.seasonRun) return this.updateSeasonHud(this.seasonRun);
    if (!this.practiceRun) return;
    this.hOrder.textContent = this.practiceTitle;
    const t = Math.max(0, this.timeLeft);
    this.hTimer.textContent = `${Math.ceil(t)} с`;
    this.hTimer.classList.toggle("low", t < 12);
    this.hSpeed.innerHTML = `${speedKmh(this.car.speed)}<small>км/ч</small>`;
    this.hMoney.hidden = !!this.practiceRun;
    this.hNitro.hidden = !!this.practiceRun;
    this.hNavigation.hidden = true;
    this.hDrift.textContent = "";
    this.updateDriftHud();
    this.drawMinimap();
  }

  // ================= render =================

  private probe?: THREE.WebGLRenderTarget;
  private boost = 0;
  private chaseYaw = 0;
  private chaseHeight = 0;

  private renderFrame(dt: number): void {
    if (VERIFICATION && !this.readyFlagged) {
      this.readyFlagged = true;
      (window as unknown as { __GAME_READY__: boolean }).__GAME_READY__ = true;
    }
    if (this.screen === "season-saving" && this.finishStart !== undefined) {
      const t = Math.min(.62,(performance.now()-this.finishStart)/1000);
      // The final pose is visual only. Keep the judged run and replay immutable.
      const car = this.car;
      if (car.hp===0 && car.replayAirborne) {
        car.group.position.copy(car.pos).addScaledVector(car.vel,t*.39);
        car.group.position.y=Math.max(0,car.airY-t*t*8);
      }
      this.world.guardrails.update(dt*.45);
      if (t<.62) this.camera.fov -= 9*dt;
      this.camera.updateProjectionMatrix();
      this.drawRaceFrame(dt);
      return;
    }
    // These screens draw their own backgrounds. Creating traffic here also
    // builds the entire city when a player just wants to change the volume.
    if (this.screen === "settings" || (this.screen === "result" && this.seasonHistoryResult)
      || (this.screen.startsWith("season") && !this.showroomStage)) return;
    if (SHOWROOM_SCREENS.has(this.screen)) {
      this.renderShowroom(dt);
      return;
    }
    if (this.screen === "race-replay") {
      this.seasonReplay.render(this.seasonReplayPaused ? 0 : dt, this.camera);
      this.world.seekScenery(this.seasonReplay.time);
      if (this.seasonReplay.time >= this.seasonReplay.duration) this.seasonReplayPaused = true;
      this.updateSeasonReplayControls();
      this.drawRaceFrame(dt);
      return;
    }
    if (this.screen === "result") {
      if (this.reducedMotion.matches) this.stopResultPreview();
      if (this.seasonReplay.previewing) {
        const w = this.viewportWidth, h = this.viewportHeight;
        this.camera.setViewOffset(w, h, -.215 * w, .055 * h, w, h);
        const fade = this.seasonReplay.renderPreview(this.previewPaused ? 0 : dt, this.camera);
        this.world.seekScenery(this.seasonReplay.time);
        this.renderer.domElement.style.opacity = String(1 - fade);
        this.drawRaceFrame(dt);
        return;
      }
      if (this.reducedMotion.matches) this.finishReplay.stop();
      const fade = this.finishReplay.render(dt, this.camera);
      this.renderer.domElement.style.opacity = fade ? String(1 - fade) : "";
      if (fade !== undefined) {
        this.drawRaceFrame(dt);
        return;
      }
    }
    // camera follow
    const fwd = this.car.forward(this.camForward);
    const portrait = window.innerHeight > window.innerWidth;
    const pairStart = Boolean(this.seasonCompetition && this.countdownLeft > 0);
    const tandem = this.seasonCompetition?.scenario.family === "tandem" ? this.seasonCompetition.rival : undefined;
    const behind = tandem ? (this.car.pos.x - tandem.pos.x) * fwd.x + (this.car.pos.z - tandem.pos.z) * fwd.z : 0;
    const room = Math.max(pairStart ? 4 : 0, Math.min(8, Math.max(0, behind - (pairStart ? 0 : 2))));
    const motion = !this.reducedMotion.matches;
    const car = this.car;
    const speedRatio = Math.min(1, car.vel.length() / car.spec.topSpeed);
    const start = this.countdownLeft > 0;
    const intro = motion && !pairStart ? THREE.MathUtils.smoothstep(this.countdownLeft, 100, 3000) : 0;
    const slip = Math.atan2(car.vel.x * fwd.z - car.vel.z * fwd.x, Math.max(4, car.speed));
    const yaw = car.heading + THREE.MathUtils.clamp(slip, -.95, .95) * .58 + intro * .96;
    const delta = yaw - this.chaseYaw;
    this.chaseYaw += Math.atan2(Math.sin(delta),Math.cos(delta)) * (start ? 1 : 1-Math.exp(-dt*8));
    this.chaseHeight += (car.airY - this.chaseHeight) * (start ? 1 : 1-Math.exp(-dt*8));
    this.boost += (Number(car.boosting && !start) - this.boost) * (start ? 1 : 1-Math.exp(-dt*7));
    const dist = (portrait ? 11 : 6.8) + room + speedRatio*.9 - 1.8*intro + this.boost*.45;
    const height = (portrait ? 5 : 2.64) + room*.43 + speedRatio*.56 - 1.15*intro;
    const fx = Math.sin(this.chaseYaw), fz = Math.cos(this.chaseYaw);
    this.camPos.set(car.pos.x - fx * dist, height + this.chaseHeight, car.pos.z - fz * dist);
    this.camera.position.copy(this.camPos);
    if (motion && this.shake > 0.01) {
      this.camera.position.x += (Math.random() - .5) * this.shake * .32;
      this.camera.position.y += (Math.random() - .5) * this.shake * .28;
    }
    this.activeWorld?.clipChaseCamera(this.camera.position,car.pos.x,car.airY,car.pos.z);
    const ahead = 5.2 - intro*4.9;
    this.camera.lookAt(this.camLook.set(car.pos.x + fx*ahead, 1.28 + this.chaseHeight - intro*.48, car.pos.z + fz*ahead));
    if (motion) this.camera.rotateZ(-.038 * Math.sin(slip));
    if (this.freeCam) {
      this.camera.position.set(this.freeCam[0], this.freeCam[1], this.freeCam[2]);
      this.camera.lookAt(this.freeCam[3], this.freeCam[4], this.freeCam[5]);
    }
    const targetFov = 53 + (motion ? speedRatio*9 + this.boost*9 : 5) + (portrait ? 6 : 0);
    this.camera.fov += (targetFov - this.camera.fov) * (start ? 1 : 1-Math.exp(-dt*7));
    this.camera.updateProjectionMatrix();

    this.drawRaceFrame(dt);
  }

  private drawRaceFrame(dt: number): void {
    const replay = this.screen === "race-replay" || this.seasonReplay.previewing;
    if (replay) {
      const {x,y,z} = this.car.group.position;
      this.world.clipChaseCamera(this.camera.position, x, y, z);
    }
    if (!replay) this.traffic.render(this.screen === "result" ? 1 : Math.min(1, this.acc / (1 / 60)));
    this.effects.group.visible = !replay;
    for (const part of this.debris) part.visible=this.effects.group.visible;
    this.effects.update(this.screen==="playing" ? dt : this.finishStart !== undefined ? dt*.45 : 0, this.camera.quaternion);
    this.probe ??= studioProbe(this.renderer);
    this.car.reflect(this.probe.texture);
    this.seasonCompetition?.rival.reflect(this.probe.texture);
    this.renderer.shadowMap.enabled = true;
    this.activeWorld?.prepareView(this.camera,this.keyLight.shadow.needsUpdate);
    this.activeWorld?.pavement.render(this.renderer, this.scene, this.camera, this.car.group, this.car.braking, this.boost);
    this.renderer.render(this.scene, this.camera);
  }

  private resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const styleLayoutChanged = (this.viewportHeight <= 325) !== (h <= 325);
    this.viewportWidth = w;
    this.viewportHeight = h;
    const mobile = window.matchMedia("(pointer:coarse)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.4 : 2,
      Math.sqrt((mobile ? 1350000 : 3600000)/Math.max(1,w*h)));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.frameShowroom();
    if (styleLayoutChanged && this.screen === "garage" && this.stylePicker) {
      const active = document.activeElement instanceof HTMLButtonElement ? document.activeElement.dataset.a : undefined;
      this.renderVehicleStyle();
      const detail = this.screenEl.querySelector(".pit-detail")!;
      const focus = [...detail.querySelectorAll<HTMLButtonElement>("button:enabled")].find(button => button.dataset.a === active);
      (focus ?? detail.querySelector<HTMLButtonElement>(".style-options button"))?.focus({ preventScroll: true });
    }
  };

  private frameShowroom(): void {
    const stage = this.showroomStage;
    if (stage && stage.clientWidth > 0 && stage.clientHeight > 0) {
      const rect = stage.getBoundingClientRect();
      const width = stage.clientWidth, height = stage.clientHeight;
      this.showroomViewport ??= new THREE.Vector4();
      this.showroomViewport.set(
        Math.round(rect.left + stage.clientLeft),
        Math.round(this.viewportHeight - rect.top - stage.clientTop - height),
        width, height,
      );
      if (this.screen === "garage") {
        // The photo fills the stage behind the controls. Measure the unobscured
        // grid cell in layout coordinates, independent of CSS entrance transforms.
        const head = this.screenEl.querySelector<HTMLElement>(".pit-head")!;
        const caption = this.screenEl.querySelector<HTMLElement>(".pit-car")!;
        const top = THREE.MathUtils.clamp(head.offsetTop + head.offsetHeight - stage.offsetTop, 0, height - 1);
        const textY = caption.offsetTop + parseFloat(getComputedStyle(caption).paddingTop) - stage.offsetTop;
        const bottom = THREE.MathUtils.clamp(textY, top + 1, height);
        this.showroom.frameInspection(width, height, THREE.MathUtils.clamp(caption.offsetWidth, 1, width), top, bottom);
      } else if (this.screen === "cars") {
        const name = this.screenEl.querySelector<HTMLElement>(".garage-identity")!;
        const panel = this.screenEl.querySelector<HTMLElement>(".garage-detail")!;
        const picker = this.screenEl.querySelector<HTMLElement>(".garage-picker")!;
        const top = name.offsetTop + name.offsetHeight;
        this.showroom.frameInspection(width, height, Math.max(1, panel.offsetLeft), top, Math.max(top + 1, picker.offsetTop));
      } else {
        this.showroom.frame(width / height, this.screen === "season" && this.viewportWidth > this.viewportHeight);
      }
    } else {
      this.showroomViewport = null;
      this.activeShowroom?.frame(this.viewportWidth / this.viewportHeight);
    }
  }

  private renderShowroom(dt: number): void {
    const outside = this.screen === "season";
    const animate = !this.reducedMotion.matches && !this.showroomDrag;
    if (this.screen === "garage" || this.screen === "cars") {
      const part = this.screen === "cars" ? "cars" : this.garagePart;
      const rims = (part === "appearance" && this.stylePicker?.field === "rims");
      this.showroom.inspect(rims ? "rims" : part, dt, animate);
    }
    this.showroom.update(dt, animate, outside);
    const viewport = this.showroomViewport;
    if (viewport) {
      this.renderer.setClearColor(0x0c111d);
      this.renderer.clear();
      this.renderer.setViewport(viewport);
      this.renderer.setScissor(viewport);
      this.renderer.setScissorTest(true);
    }
    this.renderer.shadowMap.enabled = outside;
    this.renderer.render(this.showroom.scene, this.showroom.camera);
    this.renderer.shadowMap.enabled = false;
    if (viewport) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, this.viewportWidth, this.viewportHeight);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    document.removeEventListener("visibilitychange", this.visibilityChanged);
    window.removeEventListener("blur", this.pauseForBackground);
    window.removeEventListener("focus", this.refreshProfile);
    this.profileStore.dispose();
    window.removeEventListener("resize", this.resize);
    this.showroomObserver.disconnect();
    this.audio.dispose();
    this.input.dispose();
    this.seasonReplay.reset();
    this.seasonCompetition?.rival.dispose();
    this.careerCar.dispose();
    this.practiceCar?.dispose();
    this.schoolLead?.dispose();
    this.roadside.dispose();
    this.activeShowroom?.dispose();
    for (const model of this.heroModels.values()) {
      if (typeof model === "object") disposeCarVisual(model.root);
    }
    this.heroModels.clear();
    if (this.practiceMarkings) {
      disposeCarVisual(this.practiceMarkings);
      this.practiceMarkings.removeFromParent();
    }
    this.activeTraffic?.dispose();
    this.pendingFleet?.forEach(model => disposeCarVisual(model));
    this.pendingFleet = undefined;
    this.effects.dispose();
    for (const world of this.worldCache.values()) world.dispose();
    this.worldCache.clear();
    this.probe?.dispose();
    this.keyLight.shadow.dispose();
    this.renderer.dispose();
    this.screenEl.remove();
    this.hudEl.remove();
    this.tutorialEl.remove();
    this.saveNotice.remove();
    if (VERIFICATION) {
      Reflect.deleteProperty(window, "__gameProbe");
      Reflect.deleteProperty(window, "__gameDebug");
      Reflect.deleteProperty(window, "__GAME_READY__");
    }
  }
}
