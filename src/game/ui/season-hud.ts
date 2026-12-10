import { speedKmh } from "../config";
import { activeDeliveryStops, TICKS_PER_SECOND } from "../missions/delivery";
import type { GateDef } from "../missions/gates";
import { showQuality, type AttemptState } from "../missions/session";
import { showTipAmount } from "../missions/show-tips";
import type { PointXZ } from "../missions/types";
import { cargoPercent } from "../number-format";

interface SeasonMarkerFrame {
  attempt?: Readonly<Pick<AttemptState, "plan" | "delivery">>;
  gates?: readonly Pick<GateDef, "id" | "center">[];
  nextGateId?: string;
  competition?: { readonly nextGate: Pick<GateDef, "center"> | undefined };
}

export function currentStopGatesCleared(attempt: SeasonMarkerFrame["attempt"]): boolean {
  if (!attempt?.delivery || attempt.plan.family !== "delivery") return false;
  const required = activeDeliveryStops(attempt.plan.rules, attempt.delivery.gates)[attempt.delivery.stopIndex]?.requiredGates;
  return !!required?.length && required.every(id => attempt.delivery!.gates.has(id));
}

export function resolveSeasonMarker({ attempt, gates, nextGateId, competition }: SeasonMarkerFrame): {
  point: PointXZ & { y?: number; edgeId?: string };
  radius: number;
} | undefined {
  if (competition) {
    const point = competition.nextGate?.center;
    return point && { point, radius: 2 };
  }
  if (!attempt || attempt.plan.family !== "delivery") return;
  if (nextGateId && !currentStopGatesCleared(attempt)) {
    const point = gates?.find(({ id }) => id === nextGateId)?.center;
    return point && { point, radius: 2 };
  }
  const bay = activeDeliveryStops(attempt.plan.rules, attempt.delivery?.gates)[attempt.delivery?.stopIndex ?? 0]?.bay;
  return bay && { point: bay, radius: bay.radius };
}

interface SeasonHudProgress {
  attempt: Readonly<Pick<AttemptState, "plan" | "delivery" | "elapsedTicks" | "shows" | "optionalSector">>;
  title: string;
  gatesComplete?: boolean;
  reverseGate?: boolean;
  crossing?: { kind?: "railway" | "bridge" | "terminal"; closed: boolean; seconds: number; canBypass: boolean; onApproach: boolean };
  competition?: { readonly remainingSeconds: number; readonly hudText: string };
}

export function describeSeasonHud({ attempt, title, gatesComplete, competition, crossing, reverseGate }: SeasonHudProgress) {
  const { plan, delivery, elapsedTicks } = attempt;
  const timeLeft = competition?.remainingSeconds ?? Math.max(0, plan.rules.timeLimit - elapsedTicks / TICKS_PER_SECOND);
  if (plan.family !== "delivery") return { order: title, timeLeft, cargoVisible: false, status: competition?.hudText ?? "" };

  const stopIndex = delivery?.stopIndex ?? 0;
  const stops = activeDeliveryStops(plan.rules, delivery?.gates);
  const stop = stops[stopIndex];
  const hold = delivery?.holdTicks ?? 0;
  const tips = showTipAmount(plan.rules.base, showQuality(attempt));
  let status = "";
  if (stop && hold > 0) status = `Приёмка ${(hold / TICKS_PER_SECOND).toFixed(1)}/${stop.holdSeconds} с`;
  else if (tips > 0) status = `Предварительные чаевые ${tips.toLocaleString("ru-RU")} ₽`;
  else if (stop && gatesComplete !== false) status = `Остановись в боксе на ${stop.holdSeconds} с`;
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
  if (reverseGate) status = "Сдай назад к створу под эстакадой";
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
}

/** Paint the season telemetry into the shared racing HUD. Navigation geometry remains with the world view. */
export function bindSeasonHud(root: HTMLElement): (frame: SeasonHudFrame) => void {
  const element = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const order = element(".hud-order");
  const timer = element(".hud-timer");
  const speed = element(".hud-speed");
  const money = element(".hud-money");
  const cargo = element(".hud-cargo");
  const cargoBar = element(".hud-cargo-bar");
  const cargoText = element(".hud-cargo-text");
  const nitro = element(".hud-nitro");
  const nitroBar = element(".hud-nitro i");
  const lapSplit = element(".hud-lap-split");
  const chase = element(".hud-chase");
  const combo = element(".hud-combo");
  const navigation = element(".hud-navigation");
  const status = element(".hud-drift");

  return (frame) => {
    const view = describeSeasonHud(frame);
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
    lapSplit.hidden = true;
    chase.style.display = "none";
    combo.hidden = true;
    navigation.hidden = !frame.hasTarget;
    status.textContent = view.status;
  };
}
