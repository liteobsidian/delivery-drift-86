import { describe, expect, it } from "vitest";
import { classifyReveals } from "./progression-reveals";

describe("progression previews", () => {
  it("offers a single preview at the earliest locked slot", () => {
    expect(classifyReveals([true, false, false, false], Boolean)).toEqual([
      "open", "preview", "hidden", "hidden",
    ]);
  });

  it("keeps every already-open branch available and advances the preview after unlock", () => {
    expect(classifyReveals([true, false, true, false], Boolean)).toEqual([
      "open", "preview", "open", "hidden",
    ]);
    expect(classifyReveals([true, true, true, false], Boolean)).toEqual([
      "open", "open", "open", "preview",
    ]);
  });

  it("leaves a completed or empty list without a locked preview", () => {
    expect(classifyReveals([true, true], Boolean)).toEqual(["open", "open"]);
    expect(classifyReveals([], Boolean)).toEqual([]);
  });
});
