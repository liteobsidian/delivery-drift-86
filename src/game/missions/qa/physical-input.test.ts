import { expect, it } from "vitest";
import { COAST } from "../../vehicle/drive-command";
import { PhysicalInput } from "./physical-input";

it("waits at the grid without selecting reverse and holds the brake through a stop", () => {
  const keys = new PhysicalInput("keyboard", "pilot");
  try {
    const stop = { ...COAST, brake: 1 };
    const back = { ...COAST, reverse: 1 };
    expect(keys.drive(stop, 0)).toEqual(COAST);
    expect(keys.drive({ ...stop, reverse: 1 }, 5)).toEqual(stop);
    expect(keys.drive(stop, 0)).toEqual(stop);
    expect(keys.drive(back, 0)).toEqual(back);
    expect(keys.drive(back, -2)).toEqual(back);
    expect(keys.drive(COAST, 0)).toEqual(COAST);
  } finally { keys.dispose(); }
});
