import { expect, it } from "vitest";
import { PhysicalInput, type ControlDevice } from "./missions/qa/physical-input";
import { COAST } from "./vehicle/drive-command";

it.each<ControlDevice>(["keyboard", "touch"])("moves with arcade %s input and keeps the brake independent of reverse", device => {
  const input = new PhysicalInput(device, true);
  try {
    expect(input.drive(COAST)).toEqual({ ...COAST, throttle: 1 });
    expect(input.drive({ ...COAST, reverse: 1 })).toEqual({ ...COAST, reverse: 1 });
    expect(input.drive({ ...COAST, steer: 1, brake: 1, reverse: 1, throttle: 1 }))
      .toEqual({ ...COAST, steer: 1, brake: 1 });
    expect(input.drive({ ...COAST, brake: 1 })).toEqual({ ...COAST, brake: 1 });

    window.dispatchEvent(new Event("blur"));
    expect(input.drive(COAST)).toEqual(COAST);
    window.dispatchEvent(new Event("focus"));
    expect(input.drive(COAST)).toEqual({ ...COAST, throttle: 1 });
  } finally {
    input.dispose();
  }
});
