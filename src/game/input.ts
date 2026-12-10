/** Maps keyboard and independent touch pointers to a driving command. */
import { COAST, type DriveCommand } from "./vehicle/drive-command";
export type InputState = DriveCommand;

const JOY_RADIUS = 52; // px of finger travel for full deflection
const JOY_DEAD = 8; // px deadzone around center
const STOP_SPEED = 0.1;

export class Input {
  keys = new Set<string>();
  state: InputState = { steer: 0, throttle: 0, brake: 0, reverse: 0, handbrake: false, nitro: false };

  onPause: (() => void) | null = null;
  onMute: (() => void) | null = null;
  onConfirm: (() => void) | null = null;

  private driving = false;
  private touchRoot: HTMLDivElement | null = null;
  private joyKnob: HTMLDivElement | null = null;
  private joy: { id: number; x0: number; y0: number } | null = null;
  private joySteer = 0;
  private joyThrottle = 0;
  private joyBrake = 0;
  private focused = true;
  private brakePedal: HTMLDivElement | null = null;
  private pedalAction: "brake" | "reverse" | null = null;
  private gasTouch: number | null = null;
  private brakeTouch: number | null = null;
  private hb = false;
  private nitroTouch: number | null = null;
  private readonly releaseTouchPointers: (() => void)[] = [];

  readonly isTouch: boolean;

  private readonly independentTouch: boolean;

  constructor(mode: "legacy" | "manual" = "manual") {
    this.independentTouch = mode === "manual";
    this.isTouch =
      window.matchMedia?.("(pointer: coarse)").matches ||
      "ontouchstart" in window;
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.blur);
    window.addEventListener("focus", this.focus);
    window.addEventListener("orientationchange", this.clear);
    document.addEventListener("visibilitychange", this.clearIfHidden);
    if (this.isTouch) this.buildTouch();
  }

  private blur = () => { this.focused = false; this.clear(); };
  private focus = () => { this.focused = true; };

  private clearIfHidden = () => { if (document.hidden) this.clear(); };

  private keyDown = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const target = e.target;
    const c = e.code;
    if (target instanceof Element) {
      if (target.closest("input, select, textarea, [contenteditable], dialog[open]")) return;
      if (c !== "Escape" && target.closest("button, a[href]")) return;
    }
    if (this.driving) {
      if (c.startsWith("Arrow") || c === "Space") e.preventDefault();
      if (!e.repeat) this.keys.add(c);
    }
    if (e.repeat) return;
    if (c === "Escape") this.onPause?.();
    if (c === "KeyM") this.onMute?.();
    if (!this.driving && (c === "Space" || c === "Enter")) this.onConfirm?.();
  };

  private keyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.releasePedalAction();
  };

  private releasePedalAction(): void {
    if (!this.keys.has("KeyS") && !this.keys.has("ArrowDown") && this.brakeTouch === null) this.pedalAction = null;
  }

  private clear = (): void => {
    this.keys.clear();
    this.state = { ...COAST };
    this.pedalAction = null;
    for (const release of this.releaseTouchPointers) release();
  };

  update(speed = 0): InputState {
    if (!this.driving || !this.focused || document.hidden) return { ...COAST };
    const k = this.keys;
    let steer = 0;
    if (k.has("KeyA") || k.has("ArrowLeft")) steer -= 1;
    if (k.has("KeyD") || k.has("ArrowRight")) steer += 1;
    let throttle = k.has("KeyW") || k.has("ArrowUp") || this.gasTouch !== null ? 1 : 0;
    let brake = k.has("KeyS") || k.has("ArrowDown") || this.brakeTouch !== null ? 1 : 0;
    let reverse = this.independentTouch ? 0 : Number(k.has("KeyS") || k.has("ArrowDown"));
    // joystick takes over when the finger is down
    if (this.joy) {
      steer = this.joySteer;
      if (!this.independentTouch) {
        throttle = this.joyThrottle;
        brake = Math.max(brake, this.joyBrake);
        reverse = Math.max(reverse, this.joyBrake);
      }
    }
    if (this.independentTouch) {
      const stopped = Math.abs(speed) < STOP_SPEED;
      const label = stopped ? "Назад" : "Тормоз";
      if (this.brakePedal && this.brakePedal.textContent !== label) {
        this.brakePedal.textContent = label;
        this.brakePedal.setAttribute("aria-label", label);
      }
      if (brake) {
        // Keep the action of this press so braking to a stop never engages reverse.
        this.pedalAction ??= stopped ? "reverse" : "brake";
        throttle = 0;
        brake = Number(this.pedalAction === "brake");
        reverse = Number(this.pedalAction === "reverse");
      }
    }
    this.state.steer = steer;
    this.state.throttle = throttle;
    this.state.brake = brake;
    this.state.reverse = reverse;
    this.state.handbrake = k.has("Space") || this.hb;
    this.state.nitro = k.has("ShiftLeft") || k.has("ShiftRight") || this.nitroTouch !== null;
    return { ...this.state };
  }

  setDriving(active: boolean): void {
    this.driving = active;
    if (!active) this.clear();
    if (this.touchRoot) this.touchRoot.style.display = active ? "block" : "none";
  }

  mirrorTouch(enabled: boolean): void {
    this.touchRoot?.classList.toggle("mirrored-pedals", enabled);
  }

  private buildTouch(): void {
    const root = document.createElement("div");
    root.id = "touch-controls";
    if (this.independentTouch) root.classList.add("independent-pedals");
    root.style.display = "none";

    // left joystick: movement + steering
    const joy = document.createElement("div");
    joy.id = "tc-wheel";
    joy.innerHTML = "<div id='tc-wheel-knob'></div>";
    root.appendChild(joy);
    joy.setAttribute("aria-label", "Руль");
    this.joyKnob = joy.querySelector("#tc-wheel-knob") as HTMLDivElement;

    // right side: brake pedal + handbrake (drift)
    const brake = document.createElement("div");
    brake.id = "tc-brake";
    brake.textContent = this.independentTouch ? "Назад" : "ТОРМОЗ";
    brake.setAttribute("aria-label", brake.textContent);
    this.brakePedal = brake;
    const hb = document.createElement("div");
    hb.id = "tc-hb";
    hb.textContent = "РУЧНИК";
    root.appendChild(brake);
    root.appendChild(hb);
    const gas = document.createElement("div");
    if (this.independentTouch) {
      gas.id = "tc-gas";
      gas.textContent = "ГАЗ";
      root.appendChild(gas);
    }
    const nitro = document.createElement("div");
    nitro.id = "tc-nitro";
    nitro.textContent = "НИТРО";
    root.appendChild(nitro);

    const onPointer = (
      el: HTMLElement,
      down: (id: number, x: number, y: number) => void,
      move?: (x: number, y: number) => void,
      up?: () => void
    ) => {
      let activeId: number | null = null;
      el.addEventListener("pointerdown", (e) => {
        if (!this.driving || activeId !== null) return;
        e.preventDefault();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* synthetic pointers cannot be captured */
        }
        activeId = e.pointerId;
        down(e.pointerId, e.clientX, e.clientY);
      });
      if (move) {
        el.addEventListener("pointermove", (e) => {
          if (e.pointerId === activeId) move(e.clientX, e.clientY);
        });
      }
      const releaseActive = () => {
        if (activeId === null) return;
        const id = activeId;
        activeId = null;
        if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
        up?.();
      };
      const release = (e: PointerEvent) => {
        if (e.pointerId === activeId) releaseActive();
      };
      this.releaseTouchPointers.push(releaseActive);
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
      el.addEventListener("lostpointercapture", release);
    };

    const applyJoy = (x: number, y: number): void => {
      if (!this.joy) return;
      let dx = x - this.joy.x0;
      let dy = this.independentTouch ? 0 : y - this.joy.y0;
      const dist = Math.hypot(dx, dy);
      if (dist > JOY_RADIUS) {
        dx = (dx / dist) * JOY_RADIUS;
        dy = (dy / dist) * JOY_RADIUS;
      }
      const axial = Math.abs(dy) < JOY_DEAD ? 0 : (dy - Math.sign(dy) * JOY_DEAD) / (JOY_RADIUS - JOY_DEAD);
      const lateral = Math.abs(dx) < JOY_DEAD ? 0 : (dx - Math.sign(dx) * JOY_DEAD) / (JOY_RADIUS - JOY_DEAD);
      this.joySteer = Math.max(-1, Math.min(1, lateral));
      this.joyThrottle = Math.max(0, Math.min(1, -axial)); // finger up = forward
      this.joyBrake = Math.max(0, Math.min(1, axial)); // finger down = reverse
      // knob follows the finger, clamped to the rim
      this.joyKnob?.style.setProperty(
        "transform",
        `translate(${dx * 0.55}px, ${dy * 0.55}px)`
      );
    };

    onPointer(
      joy,
      (id, x, y) => {
        this.joy = { id, x0: x, y0: y };
        applyJoy(x, y);
      },
      (x, y) => applyJoy(x, y),
      () => {
        this.joy = null;
        this.joySteer = 0;
        this.joyThrottle = 0;
        this.joyBrake = 0;
        this.joyKnob?.style.setProperty("transform", "translate(0px, 0px)");
      }
    );
    if (this.independentTouch) onPointer(
      gas,
      id => { this.gasTouch = id; gas.classList.add("on"); },
      undefined,
      () => { this.gasTouch = null; gas.classList.remove("on"); }
    );
    onPointer(
      brake,
      (id) => {
        this.brakeTouch = id;
        brake.classList.add("on");
      },
      undefined,
      () => {
        this.brakeTouch = null;
        this.releasePedalAction();
        brake.classList.remove("on");
      }
    );
    onPointer(
      hb,
      () => {
        this.hb = true;
        hb.classList.add("on");
      },
      undefined,
      () => {
        this.hb = false;
        hb.classList.remove("on");
      }
    );
    onPointer(
      nitro,
      (id) => { this.nitroTouch = id; nitro.classList.add("on"); },
      undefined,
      () => { this.nitroTouch = null; nitro.classList.remove("on"); }
    );

    document.getElementById("game-root")?.appendChild(root);
    this.touchRoot = root;
  }

  dispose(): void {
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.blur);
    window.removeEventListener("focus", this.focus);
    window.removeEventListener("orientationchange", this.clear);
    document.removeEventListener("visibilitychange", this.clearIfHidden);
    this.clear();
    this.touchRoot?.remove();
    this.touchRoot = null;
  }
}
