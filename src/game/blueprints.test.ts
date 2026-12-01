import { describe, expect, it } from "vitest";
import {
  blueprintFragments, canEarnBlueprintVideo, creditBlueprintRoute, creditBlueprintVideo, isBlueprintUnlocked, selectBlueprintPart,
} from "./blueprints";
import { weeklyRoutes } from "./retention";
import { defaultProfile, mergeProfileData } from "./storage";

const firstWeek = weeklyRoutes(new Date("2026-11-23T12:00:00Z"));
const nextWeek = weeklyRoutes(new Date("2026-11-30T12:00:00Z"));

describe("weekly route blueprints", () => {
  it("only credits the selected blueprint", () => {
    const { blueprints } = defaultProfile();
    expect(blueprints.selected).toBeNull();
    expect(creditBlueprintRoute(blueprints, firstWeek[0])).toBeNull();

    expect(selectBlueprintPart(blueprints, "mesh")).toBe(true);
    expect(creditBlueprintRoute(blueprints, firstWeek[0])).toEqual({ id: "mesh", count: 1, unlocked: false });
    expect(isBlueprintUnlocked(blueprints, "mesh")).toBe(false);
    expect(blueprints.routes.forged).toEqual([]);

    expect(selectBlueprintPart(blueprints, null)).toBe(true);
    expect(creditBlueprintRoute(blueprints, firstWeek[1])).toBeNull();
  });

  it("requires two distinct weekly routes and caps progress when unlocked", () => {
    const { blueprints } = defaultProfile();
    selectBlueprintPart(blueprints, "mesh");
    creditBlueprintRoute(blueprints, firstWeek[0]);
    expect(creditBlueprintRoute(blueprints, firstWeek[0])).toBeNull();
    expect(creditBlueprintRoute(blueprints, firstWeek[1])).toEqual({ id: "mesh", count: 2, unlocked: true });
    expect(isBlueprintUnlocked(blueprints, "mesh")).toBe(true);
    expect(selectBlueprintPart(blueprints, "mesh")).toBe(false);
    expect(creditBlueprintRoute(blueprints, firstWeek[2])).toBeNull();
    expect(blueprints.routes.mesh).toEqual([firstWeek[0].id, firstWeek[1].id]);
  });

  it("remembers a credited route across target switches, reloads and week rollover", () => {
    const profile = defaultProfile();
    selectBlueprintPart(profile.blueprints, "mesh");
    creditBlueprintRoute(profile.blueprints, firstWeek[0]);

    const { blueprints } = mergeProfileData(JSON.parse(JSON.stringify(profile)));
    expect(blueprints.selected).toBe("mesh");
    selectBlueprintPart(blueprints, "forged");
    expect(creditBlueprintRoute(blueprints, firstWeek[0])).toBeNull();
    expect(creditBlueprintRoute(blueprints, nextWeek[0])).toEqual({ id: "forged", count: 1, unlocked: false });
    expect(creditBlueprintRoute(blueprints, { ...nextWeek[1], week: firstWeek[0].week })).toBeNull();

    selectBlueprintPart(blueprints, "mesh");
    expect(creditBlueprintRoute(blueprints, nextWeek[0])).toBeNull();
    expect(creditBlueprintRoute(blueprints, nextWeek[1])).toEqual({ id: "mesh", count: 2, unlocked: true });
  });
});

describe("blueprint save migration", () => {
  it("preserves old appearance choices and requires earned AE86 rims", () => {
    const skyline = { paint: "jade", wrap: "rainline-86", rims: "mesh" };
    const ae86 = { paint: "red", wrap: "six-seven", rims: "mesh" };
    const profile = mergeProfileData({
      vehicleLooks: { r34: skyline, ae86 },
      weeklyCompletions: { [firstWeek[0].week]: firstWeek.map(({ id }) => id) },
    });
    expect(profile.vehicleLooks).toEqual({ r34: skyline, ae86: { ...ae86, rims: "factory" } });
    expect(profile.blueprints).toEqual({ selected: null, routes: { mesh: [], forged: [] }, videos: {} });
  });

  it("validates and caps saved routes without discarding unlocked rim choices", () => {
    const ae86 = { paint: "red", wrap: "six-seven", rims: "mesh" };
    const profile = mergeProfileData({
      vehicleLooks: { ae86 },
      blueprints: {
        selected: "unknown",
        routes: {
          mesh: ["2026-11-24-1", "2026-11-23-9", firstWeek[0].id, firstWeek[0].id, firstWeek[1].id, firstWeek[2].id],
          forged: [firstWeek[0].id, nextWeek[0].id, "2026-11-30-bogus-1", 1],
        },
      },
    });
    expect(profile.blueprints).toEqual({
      selected: null,
      routes: { mesh: [firstWeek[0].id, firstWeek[1].id], forged: [nextWeek[0].id] },
      videos: {},
    });
    expect(profile.vehicleLooks.ae86).toEqual(ae86);
  });
});

describe("blueprint video rewards", () => {
  const thisDay = new Date("2026-11-30T23:59:59Z");
  const nextDay = new Date("2026-12-01T00:00:00Z");

  it("offers a video only when the selected part has one route fragment", () => {
    const { blueprints } = defaultProfile();
    selectBlueprintPart(blueprints, "mesh");
    expect(canEarnBlueprintVideo(blueprints, "mesh", thisDay)).toBe(false);
    expect(creditBlueprintVideo(blueprints, "mesh", thisDay)).toBeNull();

    creditBlueprintRoute(blueprints, firstWeek[0]);
    expect(canEarnBlueprintVideo(blueprints, "mesh", thisDay)).toBe(true);
    selectBlueprintPart(blueprints, "forged");
    expect(canEarnBlueprintVideo(blueprints, "mesh", thisDay)).toBe(false);
  });

  it("credits the part approved at video launch even if selection changes", () => {
    const { blueprints } = defaultProfile();
    selectBlueprintPart(blueprints, "mesh");
    creditBlueprintRoute(blueprints, firstWeek[0]);
    expect(canEarnBlueprintVideo(blueprints, "mesh", thisDay)).toBe(true);

    selectBlueprintPart(blueprints, "forged");
    expect(creditBlueprintVideo(blueprints, "mesh", thisDay)).toEqual({ id: "mesh", count: 2, unlocked: true });
    expect(blueprints.selected).toBe("forged");
    expect(blueprintFragments(blueprints, "mesh")).toBe(2);
    expect(isBlueprintUnlocked(blueprints, "mesh")).toBe(true);
    expect(blueprints.routes.mesh).toEqual([firstWeek[0].id]);
    expect(blueprintFragments(blueprints, "forged")).toBe(0);
    expect(creditBlueprintVideo(blueprints, "mesh", nextDay)).toBeNull();
  });

  it("remembers the shared UTC-day limit on reload and resets it at midnight", () => {
    const profile = defaultProfile();
    selectBlueprintPart(profile.blueprints, "mesh");
    creditBlueprintRoute(profile.blueprints, firstWeek[0]);
    creditBlueprintVideo(profile.blueprints, "mesh", thisDay);
    profile.vehicleLooks.ae86 = { paint: "factory", wrap: "none", rims: "mesh" };

    const { blueprints, vehicleLooks } = mergeProfileData(JSON.parse(JSON.stringify(profile)));
    expect(vehicleLooks.ae86?.rims).toBe("mesh");
    selectBlueprintPart(blueprints, "forged");
    creditBlueprintRoute(blueprints, nextWeek[0]);
    expect(canEarnBlueprintVideo(blueprints, "forged", thisDay)).toBe(false);
    expect(creditBlueprintVideo(blueprints, "forged", thisDay)).toBeNull();
    expect(canEarnBlueprintVideo(blueprints, "forged", nextDay)).toBe(true);
    expect(creditBlueprintVideo(blueprints, "forged", nextDay)).toEqual({ id: "forged", count: 2, unlocked: true });
    expect(blueprints.videos).toEqual({ mesh: "2026-11-30", forged: "2026-12-01" });
  });

  it("keeps the second route as an alternative and suppresses a late video after it", () => {
    const { blueprints } = defaultProfile();
    selectBlueprintPart(blueprints, "mesh");
    creditBlueprintRoute(blueprints, firstWeek[0]);
    expect(canEarnBlueprintVideo(blueprints, "mesh", thisDay)).toBe(true);
    expect(creditBlueprintRoute(blueprints, firstWeek[1])).toEqual({ id: "mesh", count: 2, unlocked: true });
    expect(creditBlueprintVideo(blueprints, "mesh", thisDay)).toBeNull();
    expect(blueprints.videos).toEqual({});
  });

  it("rejects orphaned, malformed and same-day duplicate saved rewards", () => {
    const routes = { mesh: [firstWeek[0].id], forged: [firstWeek[1].id] };
    const saved = (rewards: Record<string, unknown>, savedRoutes = routes) => mergeProfileData({
      blueprints: { selected: "forged", routes: savedRoutes, videos: rewards },
    }).blueprints;
    expect(saved({ mesh: "2026-02-31", forged: "2026-11-30T00:00:00Z" }).videos).toEqual({});
    expect(saved({ mesh: "2026-11-30", forged: "2026-11-30" }).videos).toEqual({ mesh: "2026-11-30" });
    expect(saved({ mesh: "2026-11-30", forged: "2026-12-01" }, { mesh: [], forged: routes.forged }).videos).toEqual({
      forged: "2026-12-01",
    });
  });
});
