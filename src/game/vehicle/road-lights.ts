import * as THREE from "three";
import { lampMounts } from "./optics";

/** Pavement uniform, FL/FR/RL/RR. Coordinates include suspension and replay body offsets.
 * The pavement shader already accounts for the car's position and heading. */
export class VehicleBeams {
  readonly value = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0));
  private optics?: THREE.Mesh;

  update(car: THREE.Group): void {
    if (this.optics?.parent?.parent !== car) {
      this.optics = car.getObjectByName("lens-glow") as THREE.Mesh | undefined;
    }
    const body = this.optics?.parent;
    if (!this.optics || !body) {
      for (const v of this.value) v.w = 0;
      return;
    }
    body.updateMatrix();
    const mounts = lampMounts(this.optics);
    for (let i = 0; i < mounts.length; i++) {
      const { position, broken } = mounts[i];
      const v = this.value[i];
      v.set(position.x, position.y, position.z, 1).applyMatrix4(body.matrix);
      v.w = broken ? 0 : 1;
    }
  }

  // Local +X is right, -Z is forward. Keep exhaust independent of tail lamp failure.
  static readonly glsl = `
    vec2 localRoad = vec2(dot(delta,vec2(-driver.w,driver.z)), -along);
    float beam = 0., rear = 0.;
    for (int i = 0; i < 2; ++i) {
      vec4 head = vehicleLamps[i], tail = vehicleLamps[i+2];
      float reach = head.z - localRoad.y;
      float spread = 1.46 + .23*max(0.,reach);
      float cone = smoothstep(-.35,2.,reach)*(1.-smoothstep(4.,23.,reach))
        * (1.-smoothstep(.05,spread,abs(localRoad.x-head.x)));
      beam = max(beam, head.w * cone);
      vec2 back = localRoad - tail.xz;
      float red = exp(-.52 * abs(back.y-.2) - 2.5 * abs(back.x)) * smoothstep(-1.,0.,back.y);
      rear = max(rear, tail.w * red);
    }
    float exhaust = exp(-.52 * abs(along+2.35) - 2.5 * abs(across-.62)) * (1.-smoothstep(-2.,-1.,along));
    outgoingLight += textureLight * (vec3(.11,.145,.16) * beam * lamps.x +
      rear * vec3(.38,.008,.003) * (.17 + lamps.y) + exhaust * vec3(.005,.45,.95) * lamps.z);
  `;
}
