import { expect, test } from "vitest";
import { CAR_CATALOG } from "./catalog";
import { quotePurchase, quoteRepair } from "./commands";
import { newProfile } from "../profile/model";

test("the 13 catalog cars form one purchase chain", () => {
  expect(new Set(CAR_CATALOG.map(car => car.id)).size).toBe(13);
  expect(CAR_CATALOG.reduce((sum, car) => sum + car.priceRub, 0)).toBe(1832000);
  expect(CAR_CATALOG.map(car => car.requiredCarId)).toEqual([null, ...CAR_CATALOG.slice(0, -1).map(car => car.id)]);
});

test("ownership and balance independently control purchase", () => {
  const profile = newProfile("local");
  profile.wallet.earnedRub = 29999;
  expect(quotePurchase(profile, "ae86")).toMatchObject({ reason: "insufficientFunds", missingRub: 1 });
  profile.wallet.earnedRub++;
  expect(quotePurchase(profile, "ae86").reason).toBeNull();
  profile.wallet.earnedRub = 100000;
  expect(quotePurchase(profile, "silvia")).toMatchObject({ reason: "predecessorRequired", requiredCarId: "ae86" });
});

test("quotes full repair and free restart by actual body state", () => {
  const profile = newProfile("local");
  profile.garage.ownedById.vaz2107turbo!.body.hp = 60;
  expect(quoteRepair(profile, "vaz2107turbo", "full").priceRub).toBe(1000);
  expect(quoteRepair(profile, "vaz2107turbo", "minimum").priceRub).toBe(0);
});
