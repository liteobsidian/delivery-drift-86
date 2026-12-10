import { Car } from "../car";
import { DT, speedKmh } from "../config";
import { SeasonDriving } from "../missions/season-driving";
import type { Traffic } from "../traffic";
import type { CarSpec, HeroModelKey } from "../types";
import { COAST } from "../vehicle/drive-command";
import type { World } from "../world";

export const GARAGE_ROLES: Record<HeroModelKey, string> = {
  vaz2107turbo: "Рабочая заднеприводная машина для узких дневных доставок и учебных дуг.",
  ae86: "Лёгкое купе для чистой перекладки и точного повторения линии лидера.",
  silvia: "Шасси для долгого управляемого заноса на связках двух поворотов.",
  "350z": "Тяга на выходе из широкой дуги и запас скорости на портовом спринте.",
  subaru: "Полный привод для мокрых участков, выезда из медленных поворотов и рабочей смены.",
  rx7: "Лёгкий передок для быстрой смены направления и точного входа в узкий створ.",
  r32: "Полноприводный спринтер для уверенного разгона на выходе из медленной шпильки.",
  evo: "Плотная траектория в мокрой шикане и устойчивость на неровной рабочей дороге.",
  supra: "Большая тяга на длинном прямом участке, перед шпилькой нужен запас на торможение.",
  r34: "Темп на длинных спринтах со сменой рядов и выходом из скоростных поворотов.",
  "supra-a90": "Резкий разгон между воротами с запасом на коррекцию линии перед выходом.",
  "m4-g82": "Быстро набирает скорость между длинными дугами, требует раннего торможения.",
  nsx: "Точный вход в быстрый поворот и короткая коррекция перед следующим створом.",
};

export const GARAGE_TRIALS = {
  slalom: { title: "Сухой слалом", cue: "Двенадцать секунд попеременного руления на сухой дороге, с одинаковыми командами газа и руля.",
    metric: "Боковой размах", unit: "м", secondary: "Путь вперёд за 12 с", secondaryUnit: "м" },
  brake: { title: "Мокрое торможение", cue: "Разгон прямо до 60 км/ч, затем полное торможение на мокром покрытии.",
    metric: "Тормозной путь", unit: "м", secondary: "Разгон до 60 км/ч", secondaryUnit: "с" },
  cargo: { title: "Хрупкий ящик", cue: "Тот же ритм газа на прямой с брусчаткой. Проверка целостности и скорости доставки.",
    metric: "Целостность ящика", unit: "%", secondary: "Путь вперёд за 12 с", secondaryUnit: "м" },
} as const;
export type GarageTrial = keyof typeof GARAGE_TRIALS;

function testSurface(trial: GarageTrial): World {
  return {
    isOnRoad: () => true,
    puddleAt: (_x: number, z: number) => trial === "brake" && { x: 0, z, r: 40 } || null,
    isCobble: (_x: number, z: number) => trial === "cargo" && z >= 14 && z <= 145,
    rampHeightAt: () => 0, rampLaunchAt: () => null, isOpenWater: () => false,
    collideBuildings: () => 0, knockStreetLamp: () => null,
  } as unknown as World;
}

const noTraffic = { update: () => 0 } as unknown as Traffic;

/** Identical authored input on the ordinary vehicle step; this comparison never opens an attempt or profile. */
export function runGarageTrial(spec: CarSpec, trial: GarageTrial): { value: number; secondary: number } {
  const car = new Car(spec);
  const surface = testSurface(trial);
  car.resetPose(0, 0, 0);
  try {
    if (trial === "brake") {
      let ticks = 0;
      while (speedKmh(car.speed) < 60 && ticks < 20 / DT) {
        car.step(DT, { ...COAST, throttle: 1 }, surface);
        ticks++;
      }
      const brakeStart = car.pos.z;
      while (car.speed > 0.06) car.step(DT, { ...COAST, brake: 1 }, surface);
      return { value: car.pos.z - brakeStart, secondary: ticks * DT };
    }
    const delivery = new SeasonDriving();
    let minX = 0;
    let maxX = 0;
    for (let tick = 0; tick < 12 / DT; tick++) {
      const elapsed = tick * DT;
      const steer = trial === "slalom" && elapsed >= 2 ? Math.sin((elapsed - 2) * 2.45) * 0.23 : 0;
      const command = { ...COAST, throttle: 0.7, steer };
      if (trial === "cargo") delivery.step(DT, command, car, surface, noTraffic, () => false, () => {});
      else car.step(DT, command, surface);
      minX = Math.min(minX, car.pos.x);
      maxX = Math.max(maxX, car.pos.x);
    }
    return { value: trial === "slalom" ? maxX - minX : car.cargo, secondary: car.pos.z };
  } finally { car.dispose(); }
}
