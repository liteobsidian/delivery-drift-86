import { instrumentIcon } from "../ui/instruments";
import { careerGoal, careerStars } from "../ui/season-career-rating";
import { careerStarRow } from "../ui/season-career";
import { PILOTS } from "./content/manifest";
import { STARTER_CAR_ID } from "../garage/catalog";
import { publishedCity } from "./content/registry";
import { button, element, optionalImage } from "../ui/elements";
import { homeArt } from "../story/media";
import courtyardArt from "../../assets/ui/courtyard-dispatch.webp";
import { publishedCard } from "../ui/models";
import { appendCompetitionReport } from "../race/competition-report";
import type { ConfirmedReceipt } from "../profile/settlement";
import { TICKS_PER_SECOND } from "./delivery";
import { INTEGRATION_DELIVERY, SEASON_FIXTURE, type SeasonCard } from "./season-entry";
import type { AttemptAssistance, PointXZ, RaceResult, ReceiptLineKind } from "./types";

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

function routeDiagram(card: SeasonCard, startAt?: string): SVGSVGElement {
  const { route, mission } = card;
  const { competition } = route;
  const byId = new Map(route.gates?.map(gate => [gate.id, gate.center]));
  const links: { points: readonly PointXZ[]; alternative: boolean }[] = [];
  if (competition) {
    links.push({ points: competition.line, alternative: false });
    if (competition.family === "sprint" && competition.alternativeLine) {
      links.push({ points: competition.alternativeLine, alternative: true });
    }
  } else {
    const firstGates = startAt ? [startAt] : route.firstGates ?? [];
    const reachable = new Set(firstGates);
    const gates = route.gates ?? [];
    const pending = [...firstGates];
    while (pending.length) {
      const currentId = pending.pop();
      const current = gates.find(gate => gate.id === currentId);
      for (const id of current?.successors ?? []) if (!reachable.has(id)) {
        reachable.add(id);
        pending.push(id);
      }
    }
    for (const gate of gates) if (reachable.has(gate.id)) {
      gate.successors.forEach((id, index) => {
        const endpoint = byId.get(id);
        if (endpoint) links.push({ points: [gate.center, endpoint], alternative: index > 0 });
      });
    }
    firstGates.forEach((id, index) => {
      const first = byId.get(id);
      if (first) links.push({ points: [route.spawn, first], alternative: index > 0 });
    });
  }
  const stops = mission.family === "delivery" ? [...mission.rules.stops, ...(mission.rules.routeStops?.stops ?? [])] : [];
  for (const stop of stops) {
    const gateId = stop.requiredGates?.at(-1);
    const gate = gateId && byId.get(gateId);
    if (gate) links.push({ points: [gate, stop.bay], alternative: false });
  }
  const ends = stops.length ? stops.map(stop => stop.bay) : [competition?.line.at(-1) ?? route.spawn];
  const points = [route.spawn, ...links.flatMap(link => link.points), ...ends];
  const boundsFor = (coordinates: readonly PointXZ[]) => ({
    left: Math.min(...coordinates.map(point => point.x)), right: Math.max(...coordinates.map(point => point.x)),
    top: Math.min(...coordinates.map(point => point.z)), bottom: Math.max(...coordinates.map(point => point.z)),
  });
  const unrotated = boundsFor(points);
  const rotate = (unrotated.bottom - unrotated.top) > 1.65 * (unrotated.right - unrotated.left);
  const orient = (point: PointXZ) => rotate ? { x: -point.z, z: point.x } : point;
  const bounds = boundsFor(points.map(orient));
  const scale = Math.min(196 / Math.max(1, bounds.right - bounds.left), 102 / Math.max(1, bounds.bottom - bounds.top));
  const project = (point: PointXZ) => {
    const { x, z } = orient(point);
    return [
      115 + (x - (bounds.left + bounds.right) / 2) * scale,
      65 + (z - (bounds.top + bounds.bottom) / 2) * scale,
    ];
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 230 130");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Схема контрольных точек. Круг обозначает старт, квадраты — точки назначения.");
  const mark = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    svg.append(node);
  };
  for (const road of publishedCity(route.mapId)?.layout.roads ?? []) mark("polyline", {
    points: road.points.map(point => project(point).join(",")).join(" "),
    class: "dispatch-roads",
  });
  for (const link of links) mark("polyline", {
    points: link.points.map(point => project(point).join(",")).join(" "),
    class: link.alternative ? "dispatch-alternative" : "dispatch-path",
  });
  const [x, y] = project(route.spawn);
  mark("circle", { cx: String(x), cy: String(y), r: "4", class: "dispatch-spawn" });
  ends.forEach(endpoint => {
    const [ex, ey] = project(endpoint);
    mark("rect", { x: String(ex - 4), y: String(ey - 4), width: "8", height: "8", class: "dispatch-destination" });
  });
  mark("path", {
    d: rotate ? "M 211,13 h 10 m -6,-3 6,3 -6,3" : "M 216,18 v -10 m -3,6 3,-6 3,6",
    class: "dispatch-north",
  });
  const north = document.createElementNS(svg.namespaceURI, "text");
  north.setAttribute("x", "211");
  north.setAttribute("y", "27");
  north.setAttribute("class", "dispatch-north-label");
  north.textContent = "С";
  svg.append(north);
  return svg;
}

export function renderSeasonBrief(root: HTMLElement, card: SeasonCard, busy: boolean, error: string, options?: BriefOptions): void {
  const { rules } = card.mission;
  root.style.display = "flex";
  root.innerHTML = `<section class="${options ? "shift-panel shift-brief dispatch-brief" : "panel"}" aria-labelledby="season-brief-title">
    ${options ? '<header><p class="shift-context" data-brief-context></p><h2 id="season-brief-title"></h2></header><div class="dispatch-brief-grid"><div class="dispatch-brief-info"><div class="dispatch-brief-photo"></div>' : '<h2 id="season-brief-title"></h2>'}
    <p data-season-description></p>
    <p data-season-rules ${options ? "hidden" : ""}></p>
    ${options ? '<p data-brief-car></p><ul class="dispatch-driving-notes"></ul></div><div class="dispatch-route"><div class="dispatch-route-head"><span>Схема маршрута</span><span data-brief-city></span></div><div class="dispatch-diagram"></div><ul class="shift-brief-conditions"></ul><dl class="dispatch-stats"></dl></div></div>' : ""}
    <label class="shift-assistance" data-brief-assistance hidden>
      <input type="checkbox" name="season-assistance">
      <span></span>
    </label>
    <p role="status" data-season-status></p>
    <div class="shift-actions">
      <button type="button" class="btn" data-a="back">${options ? "Назад" : "К заданиям"}</button>
      ${options?.garage ? '<button type="button" class="btn" data-a="season-garage">Гараж</button>' : ""}
      <button type="button" class="btn primary" data-a="season-start">${options ? "На старт" : "Начать заезд"}</button>
    </div>
  </section>`;
  root.querySelector("#season-brief-title")!.textContent = card.title;
  root.querySelector("[data-season-description]")!.textContent = card.description;
  root.querySelector("[data-season-rules]")!.textContent = `${rules.timeLimit} с · ${"base" in rules
    ? `${rules.base.toLocaleString("ru-RU")} ₽ · ${rules.stops.map(stop => stop.recipient).join(", ")}`
    : `${rules.prize.toLocaleString("ru-RU")} ₽ · ${rules.rival}`}`;
  if (options) {
    root.querySelector('[data-a="season-start"]')!.append(instrumentIcon("go"));
    root.querySelector('[data-a="back"]')!.prepend(instrumentIcon("back"));
    const competition = card.route.competition;
    const time = competition?.family === "tandem" ? `${competition.roleTimeLimit} с на проезд` : `${Math.round(rules.timeLimit)} с`;
    const conditions = root.querySelector(".shift-brief-conditions")!;
    const stats = root.querySelector(".dispatch-stats")!;
    const notes = root.querySelector(".dispatch-driving-notes")!;
    const assistance = root.querySelector("[data-brief-assistance]")!;
    notes.after(assistance);
    const city = publishedCity(card.route.mapId);
    root.querySelector("[data-brief-city]")!.textContent = city?.name ?? "";
    const art = optionalImage(card.route.mapId === "krasnodar" ? courtyardArt : city && homeArt(city.id), "dispatch-route-art");
    if (art) {
      const photo = root.querySelector(".dispatch-brief-photo")!;
      photo.append(art);
      if (card.mission.missionId !== "K01") {
        photo.classList.add("dispatch-route-photo");
        root.querySelector(".dispatch-brief > header")!.append(photo);
      }
    }
    const diagram = root.querySelector(".dispatch-diagram")!;
    diagram.append(routeDiagram(card));
    const firstGates = card.route.firstGates ?? [];
    const crossing = card.route.crossingAlternatives;
    const branches: readonly (readonly [string, string])[] = crossing && firstGates.includes(crossing.level) && firstGates.includes(crossing.bypass)
      ? [["Прямой", crossing.level], ["Объезд", crossing.bypass]]
      : firstGates.includes("k-yard-turn") && firstGates.includes("k-avenue-signal")
        ? [["Дворы", "k-yard-turn"], ["Проспект", "k-avenue-signal"]]
        : [];
    if (branches.length) {
      const choices = element("div", "dispatch-route-options");
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-label", "Предпросмотр маршрута");
      for (const [label, gate] of [["Оба пути", undefined], ...branches] as const) {
        const option = button({ label, action: () => {
          for (const control of choices.children) control.setAttribute("aria-pressed", String(control === option));
          diagram.replaceChildren(routeDiagram(card, gate));
        } });
        option.setAttribute("aria-pressed", String(!gate));
        choices.append(option);
      }
      diagram.before(choices);
    }
    const stat = (title: string, value: string) => {
      const metric = element("div");
      metric.append(element("dt", "", title), element("dd", "", value));
      stats.append(metric);
    };
    stat(competition?.family === "tandem" ? "На проезд" : "Лимит", time.replace(" на проезд", ""));
    root.querySelector("[data-brief-context]")!.textContent = `${card.mission.missionId} · ${card.mission.family === "delivery" ? "Работа" : "Клуб"}`;
    const localGarage = publishedCity(card.route.mapId)?.trafficSide === "left";
    const source = localGarage && options.carId
      ? options.carId === STARTER_CAR_ID ? " · доставлена клубом" : " · местный экземпляр с твоими настройками"
      : "";
        const vehicle = root.querySelector("[data-brief-car]")!;
    vehicle.textContent = `Машина · ${options.car}`;
    if (source) vehicle.append(element("small", "", source));
    const lines: string[] = [];
    const drivingNotes: string[] = [];
    if ("base" in rules) {
      root.querySelector("[data-season-rules]")!.textContent = `${time} · ${rules.base.toLocaleString("ru-RU")} ₽ за приёмку`;
      stat("Груз от", `${Math.round(rules.minimumCargo * 100)}%`);
      stat("За приёмку", `${rules.base.toLocaleString("ru-RU")} ₽`);
      for (const stop of rules.stops) lines.push(`${stop.recipient} · ${stop.holdSeconds.toLocaleString("ru-RU")} с`);
      if (rules.routeStops) lines.push(...rules.routeStops.stops.map(stop => `Альтернатива · ${stop.recipient} · остановка ${stop.holdSeconds.toLocaleString("ru-RU")} с`));
      if (crossing && !branches.length) drivingNotes.push("На развилке два пути: прямой и объезд.");
      if (rules.optionalSector) drivingNotes.push(
        `Добровольный сектор · ${rules.optionalSector.timeLimit} с · груз от ${Math.round(rules.optionalSector.minimumCargo * 100)}% · запись в журнале`);
      drivingNotes.push("В жёлтой зоне держи тормоз до приёмки.");
      if (rules.showZones.length) drivingNotes.push("Добровольный показ по дуге. Чаевые после приёмки.");
    } else {
      root.querySelector("[data-season-rules]")!.textContent = `${rules.rival} · ${time}`;
      stat("Приз клуба", `${rules.prize.toLocaleString("ru-RU")} ₽`);
      stat("Соперник", rules.rival);
      if (competition?.family === "tandem" && competition.clubTarget) {
        stat("Зачёт клуба", `${competition.clubTarget} очков`);
        drivingNotes.push("По одной дуге в заносе за проезд. В повороте держи газ и ручник.");
      } else {
        drivingNotes.push(competition?.family === "tandem"
          ? "Два проезда со сменой ролей. В погоне держись за ведущим и пройди в заносе хотя бы одну дугу."
          : "Проезжай створы по порядку. Итоговое время учитывает штрафы, результат подтверждается после обоих финишей.");
      }
    }
    showBriefAssistance(root, options.assistance, options.aidSelected ?? false);
    if (options.reply) root.querySelector(".dispatch-brief-info")!.append(element("p", "dispatch-reply", options.reply));
    for (const text of lines) conditions.append(element("li", "", text));
    for (const text of drivingNotes) notes.append(element("li", "", text));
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
  if (!status) return;
  status.textContent = message;
  for (const control of root.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, [name=season-assistance]")) {
    control.disabled = busy;
  }
}

export function renderSeasonPaused(root: HTMLElement, busy: boolean, error: string, season = false, touch = false): void {
  root.style.display = "flex";
  root.innerHTML = `<section class="${season ? "shift-panel shift-pause" : "panel"}" aria-labelledby="season-pause-title">
    <h2 id="season-pause-title">Пауза</h2>
    ${season ? '<p class="pause-help"></p>' : ""}
    <p role="status" data-season-status></p>
    <button type="button" class="btn primary" data-a="resume">Продолжить</button>
    <button type="button" class="btn" data-a="retry">Заново</button>
    ${season ? '<button type="button" class="btn" data-a="season-settings">Настройки</button>' : ""}
    <button type="button" class="btn" data-a="quit">Отменить заезд</button>
  </section>`;
  if (season) {
    const icons = ["play", "repeat", "settings", "quit"] as const;
    root.querySelectorAll(".shift-pause button").forEach((button, i) => button.prepend(instrumentIcon(icons[i])));
    root.querySelector("#season-pause-title")!.prepend(instrumentIcon("pause"));
    const help = root.querySelector(".pause-help")!;
    if (touch) {
      help.textContent = "Джойстик вверх — газ, в стороны — руль. Вниз — торможение и задний ход. Для приёмки держи педаль «Тормоз».";
    } else {
      const bindings = [
        ["W / ↑", "Газ"], ["A / D или ← / →", "Руль"], ["S / ↓", "Тормоз"],
        ["S / ↓", "Повторно после остановки — задний ход"], ["Пробел", "Ручник"],
        ["Shift", "Нитро при разгоне вперёд"], ["Esc", "Пауза"],
      ];
      for (const [key, description] of bindings) {
        const row = element("span");
        row.append(element("kbd", "", key), " " + description);
        help.append(row);
      }
    }
  }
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

function receiptPages(list: Element, size: number): void {
  if (list.children.length <= size) return;
  let index = 0;
  const count = Math.ceil(list.children.length / size);
  const number = element("span", "dispatch-page-count");
  number.setAttribute("aria-live", "polite");
  const controls = element("nav", "dispatch-pagination");
  controls.setAttribute("aria-label", "Страницы квитанции");
  const previous = button({ label: "←", action: () => { if (index > 0) { index--; update(); } } });
  const next = button({ label: "→", action: () => { if (index + 1 < count) { index++; update(); } } });
  previous.setAttribute("aria-label", "Предыдущая страница");
  next.setAttribute("aria-label", "Следующая страница");
  function update() {
    number.textContent = `${index + 1} / ${count}`;
    previous.setAttribute("aria-disabled", String(index === 0));
    next.setAttribute("aria-disabled", String(index + 1 === count));
    Array.from(list.children).forEach((item, position) => {
      (item as HTMLElement).hidden = Math.floor(position / size) !== index;
    });
  }
  controls.append(previous, number, next);
  list.after(controls);
  update();
}

interface ResultOptions { next: boolean; fromPhone: boolean; fromCareer: boolean; canSeeBoards: boolean; school?: boolean; careerCard?: SeasonCard }

export function renderSeasonResult(root: HTMLElement, result: RaceResult, receipt: ConfirmedReceipt, balance: number, repeatable: boolean, busy: boolean, error: string, options?: ResultOptions): void {
  root.style.display = "flex";
  root.innerHTML = `<section class="${options ? "shift-panel shift-receipt dispatch-receipt" : "panel"}" aria-labelledby="season-result-title" data-season-receipt>
    ${options ? '<p class="shift-context">Квитанция подтверждена</p>' : ""}
    ${options ? '<div class="dispatch-result-grid"><header>' : ""}
    <h2 id="season-result-title"></h2>
    <p data-season-result-summary></p>
    ${options ? '<p data-season-total></p></header><div class="dispatch-result-ledger"><div class="shift-context dispatch-ledger-label">Начисления</div>' : ""}
    <ul class="season-receipt-lines"></ul>
    ${options ? '</div></div>' : '<p data-season-total></p>'}
    <p role="status" data-season-status></p>
    <div class="shift-actions">
      ${options?.next ? `<button type="button" class="btn primary" data-a="season-next">${result.missionId === "T06" ? "К эпилогу" : "Продолжить смену"}</button>` : ""}
      ${repeatable ? `<button type="button" class="btn${options?.next ? "" : " primary"}" data-a="season-repeat">Повторить заезд</button>` : ""}
      ${options?.school ? '<button type="button" class="btn" data-a="season-school">Подходящее упражнение</button>' : ""}
      ${options?.canSeeBoards ? '<button type="button" class="btn" data-a="season-work">Работа</button><button type="button" class="btn" data-a="season-club">Клуб</button><button type="button" class="btn" data-a="season-phone">Телефон</button>' : ""}
      <button type="button" class="btn" data-a="quit">${options?.fromPhone ? "К квитанциям" : options?.fromCareer ? "К карьере" : options ? "К смене" : "К заданиям"}</button>
    </div>
  </section>`;
  if (options) {
    root.querySelector<HTMLElement>(".dispatch-receipt")!.dataset.outcome = result.status;
    root.querySelector(".dispatch-receipt > .shift-context")!.prepend(instrumentIcon("sprint"));
  }
  const statusLabels = { completed: "Заказ принят", won: "Победа", tied: "Ничья", lost: "Поражение", failed: "Сход" } as const;
  const reasons: Record<string, string> = {
    destroyed: "Машина уничтожена", flooded: "Машина затонула", timeout: "Время вышло",
    "item-integrity": "Обязательное место повреждено", "cargo-integrity": "Груз не прошёл приёмку",
  };
  root.querySelector("#season-result-title")!.textContent = result.metrics.clubTarget && result.status === "won"
    ? "Зачёт" : statusLabels[result.status];
  if (options?.careerCard) {
    const score = careerStars(options.careerCard, result);
    const rating = element("div", "career-result-stars");
    rating.append(careerStarRow(score));
    if (score > 0 && score < 3) {
      rating.append(element("p", "", result.assistance === "calmer-pace"
        ? "Для 3 звёзд — обычный темп соперника"
        : careerGoal(options.careerCard)));
    }
    root.querySelector("#season-result-title")!.after(rating);
  }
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
    const amount = line.kind === "club-cover" ? "Личный счёт 0 ₽" : `${line.amount.toLocaleString("ru-RU")} ₽`;
    const title = labels[line.kind] + (options ? ` · ${localSource(line.kind, line.source)}` : "");
    if (options) row.append(element("span", "", title), element("strong", "", amount));
    else row.textContent = `${title} · ${amount}`;
    if (line.amount < 0) row.classList.add("deduction");
    lines.append(row);
  }
  const zero = receipt.zeroReason === "rewardClaimed" ? "Выплата за это задание уже получена. "
    : receipt.zeroReason === "unpaidLaunch" && options ? "Заезд без выплаты. " : "";
  if (options) {
    if (!lines.childElementCount) lines.append(element("li", "", "Начислений нет"));
    receiptPages(lines, 3);
    if (result.family !== "delivery") {
      const ledger = root.querySelector<HTMLElement>(".dispatch-result-ledger")!;
      ledger.querySelector(".dispatch-ledger-label")?.remove();
      const entries = Array.from(ledger.children) as HTMLElement[];
      const report = element("div", "dispatch-result-report");
      const navigate = (showReport: boolean) => {
        for (const entry of entries) entry.hidden = showReport;
        report.hidden = !showReport;
        if (!showReport) report.querySelectorAll("details[open]").forEach(details => details.removeAttribute("open"));
        payments.setAttribute("aria-pressed", String(!showReport));
        protocol.setAttribute("aria-pressed", String(showReport));
      };
      const payments = button({ label: "Начисления", action: () => navigate(false) });
      const protocol = button({ label: "Протокол", action: () => navigate(true) });
      const tabs = element("div", "dispatch-ledger-tabs");
      tabs.setAttribute("role", "group");
      tabs.setAttribute("aria-label", "Сведения о результате");
      tabs.append(payments, protocol);
      ledger.prepend(tabs);
      ledger.append(report);
      appendCompetitionReport(report, result);
      report.querySelectorAll("details").forEach(details => { details.name = "race-protocol"; });
      report.querySelectorAll("details > ul").forEach(list => receiptPages(list, 1));
      navigate(false);
    }
  } else appendCompetitionReport(root.querySelector("section")!, result);
  const balanceLabel = receipt.balanceAfter === undefined && options ? "Текущий баланс" : "Баланс";
  root.querySelector("[data-season-total]")!.textContent =
    `${zero}Итого ${receipt.walletDelta.toLocaleString("ru-RU")} ₽ · ${balanceLabel} ${(receipt.balanceAfter ?? balance).toLocaleString("ru-RU")} ₽`;
  showSeasonOperation(root, busy, error);
}
