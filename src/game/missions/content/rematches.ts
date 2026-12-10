import { CHAPTERS } from "./manifest";

const routeSteps = [[5, 4], [2, 5], [5, 4], [2, 5], [5, 4], [2, 5]] as const;

export const REMATCHES = CHAPTERS.flatMap((chapter, index) => routeSteps[index].map((step, kind) => {
  const route = chapter.missions[step];
  return { id: `RM-${chapter.id}-${kind === 0 ? "SP" : "TD"}`, cityId: chapter.cityId,
    routeRef: route.id, rivalId: route.rivalId!, family: route.family };
}));
