import type { AttemptFrame, DeliveryRunPlan } from "./types";

export const plan: DeliveryRunPlan = {
  missionId: "K02", family: "delivery", routeVersion: 1, rulesVersion: 1, routeVariant: "main",
  vehicle: { carId: "zhiga", tune: {} }, timeOfDay: "evening", launch: "story", rewardKey: "story:K02",
  rules: {
    timeLimit: 100, base: 10000, minimumCargo: 0.6,
    items: [{ id: "cargo", value: 1, minimum: 0.6, required: true }],
    stops: [{ id: "stop", recipient: "Получатель", holdSeconds: 0.7, bay: { x: 0, z: 0, radius: 5, layerId: 0 } }],
    showZones: [],
  },
};
export const vehicle = { carId: "zhiga", hp: 100, maxHp: 100 };
export const frame: AttemptFrame = { vehicle, position: { x: 0, z: 0, layerId: 0 }, speed: 0, cargo: { cargo: 0.9 } };

