import { describe, expect, it } from "vitest";
import { newProfile } from "../profile/model";
import { scenes } from "./catalog";
import { portrait } from "./media";
import { applyStoryCommand, visitStartSheet } from "./commands";
import { resolveScene, resolveStartSheet } from "./resolve";

describe("season story", () => {
  it("defines 24 Russian scenes with stable beats", () => {
    expect(Object.keys(scenes)).toHaveLength(24);
    for (const scene of Object.values(scenes)) {
      expect(new Set(scene.beats.map(beat => beat.id)).size).toBe(scene.beats.length);
      expect(scene.beats.every(beat => typeof beat.line === "function" || /[а-яё]/i.test(beat.line))).toBe(true);
      const previous = scene.sceneId === "P-D" ? ["opening", "record", "invite", "close"]
        : ["opening", ["K-D", "S-C", "Q-C"].includes(scene.sceneId) ? "choice" : "exchange", "close"];
      expect(scene.beats.map(beat => beat.id).filter(id => previous.includes(id))).toEqual(previous);
    }
  });

  it("gives every main character a speaking part", () => {
    const cast = new Set(Object.values(scenes).flatMap(scene => scene.beats.map(beat => beat.speaker)));
    expect(cast).toEqual(new Set([
      "Лёха", "Саня", "Лысый", "Андрюха", "Костян", "Никитос", "Алёна", "Соня", "Ржавый", "Дэнчик", "Славик", "Мика Сато", "Кэн",
    ]));
    const portraits = Array.from(cast, portrait);
    expect(portraits.every(Boolean)).toBe(true);
    expect(new Set(portraits).size).toBe(cast.size);
  });

  it("keeps archived choices and resume positions from older profiles", () => {
    const profile = newProfile("old-story");
    profile.story.eventIds.push("S-C", "P-B", "T-B", "T-D");
    Object.assign(profile.story.choices, {
      "state:S-C": "seen", "beat:S-C": "choice", "last:S-C": "Аня, освобожусь после двух проездов. Как только судьи закончат, я наберу.",
      "last:P-B": "В Японию уйдёт полная запись заезда, когда Кирилл подтвердит отправку.",
      "state:T-B": "inProgress", "beat:T-B": "exchange", "last:T-B": "В прошлый раз Лера внесла изменение в расписание.",
      "last:T-D": "Закрою счёт за бокс и встречу Аню у машины.",
      "brief:T03": "Тимур передал Лере новое время. Она внесла нас в очередь.",
    });
    expect(resolveScene("S-C", profile)).toMatchObject({ state: "seen", resumeBeat: "choice" });
    expect(resolveScene("S-C", profile)?.beats.at(-1)?.line).toContain("Алён, освобожусь после двух проездов.");
    expect(resolveScene("P-B", profile)?.beats.at(-1)?.line).toContain("Костян подтвердит отправку.");
    expect(resolveScene("T-B", profile)).toMatchObject({ state: "inProgress", resumeBeat: "exchange" });
    expect(resolveScene("T-B", profile)?.beats.at(-1)?.line).toContain("Лысый внёс изменение");
    expect(resolveScene("T-D", profile)?.beats.at(-1)?.line).toContain("встречу Алёну");
    expect(resolveStartSheet(profile)).toBe("Саня передал Лысому новое время. Он внёс нас в очередь.");
    profile.story.choices["brief:T03"] = "Ты лично сказал Лере новое время. Она успела поправить нашу очередь.";
    expect(resolveStartSheet(profile)).toBe("Ты лично сказал Лысому новое время. Он успел поправить нашу очередь.");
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
    for (const scene of Object.values(scenes)) {
      profile.story.eventIds.push(scene.sceneId);
      for (const { speaker, line } of resolveScene(scene.sceneId, profile)!.beats) {
        expect(line).not.toMatch(/Шурик|Алинк|(?:^|\s)Ан[яиею](?:$|[,.! ?])/iu);
        if (speaker === "Алёна") expect(line).not.toMatch(/Лёха?,|Алексей,/);
        if (speaker === "Лёха") expect(line).not.toMatch(/Алёна,|Алёнка,/);
      }
    }
    expect(resolveStartSheet(profile)).toMatch(code & 1 ? /лично/ : /Саня/);
    expect(profile.wallet).toEqual(newProfile("other").wallet);
  });

  it("persists choices once, can defer a skipped scene, and freezes the dependent reply", () => {
    const p = newProfile("story");
    p.story.eventIds.push("K-D", "P-B");
    expect(applyStoryCommand(p, { sceneId: "K-D", sceneVersion: 1, opId: "skip", kind: "exit", state: "skipped" })).toBe(true);
    expect(resolveScene("K-D", p)?.state).toBe("skipped");
    expect(applyStoryCommand(p, { sceneId: "P-B", sceneVersion: 1, opId: "open", kind: "show", beatId: "opening" })).toBe(true);
    expect(resolveScene("P-B", p)?.beats[0].line).toMatch(/конверт/);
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
    expect(resolveScene("P-C", p)?.beats[0].line).toMatch(/в рабочем расписании/i);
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
