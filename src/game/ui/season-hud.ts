import { speedKmh } from "../config";
import { activeDeliveryStops, DELIVERY_STOP_SPEED, isInDeliveryBay, TICKS_PER_SECOND } from "../missions/delivery";
import type { GateDef } from "../missions/gates";
import { showQuality, type AttemptState } from "../missions/session";
import { showTipAmount } from "../missions/show-tips";
import { hasReward } from "../missions/settle";
import type { PointXZ, RoadPosition } from "../missions/types";
import { cargoPercent } from "../number-format";

interface SeasonMarkerFrame {
  attempt?: Readonly<Pick<AttemptState, "plan" | "delivery">>;
  gates?: readonly Pick<GateDef, "id" | "center">[];
  nextGateId?: string;
  competition?: { readonly nextGate: GateDef | undefined };
}

export function currentStopGatesCleared(attempt: SeasonMarkerFrame["attempt"]): boolean {
  if (!attempt?.delivery || attempt.plan.family !== "delivery") return false;
  const required = activeDeliveryStops(attempt.plan.rules, attempt.delivery.gates)[attempt.delivery.stopIndex]?.requiredGates;
  return !!required?.length && required.every(id => attempt.delivery!.gates.has(id));
}

export function resolveSeasonMarker({ attempt, gates, nextGateId, competition }: SeasonMarkerFrame): {
  point: PointXZ & { y?: number; edgeId?: string };
  radius: number;
  kind?: "stop" | "finish";
  finishGate?: GateDef;
} | undefined {
  if (competition) {
    const gate = competition.nextGate;
    if (!gate) return;
    return gate.successors.length ? { point: gate.center, radius: 2 }
      : { point: gate.center, radius: 2, kind: "finish", finishGate: gate };
  }
  if (!attempt || attempt.plan.family !== "delivery") return;
  if (nextGateId && !currentStopGatesCleared(attempt)) {
    const point = gates?.find(({ id }) => id === nextGateId)?.center;
    return point && { point, radius: 2 };
  }
  const bay = activeDeliveryStops(attempt.plan.rules, attempt.delivery?.gates)[attempt.delivery?.stopIndex ?? 0]?.bay;
  return bay && { point: bay, radius: bay.radius, kind: "stop" };
}

interface SeasonHudProgress {
  attempt: Readonly<Pick<AttemptState, "plan" | "delivery" | "elapsedTicks" | "shows" | "optionalSector">>;
  title: string;
  gatesComplete?: boolean;
  location?: RoadPosition & { heading: number; speed: number; brakeDeceleration: number };
  finish?: boolean;
  countdown?: boolean;
  touch?: boolean;
  reverseGate?: boolean;
  crossing?: { kind?: "railway" | "bridge" | "terminal"; closed: boolean; seconds: number; canBypass: boolean; onApproach: boolean };
  competition?: { readonly remainingSeconds: number; readonly hudText: string; readonly falseStart?: boolean };
}

export function describeSeasonHud({ attempt, title, gatesComplete, competition, crossing,
  reverseGate, location, finish, countdown, touch }: SeasonHudProgress) {
  const { plan, delivery, elapsedTicks } = attempt;
  const timeLeft = competition?.remainingSeconds ?? Math.max(0, plan.rules.timeLimit - elapsedTicks / TICKS_PER_SECOND);
  const controls = !countdown || competition?.falseStart ? "" : plan.family === "sprint" ? "Жди старта · за фальстарт +2 с"
    : touch ? "Джойстик вверх — газ" : "Держи W / ↑ для разгона";
  if (plan.family !== "delivery") {
    const objective = finish ? "Пересеки финишный створ" : "";
    return { order: title, timeLeft, cargoVisible: false, status: [controls, objective, competition?.hudText].filter(Boolean).join(" · ") };
  }

  const stopIndex = delivery?.stopIndex ?? 0;
  const stops = activeDeliveryStops(plan.rules, delivery?.gates);
  const stop = stops[stopIndex];
  const hold = delivery?.holdTicks ?? 0;
  const tips = hasReward(plan) ? showTipAmount(plan.rules.base, showQuality(attempt)) : 0;
  let status = controls;
  if (!countdown && stop) {
    const seconds = stop.holdSeconds.toLocaleString("ru-RU");
    if (gatesComplete === false) status = "Через точки → в жёлтую зону";
    else if (hold > 0) {
      status = `Держи тормоз · приёмка ${(hold / TICKS_PER_SECOND).toFixed(1).replace(".", ",")}/${seconds} с`;
    } else {
      status = `Остановись в жёлтой зоне на ${seconds} с`;
      if (location) {
        const dx = stop.bay.x - location.x, dz = stop.bay.z - location.z;
        const distance = Math.hypot(dx, dz);
        const ahead = dx * Math.sin(location.heading) + dz * Math.cos(location.heading);
        const brakingDistance = location.speed ** 2 / (2 * location.brakeDeceleration);
        if (isInDeliveryBay(location, stop.bay)) status = `Держи тормоз в жёлтой зоне ${seconds} с`;
        else if (distance <= stop.bay.radius) status = "Подъедь к жёлтой зоне по нужному уровню дороги";
        else if (ahead < -stop.bay.radius && distance <= 35) status = "Жёлтая зона позади · вернись и остановись в ней";
        else if (distance - stop.bay.radius <= brakingDistance + 8 && location.speed > DELIVERY_STOP_SPEED) {
          status = `Начинай тормозить · остановись в жёлтой зоне на ${seconds} с`;
        }
      }
    }
  }
  if (tips > 0 && !countdown) status += ` · чаевые ${tips.toLocaleString("ru-RU")} ₽ после приёмки`;
  const optional = attempt.optionalSector;
  const target = plan.rules.optionalSector;
  if (stopIndex > 0 && target) {
    const elapsed = optional ? (elapsedTicks - optional.entrance) / TICKS_PER_SECOND : 0;
    const sector = optional?.record ? "Сектор пройден · запись после приёмки"
      : optional && (optional.finished || optional.broken || elapsed > target.timeLimit) ? "Сектор без зачёта"
        : optional ? `Сектор · осталось ${Math.max(0, target.timeLimit - elapsed).toFixed(1)} с`
          : `Служебный сектор · ${target.timeLimit} с · груз от ${Math.round(target.minimumCargo * 100)}%`;
    status = [status, sector].filter(Boolean).join(" · ");
  }
  if (reverseGate) status = `Задним ходом под эстакаду · ${touch ? "джойстик ↓" : "S / ↓"}`;
  if (crossing) {
    const detour = crossing.canBypass
      ? crossing.onApproach ? " · для объезда вернись к развилке"
        : crossing.kind === "bridge" ? " · открыт объезд по набережной"
          : crossing.kind === "terminal" ? " · есть открытая дорога" : " · есть путепровод"
      : "";
    const noun = crossing.kind === "bridge" ? "Мост" : crossing.kind === "terminal" ? "Проезд" : "Переезд";
    status = crossing.closed ? `${noun} закрыт · откроется через ${crossing.seconds} с${detour}`
      : `${noun} открыт · закроется через ${crossing.seconds} с`;
  }
  return {
    order: stop ? `${stop.recipient} · ${stopIndex + 1}/${stops.length}` : title,
    timeLeft,
    cargoVisible: !!stop,
    status,
  };
}

interface SeasonHudFrame extends SeasonHudProgress {
  speed: number;
  balance: number;
  cargo: number;
  nitro: number;
  hasTarget: boolean;
  condition: number;
  speedRatio: number;
  angle: number;
  airborne: boolean;
  boosting: boolean;
}

/** Paint the season telemetry into the shared racing HUD. Navigation geometry remains with the world view. */
export function bindSeasonHud(root: HTMLElement): (frame: SeasonHudFrame) => void {
  const element = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const condition = element(".hud-condition");
  const slip = element(".hud-slip");
  const band = element(".speed-band i");
  const order = element(".hud-order");
  const timer = element(".hud-timer");
  const speed = element(".hud-speed");
  const money = element(".hud-money");
  const cargo = element(".hud-cargo");
  const cargoBar = element(".hud-cargo-bar");
  const cargoText = element(".hud-cargo-text");
  const nitro = element(".hud-nitro");
  const nitroBar = element(".hud-nitro i");
  const combo = element(".hud-combo");
  const navigation = element(".hud-navigation");
  const status = element(".hud-season-objective");

  return (frame) => {
    const view = describeSeasonHud(frame);
    if (condition) {
      condition.textContent = `Кузов ${Math.ceil(frame.condition)}%`;
      condition.classList.toggle("critical",frame.condition<44);
      band.style.transform = `scaleX(${Math.min(1,frame.speedRatio)})`;
      slip.textContent = frame.airborne ? "Прыжок" : frame.angle>=12 ? `Занос  ${frame.angle}°` : "";
      root.classList.toggle("boosting",frame.boosting);
    }
    order.textContent = view.order;
    timer.textContent = `${Math.ceil(view.timeLeft)} с`;
    timer.classList.toggle("low", view.timeLeft < 12);
    speed.innerHTML = `${speedKmh(frame.speed)}<small>км/ч</small>`;
    money.hidden = false;
    money.textContent = `${frame.balance.toLocaleString("ru-RU")} ₽`;
    cargo.style.display = view.cargoVisible ? "flex" : "none";
    cargoBar.style.transform = `scaleX(${frame.cargo / 100})`;
    cargoBar.classList.toggle("low", frame.cargo < 35);
    cargoText.textContent = `груз ${cargoPercent(frame.cargo)}%`;
    nitro.hidden = false;
    nitroBar.style.transform = `scaleX(${frame.nitro / 100})`;
    combo.hidden = true;
    navigation.hidden = !frame.hasTarget;
    status.textContent = view.status;
  };
}
