import { getMissionAccess } from "../missions/campaign";
import type { CityId } from "../missions/content/manifest";
import { PUBLISHED_CONTENT } from "../missions/content/registry";
import type { MissionFamily } from "../missions/types";
import { homeArt } from "../story/media";
import type { SeasonProfile } from "../profile/model";
import courtyardArt from "../../assets/ui/courtyard-dispatch.webp";
import { button, element, optionalImage } from "./elements";

const symbols = {
  delivery: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10 M7.5 5l9 4",
  sprint: "M5 22V3 M5 4c5-4 9 4 15 0v11c-6 4-10-4-15 0 M10 3v10 M15 5v10 M5 9c5-4 9 4 15 0",
  tandem: "M3 21l5-5c4-4-2-6 2-10l3-3 M11 21l5-5c4-4-2-6 2-10l3-3",
  lock: "M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v10H5z M12 15v2",
  repeat: "M4 10a8 8 0 1 1 1 8 M4 4v6h6",
  down: "m6 9 6 6 6-6",
  left: "M19 12H5m7-7-7 7 7 7",
  right: "M5 12h14m-7-7 7 7-7 7",
} as const;
const families: Record<MissionFamily, string> = { delivery: "Доставка", sprint: "Спринт", tandem: "Тандем" };
const perPage = 3;
const cityArt = import.meta.glob<string>("../../assets/ui/career-*.webp", { query: "?url", import: "default", eager: true });

function icon(symbol: keyof typeof symbols): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", symbols[symbol]);
  svg.append(path);
  return svg;
}

export function careerStarRow(count: number): HTMLElement {
  const stars = element("span", "career-stars");
  stars.setAttribute("role", "img");
  stars.setAttribute("aria-label", `Звёзды: ${count} из 3`);
  for (let index = 0; index < 3; index++) {
    const star = element("span", index < count ? "earned" : "", "★");
    star.setAttribute("aria-hidden", "true");
    stars.append(star);
  }
  return stars;
}

export interface CareerSelection { city: CityId; page: number }

export function renderSeasonCareer(
  root: HTMLElement, career: SeasonProfile["career"], selection: CareerSelection,
  actions: { back: () => void; open: (missionId: string, repeat: boolean) => void },
): (best: ReadonlyMap<string, number>) => void {
  let best: ReadonlyMap<string, number> = new Map();
  const page = element("section", "career-sheet");
  page.setAttribute("aria-labelledby", "career-title");
  const cover = element("div", "career-cover");
  const artwork = element("div", "career-image");
  const back = button({ label: "К смене", action: actions.back });
  back.classList.add("career-back");
  back.prepend(icon("left"));
  const cityPicker = element("div", "career-city-picker");
  const heading = element("h1", "", "Карьера");
  heading.id = "career-title";
  const selector = element("select", "career-city-select");
  selector.setAttribute("aria-label", "Город");
  for (const city of PUBLISHED_CONTENT) {
    const option = element("option", "", city.name);
    option.value = city.cityId;
    selector.append(option);
  }
  selector.value = selection.city;
  selector.onchange = () => {
    const city = PUBLISHED_CONTENT.find(entry => entry.cityId === selector.value);
    if (!city) return;
    selection.city = city.cityId;
    selection.page = 0;
    updateCity();
  };
  cityPicker.append(selector, icon("down"));
  cover.append(artwork, back, cityPicker);

  const route = element("div", "career-route");
  const stages = element("ul", "career-stages");
  const footer = element("footer", "career-footer");
  const pager = element("nav", "career-pagination");
  pager.setAttribute("aria-label", "Страницы этапов");
  const count = element("span", "career-page-count");
  count.setAttribute("aria-live", "polite");
  const previous = button({ label: "", action: () => move(-1) });
  previous.setAttribute("aria-label", "Предыдущая страница");
  previous.append(icon("left"));
  const next = button({ label: "", action: () => move(1) });
  next.setAttribute("aria-label", "Следующая страница");
  next.append(icon("right"));
  pager.append(previous, count, next);
  footer.append(pager);
  const status = element("p", "shift-status");
  status.setAttribute("role", "status");
  route.append(heading, stages, footer, status);
  page.append(cover, route);
  root.style.display = "flex";
  root.replaceChildren(page);

  function move(offset: number) {
    selection.page += offset;
    updateStages();
    const [requested, other] = offset > 0 ? [next, previous] : [previous, next];
    (requested.disabled ? other : requested).focus({ preventScroll: true });
  }
  function updateCity() {
    const city = PUBLISHED_CONTENT.find(entry => entry.cityId === selection.city)!;
    const fallback = city.cityId === "krasnodar" ? courtyardArt : homeArt(city.id);
    const art = optionalImage(cityArt[`../../assets/ui/career-${city.cityId}.webp`] ?? fallback, "", fallback);
    artwork.replaceChildren(...(art ? [art] : []));
    updateStages();
  }
  function updateStages() {
    const city = PUBLISHED_CONTENT.find(entry => entry.cityId === selection.city)!;
    const pages = Math.ceil(city.storyCards.length / perPage);
    const start = selection.page * perPage;
    previous.disabled = selection.page === 0;
    next.disabled = selection.page === pages - 1;
    count.textContent = `${selection.page + 1} / ${pages}`;
    stages.replaceChildren();
    for (const [index, card] of city.storyCards.slice(start, start + perPage).entries()) {
      const id = card.mission.missionId;
      const access = getMissionAccess(career, id).kind;
      const type = families[card.mission.family];
      const step = element("span", "career-step", String(start + index + 1).padStart(2, "0"));
      step.setAttribute("aria-hidden", "true");
      const details = element("div", "career-details");
      const family = element("div", "career-type");
      family.append(icon(card.mission.family), element("span", "", type));
      const title = element("h2", "", card.title);
      const stars = careerStarRow(access === "completed" ? best.get(id) ?? 1 : 0);
      stars.dataset.mission = id;
      details.append(family, title, stars);
      const row = element("li", "career-stage");
      row.dataset.access = access;
      row.append(step, details);
      if (access === "locked") {
        const lock = element("span", "career-locked");
        lock.setAttribute("role", "img");
        lock.setAttribute("aria-label", "Закрыто");
        lock.append(icon("lock"), element("span", "", "Закрыто"));
        row.append(lock);
      } else {
        const repeat = access === "completed";
        const action = button({ label: repeat ? "Переиграть" : "К этапу", action: () => actions.open(id, repeat) });
        action.setAttribute("aria-label", `${action.textContent} · ${card.title}`);
        if (repeat) action.prepend(icon("repeat"));
        else action.append(icon("right"));
        row.append(action);
      }
      stages.append(row);
    }
  }
  updateCity();
  return ratings => {
    best = ratings;
    for (const row of stages.querySelectorAll<HTMLElement>('[data-access="completed"] .career-stars')) {
      const stars = careerStarRow(best.get(row.dataset.mission!) ?? 1);
      stars.dataset.mission = row.dataset.mission;
      row.replaceWith(stars);
    }
  };
}
