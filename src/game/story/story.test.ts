import { describe, expect, it } from "vitest";
import { newProfile } from "../profile/model";
import { scenes } from "./catalog";
import { applyStoryCommand, visitStartSheet } from "./commands";
import { resolveScene, resolveStartSheet } from "./resolve";

describe("season story", () => {
  it("defines 24 Russian scenes with stable beats", () => {
    expect(Object.keys(scenes)).toHaveLength(24);
    for (const scene of Object.values(scenes)) {
      expect(new Set(scene.beats.map(beat => beat.id)).size).toBe(scene.beats.length);
      expect(scene.beats.every(beat => typeof beat.line === "function" || /[а-яё]/i.test(beat.line))).toBe(true);
    }
  });

  it.each(Array.from({ length: 8 }, (_, code) => code))("resolves all three independent choices (%s)", (code) => {
    const profile = newProfile("story");
    const cases = [
      { scene: "K-D", key: "publicPhoto", opt: code & 4 ? "include" : "private" },
      { scene: "S-C", key: "anyaUpdate", opt: code & 2 ? "call" : "dispatch" },
      { scene: "Q-C", key: "leraNotice", opt: code & 1 ? "direct" : "timur" },
    ] as const;
    for (const { scene, key, opt } of cases) {
      profile.story.eventIds.push(scene);
      expect(applyStoryCommand(profile, { sceneId: scene, sceneVersion: 1, opId: scene, kind: "choose", beatId: "choice", key, option: opt })).toBe(true);
    }
    profile.story.eventIds.push("P-B", "P-C");
    expect(resolveScene("P-B", profile)?.beats[0].line).toMatch(code & 4 ? /фотографию/ : /конверт/);
    expect(resolveScene("P-C", profile)?.beats[0].line).toMatch(code & 2 ? /позвонил/ : /диспетчер/i);
    expect(resolveStartSheet(profile)).toMatch(code & 1 ? /лично/ : /Тимур/);
    expect(profile.wallet).toEqual(newProfile("other").wallet);
  });

  it("persists choices once, can defer a skipped scene, and freezes the dependent reply", () => {
    const p = newProfile("story");
    p.story.eventIds.push("K-D", "P-B");
    expect(applyStoryCommand(p, { sceneId: "K-D", sceneVersion: 1, opId: "skip", kind: "exit", state: "skipped" })).toBe(true);
    expect(resolveScene("K-D", p)?.state).toBe("skipped");
    expect(applyStoryCommand(p, { sceneId: "P-B", sceneVersion: 1, opId: "open", kind: "show", beatId: "opening" })).toBe(true);
    expect(resolveScene("P-B", p)?.beats[0].line).toMatch(/остаётся у Даши/);
    expect(applyStoryCommand(p, { sceneId: "K-D", sceneVersion: 1, opId: "choice", kind: "choose", beatId: "choice", key: "publicPhoto", option: "include" })).toBe(false);
  });

  it("freezes both later neutral replies, while a journal can close an unresolved decision before its dependent scene", () => {
    const p = newProfile("story");
    p.story.eventIds.push("K-D", "S-C", "Q-C", "P-C");
    const skip = { sceneVersion: 1, kind: "exit", state: "skipped" } as const;
    expect(applyStoryCommand(p, { ...skip, sceneId: "K-D", opId: "skip-photo" })).toBe(true);
    expect(applyStoryCommand(p, { ...skip, sceneId: "S-C", opId: "skip-anya" })).toBe(true);
    expect(applyStoryCommand(p, { ...skip, sceneId: "Q-C", opId: "skip-lera" })).toBe(true);
    expect(applyStoryCommand(p, { sceneId: "K-D", sceneVersion: 1, opId: "photo", kind: "choose", beatId: "choice", key: "publicPhoto", option: "include" })).toBe(true);
    expect(applyStoryCommand(p, { sceneId: "P-C", sceneVersion: 1, opId: "new-time", kind: "show", beatId: "opening" })).toBe(true);
    expect(resolveScene("P-C", p)?.beats[0].line).toMatch(/в рабочем расписании/);
    expect(visitStartSheet(p)).toBe(true);
    expect(resolveStartSheet(p)).toMatch(/стартовом листе/);
    expect(visitStartSheet(p)).toBe(false);
    expect(p.story.choices).toMatchObject({ publicPhoto: "include", anyaUpdate: "deferredDefault", leraNotice: "deferredDefault" });
    expect(p.wallet).toEqual(newProfile("other").wallet);
  });

  it("rejects locked and obsolete operations and preserves the beat after reopening", () => {
    const p = newProfile("story");
    expect(applyStoryCommand(p, { sceneId: "K-A", sceneVersion: 0, opId: "a", kind: "show", beatId: "exchange" })).toBe(false);
    expect(applyStoryCommand(p, { sceneId: "K-B", sceneVersion: 1, opId: "b", kind: "show", beatId: "exchange" })).toBe(false);
    const command = { sceneId: "K-A", sceneVersion: 1, opId: "c", kind: "show", beatId: "exchange" } as const;
    expect(applyStoryCommand(p, command)).toBe(true);
    expect(applyStoryCommand(p, command)).toBe(false);
    expect(resolveScene("K-A", structuredClone(p))?.resumeBeat).toBe("exchange");
  });
});
