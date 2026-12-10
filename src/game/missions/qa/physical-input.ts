import { Input } from "../../input";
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
  private wheelPosition = 0;
  events = 0;

  constructor(readonly device: ControlDevice) {
    const document = Object.assign(new EventTarget(), {
      hidden: false, createElement: () => new EventElement(), getElementById: () => this.root,
    });
    this.replace("window", Object.assign(this.window, { matchMedia: () => ({ matches: device === "touch" }) }));
    this.replace("document", document);
    this.replace("Element", EventElement);
    this.input = new Input(true);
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

  private pointer(selector: string, kind: string, pointerId: number, clientX = 0): void {
    const element = this.root.querySelector(selector);
    if (!element) throw new Error(`The game did not mount ${selector}`);
    this.events++;
    element.dispatchEvent(Object.assign(new Event(kind, { cancelable: true }), { pointerId, clientX, clientY: 0 }));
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

  drive(wanted: Readonly<DriveCommand>, signedSpeed: number): DriveCommand {
    // The shared pedal brakes before it reverses. Release a braking-only
    // request near rest before the production input changes direction.
    const wantedBrake = wanted.reverse || (signedSpeed > 0.8 ? wanted.brake : 0);
    const gas = this.dither("gas", wanted.throttle) > 0;
    const brake = this.dither("brake", wantedBrake) > 0;
    if (this.device === "keyboard") {
      const steer = this.dither("steer", wanted.steer);
      this.toggleKey("KeyA", steer === -1);
      this.toggleKey("KeyD", steer === 1);
      this.toggleKey("KeyW", gas);
      this.toggleKey("KeyS", brake);
      this.toggleKey("Space", wanted.handbrake);
      this.toggleKey("ShiftLeft", wanted.nitro);
    } else {
      if (!this.wheel) {
        this.wheel = true;
        this.pointer("#tc-wheel", "pointerdown", 1);
      }
      const x = wanted.steer ? Math.sign(wanted.steer) * (8 + 44 * Math.min(1, Math.abs(wanted.steer))) : 0;
      if (x !== this.wheelPosition) {
        this.wheelPosition = x;
        this.pointer("#tc-wheel", "pointermove", 1, x);
      }
      this.togglePedal("#tc-gas", 2, gas);
      this.togglePedal("#tc-brake", 3, brake);
      this.togglePedal("#tc-hb", 4, wanted.handbrake);
      this.togglePedal("#tc-nitro", 5, wanted.nitro);
    }
    return this.input.update();
  }

  dispose(): void {
    this.input.dispose();
    for (const [key, descriptor] of this.previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}
