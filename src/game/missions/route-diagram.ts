import { publishedCity } from "./content/registry";
import type { PointXZ } from "./types";
import type { SeasonCard } from "./season-entry";

export function routeDiagram(card: SeasonCard, startAt?: string): SVGSVGElement {
  const { route, mission } = card;
  const { competition } = route;
  const byId = new Map(route.gates?.map(gate => [gate.id, gate.center]));
  const links: { points: readonly PointXZ[]; alternative: boolean }[] = [];
  if (competition) {
    links.push({ points: competition.line, alternative: false });
    if (competition.family === "sprint" && competition.alternativeLine) {
      links.push({ points: competition.alternativeLine, alternative: true });
    }
  } else {
    const firstGates = startAt ? [startAt] : route.firstGates ?? [];
    const reachable = new Set(firstGates);
    const gates = route.gates ?? [];
    const pending = [...firstGates];
    while (pending.length) {
      const currentId = pending.pop();
      const current = gates.find(gate => gate.id === currentId);
      for (const id of current?.successors ?? []) if (!reachable.has(id)) {
        reachable.add(id);
        pending.push(id);
      }
    }
    for (const gate of gates) if (reachable.has(gate.id)) {
      gate.successors.forEach((id, index) => {
        const endpoint = byId.get(id);
        if (endpoint) links.push({ points: [gate.center, endpoint], alternative: index > 0 });
      });
    }
    firstGates.forEach((id, index) => {
      const first = byId.get(id);
      if (first) links.push({ points: [route.spawn, first], alternative: index > 0 });
    });
  }
  const stops = mission.family === "delivery" ? [...mission.rules.stops, ...(mission.rules.routeStops?.stops ?? [])] : [];
  for (const stop of stops) {
    const gateId = stop.requiredGates?.at(-1);
    const gate = gateId && byId.get(gateId);
    if (gate) links.push({ points: [gate, stop.bay], alternative: false });
  }
  const ends = stops.length ? stops.map(stop => stop.bay) : [competition?.line.at(-1) ?? route.spawn];
  const points = [route.spawn, ...links.flatMap(link => link.points), ...ends];
  const boundsFor = (coordinates: readonly PointXZ[]) => ({
    left: Math.min(...coordinates.map(point => point.x)), right: Math.max(...coordinates.map(point => point.x)),
    top: Math.min(...coordinates.map(point => point.z)), bottom: Math.max(...coordinates.map(point => point.z)),
  });
  const unrotated = boundsFor(points);
  const rotate = (unrotated.bottom - unrotated.top) > 1.65 * (unrotated.right - unrotated.left);
  const orient = (point: PointXZ) => rotate ? { x: -point.z, z: point.x } : point;
  const bounds = boundsFor(points.map(orient));
  const scale = Math.min(196 / Math.max(1, bounds.right - bounds.left), 102 / Math.max(1, bounds.bottom - bounds.top));
  const project = (point: PointXZ) => {
    const { x, z } = orient(point);
    return [
      115 + (x - (bounds.left + bounds.right) / 2) * scale,
      65 + (z - (bounds.top + bounds.bottom) / 2) * scale,
    ];
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 230 130");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Схема контрольных точек. Круг обозначает старт, квадраты — точки назначения.");
  const mark = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    svg.append(node);
  };
  for (const road of publishedCity(route.mapId)?.layout.roads ?? []) mark("polyline", {
    points: road.points.map(point => project(point).join(",")).join(" "),
    class: "dispatch-roads",
  });
  for (const link of links) mark("polyline", {
    points: link.points.map(point => project(point).join(",")).join(" "),
    class: link.alternative ? "dispatch-alternative" : "dispatch-path",
  });
  const [x, y] = project(route.spawn);
  mark("circle", { cx: String(x), cy: String(y), r: "4", class: "dispatch-spawn" });
  ends.forEach(endpoint => {
    const [ex, ey] = project(endpoint);
    mark("rect", { x: String(ex - 4), y: String(ey - 4), width: "8", height: "8", class: "dispatch-destination" });
  });
  mark("path", {
    d: rotate ? "M 211,13 h 10 m -6,-3 6,3 -6,3" : "M 216,18 v -10 m -3,6 3,-6 3,6",
    class: "dispatch-north",
  });
  const north = document.createElementNS(svg.namespaceURI, "text");
  north.setAttribute("x", "211");
  north.setAttribute("y", "27");
  north.setAttribute("class", "dispatch-north-label");
  north.textContent = "С";
  svg.append(north);
  return svg;
}
