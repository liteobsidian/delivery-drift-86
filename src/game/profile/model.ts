import type { DeliverySectorRecord } from "../missions/types";
import { STARTER_CAR_ID } from "../garage/catalog";
import type { VehicleLook } from "../vehicle-customization";
import type { HeroModelKey } from "../types";

export const PROFILE_SCHEMA = 1;
export const PROFILE_ECONOMY = 2;

export interface Wallet {
  legacyRub: number;
  earnedRub: number;
}

export interface BodyState {
  hp: number;
  wrecked: boolean;
  wheelLost: boolean;
  spoilerLost: boolean;
  bumperLost: boolean;
}

export const GARAGE_GROUPS = ["tires", "engine", "suspension", "mounts"] as const;
export type UpgradeGroup = typeof GARAGE_GROUPS[number];

export interface OwnedCar {
  variant: "stock" | "legacyTurbo";
  tuning: Record<UpgradeGroup | "legacyTurbo", number>;
  body: BodyState;
}

export interface SeasonPreferences {
  largeSubtitles?: boolean;
  mirrorTouch?: boolean;
  engineVolume?: number;
  musicVolume?: number;
  soundtrack?: "auto" | "rock" | "phonk";
  storyVolume?: number;
}

export interface SeasonProfile {
  profileId: string;
  schemaVersion: typeof PROFILE_SCHEMA;
  economyVersion: typeof PROFILE_ECONOMY;
  revision: number;
  wallet: Wallet;
  garage: { selectedCarId: HeroModelKey; ownedById: Partial<Record<HeroModelKey, OwnedCar>>; looks: Partial<Record<HeroModelKey, VehicleLook>>; looksVersion?: 1 };
  career: { invitationId: string; completedMissionIds: string[]; pendingInvitationId?: string; creditsCompleted?: boolean };
  records: Record<string, { status: string; elapsedTicks: number; score?: number }>;
  settings: { muted: boolean; volume: number } & SeasonPreferences;
  story: { eventIds: string[]; choices: Record<string, string>; deliverySectors?: Record<string, DeliverySectorRecord> };
}

export function intactBody(): BodyState {
  return { hp: 100, wrecked: false, wheelLost: false, spoilerLost: false, bumperLost: false };
}

export function newOwnedCar(variant: OwnedCar["variant"] = "stock"): OwnedCar {
  return { variant, body: intactBody(), tuning: { engine: 0, tires: 0, suspension: 0, mounts: 0, legacyTurbo: 0 } };
}

export function newProfile(profileId: string): SeasonProfile {
  return {
    profileId, schemaVersion: PROFILE_SCHEMA, economyVersion: PROFILE_ECONOMY, revision: 0,
    wallet: { legacyRub: 0, earnedRub: 8000 },
    garage: { selectedCarId: STARTER_CAR_ID, ownedById: { [STARTER_CAR_ID]: newOwnedCar() }, looks: {} },
    career: { invitationId: "K01", completedMissionIds: [] }, records: {},
    settings: { muted: false, volume: 0.8 }, story: { eventIds: ["K-A"], choices: {} },
  };
}

export function balance(wallet: Wallet): number {
  return wallet.legacyRub + wallet.earnedRub;
}

export function spend(wallet: Wallet, amount: number): void {
  const legacy = Math.min(amount, wallet.legacyRub);
  wallet.legacyRub -= legacy;
  wallet.earnedRub -= amount - legacy;
}
