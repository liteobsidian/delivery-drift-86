import { expect, it } from "vitest";
import { PhysicalInput, type ControlDevice } from "./missions/qa/physical-input";
import { COAST } from "./vehicle/drive-command";

it.each<ControlDevice>(["keyboard", "touch"])("requires active gas and coasts on release (%s)", device => {
  const input = new PhysicalInput(device);
  try {
    expect(input.drive(COAST)).toEqual(COAST);
    expect(input.drive({ ...COAST, throttle: 1 })).toEqual({ ...COAST, throttle: 1 });
    expect(input.drive(COAST, 5)).toEqual(COAST);

    input.drive({ ...COAST, throttle: 1 });
    window.dispatchEvent(new Event("blur"));
    expect(input.drive(COAST)).toEqual(COAST);
    window.dispatchEvent(new Event("focus"));
    expect(input.drive(COAST)).toEqual(COAST);
  } finally {
    input.dispose();
  }
});

it.each<ControlDevice>(["keyboard", "touch"])("keeps a held brake engaged through a stop, then backs up on the next press (%s)", device => {
  const input = new PhysicalInput(device);
  try {
    expect(input.drive({ ...COAST, brake: 1, throttle: 1 }, 6)).toEqual({ ...COAST, brake: 1 });
    expect(input.drive({ ...COAST, brake: 1 }, 0)).toEqual({ ...COAST, brake: 1 });
    expect(input.drive(COAST, 0)).toEqual(COAST);
    expect(input.drive({ ...COAST, brake: 1 }, 0)).toEqual({ ...COAST, reverse: 1 });
    expect(input.drive({ ...COAST, brake: 1 }, -6)).toEqual({ ...COAST, reverse: 1 });
    expect(input.drive(COAST, -6)).toEqual(COAST);
    expect(input.drive({ ...COAST, brake: 1 }, -6)).toEqual({ ...COAST, brake: 1 });
  } finally {
    input.dispose();
  }
});
