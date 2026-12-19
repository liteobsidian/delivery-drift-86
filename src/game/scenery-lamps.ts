import type { InstancedMesh } from "three";
import { StreetLights } from "./street-lights";
import type { SceneryPlacement, SceneryPost } from "./scenery-placement";

type Sweep = Parameters<StreetLights["knock"]>;
type LampEvent = { time: number; sweep?: Sweep };

/** Reuse the game's swept hits and falling animation. Record only hits and
 * round boundaries. Replay seeks never apply impulses or alter live contacts. */
export class SceneryLamps {
  private lights: StreetLights;
  private history: LampEvent[] = [];
  private time = 0;
  private playback?: { lights: StreetLights; time: number; next: number };

  constructor(private readonly poles: InstancedMesh, private readonly tips: InstancedMesh,
    private readonly positions: SceneryPost[], private readonly height: number,
    private readonly sites: SceneryPlacement) {
    this.lights = this.standing();
  }

  private standing() {
    const lights = new StreetLights(this.poles, this.tips, this.positions, this.height);
    for (const mesh of [this.poles, this.tips]) {
      // A pending partial upload from a fall must not mask restored instances.
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    return lights;
  }

  update(dt: number, time = this.time + dt) {
    if (this.playback) {
      // The replay borrows the live instance buffers. Restore their final
      // pose before resuming the live animation, even after a backward seek.
      this.seek(this.time);
      this.playback = undefined;
    }
    this.time = time;
    this.lights.update(dt);
  }

  knock(fromX: number, fromZ: number, x: number, z: number, elevation: number, dt: number) {
    // Short physics slices and the post-traffic sweep usually miss every
    // lamp. Avoid string cell keys and event allocations on that path.
    const distance2 = (x - fromX) ** 2 + (z - fromZ) ** 2;
    if (distance2 <= 1 && !this.sites.nearby("lamp", x, z, 2.4)) return null;
    const hit = this.lights.knock(fromX, fromZ, x, z, elevation, dt);
    if (!hit) return null;
    this.sites.nearby("lamp", hit.x, hit.z, 0)!.down = true;
    this.history.push({ time: this.time, sweep: [fromX, fromZ, x, z, elevation, dt] });
    return hit;
  }

  reset(passTime?: number) {
    if (this.history.length || this.playback) {
      this.lights = this.standing();
      for (const p of this.positions) p.down = false;
    }
    this.playback = undefined;
    this.time = passTime ?? 0;
    if (passTime === undefined) this.history.length = 0;
    else if (this.history.length) this.history.push({ time: passTime });
  }

  seek(time: number) {
    if (!this.history.length) return;
    if (!this.playback || time < this.playback.time) {
      this.playback = { lights: this.standing(), time: 0, next: 0 };
    }
    const p = this.playback;
    while (p.next < this.history.length && this.history[p.next].time <= time) {
      const event = this.history[p.next++];
      p.lights.update(event.time - p.time);
      if (event.sweep) p.lights.knock(...event.sweep);
      else p.lights = this.standing();
      p.time = event.time;
    }
    if (time > p.time) p.lights.update(time - p.time);
    p.time = time;
  }
}
