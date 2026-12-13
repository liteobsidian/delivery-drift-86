import { assistanceFor } from "../missions/assistance";
import { advanceCampaign, arriveChapter, completeCredits, getMissionAccess, unreadInvitationScene } from "../missions/campaign";
import type { FreeOffer } from "../missions/content/free";
import type { CityId } from "../missions/content/manifest";
import { pilotStorageName } from "../missions/content/manifest";
import { compileRunPlan, getBoardSlots, getOfferCard, getStoryCard, rentalCard } from "../missions/content/registry";
import { INTEGRATION_DELIVERY, SEASON_FIXTURE, type SeasonCard } from "../missions/season-entry";
import { applyGarageCommand, isWrecked, needsRental, type GarageCommand, type GarageReceipt, type GarageRejection } from "../garage/commands";
import { catalogCar } from "../garage/catalog";
import { settleAttempt } from "../missions/settle";
import type { AttemptAssistance, MissionDefinition, RaceResult, RunPlan } from "../missions/types";
import { scopedGameName } from "../../staging";
import { inTransaction, openProfileDatabase, PROFILE_DATABASE, request, STORES, type StoreName } from "./database";
import { LEGACY_KEYS, inspectLegacy, migrateLegacy, type LegacySource, type RawLegacy } from "./migrations";
import { balance, intactBody, newProfile, PROFILE_ECONOMY, PROFILE_SCHEMA, type BodyState, type SeasonProfile } from "./model";
import { applySettlement, type ConfirmedReceipt } from "./settlement";

const PROFILE_KEY = "local";
const SNAPSHOT_VERSION = 1;

interface AttemptRow {
  profileId: string;
  attemptId: string;
  state: "active" | "abandoned" | "committed";
  plan: RunPlan;
  body: BodyState;
  fingerprint?: string;
  result?: RaceResult;
  receipt?: ConfirmedReceipt;
}

interface OfferRow extends FreeOffer {
  profileId: string;
  issueId: string;
  slotId: string;
}

export interface FreeBoard {
  snapshot: SeasonProfile;
  offers: FreeOffer[];
}

export type OfferAcceptance =
  | { kind: "accepted"; offer: FreeOffer; snapshot: SeasonProfile }
  | { kind: "closed" | "conflict" | "locked" | "invalid" | "unavailable"; snapshot?: SeasonProfile };

interface ClaimRow {
  rewardKey: string;
  operationId: string;
}

interface GarageRow {
  commandId: string;
  fingerprint: string;
  receipt: GarageReceipt;
}

interface ImportRow {
  sourceId: string;
  fingerprint?: string;
  raw?: RawLegacy;
}

export interface ProfileEnvelope {
  version: typeof SNAPSHOT_VERSION;
  profile: SeasonProfile;
  attempts: AttemptRow[];
  offers: OfferRow[];
  rewardClaims: ClaimRow[];
  garageOperations: GarageRow[];
  importInfo: ImportRow;
}

export type ProfileLoad =
  | { kind: "ready"; snapshot: SeasonProfile; migrated: boolean }
  | { kind: "recoverable"; sources: Pick<LegacySource, "id" | "key" | "warnings">[] }
  | { kind: "new" | "corrupt" | "unsupported" | "unavailable" };

export type BeginAttempt =
  | { kind: "wrecked" | "rentalUnavailable"; snapshot: SeasonProfile }
  | { kind: "started"; attemptId: string; body: BodyState; snapshot: SeasonProfile; plan: RunPlan }
  | { kind: "activeAttempt"; attemptId: string; plan: RunPlan }
  | { kind: "locked"; reason: "unknown" | "prerequisite" | "arrival" | "completed" | "content"; requiredId?: string }
  | { kind: "invalid" | "notOwned" | "unavailable" | "staleAttempt" };

export interface ActiveSeasonAttempt {
  attemptId: string;
  plan: RunPlan;
  card?: SeasonCard;
}

export type CommitResult =
  | { kind: "committed" | "alreadyCommitted"; receipt: ConfirmedReceipt; snapshot: SeasonProfile }
  | { kind: "invalid" | "notOwned" | "staleAttempt" | "attemptConflict" | "unavailable" };

export type GarageCommandResult =
  | { kind: "committed" | "alreadyCommitted"; receipt: GarageReceipt; snapshot: SeasonProfile }
  | { kind: GarageRejection; snapshot?: SeasonProfile };

export type ProfileWrite =
  | { kind: "saved"; snapshot: SeasonProfile }
  | { kind: "conflict" | "invalid" | "unavailable" };

export function operationId(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8, "0")).join("");
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(item => canonical(item)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const data = value as Record<string, unknown>;
    return `{${Object.keys(data).filter(key => data[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canonical(data[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function storedPlan(plan: RunPlan): RunPlan {
  return plan.family === "delivery" ? plan : {
    ...plan, rules: { ...plan.rules, rival: pilotStorageName(plan.rules.rival) },
  };
}

function validWallet(profile: SeasonProfile): boolean {
  const wallet = profile?.wallet;
  return !!wallet && [wallet.legacyRub, wallet.earnedRub, balance(wallet)].every(value => Number.isSafeInteger(value) && value >= 0);
}

function validProfile(profile: SeasonProfile): boolean {
  if (!profile || profile.schemaVersion !== PROFILE_SCHEMA || profile.economyVersion !== PROFILE_ECONOMY
    || typeof profile.profileId !== "string" || !profile.profileId || !Number.isSafeInteger(profile.revision)
    || profile.revision < 0 || !validWallet(profile)) return false;
  const garage = profile.garage;
  if (!garage?.ownedById || !garage.looks || !catalogCar(garage.selectedCarId) || !garage.ownedById[garage.selectedCarId]) return false;
  for (const [carId, car] of Object.entries(garage.ownedById)) {
    if (!catalogCar(carId) || !car?.body || !car.tuning || !["stock", "legacyTurbo"].includes(car.variant)) return false;
    if (!Number.isFinite(car.body.hp) || car.body.hp < 0 || car.body.hp > 100) return false;
    for (const flag of [car.body.wrecked, car.body.wheelLost, car.body.spoilerLost, car.body.bumperLost]) {
      if (typeof flag !== "boolean") return false;
    }
    for (const level of [car.tuning.engine, car.tuning.tires, car.tuning.suspension, car.tuning.mounts, car.tuning.legacyTurbo]) {
      if (!Number.isInteger(level) || level < 0 || level > 3) return false;
    }
  }
  return !!profile.career && typeof profile.career.invitationId === "string"
    && Array.isArray(profile.career.completedMissionIds) && !!profile.records && !!profile.story
    && Array.isArray(profile.story.eventIds) && !!profile.story.choices
    && typeof profile.settings?.muted === "boolean" && Number.isFinite(profile.settings.volume)
    && profile.settings.volume >= 0 && profile.settings.volume <= 1
    && [profile.settings.largeSubtitles, profile.settings.mirrorTouch].every(value => value === undefined || typeof value === "boolean")
    && [profile.settings.engineVolume, profile.settings.musicVolume, profile.settings.storyVolume]
      .every(value => value === undefined || Number.isFinite(value) && value >= 0 && value <= 1);
}

function readProfile(tx: IDBTransaction): Promise<SeasonProfile | undefined> {
  return request(tx.objectStore("profiles").get(PROFILE_KEY));
}

function writeProfile(tx: IDBTransaction, profile: SeasonProfile): Promise<IDBValidKey> {
  return request(tx.objectStore("profiles").put(profile, PROFILE_KEY));
}

function readRows<T>(tx: IDBTransaction, store: StoreName, profileId: string): Promise<T[]> {
  const range = IDBKeyRange.bound([profileId], [profileId, []], false, true);
  return request(tx.objectStore(store).getAll(range));
}

function boardOffers(profile: SeasonProfile, cityId: CityId, offers: OfferRow[]): OfferRow[] {
  return getBoardSlots(profile.career, cityId).flatMap(slot => offers.filter(offer => offer.cityId === cityId
    && offer.templateId === slot.templateId && (offer.state === "offered" || offer.state === "accepted")));
}

async function ensureBoardOffers(tx: IDBTransaction, profile: SeasonProfile, cityId: CityId): Promise<boolean> {
  const { profileId } = profile;
  const slots = getBoardSlots(profile.career, cityId);
  if (!slots.length) return false;
  const offers = await readRows<OfferRow>(tx, "offers", profileId);
  const missing = slots.filter(slot => !offers.some(offer => offer.templateId === slot.templateId
    && (offer.state === "offered" || offer.state === "accepted" || slot.launch === "rematch" && offer.state === "completed")));
  for (const slot of missing) {
    const offerId = operationId();
    const row: OfferRow = { ...slot, cityId, offerId, profileId, issueId: offerId, slotId: slot.templateId,
      state: "offered", rewardKey: `offer:${offerId}` };
    await request(tx.objectStore("offers").add(row, [profileId, offerId]));
  }
  return missing.length > 0;
}

function attemptActive(tx: IDBTransaction, profileId: string): Promise<AttemptRow | undefined> {
  return readRows<AttemptRow>(tx, "attempts", profileId).then(rows => rows.find(row => row.state === "active"));
}

function dataUnavailable(error: unknown): "unavailable" | "unsupported" {
  return error instanceof DOMException && error.name === "VersionError" ? "unsupported" : "unavailable";
}

function paidLaunch(plan: RunPlan): boolean {
  return plan.launch === "story" || plan.launch === "free" || plan.launch === "rematch";
}

interface RepositoryOptions {
  indexedDB?: IDBFactory;
  legacyStorage?: Pick<Storage, "getItem">;
  channel?: boolean;
  /** Browser fault injection before transaction completion. */
  onWrite?: (tx: IDBTransaction) => void;
}

export class ProfileRepository {
  private database?: Promise<IDBDatabase>;
  private readonly notifications?: BroadcastChannel;

  constructor(private readonly options: RepositoryOptions = {}) {
    if (options.channel !== false && typeof BroadcastChannel !== "undefined") {
      this.notifications = new BroadcastChannel(PROFILE_DATABASE);
    }
  }

  subscribe(handler: () => void): () => void {
    this.notifications?.addEventListener("message", handler);
    return () => this.notifications?.removeEventListener("message", handler);
  }

  close(): void {
    this.notifications?.close();
    void this.database?.then(db => db.close(), () => {});
    this.database = undefined;
  }

  private tx<T>(stores: readonly StoreName[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    this.database ??= openProfileDatabase(this.options.indexedDB ?? indexedDB).catch(error => {
      this.database = undefined;
      throw error;
    });
    return this.database.then(db => inTransaction(db, stores, mode, fn));
  }

  private async write<T>(stores: readonly StoreName[], fn: (tx: IDBTransaction, changed: () => void) => Promise<T>): Promise<T> {
    let written = false;
    const value = await this.tx(stores, "readwrite", async tx => {
      const result = await fn(tx, () => { written = true; });
      if (written) this.options.onWrite?.(tx);
      return result;
    });
    if (written) {
      // A detached UI may close the channel while the database commits.
      try { this.notifications?.postMessage("updated"); } catch { /* Notification is advisory. */ }
    }
    return value;
  }

  private rawLegacy(): RawLegacy {
    const storage = this.options.legacyStorage ?? localStorage;
    return Object.fromEntries(Object.values(LEGACY_KEYS).map(key => [key, storage.getItem(scopedGameName(key))]));
  }

  private async stored(): Promise<ProfileLoad> {
    return this.tx(["profiles", "imports"], "readonly", async tx => {
      const snapshot = await readProfile(tx);
      if (!snapshot) {
        const marker = await request(tx.objectStore("imports").count());
        return { kind: marker ? "corrupt" : "new" };
      }
      if (snapshot.schemaVersion > PROFILE_SCHEMA || snapshot.economyVersion > PROFILE_ECONOMY) return { kind: "unsupported" };
      if (!validProfile(snapshot)) return { kind: "corrupt" };
      return { kind: "ready", snapshot, migrated: false };
    });
  }

  async load(): Promise<ProfileLoad> {
    try {
      const existing = await this.stored();
      if (existing.kind !== "new") return existing;
      const raw = this.rawLegacy();
      const inspection = inspectLegacy(raw);
      if (inspection.kind === "automatic") return await this.initialize(inspection.source, raw);
      if (inspection.kind === "recoverable") return {
        kind: "recoverable",
        sources: inspection.sources.map(({ id, key, warnings }) => ({ id, key, warnings })),
      };
      return { kind: inspection.kind };
    } catch (error) {
      return { kind: dataUnavailable(error) };
    }
  }

  async createProfile(): Promise<ProfileLoad> {
    const existing = await this.load();
    if (existing.kind !== "new") return existing;
    try {
      return await this.initialize();
    } catch (error) {
      return { kind: dataUnavailable(error) };
    }
  }

  async initializeFromLegacy(sourceId: string): Promise<ProfileLoad> {
    try {
      const existing = await this.stored();
      if (existing.kind !== "new") return existing;
      const raw = this.rawLegacy();
      const inspection = inspectLegacy(raw);
      const sources = inspection.kind === "automatic" ? [inspection.source]
        : inspection.kind === "recoverable" ? inspection.sources : [];
      const source = sources.find(entry => entry.id === sourceId);
      return source ? await this.initialize(source, raw) : { kind: "corrupt" };
    } catch (error) {
      return { kind: dataUnavailable(error) };
    }
  }

  private async initialize(source?: LegacySource, raw?: RawLegacy): Promise<ProfileLoad> {
    const profileId = operationId();
    const snapshot = source ? migrateLegacy(source, profileId) : newProfile(profileId);
    const marker: ImportRow = { sourceId: source?.id ?? "new", fingerprint: raw && canonical(raw), raw };
    return this.write(["profiles", "imports"], async (tx, changed) => {
      const existing = await readProfile(tx);
      if (existing) return validProfile(existing)
        ? { kind: "ready", snapshot: existing, migrated: false }
        : { kind: "corrupt" };
      if (await request(tx.objectStore("imports").count())) return { kind: "corrupt" };
      if (raw && canonical(this.rawLegacy()) !== marker.fingerprint) return { kind: "unavailable" };
      await writeProfile(tx, snapshot);
      await request(tx.objectStore("imports").add(marker, profileId));
      changed();
      return { kind: "ready", snapshot, migrated: !!source };
    });
  }

  async getActiveAttempt(): Promise<ActiveSeasonAttempt | undefined> {
    return this.tx(["profiles", "attempts", "offers"], "readonly", async tx => {
      const profile = await readProfile(tx);
      if (!profile || !validProfile(profile)) return;
      const active = await attemptActive(tx, profile.profileId);
      if (!active) return;
      const { attemptId, plan } = active;
      let card: SeasonCard | undefined;
      if (SEASON_FIXTURE && plan.missionId === INTEGRATION_DELIVERY.mission.missionId) {
        card = INTEGRATION_DELIVERY;
      } else if (plan.launch === "free" || plan.launch === "rematch") {
        const offer: OfferRow | undefined = plan.offerId
          ? await request(tx.objectStore("offers").get([profile.profileId, plan.offerId])) : undefined;
        if (offer) card = getOfferCard(offer);
      } else if (plan.launch === "rental") {
        card = rentalCard();
      } else if (plan.launch !== "replay") {
        card = getStoryCard(plan.missionId, plan.launch);
      }
      return { attemptId, plan, card };
    });
  }

  async beginAttempt(plan: RunPlan, options: { replaceAttemptId?: string } = {}): Promise<BeginAttempt> {
    const attemptId = operationId();
    if (!plan.missionId || !Number.isSafeInteger(plan.routeVersion) || plan.routeVersion < 1
      || plan.rulesVersion !== 1 || plan.launch === "replay") return { kind: "invalid" };
    try {
      return await this.write(["profiles", "attempts", "offers"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalid" };
        const { profileId } = snapshot;
        const car = catalogCar(plan.vehicle.carId);
        if (!car) return { kind: "invalid" };
        const owned = snapshot.garage.ownedById[car.id];
        const ownedLaunch = paidLaunch(plan) || plan.launch === "archive";
        if (ownedLaunch && !owned) return { kind: "notOwned" };
        if (plan.launch !== "rental" && isWrecked(owned?.body)) return { kind: "wrecked", snapshot };
        let card;
        if (plan.launch === "rental") {
          if (!needsRental(snapshot)) return { kind: "rentalUnavailable", snapshot };
          card = rentalCard();
        } else if (SEASON_FIXTURE && plan.missionId === INTEGRATION_DELIVERY.mission.missionId && plan.launch === "story") {
          card = INTEGRATION_DELIVERY;
        } else if (SEASON_FIXTURE && plan.launch === "practice" && (plan.missionId === "K03" || plan.missionId === "K05")) {
          card = getStoryCard(plan.missionId, "practice");
        } else if (plan.launch === "free" || plan.launch === "rematch") {
          if (!plan.offerId) return { kind: "invalid" };
          const offer: OfferRow | undefined = await request(tx.objectStore("offers").get([profileId, plan.offerId]));
          if (!offer || offer.state !== "accepted" || offer.launch !== plan.launch
            || !getBoardSlots(snapshot.career, offer.cityId).some(slot => slot.templateId === offer.templateId)) return { kind: "invalid" };
          card = getOfferCard(offer);
        } else if (plan.launch === "story" || plan.launch === "archive" || plan.launch === "practice") {
          const access = getMissionAccess(snapshot.career, plan.missionId);
          if (access.kind === "locked") return access;
          if (plan.launch === "story" && access.kind === "completed") return { kind: "locked", reason: "completed" };
          if (plan.launch === "archive" && access.kind !== "completed") return { kind: "locked", reason: "prerequisite", requiredId: plan.missionId };
          card = getStoryCard(plan.missionId, plan.launch);
        }
        if (!card) return { kind: "locked", reason: "content", requiredId: plan.missionId };
        const rows = await readRows<AttemptRow>(tx, "attempts", profileId);
        if (plan.assistance && (assistanceFor(plan.missionId, plan.family, plan.launch, rows) !== plan.assistance
          || plan.assistance === "calmer-pace" && !card.route.competition?.calmerPace)) return { kind: "invalid" };
        const compiled = compileRunPlan(card, plan.vehicle, plan.assistance);
        const persisted = storedPlan(compiled);
        if (canonical(persisted) !== canonical(storedPlan(plan))) return { kind: "invalid" };
        const active = rows.find(row => row.state === "active");
        if (active && active.attemptId !== options.replaceAttemptId) return { kind: "activeAttempt", attemptId: active.attemptId, plan: active.plan };
        if (!active && options.replaceAttemptId) return { kind: "staleAttempt" };
        if (active) {
          const previous = active.plan;
          const revisedRoute = previous.routeVersion < persisted.routeVersion
            && previous.missionId === persisted.missionId && previous.launch === persisted.launch
            && previous.offerId === persisted.offerId && previous.routeVariant === persisted.routeVariant
            && previous.assistance === persisted.assistance
            && canonical(previous.vehicle) === canonical(persisted.vehicle);
          if (!revisedRoute && canonical(storedPlan(previous)) !== canonical(persisted)) return { kind: "staleAttempt" };
        }
        const attempts = tx.objectStore("attempts");
        if (active) await request(attempts.put({ ...active, state: "abandoned" }, [profileId, active.attemptId]));
        const body = active?.body ?? (ownedLaunch && owned ? owned.body : intactBody());
        const row: AttemptRow = { profileId, attemptId, state: "active", plan: persisted, body };
        await request(attempts.add(row, [profileId, attemptId]));
        changed();
        return { kind: "started", attemptId, body, snapshot, plan: compiled };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  async abandonAttempt(attemptId: string): Promise<{ kind: "abandoned" | "staleAttempt" | "unavailable" }> {
    try {
      return await this.write(["profiles", "attempts"], async (tx, changed) => {
        const profile = await readProfile(tx);
        if (!profile) return { kind: "staleAttempt" };
        const attempts = tx.objectStore("attempts");
        const key = [profile.profileId, attemptId];
        const attempt: AttemptRow | undefined = await request(attempts.get(key));
        if (!attempt || attempt.state === "committed") return { kind: "staleAttempt" };
        if (attempt.state === "active") {
          await request(attempts.put({ ...attempt, state: "abandoned" }, key));
          changed();
        }
        return { kind: "abandoned" };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  async availableAssistance(
    mission: Pick<MissionDefinition, "missionId" | "family">, launch: RunPlan["launch"],
  ): Promise<AttemptAssistance | undefined> {
    return this.tx(["profiles", "attempts"], "readonly", async tx => {
      const profile = await readProfile(tx);
      if (!profile || !validProfile(profile)) return undefined;
      const rows = await readRows<AttemptRow>(tx, "attempts", profile.profileId);
      return assistanceFor(mission.missionId, mission.family, launch, rows);
    });
  }

  async latestResult(missionId?: string): Promise<{ result: RaceResult; receipt: ConfirmedReceipt } | undefined> {
    return this.tx(["profiles", "attempts"], "readonly", async tx => {
      const profile = await readProfile(tx);
      if (!profile) return undefined;
      const rows = await readRows<AttemptRow>(tx, "attempts", profile.profileId);
      let latest: { result: RaceResult; receipt: ConfirmedReceipt } | undefined;
      for (const { result, receipt } of rows) {
        if (result && receipt && (!missionId || missionId === result.missionId)
          && (!latest || receipt.revision > latest.receipt.revision)) latest = { result, receipt };
      }
      return latest;
    });
  }

  async listResults(launches?: readonly RunPlan["launch"][]): Promise<{ result: RaceResult; receipt: ConfirmedReceipt }[]> {
    return this.tx(["profiles", "attempts"], "readonly", async tx => {
      const profile = await readProfile(tx);
      if (!profile) return [];
      const rows = await readRows<AttemptRow>(tx, "attempts", profile.profileId);
      return rows.flatMap(({ result, receipt, plan }) => result && receipt && (!launches || launches.includes(plan.launch))
        ? [{ result, receipt }] : [])
        .sort((a, b) => b.receipt.revision - a.receipt.revision);
    });
  }

  async latestReceipt(): Promise<ConfirmedReceipt | undefined> {
    return (await this.latestResult())?.receipt;
  }

  async commitResult(result: RaceResult): Promise<CommitResult> {
    try {
      const fingerprint = canonical(result);
      return await this.write(["profiles", "attempts", "rewardClaims", "offers"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalid" };
        const { profileId } = snapshot;
        const attempts = tx.objectStore("attempts");
        const key = [profileId, result.attemptId];
        const previous: AttemptRow | undefined = await request(attempts.get(key));
        if (previous?.state === "committed" && previous.receipt) {
          return previous.fingerprint === fingerprint
            ? { kind: "alreadyCommitted", receipt: previous.receipt, snapshot }
            : { kind: "attemptConflict" };
        }
        if (previous?.state !== "active") return { kind: "staleAttempt" };
        const { plan } = previous;
        if (result.version !== 1 || result.vehicle.carId !== plan.vehicle.carId || result.routeVersion !== plan.routeVersion
          || result.rulesVersion !== plan.rulesVersion || result.missionId !== plan.missionId || result.family !== plan.family
          || result.rewardKey !== plan.rewardKey || result.offerId !== plan.offerId
          || result.assistance !== plan.assistance || result.rivalPace !== plan.rivalPace || !Number.isFinite(result.elapsedTicks)
          || result.elapsedTicks < 0 || !["won", "lost", "tied", "failed", "completed"].includes(result.status)) return { kind: "invalid" };
        const recomputed = settleAttempt(plan, result);
        if (canonical(result.lines) !== canonical(recomputed.lines)
          || canonical(result.progress) !== canonical(recomputed.progress)
          || canonical(result.optionalSector) !== canonical(recomputed.optionalSector)) return { kind: "invalid" };

        const offers = tx.objectStore("offers");
        const offerKey = result.offerId ? [profileId, result.offerId] : undefined;
        const offer: OfferRow | undefined = offerKey ? await request(offers.get(offerKey)) : undefined;
        if ((plan.launch === "free" || plan.launch === "rematch") && offer?.state !== "accepted") return { kind: "staleAttempt" };

        const claims = tx.objectStore("rewardClaims");
        const claimKey = paidLaunch(plan) && result.rewardKey ? [profileId, result.rewardKey] : undefined;
        const paid = claimKey ? Boolean(await request(claims.get(claimKey))) : false;
        // A restored campaign can advance even when its award was already claimed.
        const advancement = plan.launch === "story" ? advanceCampaign(snapshot.career, result) : undefined;
        const receipt = applySettlement(snapshot, result, paid, paidLaunch(plan) || plan.launch === "archive", {
          rental: plan.launch === "rental", chapterCost: advancement?.chapterCost,
          recordKey: JSON.stringify([plan.missionId, plan.routeVersion, plan.rulesVersion, plan.routeVariant,
            plan.timeOfDay, plan.rivalPace, plan.vehicle.carId, ...(plan.assistance ? [plan.assistance] : [])]),
        });
        if (typeof receipt === "string") return { kind: receipt };
        if (advancement) {
          snapshot.career = advancement.career;
          if (advancement.eventId && !snapshot.story.eventIds.includes(advancement.eventId)) {
            snapshot.story.eventIds.push(advancement.eventId);
          }
          if (result.missionId === "K01") await ensureBoardOffers(tx, snapshot, "krasnodar");
        }
        const success = result.status === (plan.family === "delivery" ? "completed" : "won");
        if (claimKey && !paid && success) {
          const claim: ClaimRow = { rewardKey: claimKey[1], operationId: result.attemptId };
          await request(claims.add(claim, claimKey));
        }
        if (offerKey && offer && success) await request(offers.put({ ...offer, state: "completed" }, offerKey));
        await writeProfile(tx, snapshot);
        await request(attempts.put({ ...previous, state: "committed", fingerprint, result, receipt }, key));
        changed();
        return { kind: "committed", receipt, snapshot };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  async openFreeBoard(cityId: CityId): Promise<FreeBoard | undefined> {
    return this.tx(["profiles", "offers"], "readonly", async tx => {
      const snapshot = await readProfile(tx);
      if (!snapshot || !validProfile(snapshot)) return undefined;
      const offers = await readRows<OfferRow>(tx, "offers", snapshot.profileId);
      return { snapshot, offers: boardOffers(snapshot, cityId, offers) };
    });
  }

  async ensureOffers(cityId: CityId): Promise<FreeBoard> {
    return this.write(["profiles", "offers"], async (tx, changed) => {
      const snapshot = await readProfile(tx);
      if (!snapshot || !validProfile(snapshot)) throw new Error("Season board requires a saved profile");
      if (await ensureBoardOffers(tx, snapshot, cityId)) changed();
      const offers = await readRows<OfferRow>(tx, "offers", snapshot.profileId);
      return { snapshot, offers: boardOffers(snapshot, cityId, offers) };
    });
  }

  async acceptOffer(offerId: string, expectedRevision: number): Promise<OfferAcceptance> {
    try {
      return await this.write(["profiles", "offers"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalid" };
        const key = [snapshot.profileId, offerId];
        const store = tx.objectStore("offers");
        const offer: OfferRow | undefined = await request(store.get(key));
        if (!offer) return { kind: "invalid", snapshot };
        if (!getOfferCard(offer) || !getBoardSlots(snapshot.career, offer.cityId)
          .some(slot => slot.templateId === offer.templateId && slot.launch === offer.launch)) return { kind: "locked", snapshot };
        if (offer.state === "accepted") return { kind: "accepted", offer, snapshot };
        if (offer.state !== "offered") return { kind: "closed", snapshot };
        if (snapshot.revision !== expectedRevision) return { kind: "conflict", snapshot };
        const accepted: OfferRow = { ...offer, state: "accepted" };
        snapshot.revision++;
        await request(store.put(accepted, key));
        await writeProfile(tx, snapshot);
        changed();
        return { kind: "accepted", offer: accepted, snapshot };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  async abandonOffer(offerId: string, expectedRevision: number): Promise<ProfileWrite> {
    try {
      return await this.write(["profiles", "attempts", "offers"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalid" };
        const key = [snapshot.profileId, offerId];
        const store = tx.objectStore("offers");
        const offer: OfferRow | undefined = await request(store.get(key));
        if (offer?.state === "abandoned") return { kind: "saved", snapshot };
        if (offer?.state !== "accepted") return { kind: "invalid" };
        if (snapshot.revision !== expectedRevision || (await attemptActive(tx, snapshot.profileId))?.plan.offerId === offerId) {
          return { kind: "conflict" };
        }
        snapshot.revision++;
        await request(store.put({ ...offer, state: "abandoned" }, key));
        await writeProfile(tx, snapshot);
        changed();
        return { kind: "saved", snapshot };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  async arriveChapter(invitationId: string): Promise<ProfileWrite> {
    try {
      return await this.write(["profiles", "attempts", "offers"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalid" };
        const missionId = invitationId.slice("invite:".length);
        if (invitationId === `invite:${snapshot.career.invitationId}` && snapshot.career.invitationId !== "K01") {
          return { kind: "saved", snapshot };
        }
        const arrival = arriveChapter(snapshot.career, invitationId);
        const card = getStoryCard(missionId);
        if (!arrival || !card || unreadInvitationScene(snapshot) || await attemptActive(tx, snapshot.profileId)) return { kind: "invalid" };
        snapshot.career = arrival.career;
        if (arrival.eventId && !snapshot.story.eventIds.includes(arrival.eventId)) snapshot.story.eventIds.push(arrival.eventId);
        snapshot.revision++;
        await ensureBoardOffers(tx, snapshot, card.route.mapId);
        await writeProfile(tx, snapshot);
        changed();
        return { kind: "saved", snapshot };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  completeCredits(expectedRevision: number): Promise<ProfileWrite> {
    return this.updateProfile(expectedRevision, snapshot => {
      const closingScene = snapshot.story.choices["state:T-D"];
      if (closingScene !== "seen" && closingScene !== "skipped") return false;
      const completed = completeCredits(snapshot.career);
      if (!completed) return false;
      snapshot.career = completed.career;
      if (completed.eventId) snapshot.story.eventIds.push(completed.eventId);
      return true;
    });
  }

  async applyGarage(command: GarageCommand): Promise<GarageCommandResult> {
    try {
      const fingerprint = canonical(command);
      return await this.write(["profiles", "attempts", "garageOperations"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalidCommand" };
        const { profileId } = snapshot;
        const key = [profileId, command.commandId];
        const operations = tx.objectStore("garageOperations");
        const previous: GarageRow | undefined = await request(operations.get(key));
        if (previous) return previous.fingerprint === fingerprint
          ? { kind: "alreadyCommitted", receipt: previous.receipt, snapshot }
          : { kind: "commandConflict", snapshot };
        if (await attemptActive(tx, profileId)) return { kind: "activeAttempt", snapshot };

        const receipt = applyGarageCommand(snapshot, command);
        if (typeof receipt === "string") return { kind: receipt, snapshot };
        await writeProfile(tx, snapshot);
        await request(operations.add({ commandId: command.commandId, fingerprint, receipt } satisfies GarageRow, key));
        changed();
        return { kind: "committed", receipt, snapshot };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  async updateProfile(
    expectedRevision: number, mutate: (snapshot: SeasonProfile) => boolean, expectedProfileId?: string,
    { requireIdle = false } = {},
  ): Promise<ProfileWrite> {
    try {
      return await this.write(requireIdle ? ["profiles", "attempts"] : ["profiles"], async (tx, changed) => {
        const snapshot = await readProfile(tx);
        if (!snapshot || !validProfile(snapshot)) return { kind: "invalid" };
        if (snapshot.revision !== expectedRevision || (expectedProfileId && snapshot.profileId !== expectedProfileId)) {
          return { kind: "conflict" };
        }
        if (requireIdle && await attemptActive(tx, snapshot.profileId)) return { kind: "conflict" };
        if (!mutate(snapshot)) return { kind: "invalid" };
        snapshot.revision++;
        if (!validProfile(snapshot)) return { kind: "invalid" };
        await writeProfile(tx, snapshot);
        changed();
        return { kind: "saved", snapshot };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }

  saveSettings(patch: Partial<SeasonProfile["settings"]>, expectedRevision: number): Promise<ProfileWrite> {
    return this.updateProfile(expectedRevision, snapshot => {
      if (patch.muted !== undefined) snapshot.settings.muted = patch.muted;
      if (patch.volume !== undefined) snapshot.settings.volume = patch.volume;
      return true;
    });
  }

  commitStoryEvent(eventId: string, patch: Record<string, string>, expectedRevision: number): Promise<ProfileWrite> {
    return this.updateProfile(expectedRevision, snapshot => {
      if (!eventId || snapshot.story.eventIds.includes(eventId)) return false;
      snapshot.story.eventIds.push(eventId);
      snapshot.story.choices = { ...snapshot.story.choices, ...patch };
      return true;
    });
  }

  async exportSnapshot(): Promise<ProfileEnvelope | undefined> {
    return this.tx(STORES, "readonly", async tx => {
      const profile = await readProfile(tx);
      if (!profile || !validProfile(profile)) return undefined;
      const { profileId } = profile;
      const [attempts, offers, rewardClaims, garageOperations, importInfo] = await Promise.all([
        readRows<AttemptRow>(tx, "attempts", profileId), readRows<OfferRow>(tx, "offers", profileId),
        readRows<ClaimRow>(tx, "rewardClaims", profileId), readRows<GarageRow>(tx, "garageOperations", profileId),
        request<ImportRow>(tx.objectStore("imports").get(profileId)),
      ]);
      if (!importInfo) return undefined;
      return { version: SNAPSHOT_VERSION, profile, attempts, offers, rewardClaims, garageOperations, importInfo };
    });
  }

  async importSnapshot(envelope: ProfileEnvelope): Promise<ProfileWrite> {
    try {
      if (envelope?.version !== SNAPSHOT_VERSION || !validProfile(envelope.profile) || !envelope.importInfo?.sourceId
        || ![envelope.attempts, envelope.offers, envelope.rewardClaims, envelope.garageOperations].every(Array.isArray)) return { kind: "invalid" };
      const { profile, attempts, offers, rewardClaims, garageOperations, importInfo } = envelope;
      const { profileId } = profile;
      if (!attempts.every(row => row.profileId === profileId && typeof row.attemptId === "string")
        || !offers.every(row => row.profileId === profileId && typeof row.offerId === "string")
        || !rewardClaims.every(row => typeof row.rewardKey === "string" && typeof row.operationId === "string")
        || !garageOperations.every(row => typeof row.commandId === "string" && typeof row.fingerprint === "string" && !!row.receipt)
        || attempts.filter(row => row.state === "active").length > 1) return { kind: "invalid" };

      return await this.write(STORES, async (tx, changed) => {
        const snapshot = await readProfile(tx);
        const imports = tx.objectStore("imports");
        if (snapshot) {
          if (!validProfile(snapshot)) return { kind: "conflict" };
          if (snapshot.profileId === profileId) return { kind: "saved", snapshot };
          const marker: ImportRow | undefined = await request(imports.get(snapshot.profileId));
          const activeHistory = await readRows<AttemptRow>(tx, "attempts", snapshot.profileId);
          if (marker?.sourceId !== "new" || snapshot.revision !== 0 || activeHistory.length) return { kind: "conflict" };
          await request(imports.delete(snapshot.profileId));
        } else if (await request(imports.count())) return { kind: "conflict" };
        const rows = [
          ["attempts", attempts, "attemptId"],
          ["offers", offers, "offerId"],
          ["rewardClaims", rewardClaims, "rewardKey"],
          ["garageOperations", garageOperations, "commandId"],
        ] as const;
        await writeProfile(tx, profile);
        await request(tx.objectStore("imports").add(importInfo, profileId));
        for (const [store, items, field] of rows) {
          for (const item of items) {
            await request(tx.objectStore(store).add(item, [profileId, (item as unknown as Record<string, string>)[field]]));
          }
        }
        changed();
        return { kind: "saved", snapshot: profile };
      });
    } catch {
      return { kind: "unavailable" };
    }
  }
}
