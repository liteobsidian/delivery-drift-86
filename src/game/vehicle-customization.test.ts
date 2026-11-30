import { describe, expect, it } from "vitest";
import { FACTORY_LOOK, readVehicleLooks } from "./vehicle-customization";
import { readRewardProgress } from "./reward-puzzle";

describe("saved vehicle appearance", () => {
  it("uses the factory appearance for old saves and preserves puzzle progress", () => {
    expect(readVehicleLooks({})).toEqual({});
    expect(readRewardProgress({ fragments: 5, paint: 3 })).toEqual({
      races: 0, available: false, fragments: 5, paint: 3,
    });
  });

  it("keeps compatible choices on their own models and restores defaults for invalid slots", () => {
    const skyline = { paint: "jade", wrap: "rainline-86", rims: "mesh" };
    expect(readVehicleLooks({
      r34: skyline,
      vaz2107turbo: { ...skyline, wrap: "neva-rally" },
      ae86: ["mesh"],
      unknownVehicle: skyline,
      nsx: { ...skyline, wrap: "vector-six" },
    })).toEqual({
      r34: skyline,
      vaz2107turbo: { ...FACTORY_LOOK, wrap: "neva-rally" },
      ae86: FACTORY_LOOK,
      nsx: { ...skyline, wrap: "vector-six" },
    });
  });
});
