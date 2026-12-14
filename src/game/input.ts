/** Maps keyboard and independent touch pointers to a driving command. */
import { COAST, type DriveCommand } from "./vehicle/drive-command";
export type InputState = DriveCommand;

const JOY_RADIUS = 52; // px of finger travel for full deflection
const JOY_DEAD = 8; // px deadzone around center
const STOP_SPEED = 0.1;

export function keyboardDownActionAtPress(speed: number): "brake" | "reverse" {
  return Math.abs(speed) < STOP_SPEED ? "reverse" : "brake";
}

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
  private joyReverse = 0;
  private focused = true;
  private keyboardDownAction: "brake" | "reverse" | null = null;
  private brakeTouch: number | null = null;
  private hb = false;
  private nitroButton?: HTMLDivElement;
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
    if (!this.keys.has("KeyS") && !this.keys.has("ArrowDown")) this.keyboardDownAction = null;
  };

  private clear = (): void => {
    this.keys.clear();
    this.state = { ...COAST };
    this.keyboardDownAction = null;
    for (const release of this.releaseTouchPointers) release();
  };

  update(speed = 0): InputState {
    if (!this.driving || !this.focused || document.hidden) return { ...COAST };
    const k = this.keys;
    let steer = 0;
    if (k.has("KeyA") || k.has("ArrowLeft")) steer -= 1;
    if (k.has("KeyD") || k.has("ArrowRight")) steer += 1;
    let throttle = k.has("KeyW") || k.has("ArrowUp") ? 1 : 0;
    const keyboardDown = k.has("KeyS") || k.has("ArrowDown");
    let brake = Number(keyboardDown || (!this.independentTouch && this.brakeTouch !== null));
    let reverse = Number(!this.independentTouch && keyboardDown);
    // joystick takes over when the finger is down
    if (this.joy) {
      steer = this.joySteer;
      throttle = Math.max(throttle, this.joyThrottle);
      reverse = Math.max(reverse, this.joyReverse);
      if (!this.independentTouch) brake = Math.max(brake, this.joyReverse);
    }
    if (this.independentTouch) {
      if (keyboardDown) {
        this.keyboardDownAction ??= keyboardDownActionAtPress(speed);
        brake = Number(this.keyboardDownAction === "brake");
        if (!brake) reverse = 1;
      }
      if (reverse > 0) brake = 0;
      if (brake || reverse) throttle = 0;
      if (this.brakeTouch !== null) {
        throttle = 0;
        brake = 1;
        reverse = 0;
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

  showNitroFuel(amount: number): void {
    const button = this.nitroButton;
    if (!button) return;
    button.style.setProperty("--charge", Math.round(amount) + "%");
    button.classList.toggle("empty", amount <= 0);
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
    joy.setAttribute("aria-label", "Джойстик: руль, газ, тормоз и задний ход");
    this.joyKnob = joy.querySelector("#tc-wheel-knob") as HTMLDivElement;

    // right side: brake pedal + handbrake (drift)
    const brake = document.createElement("div");
    brake.id = "tc-brake";
    brake.textContent = "ТОРМОЗ";
    brake.setAttribute("aria-label", brake.textContent);
    const hb = document.createElement("div");
    hb.id = "tc-hb";
    hb.textContent = "РУЧНИК";
    root.appendChild(brake);
    root.appendChild(hb);
    const nitro = document.createElement("div");
    nitro.id = "tc-nitro";
    nitro.textContent = "НИТРО";
    if (this.independentTouch) {
      this.nitroButton = nitro;
      nitro.setAttribute("aria-label", "НИТРО");
    }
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
      let dy = y - this.joy.y0;
      const deflection = (value: number) => Math.sign(value) * Math.max(0, Math.abs(value) - JOY_DEAD) / (JOY_RADIUS - JOY_DEAD);
      const dist = Math.hypot(dx, dy);
      const visualScale = Math.min(1, JOY_RADIUS / (dist || 1));
      const inputScale = this.independentTouch ? 1 : visualScale;
      const axial = deflection(dy * inputScale);
      const lateral = deflection(dx * inputScale);
      dx *= visualScale;
      dy *= visualScale;
      this.joySteer = Math.max(-1, Math.min(1, lateral));
      this.joyThrottle = Math.max(0, Math.min(1, -axial)); // finger up = forward
      this.joyReverse = Math.max(0, Math.min(1, axial));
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
        this.joyReverse = 0;
        this.joyKnob?.style.setProperty("transform", "translate(0px, 0px)");
      }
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
