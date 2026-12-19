import { cityLayoutFor } from "./map-layouts";

const tokyoRing = cityLayoutFor("tokyo").roads.find(({ id }) => id === "drift-ring")!;
export const TOKYO_DRIFT = {
  start: { x: 44, z: -16, heading: 0 },
  line: tokyoRing.points.slice(0, 17),
  hint: "Разгонись до голубой линии, удержи занос по розовой дуге и выпрямись у золотой линии.",
};
