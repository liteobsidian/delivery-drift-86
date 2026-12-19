import { expect, it } from "vitest";
import { newProfile } from "../profile/model";
import { projectHome } from "../ui/models";
import { scenes } from "./catalog";
import { applyStoryCommand } from "./commands";
import { answered, answerText, messages } from "./messages";

it("offers two replies per meeting without changing the story decision", () => {
  expect(Object.keys(messages).sort()).toEqual(Object.keys(scenes).sort());
  for (const { sceneId, sceneVersion } of Object.values(scenes)) {
    const [, , first, second] = messages[sceneId];
    expect(first[0]).not.toBe(second[0]);
    for (const index of [0, 1]) {
      const profile = newProfile("phone");
      profile.story.eventIds.push(sceneId);
      expect(answerText(profile, sceneId, index)).toBe(true);
      expect(profile.story.choices).toEqual({ ["sms:" + sceneId]: String(index) });
      expect(answerText(profile, sceneId, 1 - index)).toBe(false);
      expect(applyStoryCommand(profile, { kind: "exit", state: "seen", sceneId, sceneVersion, opId: "meet" })).toBe(true);
      expect(answered(structuredClone(profile), sceneId)).toBe(index);
    }
  }
});

it("clears the home notification but leaves the meeting and mission available", () => {
  const profile = newProfile("returning");
  expect(projectHome(profile).unread).toBe(1);
  expect(answerText(profile, "T-D", 0)).toBe(false);
  expect(answerText(profile, "K-A", 2)).toBe(false);
  expect(answerText(profile, "K-A", 0)).toBe(true);
  const home = projectHome(profile);
  expect(home.unread).toBe(0);
  expect(home.notice).toBeUndefined();
  expect(home.pendingScene?.id).toBe("K-A");
  expect(home.mission?.mission.missionId).toBe("K01");
  profile.story.choices["state:K-A"] = "skipped";
  delete profile.story.choices["sms:K-A"];
  expect(answerText(profile, "K-A", 0)).toBe(false);
});
