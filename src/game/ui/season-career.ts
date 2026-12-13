import { routeDiagram } from "../missions/route-diagram";
import { careerGoal } from "./season-career-rating";
import { instrumentIcon as icon } from "./instruments";
import { getMissionAccess } from "../missions/campaign";
import type { CityId } from "../missions/content/manifest";
import { PUBLISHED_CONTENT } from "../missions/content/registry";
import type { MissionFamily } from "../missions/types";
import { homeArt } from "../story/media";
import type { SeasonProfile } from "../profile/model";
import courtyardArt from "../../assets/ui/courtyard-dispatch.webp";
import { button, element, optionalImage } from "./elements";

const families: Record<MissionFamily, string> = { delivery: "Доставка", sprint: "Спринт", tandem: "Тандем" };

const cityArt = import.meta.glob<string>("../../assets/ui/career-*.webp", {
  query: "?url",
  import: "default",
  eager: true,
});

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

export interface CareerSelection {
  city: CityId;
  mission?: string;
}

export function renderSeasonCareer(
  root: HTMLElement,
  career: SeasonProfile["career"],
  selection: CareerSelection,
  actions: { back: () => void; open: (missionId: string, repeat: boolean) => void },
): (best: ReadonlyMap<string, number>) => void {
  let best: ReadonlyMap<string, number> = new Map();
  const page = element("section", "career-sheet");
  page.setAttribute("aria-labelledby", "career-title");
  const artwork = element("div", "career-image");
  const header = element("header", "season-heading");
  const back = button({ label: "К смене", action: actions.back });
  back.prepend(icon("back"));
  const heading = element("h1", "", "Карьера");
  heading.id = "career-title";
  const progress = element("span", "season-score");
  header.append(back, heading, progress);

  const cities = element("nav", "season-cities");
  cities.setAttribute("aria-label", "Города сезона");
  const stages = element("ol", "season-rounds");
  const preview = element("div", "season-course");
  const status = element("p", "shift-status");
  status.setAttribute("role", "status");
  const number = (n: number) => String(n).padStart(2, "0");
  const tabs = PUBLISHED_CONTENT.map((city, i) => {
    const tab = button({
      label: city.name,
      action: () => {
        if (city.cityId === selection.city) return;
        selection.city = city.cityId;
        selection.mission = undefined;
        updateCity();
      },
    });
    tab.prepend(element("span", "", number(i + 1)));
    cities.append(tab);
    return tab;
  });
  page.append(artwork, header, stages, preview, cities, status);
  root.style.display = "flex";
  root.replaceChildren(page);

  function updateCity() {
    const index = PUBLISHED_CONTENT.findIndex((entry) => entry.cityId === selection.city);
    const city = PUBLISHED_CONTENT[index];
    tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(i === index)));
    const fallback = city.cityId === "krasnodar" ? courtyardArt : homeArt(city.id);
    const art = optionalImage(cityArt[`../../assets/ui/career-${city.cityId}.webp`] ?? fallback, "", fallback);
    artwork.replaceChildren(...(art ? [art] : []));
    const cards = city.storyCards;
    const access = cards.map((card) => getMissionAccess(career, card.mission.missionId).kind);
    const complete = access.filter((kind) => kind === "completed").length;
    const cityName = element("div", "season-place");
    cityName.append(
      element("span", "", `Глава ${number(index + 1)}  /  ${number(tabs.length)}`),
      element("h2", "", city.name),
    );
    const map = element("div", "dispatch-diagram");
    const goal = element("p", "season-goal");
    preview.replaceChildren(cityName, map, goal);
    stages.replaceChildren();

    function select(i: number) {
      const current = cards[i];
      selection.mission = current.mission.missionId;
      for (const [j, line] of Array.from(stages.children).entries()) line.classList.toggle("current", i === j);
      map.replaceChildren(routeDiagram(current));
      goal.textContent = careerGoal(current);
    }

    cards.forEach((card, i) => {
      const id = card.mission.missionId;
      const repeat = access[i] === "completed";
      const locked = access[i] === "locked";
      const item = element("li");
      item.dataset.access = access[i];
      const label = locked ? "Закрыто" : repeat ? "Переиграть" : "К этапу";
      const row = button({
        label: "",
        disabled: locked,
        action: () => {
          select(i);
          actions.open(id, repeat);
        },
      });
      row.setAttribute("aria-label", `${label} · ${card.title}`);
      const family = element("span", "season-family");
      family.append(icon(card.mission.family), families[card.mission.family]);
      const name = element("span", "season-stop");
      name.append(family, element("strong", "", card.title));
      row.append(element("span", "season-index", number(i + 1)), name);
      if (repeat) {
        const stars = careerStarRow(best.get(id) ?? 1);
        stars.dataset.mission = id;
        row.append(stars);
      }
      const action = element("span", "season-open", locked ? "" : label);
      action.append(icon(locked ? "lock" : repeat ? "repeat" : "right"));
      row.append(action);
      if (!locked) {
        row.onfocus = () => select(i);
        row.onpointerenter = () => select(i);
      }
      item.append(row);
      stages.append(item);
    });
    const resume = cards.findIndex((c) => c.mission.missionId === selection.mission);
    const next = access.indexOf("available");
    select(resume >= 0 ? resume : next >= 0 ? next : Math.max(0, complete - 1));
    updateScore();

    function updateScore() {
      const stars = cards.reduce(
        (sum, c, i) => sum + (access[i] === "completed" ? (best.get(c.mission.missionId) ?? 1) : 0),
        0,
      );
      progress.replaceChildren(
        element("span", "", `Этапы  ${complete} / ${cards.length}`),
        element("b", "", `★  ${stars} / ${cards.length * 3}`),
      );
    }
    refreshScore = updateScore;
  }
  let refreshScore: () => void;
  updateCity();
  return (ratings) => {
    best = ratings;
    refreshScore();
    for (const row of stages.querySelectorAll<HTMLElement>(".career-stars")) {
      const stars = careerStarRow(best.get(row.dataset.mission!) ?? 1);
      stars.dataset.mission = row.dataset.mission;
      row.replaceWith(stars);
    }
  };
}
