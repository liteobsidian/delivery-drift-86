import { publishedCity } from "./content/registry";
import type { PointXZ } from "./types";
import type { SeasonCard } from "./season-entry";

const distance = (a: PointXZ, b: PointXZ) => Math.hypot(a.x - b.x, a.z - b.z);

function segmentAt(line: readonly PointXZ[], point: PointXZ) {
  return line.findIndex((a, i) => {
    const b = line[i + 1];
    return b && distance(a, point) + distance(point, b) - distance(a, b) < 1e-5;
  });
}

function routeLines(card: SeasonCard, startAt?: string) {
  const { route, mission } = card;
  const { competition } = route;
  const roads = publishedCity(route.mapId)?.layout.roads ?? [];
  const main: PointXZ[] = [route.spawn];
  const lines = [main];
  const ends = new Set<PointXZ>();
  if (competition?.family === "sprint") {
    // The grid and run-out extend beyond the playable part of the racing line.
    const finish = competition.gates.find(gate => !gate.successors.length)?.center ?? competition.line.at(-1)!;
    main.push(...competition.line.slice(1, -1), finish);
    ends.add(finish);
    const shortcut = competition.alternativeLine;
    if (shortcut && shortcut.length > 1) {
      // Reuse the main line's point objects at both ends of a shortcut.
      const junction = (p: PointXZ) => main.find(q => q.x === p.x && q.z === p.z);
      const fork = junction(shortcut[0]);
      const merge = junction(shortcut.at(-1)!);
      if (fork && merge) lines.push([fork, ...shortcut.slice(1, -1), merge]);
    }
    return { lines, ends, roads };
  }

  const rules = mission.family === "delivery" ? mission.rules : undefined;
  const stops = rules ? [...rules.stops, ...(rules.routeStops?.stops ?? [])] : [];
  const gates = new Map((competition?.gates ?? route.gates)?.map(gate => [gate.id, gate]));
  const visited = new Set<string>();
  // Follow the preferred successor first. A fork stays dashed all the way to
  // its first shared gate, and the common road is only drawn and timed once.
  function follow(line: PointXZ[], ids: readonly string[], from?: string) {
    const fork = line.at(-1)!;
    ids.forEach((id, index) => {
      const gate = gates.get(id);
      if (!gate) return;
      const branch = index ? [fork] : line;
      if (index) lines.push(branch);
      // Preserve authored bends on shared streets and tandem lines. Offset
      // gates (e.g. the parallel lanes in Tokyo) describe their own geometry.
      const arc = rules?.showZones.find(zone => zone.entryGate === from && zone.exitGate === id);
      const street = from && gates.get(from)?.allowedEdges.find(edge => gate.allowedEdges.includes(edge));
      const path = competition?.line ?? (street && roads.find(road => road.id === street)?.points);
      if (arc) branch.push(...arc.line.slice(1, -1));
      else if (path) {
        const a = from ? segmentAt(path, fork) : 0;
        const b = segmentAt(path, gate.center);
        if (a >= 0 && b > a) branch.push(...path.slice(a + 1, b + 1));
        if (b >= 0 && a > b) branch.push(...path.slice(b + 1, a + 1).reverse());
      }
      branch.push(gate.center);
      if (visited.has(id)) return;
      visited.add(id);
      if (competition && !gate.successors.length) ends.add(gate.center);
      for (const stop of stops) if (stop.requiredGates?.at(-1) === id) {
        branch.push(stop.bay);
        ends.add(stop.bay);
      }
      follow(branch, gate.successors, id);
    });
  }
  follow(main, startAt ? [startAt] : competition?.firstGates ?? route.firstGates ?? []);
  for (const stop of stops) if (!stop.requiredGates?.length) {
    main.push(stop.bay);
    ends.add(stop.bay);
  }
  return { lines, ends, roads };
}

// Measure in viewBox units. Shared points give the two traces the exact same
// arrival time at a junction, even if a detour is much longer than the main road.
function timeLines(lines: PointXZ[][], scale: number) {
  const arrivals = new Map<PointXZ, number>();
  const runs = lines.map(line => {
    let length = 0;
    const distances = line.map((p, i) => {
      if (i) length += scale * distance(p, line[i - 1]);
      return length;
    });
    const start = arrivals.get(line[0]) ?? 0;
    const end = arrivals.get(line.at(-1)!) ?? start + length;
    line.forEach((point, i) => {
      if (!arrivals.has(point)) arrivals.set(point, start + (end - start) * distances[i] / (length || 1));
    });
    return { start, end, length };
  });
  const total = Math.max(1, ...runs.map(run => run.end));
  const pace = Math.min(1550, 760 + 2.3 * total) / total;
  // Give the menu wipe time to clear the map before the start signal.
  const signal = 155;
  const time = (distance: number) => signal + 105 + distance * pace;
  return { runs, time, arrivals, signal };
}

export function routeDiagram(card: SeasonCard, startAt?: string): SVGSVGElement {
  const { route } = card;
  const { lines, ends, roads } = routeLines(card, startAt);
  const points = lines.flat();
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
  const mark = (tag: string, attrs: Record<string, string>, parent: Element = svg) => {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    parent.append(node);
    return node;
  };
  const coordinates = (line: readonly PointXZ[]) => line.map(point => project(point).join(",")).join(" ");
  for (const road of roads) mark("polyline", {
    points: coordinates(road.points),
    class: "dispatch-roads",
  });
  const strokes = lines.map(coordinates);
  strokes.forEach((points, i) => mark("polyline", {
    points, class: i ? "dispatch-alternative" : "dispatch-path",
  }));
  if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    const { runs, time, arrivals, signal } = timeLines(lines, scale);
    const motion = mark("g", { class: "dispatch-motion", "aria-hidden": "true", "pointer-events": "none" });
    runs.forEach(({ start, end, length }, i) => {
      if (!length || end <= start) return;
      const beam = mark("g", {
        class: i ? "dispatch-beam alternate" : "dispatch-beam",
        style: `--distance:${length}px;--departure:${time(start)}ms;--travel:${time(end) - time(start)}ms`,
      }, motion);
      for (const part of ["wake", "halo", "tip"]) mark("polyline", { class: part, points: strokes[i] }, beam);
    });
    const ping = (p: PointXZ, delay: number) => {
      const [cx, cy] = project(p);
      mark("circle", {
        cx: String(cx), cy: String(cy), r: "13", class: "dispatch-ping", style: `animation-delay:${delay}ms`,
      }, motion);
    };
    ping(route.spawn, signal);
    ends.forEach(endpoint => ping(endpoint, time(arrivals.get(endpoint)!)));
  }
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
