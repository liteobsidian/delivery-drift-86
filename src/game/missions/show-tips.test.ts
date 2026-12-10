import { expect, it } from "vitest";
import { scoreShowZone } from "./show-tips";
import type { ShowSample, ShowZone } from "./types";

const zone: ShowZone = {
  id: "corner", payer: "Магазин", observerProtected: true, entryGate: "enter", exitGate: "exit",
  line: [{ x: 0, z: 0 }, { x: 0, z: 10 }], lateralTolerance: 2, minAngle: 12, maxAngle: 35, exitAngle: 10,
};
const sample = { x: 1, z: 0, slipAngle: 20, supported: true, controlled: true };
const pass: ShowSample[] = [
  { ...sample, gates: ["enter"] }, { ...sample, z: 10 }, { ...sample, z: 10, slipAngle: 0, gates: ["exit"] },
];

it("TIP-02 calculates distance-dependent line and angle components", () => {
  expect(scoreShowZone(pass, zone)).toMatchObject({ line: 0.5, angle: 1, exit: 1, quality: 0.8, payer: zone.payer });
  const missed = scoreShowZone([pass[0], pass[2]], zone);
  expect(missed.angle).toBeLessThan(1);
});

it("TIP-01/03 consumes the first entry and cancels an otherwise valid pass after a violation", () => {
  expect(scoreShowZone([...pass, { ...sample, violation: "traffic-contact" }], zone))
    .toMatchObject({ quality: 0, reason: "traffic-contact" });
  expect(scoreShowZone([pass[0], { ...pass[2], slipAngle: 20 }, ...pass], zone))
    .toMatchObject({ quality: 0, reason: "unsafe-exit" });
});
