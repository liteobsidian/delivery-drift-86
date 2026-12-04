import { scaleMoney } from "./economy";
import { cityLayoutFor, PORT_TERMINAL_CHICANE, type CityPoint } from "./map-layouts";

export const PORT_DELIVERY_START = { x: 156, z: -26.84, heading: Math.atan2(-46, 1.84) };
const PIER = { x: 103, z: 85 };
const AVENUE_GATE = { x: 0, z: 17 };
const QUAY_GATE = { x: 80, z: 44 };
const TERMINAL_GATE = { x: 130, z: -5 };
const LOADING_GATE = { x: 91, z: 52.5 };

function routeDistance(line: readonly CityPoint[]): number {
  return line.reduce((distance, point, index) => {
    const previous = line[index - 1] ?? PORT_DELIVERY_START;
    return distance + Math.hypot(point.x - previous.x, point.z - previous.z);
  }, 0);
}

export const PORT_DELIVERIES = [
  {
    id: "avenue", title: "Через проспект", detail: "Широкие дороги, светофор и спокойный подъезд к причалу.",
    reward: scaleMoney(520), timeLimit: 78, trafficSeed: 86201,
    stops: [AVENUE_GATE, QUAY_GATE, PIER], labels: ["Проспект", "Набережная", "Восточный причал"],
    line: [{ x: 110, z: -25 }, { x: 55, z: -24 }, { x: 0, z: -22 }, { x: 0, z: -20 }, AVENUE_GATE,
      { x: 0, z: 43 }, { x: 40, z: 47 }, QUAY_GATE, { x: 92, z: 52 }, { x: 103, z: 60 }, PIER],
  },
  {
    id: "terminal", title: "Через терминал", detail: "Сбавь скорость под краном, пройди шикану между контейнерами и выходи к причалу 03.",
    reward: scaleMoney(650), timeLimit: 34, trafficSeed: 86202,
    stops: [TERMINAL_GATE, LOADING_GATE, PIER], labels: ["Терминал", "Погрузочный проезд", "Восточный причал"],
    line: [{ x: 139.34, z: -26.17 }, TERMINAL_GATE, ...PORT_TERMINAL_CHICANE, { x: 105, z: 42 }, { x: 94, z: 42.88 },
      { x: 90, z: 44 }, { x: 87.5, z: 46.5 }, { x: 88, z: 49.5 }, LOADING_GATE, { x: 103, z: 60 }, PIER],
  },
].map(route => ({ ...route, start: PORT_DELIVERY_START, distance: routeDistance(route.line) }));

const ring = cityLayoutFor("yokohama").roads.find(({ id }) => id === "port-roundabout")!;
export const PORT_DRIFT = {
  start: { x: 0, z: -16, heading: 0 },
  line: ring.points.slice(0, 13),
  trafficSeed: 86203,
  hint: "Разгонись с портового проспекта и заверни на тесное кольцо. Для очков удерживай боковое скольжение по розовой линии.",
};

export const PORT_FINAL = {
  recordKey: "career-freight-loop-v1",
  name: "Грузовая петля · карьера",
  trafficSeed: 86204,
  hint: "Тормози перед восточным виражом. После западной связки вернись к линии старта.",
  gates: [{ x: 16, z: -119.2 }, { x: 165.3, z: -75.1 }, { x: 21.6, z: -48.15 }, { x: -118.5, z: -73.5 }],
  gateNames: ["Южные склады", "Восточный вираж", "Поворот у терминала", "Западная связка", "Финиш"],
};
