import type { MissionFamily } from "../types";

const chapters = [
  ["K", "krasnodar", "Краснодар", "right", ["kirill", "timur", "kirill"]],
  ["S", "sochi", "Сочи", "right", ["nika", "nika", "kirill"]],
  ["Q", "kazan", "Казань", "right", ["rustam", "rustam", "kirill"]],
  ["P", "spb", "Петербург", "right", ["vera", "vera", "kirill"]],
  ["Y", "yokohama", "Ёкохама", "left", ["ken", "mika", "ken"]],
  ["T", "tokyo", "Токио", "left", ["kirill", "kirill", "mika"]],
] as const;

export const PILOTS = { kirill: "Кирилл", timur: "Тимур", nika: "Ника", rustam: "Рустам", vera: "Вера", ken: "Кэн", mika: "Мика" } as const;

export type CityId = typeof chapters[number][1];

const storyTitles = {
  K: ["До открытия", "Коробка без шума", "Свет над боксами", "Сцена на месте", "Держи линию", "До ворот мастерской"],
  S: ["На верхнюю террасу", "В сухой кейс", "Вниз на равных", "Пульт к проверке", "Дуга через полку", "Оставь окно"],
  Q: ["Утренний ряд", "Шлагбаум", "Две траектории", "Двадцать две секунды", "Два конца дуги", "Отсечка ночью"],
  P: ["Западный съезд", "Два экземпляра", "Вода по краю", "До выдачи пропусков", "Между золотыми линиями", "Полная запись"],
  Y: ["Из бокса на причал", "Кадр до сборки", "Портовая прямая", "Перед сменой крана", "Одна геометрия", "У склада, на выходе"],
  T: ["Успеть к открытию", "Защитные шлемы", "Быстрая сторона кольца", "Последняя поставка", "Не скрывать выход", "Смена закончена"],
} as const;

export const CHAPTERS = chapters.map(([id, cityId, name, trafficSide, rivals], index) => {
  const families: MissionFamily[] = ["delivery", "delivery", "sprint", "delivery", "tandem", index % 2 ? "tandem" : "sprint"];
  return {
    id, cityId, name, trafficSide, rivals, livingCost: 4000 + 1000 * index,
    scenes: [`${id}-A`, `${id}-B`, `${id}-C`, `${id}-D`] as const,
    missions: families.map((family, step) => ({
      id: `${id}0${step + 1}`, title: storyTitles[id][step], cityId, family, step, chapter: index,
      rivalId: step === 2 ? rivals[0] : step === 4 ? rivals[1] : step === 5 ? rivals[2] : undefined,
    })),
  };
});

export const STORY_MISSIONS = CHAPTERS.flatMap(chapter => chapter.missions);
export const STORY_BY_ID = new Map(STORY_MISSIONS.map(mission => [mission.id, mission]));
