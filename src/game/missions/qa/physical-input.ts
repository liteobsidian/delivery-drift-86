import { Input, keyboardDownActionAtPress } from "../../input";
import type { DriveCommand } from "../../vehicle/drive-command";

export type ControlDevice = "keyboard" | "touch";

class EventElement extends EventTarget {
  id = "";
  innerHTML = "";
  textContent = "";
  style = { display: "", setProperty: () => {} };
  classList = { add: () => {}, remove: () => {}, toggle: () => {} };
  children: EventElement[] = [];
  appendChild(child: EventElement) { this.children.push(child); return child; }
  querySelector(selector: string): EventElement | null {
    if (selector === "#tc-wheel-knob" && this.innerHTML.includes("tc-wheel-knob") && !this.children.length) {
      this.appendChild(Object.assign(new EventElement(), { id: "tc-wheel-knob" }));
    }
    for (const child of this.children) {
      if (`#${child.id}` === selector) return child;
      const match = child.querySelector(selector);
      if (match) return match;
    }
    return null;
  }
  setAttribute() {}
  setPointerCapture() {}
  hasPointerCapture() { return false; }
  releasePointerCapture() {}
  remove() { this.children = []; }
}

/** Dispatches standard events to the game Input handlers in the fixed-step Node run. */
export class PhysicalInput {
  private readonly root = new EventElement();
  private readonly window = new EventTarget();
  private readonly input: Input;
  private readonly keys = new Map<string, boolean>();
  private readonly pedals = new Map<string, boolean>();
  private readonly previousGlobals = new Map<string, PropertyDescriptor | undefined>();
  private readonly pulse = { steer: 0, gas: 0, brake: 0 };
  private wheel = false;
  private wheelPosition = { x: 0, y: 0 };
  events = 0;

  constructor(readonly device: ControlDevice, private readonly source: "keys" | "pilot" = "keys") {
    const document = Object.assign(new EventTarget(), {
      hidden: false, createElement: () => new EventElement(), getElementById: () => this.root,
    });
    this.replace("window", Object.assign(this.window, { matchMedia: () => ({ matches: device === "touch" }) }));
    this.replace("document", document);
    this.replace("Element", EventElement);
    this.input = new Input();
    this.input.setDriving(true);
  }

  private replace(key: string, value: unknown): void {
    this.previousGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }

  private toggleKey(code: string, held: boolean): void {
    if ((this.keys.get(code) ?? false) === held) return;
    this.keys.set(code, held);
    this.events++;
    this.window.dispatchEvent(Object.assign(new Event(held ? "keydown" : "keyup", { cancelable: true }), { code }));
  }

  private pointer(selector: string, kind: string, pointerId: number, clientX = 0, clientY = 0): void {
    const element = this.root.querySelector(selector);
    if (!element) throw new Error(`The game did not mount ${selector}`);
    this.events++;
    element.dispatchEvent(Object.assign(new Event(kind, { cancelable: true }), { pointerId, clientX, clientY }));
  }

  private togglePedal(selector: string, id: number, pressed: boolean): void {
    if ((this.pedals.get(selector) ?? false) === pressed) return;
    this.pedals.set(selector, pressed);
    this.pointer(selector, pressed ? "pointerdown" : "pointerup", id);
  }

  private dither(channel: keyof PhysicalInput["pulse"], value: number): number {
    this.pulse[channel] += value;
    const step = this.pulse[channel] > 0.5 ? 1 : this.pulse[channel] < -0.5 ? -1 : 0;
    this.pulse[channel] -= step;
    return step;
  }

  drive(wanted: Readonly<DriveCommand>, speed = 0): DriveCommand {
    const gas = this.dither("gas", wanted.throttle) > 0;
    const brake = this.dither("brake", wanted.brake) > 0;
    if (this.device === "keyboard") {
      const steer = this.dither("steer", wanted.steer);
      this.toggleKey("KeyA", steer === -1);
      this.toggleKey("KeyD", steer === 1);
      this.toggleKey("KeyW", gas);
      if (this.source === "keys") {
        // A physical S press is identical for braking and reversing.
        this.toggleKey("KeyS", brake || wanted.reverse > 0);
      } else {
        // S pressed from rest selects reverse. Hold an existing brake through
        // the stop, but leave S released while waiting on the starting grid.
        const down = brake ? "brake" : wanted.reverse > 0 ? "reverse" : null;
        const held = this.input.state.reverse ? "reverse" : this.input.state.brake ? "brake" : null;
        if (held !== down) this.toggleKey("KeyS", false);
        this.toggleKey("KeyS", down !== null && (held === down || keyboardDownActionAtPress(speed) === down));
      }
      this.toggleKey("Space", wanted.handbrake);
      this.toggleKey("ShiftLeft", wanted.nitro);
    } else {
      if (!this.wheel) {
        this.wheel = true;
        this.pointer("#tc-wheel", "pointerdown", 1);
      }
      const x = wanted.steer ? Math.sign(wanted.steer) * (8 + 44 * Math.min(1, Math.abs(wanted.steer))) : 0;
      const y = wanted.reverse ? 8 + 44 * Math.min(1, wanted.reverse) : gas ? -52 : 0;
      if (x !== this.wheelPosition.x || y !== this.wheelPosition.y) {
        this.wheelPosition = { x, y };
        this.pointer("#tc-wheel", "pointermove", 1, x, y);
      }
      this.togglePedal("#tc-brake", 3, brake);
      this.togglePedal("#tc-hb", 4, wanted.handbrake);
      this.togglePedal("#tc-nitro", 5, wanted.nitro);
    }
    return this.input.update(speed);
  }

  dispose(): void {
    this.input.dispose();
    for (const [key, descriptor] of this.previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}
