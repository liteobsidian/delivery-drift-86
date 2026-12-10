import { catalogCar } from "./garage/catalog";
import type { GarageCommand } from "./garage/commands";
import { defaultProfile } from "./profile/legacy-data";
import { balance, spend, type BodyState, type SeasonProfile } from "./profile/model";
import type { ProfileRepository, ProfileWrite } from "./profile/repository";
import type { Profile } from "./types";

export { defaultProfile, mergeProfileData } from "./profile/legacy-data";

export type SaveStatus = "saved" | "unavailable" | "conflict";

function projectProfile(snapshot: SeasonProfile): Profile {
  const view = { ...defaultProfile(), ...structuredClone(snapshot.legacy) };
  view.money = balance(snapshot.wallet);
  view.carId = snapshot.garage.selectedCarId;
  view.ownedCars = Object.keys(snapshot.garage.ownedById);
  for (const [id, car] of Object.entries(snapshot.garage.ownedById)) {
    if (!car) continue;
    const { engine, tires, suspension, legacyTurbo } = car.tuning;
    view.upgrades[id] = { engine, tires, suspension, turbo: legacyTurbo };
  }
  view.vehicleLooks = structuredClone(snapshot.garage.looks);
  view.muted = snapshot.settings.muted;
  view.volume = snapshot.settings.volume;
  return view;
}

function archive(profile: Profile): NonNullable<SeasonProfile["legacy"]> {
  const { money, carId, ownedCars, upgrades, vehicleLooks, muted, volume, ...fields } = profile;
  return fields;
}

function changed(previous: unknown, next: unknown): boolean {
  return JSON.stringify(previous) !== JSON.stringify(next);
}

function legacyPatch(base: Profile, current: Profile, snapshot: SeasonProfile, body?: BodyState): boolean {
  const delta = current.money - base.money;
  if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(balance(snapshot.wallet) + delta)
    || balance(snapshot.wallet) + delta < 0) return false;
  if (delta < 0) spend(snapshot.wallet, -delta);
  else snapshot.wallet.earnedRub += delta;

  const old = archive(base);
  const next = archive(current);
  const existing = snapshot.legacy ?? { ...old };
  for (const key of Object.keys(old) as (keyof typeof old)[]) {
    if (changed(old[key], next[key])) Object.assign(existing, { [key]: next[key] });
  }
  snapshot.legacy = existing;
  if (base.muted !== current.muted) snapshot.settings.muted = current.muted;
  if (base.volume !== current.volume) snapshot.settings.volume = current.volume;
  if (changed(base.vehicleLooks, current.vehicleLooks)) snapshot.garage.looks = current.vehicleLooks;
  const entry = catalogCar(current.carId);
  const car = entry && snapshot.garage.ownedById[entry.id];
  if (body && car) car.body = body;
  return true;
}

/** The compatible UI projects its old mutable view from the same authoritative season database. */
export class ProfileStore {
  readonly profile: Profile;
  private baseline: Profile;
  private current: SeasonProfile;
  private queued: Promise<SaveStatus> = Promise.resolve("saved");
  private bodyPending?: BodyState;
  private externalChange = false;
  private readonly unsubscribe: () => void;

  constructor(readonly repository: ProfileRepository, initial: SeasonProfile) {
    this.current = initial;
    this.profile = projectProfile(initial);
    this.baseline = structuredClone(this.profile);
    this.unsubscribe = repository.subscribe(() => { void this.refresh(); });
  }

  get snapshot(): SeasonProfile { return this.current; }

  dispose(): void { this.unsubscribe(); }

  acceptSnapshot(snapshot: SeasonProfile): void {
    if (snapshot.profileId !== this.current.profileId || snapshot.revision < this.current.revision) return;
    this.current = snapshot;
    Object.assign(this.profile, projectProfile(snapshot));
    this.baseline = structuredClone(this.profile);
    this.bodyPending = undefined;
    this.externalChange = false;
  }

  async refresh(): Promise<boolean> {
    const actual = await this.repository.load();
    if (actual.kind === "ready"
      && (actual.snapshot.profileId !== this.current.profileId || actual.snapshot.revision > this.current.revision)) {
      this.externalChange = true;
    }
    return this.externalChange;
  }

  changedElsewhere(): boolean { return this.externalChange; }

  flush(): Promise<SaveStatus> { return this.queued; }

  async savedProfileForTest(): Promise<Profile | undefined> {
    await this.queued;
    const loaded = await this.repository.load();
    return loaded.kind === "ready" ? projectProfile(loaded.snapshot) : undefined;
  }

  save(body?: BodyState): Promise<SaveStatus> {
    if (body) this.bodyPending = { ...body };
    this.queued = this.queued.then(async () => {
      if (this.externalChange) return "conflict";
      const pendingBody = this.bodyPending;
      const next = structuredClone(this.profile);
      const base = this.baseline;
      if (!pendingBody && !changed(base, next)) return "saved";
      const result: ProfileWrite = await this.repository.updateProfile(this.current.revision,
        snapshot => legacyPatch(base, next, snapshot, pendingBody), this.current.profileId);
      if (result.kind === "conflict") this.externalChange = true;
      if (result.kind !== "saved") return result.kind === "conflict" ? "conflict" : "unavailable";
      this.current = result.snapshot;
      this.baseline = next;
      if (pendingBody === this.bodyPending) this.bodyPending = undefined;
      return "saved";
    });
    return this.queued;
  }

  async applyGarage(command: GarageCommand) {
    const pending = await this.queued;
    if (pending === "unavailable") return { kind: "unavailable" } as const;
    const result = await this.repository.applyGarage(command);
    if (result.snapshot && result.kind !== "activeAttempt") this.acceptSnapshot(result.snapshot);
    return result;
  }
}
