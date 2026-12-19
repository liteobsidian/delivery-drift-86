import { describe, expect, it } from "vitest";
import { FACTORY_LOOK, readVehicleLooks } from "./vehicle-customization";

describe("saved vehicle appearance", () => {
  it("offers AE86 wraps and rims directly in the current garage", () => {
    expect(readVehicleLooks({})).toEqual({});
    for (const [wrap, rims] of [["reward-1", "mesh"], ["reward-2", "forged"], ["reward-3", "icebreaker"]]) {
      const ae86 = { paint: "factory", wrap, rims };
      expect(readVehicleLooks({ ae86 })).toEqual({ ae86 });
    }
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
