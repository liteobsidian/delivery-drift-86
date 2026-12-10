import { PILOTS } from "./content/manifest";
import { STARTER_CAR_ID } from "../garage/catalog";
import { publishedCity } from "./content/registry";
import { publishedCard } from "../ui/models";
import { appendCompetitionReport } from "../race/competition-report";
import type { ConfirmedReceipt } from "../profile/settlement";
import { TICKS_PER_SECOND } from "./delivery";
import { INTEGRATION_DELIVERY, SEASON_FIXTURE, type SeasonCard } from "./season-entry";
import type { AttemptAssistance, RaceResult, ReceiptLineKind } from "./types";

export function renderSeasonMenu(root: HTMLElement): void {
  root.style.display = "flex";
  root.innerHTML = `<section class="panel" aria-labelledby="season-menu-title">
    <h2 id="season-menu-title">Сезон Delivery Drift</h2>
    ${SEASON_FIXTURE ? `<button class="btn primary" data-a="season-card">${INTEGRATION_DELIVERY.title}</button>
      <button class="btn" data-a="season-k03">${PILOTS.kirill} · спринт</button>
      <button class="btn" data-a="season-k05">${PILOTS.timur} · тандем</button>`
      : '<p>Задания сезона ещё готовятся.</p>'}
    <button class="btn" data-a="season-history">Последний результат</button>
    <p role="status" data-season-status></p>
    <button class="btn" data-a="garage">Гараж</button>
    <button class="btn" data-a="back">Назад</button>
  </section>`;
}

interface BriefOptions { car: string; carId?: string; garage: boolean; reply?: string; assistance?: AttemptAssistance; aidSelected?: boolean }

export function renderSeasonBrief(root: HTMLElement, card: SeasonCard, busy: boolean, error: string, options?: BriefOptions): void {
  const { rules } = card.mission;
  root.style.display = "flex";
  root.innerHTML = `<section class="${options ? "shift-panel shift-brief" : "panel"}" aria-labelledby="season-brief-title">
    ${options ? '<p class="shift-context" data-brief-context></p>' : ""}
    <h2 id="season-brief-title"></h2>
    <p data-season-description></p>
    <p data-season-rules></p>
    ${options ? '<ul class="shift-brief-conditions"></ul><p data-brief-car></p>' : ""}
    <label class="shift-assistance" data-brief-assistance hidden>
      <input type="checkbox" name="season-assistance">
      <span></span>
    </label>
    <p role="status" data-season-status></p>
    <div class="shift-actions">
      <button type="button" class="btn primary" data-a="season-start">${options ? "На старт" : "Начать заезд"}</button>
      ${options?.garage ? '<button type="button" class="btn" data-a="season-garage">Гараж</button>' : ""}
      <button type="button" class="btn" data-a="back">${options ? "Назад" : "К заданиям"}</button>
    </div>
  </section>`;
  root.querySelector("#season-brief-title")!.textContent = card.title;
  root.querySelector("[data-season-description]")!.textContent = card.description;
  root.querySelector("[data-season-rules]")!.textContent = `${rules.timeLimit} с · ${"base" in rules
    ? `${rules.base.toLocaleString("ru-RU")} ₽ · ${rules.stops.map(stop => stop.recipient).join(", ")}`
    : `${rules.prize.toLocaleString("ru-RU")} ₽ · ${rules.rival}`}`;
  if (options) {
    const competition = card.route.competition;
    const time = competition?.family === "tandem" ? `${competition.roleTimeLimit} с на проезд` : `${Math.round(rules.timeLimit)} с`;
    const conditions = root.querySelector(".shift-brief-conditions")!;
    root.querySelector("[data-brief-context]")!.textContent = `${card.mission.missionId} · ${card.mission.family === "delivery" ? "Работа" : "Клуб"}`;
    const localGarage = publishedCity(card.route.mapId)?.trafficSide === "left";
    const source = localGarage && options.carId
      ? options.carId === STARTER_CAR_ID ? " · доставлена клубом" : " · местный экземпляр с твоими настройками"
      : "";
    root.querySelector("[data-brief-car]")!.textContent = `Машина · ${options.car}${source}`;
    const lines: string[] = [];
    if ("base" in rules) {
      root.querySelector("[data-season-rules]")!.textContent = `${time} · ${rules.base.toLocaleString("ru-RU")} ₽ за приёмку`;
      for (const stop of rules.stops) lines.push(`${stop.recipient} · остановка ${stop.holdSeconds.toLocaleString("ru-RU")} с`);
      if (rules.routeStops) lines.push(...rules.routeStops.stops.map(stop => `Альтернатива · ${stop.recipient} · остановка ${stop.holdSeconds.toLocaleString("ru-RU")} с`));
      lines.push(`Минимальная целостность груза ${Math.round(rules.minimumCargo * 100)}%`);
      if (rules.optionalSector) lines.push(
        `Добровольный сектор · ${rules.optionalSector.timeLimit} с · груз от ${Math.round(rules.optionalSector.minimumCargo * 100)}% · запись в журнале`);
      lines.push("На жёлтой зоне держи тормоз до конца приёмки.");
      if (rules.showZones.length) lines.push("Показ по размеченной дуге добровольный. Чаевые за него начисляются только после приёмки.");
    } else {
      root.querySelector("[data-season-rules]")!.textContent = `${rules.rival} · ${time}`;
      lines.push(competition?.family === "tandem"
        ? "Веди первым, затем преследуй. Учитываются обе дуги и обе роли. При близком итоге возможна ещё одна пара."
        : "Проезжай створы по порядку. Итоговое время учитывает штрафы, результат подтверждается после обоих финишей.");
    }
    showBriefAssistance(root, options.assistance, options.aidSelected ?? false);
    if (options.reply) lines.push(options.reply);
    for (const text of lines) {
      const row = document.createElement("li");
      row.textContent = text;
      conditions.append(row);
    }
  }
  showSeasonOperation(root, busy, error);
}

export function showBriefAssistance(root: HTMLElement, aid: AttemptAssistance | undefined, selected: boolean): void {
  const control = root.querySelector<HTMLLabelElement>("[data-brief-assistance]");
  if (!control) return;
  control.hidden = !aid;
  control.querySelector("input")!.checked = selected;
  control.querySelector("span")!.textContent = aid === "navigation"
    ? "Показывать маршрут до следующей цели на мини-карте"
    : "Выбрать спокойный темп соперника";
}

export function showSeasonOperation(root: HTMLElement, busy: boolean, message: string): void {
  const status = root.querySelector("[data-season-status]");
  if (status) status.textContent = message;
  for (const control of root.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, [name=season-assistance]")) {
    control.disabled = busy;
  }
}

export function renderSeasonPaused(root: HTMLElement, busy: boolean, error: string, season = false, touch = false): void {
  root.style.display = "flex";
  root.innerHTML = `<section class="${season ? "shift-panel shift-pause" : "panel"}" aria-labelledby="season-pause-title">
    <h2 id="season-pause-title">Пауза</h2>
    ${season ? `<p>${touch ? "Автогаз · руль · тормоз · «Назад» · ручник · нитро при разгоне вперёд"
      : "Автогаз · A / D или ← / → руль · S / ↓ тормоз · R задний ход · пробел ручник · Shift нитро при разгоне вперёд · Esc пауза"}</p>` : ""}
    <p role="status" data-season-status></p>
    <button type="button" class="btn primary" data-a="resume">Продолжить</button>
    <button type="button" class="btn" data-a="retry">Заново</button>
    ${season ? '<button type="button" class="btn" data-a="season-settings">Настройки</button>' : ""}
    <button type="button" class="btn" data-a="quit">Отменить заезд</button>
  </section>`;
  showSeasonOperation(root, busy, error);
}

export function renderSeasonSaving(root: HTMLElement, busy: boolean, error: string): void {
  root.style.display = "flex";
  root.innerHTML = `<section class="panel" aria-labelledby="season-save-title">
    <h2 id="season-save-title">Подтверждение результата</h2>
    <p role="status" data-season-status></p>
    <button type="button" data-a="season-save" class="btn primary" ${error ? "" : "hidden"}>Повторить сохранение</button>
  </section>`;
  showSeasonOperation(root, busy, error || "Сохраняем результат…");
}

interface ResultOptions { next: boolean; fromPhone: boolean; canSeeBoards: boolean; school?: boolean }

export function renderSeasonResult(root: HTMLElement, result: RaceResult, receipt: ConfirmedReceipt, balance: number, repeatable: boolean, busy: boolean, error: string, options?: ResultOptions): void {
  root.style.display = "flex";
  root.innerHTML = `<section class="${options ? "shift-panel shift-receipt" : "panel"}" aria-labelledby="season-result-title" data-season-receipt>
    ${options ? '<p class="shift-context">Квитанция подтверждена</p>' : ""}
    <h2 id="season-result-title"></h2>
    <p data-season-result-summary></p>
    <ul class="season-receipt-lines"></ul>
    <p data-season-total></p>
    <p role="status" data-season-status></p>
    <div class="shift-actions">
      ${options?.next ? `<button type="button" class="btn primary" data-a="season-next">${result.missionId === "T06" ? "К эпилогу" : "Продолжить смену"}</button>` : ""}
      ${repeatable ? `<button type="button" class="btn${options?.next ? "" : " primary"}" data-a="season-repeat">Повторить заезд</button>` : ""}
      ${options?.school ? '<button type="button" class="btn" data-a="season-school">Подходящее упражнение</button>' : ""}
      ${options?.canSeeBoards ? '<button type="button" class="btn" data-a="season-work">Работа</button><button type="button" class="btn" data-a="season-club">Клуб</button><button type="button" class="btn" data-a="season-phone">Телефон</button>' : ""}
      <button type="button" class="btn" data-a="quit">${options?.fromPhone ? "К квитанциям" : options ? "К смене" : "К заданиям"}</button>
    </div>
  </section>`;
  const statusLabels = { completed: "Заказ принят", won: "Победа", tied: "Ничья", lost: "Поражение", failed: "Сход" } as const;
  const reasons: Record<string, string> = {
    destroyed: "Машина уничтожена", flooded: "Машина затонула", timeout: "Время вышло",
    "item-integrity": "Обязательное место повреждено", "cargo-integrity": "Груз не прошёл приёмку",
  };
  root.querySelector("#season-result-title")!.textContent = statusLabels[result.status];
  const reason = reasons[result.reason];
  const cargo = result.metrics.rejectedIntegrity ?? result.metrics.cargoIntegrity;
  const assist = result.assistance === "navigation" ? "Навигационная помощь"
    : result.assistance === "calmer-pace" ? "Спокойный темп соперника" : undefined;
  root.querySelector("[data-season-result-summary]")!.textContent =
    [reason, `${(result.elapsedTicks / TICKS_PER_SECOND).toFixed(1)} с`, cargo === undefined ? "" : `Груз ${Math.round(cargo * 100)}%`,
      `Кузов ${Math.round(result.vehicle.hp)}%`, assist,
      result.optionalSector && `Сектор ${(result.optionalSector.elapsedTicks / TICKS_PER_SECOND).toFixed(1)} с · в журнале`].filter(Boolean).join(" · ");
  const labels: Record<ReceiptLineKind, string> = {
    base: "Оплата доставки", "service-tip": "Чаевые за сервис", "show-tip": "Чаевые за показ",
    fine: "Штраф", "club-prize": "Приз клуба", "chapter-cost": "Расходы главы", "fine-waiver": "Невзысканный штраф", "club-cover": "Оплачено из бюджета клуба",
  };
  const lines = root.querySelector(".season-receipt-lines")!;
  const card = publishedCard(result.missionId);
  const rules = card?.mission.rules;
  const recipient = rules && "base" in rules ? [...rules.stops, ...(rules.routeStops?.stops ?? [])]
    .filter(stop => result.metrics.completedStops?.includes(stop.id) ?? true).map(stop => stop.recipient).join(", ") : undefined;
  const localSource = (kind: ReceiptLineKind, source: string): string => {
    if (kind === "base" || kind === "service-tip") return recipient ?? source;
    if (kind === "show-tip" && card && rules && "showZones" in rules) {
      const recipients = publishedCity(card.route.mapId)?.recipients;
      const payers = rules.showZones.map(zone => recipients?.[zone.payer] ?? zone.payer);
      return recipients?.[source] ?? [...new Set(payers)].join(", ");
    }
    if (kind === "club-prize") return "Клуб";
    if (kind === "fine" || kind === "fine-waiver") {
      if (source.startsWith("signal:")) return "Проезд на красный";
      if (source.startsWith("contact:") || source.startsWith("collision:")) return "Контакт";
    }
    return source;
  };
  for (const line of receipt.lines) {
    const row = document.createElement("li");
    row.textContent = `${labels[line.kind]}${options ? ` · ${localSource(line.kind, line.source)}` : ""} · ${line.kind === "club-cover" ? "Личный счёт 0 ₽" : `${line.amount.toLocaleString("ru-RU")} ₽`}`;
    lines.append(row);
  }
  const zero = receipt.zeroReason === "rewardClaimed" ? "Выплата за это задание уже получена. "
    : receipt.zeroReason === "unpaidLaunch" && options ? "Заезд без выплаты. " : "";
  appendCompetitionReport(root.querySelector("section")!, result);
  const balanceLabel = receipt.balanceAfter === undefined && options ? "Текущий баланс" : "Баланс";
  root.querySelector("[data-season-total]")!.textContent =
    `${zero}Итого ${receipt.walletDelta.toLocaleString("ru-RU")} ₽ · ${balanceLabel} ${(receipt.balanceAfter ?? balance).toLocaleString("ru-RU")} ₽`;
  showSeasonOperation(root, busy, error);
}
