import { CHAPTERS, type CityId } from "./manifest";

const cargoFamilies = ["O", "F", "M", "S"] as const;
const pathVariants = ["A", "B"] as const;
const showSteps = [1, 1, 0, 0, 0, 0] as const;

export const FREE_TEMPLATES = CHAPTERS.flatMap((chapter, chapterIndex) =>
  cargoFamilies.flatMap((cargoFamily, cargoIndex) => pathVariants.map(pathVariant => {
    const routeStep = [0, 1, 3, showSteps[chapterIndex]][cargoIndex];
    const route = chapter.missions[routeStep];
    return { id: `FW-${chapter.id}-${cargoFamily}${pathVariant}`, cityId: chapter.cityId,
      cargoFamily, pathVariant, routeRef: route.id };
  })));

export interface FreeOffer {
  offerId: string;
  templateId: string;
  cityId: CityId;
  state: "offered" | "accepted" | "completed" | "abandoned";
  rewardKey: string;
  launch: "free" | "rematch";
}
