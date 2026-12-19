import type { SeasonCard } from "../missions/season-entry";
import { element } from "./elements";
import { instrumentIcon } from "./instruments";

export function nextRun(wrecked: boolean, card?: SeasonCard) {
  const label = element("p", "shift-context");
  if (wrecked || !card) {
    label.textContent = wrecked ? "Нужен ремонт" : "Следующий выезд";
    return label;
  }
  const { family, rules } = card.mission;
  const names = { delivery: "Доставка", sprint: "Спринт", tandem: "Тандем" };
  const pay = "base" in rules ? rules.base : rules.prize;
  label.append(instrumentIcon(family), names[family]);
  if (pay > 0) label.append(element("span", "shift-reward", pay.toLocaleString("ru-RU") + " ₽"));
  return label;
}

// Both sizes of the courtyard plate use the same crop. Keep the lamp
// coordinates inside that plate even when a phone resizes its browser bars.
export function homeScene(art: HTMLImageElement, courtyard?: string) {
  const scene = element("div", "shift-panorama");
  scene.append(art);
  if (!courtyard) return scene;

  const lights = element("button", "courtyard-lights");
  lights.type = "button";
  lights.setAttribute("aria-label", "Фары во дворе");
  lights.setAttribute("aria-pressed", "true");
  lights.onclick = () => {
    lights.setAttribute("aria-pressed", String(lights.getAttribute("aria-pressed") !== "true"));
  };
  lights.append(element("i", "lamp-near"), element("i", "lamp-far"));
  const breeze = element("div", "courtyard-breeze");
  breeze.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 4; i++) breeze.append(element("i", ""));
  scene.append(lights, breeze);
  const sync = () => {
    const ready = art.naturalWidth > 0 && art.src === new URL(courtyard, document.baseURI).href;
    lights.hidden = !ready;
    scene.classList.toggle("courtyard-lit", ready);
  };
  art.addEventListener("load", sync);
  art.addEventListener("error", sync);
  sync();
  return scene;
}
