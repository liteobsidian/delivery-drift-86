import type { GarageCommand } from "./garage/commands";
import { garageLooks } from "./profile/migrations";
import { balance, type SeasonPreferences, type SeasonProfile } from "./profile/model";
import type { ProfileRepository } from "./profile/repository";
import type { UpgradeLevels } from "./types";

export type SaveStatus = "saved" | "unavailable" | "conflict";

function projectProfile(snapshot: SeasonProfile) {
  const upgrades: Record<string, UpgradeLevels> = {};
  for (const [id, car] of Object.entries(snapshot.garage.ownedById)) {
    if (!car) continue;
    const { engine, tires, suspension, legacyTurbo: turbo } = car.tuning;
    upgrades[id] = { engine, tires, suspension, turbo };
  }
  return {
    money: balance(snapshot.wallet), carId: snapshot.garage.selectedCarId,
    ownedCars: Object.keys(snapshot.garage.ownedById), upgrades, vehicleLooks: garageLooks(snapshot),
    muted: snapshot.settings.muted, volume: snapshot.settings.volume,
  };
}

type GarageView = ReturnType<typeof projectProfile>;

export class ProfileStore {
  readonly profile: GarageView;
  private baseline: GarageView;
  private current: SeasonProfile;
  private queued: Promise<SaveStatus> = Promise.resolve("saved");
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

  async savedProfileForTest(): Promise<GarageView | undefined> {
    await this.queued;
    const loaded = await this.repository.load();
    return loaded.kind === "ready" ? projectProfile(loaded.snapshot) : undefined;
  }

  // Preferences share the same revision and queue as the master volume and
  // driving saves. A second slider change must see the first one's revision.
  savePreferences(patch: SeasonPreferences): Promise<SaveStatus> {
    this.queued = this.queued.then(async () => {
      if (this.externalChange) return "conflict";
      const result = await this.repository.updateProfile(this.current.revision, snapshot => {
        Object.assign(snapshot.settings, patch);
        return true;
      }, this.current.profileId);
      if (result.kind === "conflict") this.externalChange = true;
      if (result.kind !== "saved") return result.kind === "conflict" ? "conflict" : "unavailable";
      this.current = result.snapshot;
      return "saved";
    });
    return this.queued;
  }

  // Vehicle purchases, repairs and race payments go through repository transactions.
  // This view can only write the mixer and the current garage appearance.
  save(): Promise<SaveStatus> {
    this.queued = this.queued.then(async () => {
      if (this.externalChange) return "conflict";
      const next = structuredClone(this.profile);
      const base = this.baseline;
      const looksChanged = JSON.stringify(base.vehicleLooks) !== JSON.stringify(next.vehicleLooks);
      if (!looksChanged && base.volume === next.volume && base.muted === next.muted) return "saved";
      const result = await this.repository.updateProfile(this.current.revision, snapshot => {
        snapshot.settings.muted = next.muted;
        snapshot.settings.volume = next.volume;
        if (looksChanged) {
          snapshot.garage.looks = next.vehicleLooks;
          snapshot.garage.looksVersion = 1;
        }
        return true;
      }, this.current.profileId);
      if (result.kind === "conflict") this.externalChange = true;
      if (result.kind !== "saved") return result.kind === "conflict" ? "conflict" : "unavailable";
      this.current = result.snapshot;
      this.baseline = next;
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
