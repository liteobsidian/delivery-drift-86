import { pilotDisplayName } from "../missions/content/manifest";
import { TICKS_PER_SECOND } from "../missions/delivery";
import type { RaceResult } from "../missions/types";
import type { ReplayRun, TandemPassReport } from "./competition-driving";
import type { ReplayPose, SprintParticipant, SprintState } from "./sprint";
import { correctionLimit, requiredDriftSeconds, type ContactVerdict } from "./tandem";

const labels: Record<string, string> = {
  destroyed: "Разбитый кузов", "missed-gate": "Пропущен створ", timeout: "Время вышло",
  "off-course": "Все колёса за границей трассы", spin: "Разворот", contact: "Виновный удар",
  "two-wheels-out": "Два колеса за границей", clipping: "Пропущена точка клиппинга",
  overtake: "Опережение ведущего", "rear-end": "Удар в заднюю часть", "crossed-line": "Пересечение коридора",
  "unexpected-brake": "Резкое торможение ведущего вне дуги", undetermined: "Инициатор не определён",
};
const sprintLine = (pilot: SprintParticipant) => pilot.dnf ? labels[pilot.dnf]
  : `${pilot.adjusted?.toFixed(3)} с${pilot.falseStart ? ` (${pilot.raw?.toFixed(3)} с + 2 с за фальстарт)` : ""}`;

function row(parent: HTMLElement, value: string): void {
  const item = document.createElement("li");
  item.textContent = value;
  parent.append(item);
}

function showReplay(parent: HTMLElement, runs: ReplayRun[], name: string): void {
  const details = document.createElement("details");
  const caption = document.createElement("summary");
  caption.textContent = "Траектории в протоколе";
  details.append(caption);
  const selector = document.createElement("select");
  selector.setAttribute("aria-label", "Запись проезда");
  for (const [index, run] of runs.entries()) {
    // Archived photo finishes and incident replays contain the pilot's former label.
    const label = run.label.replace(/( · (?:виновник )?)([^·]+)$/, (_, prefix: string, name: string) =>
      prefix + pilotDisplayName(name));
    selector.add(new Option(label, String(index)));
  }
  selector.value = String(runs.length - 1);
  const range = document.createElement("input");
  range.type = "range";
  range.min = "0";
  range.step = "any";
  range.setAttribute("aria-label", "Время на записи");
  const clock = document.createElement("output");
  const legend = document.createElement("p");
  legend.textContent = `Розовый · вы. Жёлтый · ${name}.`;
  const canvas = document.createElement("canvas");
  canvas.width = 450;
  canvas.height = 195;
  canvas.style.cssText = "width:100%;height:auto;max-width:450px;background:#151823;border-radius:8px";
  canvas.setAttribute("aria-label", "Траектории двух машин");
  const context = canvas.getContext("2d");
  details.append(selector, range, clock, canvas, legend);
  parent.append(details);

  const update = () => {
    if (!context) return;
    const run = runs[Number(selector.value)];
    const frameIndex = run.frames.findIndex(frame => frame.tick >= Number(range.value));
    const later = run.frames[frameIndex < 0 ? run.frames.length - 1 : frameIndex];
    const earlier = run.frames[Math.max(0, frameIndex - 1)] ?? later;
    const fraction = Math.max(0, Math.min(1, (Number(range.value) - earlier.tick) / Math.max(1e-8, later.tick - earlier.tick)));
    const points = run.frames.flatMap(frame => [frame.player, frame.rival]);
    if (run.marker) points.push({ ...run.marker, heading: 0 });
    const minX = Math.min(...points.map(point => point.x));
    const minZ = Math.min(...points.map(point => point.z));
    const width = Math.max(...points.map(point => point.x)) - minX;
    const height = Math.max(...points.map(point => point.z)) - minZ;
    const scale = Math.min((canvas.width - 30) / Math.max(10, width), (canvas.height - 30) / Math.max(10, height));
    const x = (n: number) => (canvas.width - width * scale) / 2 + (n - minX) * scale;
    const z = (n: number) => (canvas.height - height * scale) / 2 + (n - minZ) * scale;
    const interpolate = (a: ReplayPose, b: ReplayPose): ReplayPose => ({
      x: a.x + fraction * (b.x - a.x), z: a.z + fraction * (b.z - a.z),
      y: a.y + fraction * (b.y - a.y), heading: a.heading + fraction * (b.heading - a.heading),
    });
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (run.marker) {
      context.beginPath();
      context.arc(x(run.marker.x), z(run.marker.z), 3.5, 0, 2 * Math.PI);
      context.fillStyle = "#e9f4ff";
      context.fill();
    }
    for (const [pilot, color] of [["player", "#ff629f"], ["rival", "#ffca62"]] as const) {
      context.beginPath();
      for (const [index, frame] of run.frames.entries()) {
        const point = frame[pilot];
        if (index === 0) context.moveTo(x(point.x), z(point.z));
        else context.lineTo(x(point.x), z(point.z));
      }
      context.strokeStyle = color;
      context.globalAlpha = 0.45;
      context.stroke();
      context.globalAlpha = 1;
      const point = interpolate(earlier[pilot], later[pilot]);
      context.save();
      context.translate(x(point.x), z(point.z));
      context.rotate(-point.heading);
      context.fillStyle = color;
      context.fillRect(-3.2, -4.5, 6.4, 9);
      context.fillStyle = "#151823";
      context.fillRect(-2, 1, 4, 1.5);
      context.restore();
    }
    clock.textContent = `${(Number(range.value) / TICKS_PER_SECOND).toFixed(3)} с`;
  };
  const load = () => {
    const run = runs[Number(selector.value)];
    range.min = String(run.frames[0]?.tick ?? 0);
    range.max = String(run.frames.at(-1)?.tick ?? 0);
    range.value = String(run.focusTick ?? run.frames[0]?.tick ?? 0);
    update();
  };
  selector.addEventListener("change", load);
  range.addEventListener("input", update);
  load();
}

export function appendCompetitionReport(parent: HTMLElement, result: RaceResult): void {
  if (result.family === "delivery") return;
  const rival = pilotDisplayName(String(result.metrics.rivalName ?? "Соперник"));
  const list = document.createElement("ul");
  const sprint = result.metrics.sprint as SprintState | undefined;
  if (sprint) {
    row(list, `Вы · ${sprintLine(sprint.player)}`);
    row(list, `${rival} · ${sprintLine(sprint.rival)}`);
  }
  const pairs = result.metrics.tandem as TandemPassReport[][] | undefined;
  if (pairs) {
    const clubTarget = Number(result.metrics.clubTarget);
    for (const [index, pair] of pairs.entries()) {
      if (pair.length < 2) continue;
      const total = (pilot: "player" | "rival") => pair.reduce((sum, pass) => sum + pass[pilot].score, 0).toFixed(2);
      row(list, clubTarget ? `Зачёт клуба · ${total("player")} / ${clubTarget} очков`
        : `${index === 0 ? "Первая" : "Дополнительная"} пара · вы ${total("player")} · ${rival} ${total("rival")}`);
    }
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Оценки по ролям и дугам";
    details.append(summary);
    const breakdown = document.createElement("ul");
    for (const [pairIndex, pair] of pairs.entries()) for (const [passIndex, pass] of pair.entries()) {
      for (const pilot of ["player", "rival"] as const) {
        const score = pass[pilot];
        const rules = { relaxedChase: pilot === "player" && score.role === "chase" };
        const zoneLabels: Record<string, string> = {
          ...labels,
          straightened: `Выпрямление дольше ${correctionLimit(rules).toLocaleString("ru-RU")} с`,
          "insufficient-drift": `Меньше ${requiredDriftSeconds(rules).toLocaleString("ru-RU")} с непрерывного заноса`,
        };
        const zones = score.perZone.map((zone, arc) => {
          const notes = zone.faults.map(fault => zoneLabels[fault]).filter(Boolean);
          return `Дуга ${arc + 1} · ${zone.driftSeconds.toFixed(2)} с заноса${notes.length ? ` · ${notes.join(", ")}` : ""}`;
        });
        const contacts = score.contacts.map(contact => `${labels[contact.reason]}${contact.initiator
          ? ` · виновник ${contact.initiator === "player" ? "вы" : rival}` : ""}`);
        row(breakdown, [
          `${pairIndex ? "Доп. пара · " : ""}Проезд ${passIndex + 1} · ${pilot === "player" ? "Вы" : rival}`,
          `${score.role === "lead" ? "Ведущий" : "Преследующий"} ${score.score.toFixed(2)}`,
          ...score.faults.map(fault => labels[fault]), ...zones, ...contacts,
        ].filter(Boolean).join(" · "));
      }
    }
    const incidents = result.metrics.incidents as ContactVerdict[] | undefined;
    for (const contact of incidents ?? []) {
      row(breakdown, `Повтор из-за удара · ${labels[contact.reason]}${contact.initiator
        ? ` · виновник ${contact.initiator === "player" ? "вы" : rival}` : ""}`);
    }
    if (result.reason === "required-arcs") row(list, clubTarget ? "Зачти хотя бы одну дугу в каждом проезде."
      : "Зачти обе дуги ведущим и хотя бы одну в погоне.");
    if (result.reason === "undetermined-contact") row(breakdown, "Повторный спорный удар прервал матч.");
    details.append(breakdown);
    parent.append(list, details);
  } else parent.append(list);
  const replay = result.metrics.replay as ReplayRun[] | undefined;
  if (replay?.length) showReplay(parent, replay, rival);
}
