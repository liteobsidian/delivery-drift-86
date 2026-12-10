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

it("keeps the keyboard brake engaged through a stop, then backs up on the next press", () => {
  const input = new PhysicalInput("keyboard");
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


it("keeps one continuous joystick direction request through the stop, and gives the brake pedal priority", () => {
  const input = new PhysicalInput("touch");
  try {
    const down = { ...COAST, reverse: 1 };
    expect(input.drive(down, 6)).toEqual(down);
    expect(input.drive(down, 0)).toEqual(down);
    expect(input.drive(down, -4)).toEqual(down);
    const brake = { ...COAST, brake: 1 };
    expect(input.drive({ ...down, brake: 1 }, -4)).toEqual(brake);
    expect(input.drive({ ...down, brake: 1 }, 0)).toEqual(brake);
    expect(input.drive(down, 0)).toEqual(down);
    expect(input.drive(brake, 0)).toEqual(brake);
    expect(input.drive(COAST)).toEqual(COAST);
  } finally { input.dispose(); }
});
