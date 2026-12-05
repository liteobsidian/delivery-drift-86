import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { Car } from "./car";
import { STARTER_CAR } from "./config";

afterEach(() => vi.unstubAllGlobals());

it("loses the rear wheel at low body health without moving the chassis or leaving the carrier behind", () => {
  vi.stubGlobal("document", {
    createElement: () => ({ getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {},
    }) }),
  });
  const rig = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 2), new THREE.MeshStandardMaterial({ name: "body" }));
  chassis.name = "chassis";
  chassis.scale.setScalar(2.1); // GLB quantization transforms need not be unit scale.
  rig.add(chassis);
  for (const [corner, x, z] of [["FL", -0.8, -1.3], ["FR", 0.8, -1.3], ["RL", -0.8, 1.3], ["RR", 0.8, 1.3]] as const) {
    const carrier = new THREE.Group();
    carrier.name = `wheel_carrier_${corner}`;
    carrier.position.set(x, 0.34, z);
    const hub = new THREE.Group();
    hub.name = `hub_center_${corner}`;
    carrier.add(hub, new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.2, 0.2)));
    rig.add(carrier);
  }
  const car = new Car(STARTER_CAR);
  const model = { root: rig, size: new THREE.Vector3(1.8, 1.2, 4.2) };
  car.setHeroModel(model);
  car.resetPose(28, -12, Math.PI / 3);
  const debris = vi.fn();
  car.onWheelLost = debris;

  const left = car.group.getObjectByName("wheel_carrier_RL")!;
  const wheelPosition = left.getWorldPosition(new THREE.Vector3());
  car.damageCar(75);

  expect(car.group.getObjectByName("chassis")?.scale.toArray()).toEqual([2.1, 2.1, 2.1]);
  expect(left.visible).toBe(false);
  expect(car.group.getObjectByName("wheel_carrier_RR")?.visible).toBe(true);
  expect(car.gripPenalty).toBe(true);
  expect(debris).toHaveBeenCalledExactlyOnceWith(wheelPosition.x, wheelPosition.z);

  car.setSpec(car.spec);
  expect(car.group.getObjectByName("wheel_carrier_RL")?.visible).toBe(false);
  expect(debris).toHaveBeenCalledTimes(1);

  car.repair();
  expect(car.group.getObjectByName("wheel_carrier_RL")?.visible).toBe(true);
  expect(car.gripPenalty).toBe(false);
  car.dispose();
});
