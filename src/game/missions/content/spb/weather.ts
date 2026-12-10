import { wetRoadPatch as patch } from "../../../wet-road-visuals";
import { SPB_ROADS as roads } from "./layout";

export const SPB_WET_PATCHES = [
  patch(roads.northRamp, 2, 0.52, 4.4, -1.5),
  patch(roads.printQuay, 2, 0.44, 3.2, 3),
  patch(roads.sprint, 3, 0.65, 4.8, -5.5),
  patch(roads.sprint, 4, 0.54, 4.8, -5.5),
  patch(roads.sprint, 8, 0.64, 5, -5.7),
  patch(roads.tandem, 4, 0.55, 3.9, 0.4),
  patch(roads.tandem, 9, 0.42, 3.4, -0.5),
  patch(roads.final, 4, 0.47, 4.6, 0.65),
  patch(roads.final, 10, 0.46, 4.3, -0.7),
];
