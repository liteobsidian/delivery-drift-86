import { element } from "./elements";
import { getMissionAccess } from "../missions/campaign";
import type { SeasonProfile } from "../profile/model";
import type { PUBLISHED_CONTENT } from "../missions/content/registry";

// Line icons share a 24-unit grid and inherit focus, lock and selection colours.
const symbols = {
  delivery: "M3 7l9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4M12 11v11M7.5 5l9 4v4",
  sprint: "M5 22V3m0 1c6-4 9 4 16 0v11c-7 4-10-4-16 0M10 3v11m6-9v11M5 9c6-4 9 4 16 0",
  career: "M7 3h10v6a5 5 0 0 1-10 0zM7 5H3v2q0 5 5 5M17 5h4v2q0 5-5 5M12 14v6m-5 1h10",
  garage: "M2 9l10-6 10 6v12H2z M6 21V10h12v11M6 14h12M6 17.5h12",
  phone: "M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2z M10 5h4m-3 14h2",
  chat: "M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-8l-6 4v-5a3 3 0 0 1-1-2V7a3 3 0 0 1 3-3z M7 9h10M7 13h6",
  receipt: "M5 22V2l3 2 4-2 4 2 3-2v20l-3-2-4 2-4-2zM9 8h6M9 12h6M9 16h3",
  video: "M5 5h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM16 10l5-3v10l-5-3",
  engine: "M7 3h8m-4 0v4M2 9v8m0-4h3m0-6h10l3 3v2l4-2v9l-4-2v2H9l-4-4z M12 9l-2 4h4l-2 4",
  tires: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M9 3l2 2m4-2 2 3m4 3-2 2m2 4-3 2m-3 4-2-2m-4 2-2-3m-4-3 2-2M3 9l3-2",
  suspension: "M7 3h10M12 3v3m-5 2 10-2m-10 6 10-2m-10 6 10-2m-10 6 10-2m-5 1v3",
  mounts: "M4 3l6 6m4 6 6 6M3 7l5 5m8 0 5 5M21 7 7 21l-4-4L17 3z M9 11l4 4",
  body: "M2 11l3-1 2-5h10l2 5 3 1v7H2zM5 10h14M5 13l3 1m11-1-3 1M9 18l1-2h4l1 2M4 18v2h2v-2m12 0v2h2v-2",
  appearance: "M7 8h10v13H7zM9 8V5h6v3m-5-3V2h4v3M7 16l10-4m-10 7 10-4m0-12 4-1m-4 2 4 1",
  settings: "M3 6h9m5 0h4M3 12h3m5 0h10M3 18h11m5 0h2M12 4h5v4h-5zM6 10h5v4H6zM14 16h5v4h-5z",
  pin: "M12 22S4 14 4 10a8 8 0 1 1 16 0c0 4-8 12-8 12z M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  wallet: "M21 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h16zM21 12h-6v4h6",
  car: "M3 11l3-6h12l3 6v7H3z M3 11h18M6 14h2m8 0h2M5 18v2m14-2v2",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3",
  go: "M5 5l7 7-7 7M13 5l7 7-7 7",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2",
  tandem: "M3 21l5-5c4-4-2-6 2-10l3-3 M11 21l5-5c4-4-2-6 2-10l3-3",
  down: "m6 9 6 6 6-6",
  right: "M5 12h14m-7-7 7 7-7 7",
  play: "M6 4v16l13-8z",
  repeat: "M3 4v6h6M3 10a9 9 0 1 1 1 7",
  quit: "M12 4H4v16h8M9 12h12m-5-5 5 5-5 5",
  pause: "M9 4v16m6-16v16",
};

export function instrumentIcon(name: keyof typeof symbols) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "instrument-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", symbols[name]);
  svg.append(path);
  return svg;
}

export function cityProgress(city: (typeof PUBLISHED_CONTENT)[number], career: SeasonProfile["career"]) {
  const progress = element("span", "city-progress");
  const strip = element("span", "city-segments");
  strip.setAttribute("aria-hidden", "true");
  let completed = 0;
  for (const card of city.storyCards) {
    const access = getMissionAccess(career, card.mission.missionId).kind;
    if (access === "completed") completed++;
    strip.append(element("i", access));
  }
  progress.append(element("span", "", `Этапы · ${completed} / ${city.storyCards.length}`), strip);
  return progress;
}
