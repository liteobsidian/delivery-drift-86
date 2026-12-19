import { auditClearance } from "../../city-clearance";
import { auditRoadNetwork, hasRoadConnection } from "../../delivery-routing";
import { roadSupportAt } from "../../road-support";
import { validGate } from "../gates";
import type { SeasonCard } from "../season-entry";
import { FREE_TEMPLATES } from "./free";
import { CHAPTERS, PILOTS, STORY_BY_ID, type CityId } from "./manifest";
import { REMATCHES } from "./rematches";
import { PUBLISHED_CONTENT, type CityPackage } from "./registry";

export interface ContentIssue { cityId: CityId; missionId?: string; path: string; code: string }

export function validateContent(catalog: readonly CityPackage[]): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const cardIds = new Set<string>();
  const cityIds = new Set<CityId>();
  for (const city of catalog) {
    const { cityId, layout, text, recipients } = city;
    const issue = (path: string, code: string, missionId?: string) => issues.push({ cityId, missionId, path, code });
    const chapter = CHAPTERS.find(row => row.cityId === cityId);
    if (!chapter || cityIds.has(cityId) || layout.id !== cityId || city.contentVersion < 1
      || city.trafficSide !== chapter.trafficSide || city.scenes.join() !== chapter.scenes.join()) issue("city", "invalid-city");
    cityIds.add(cityId);
    for (const fault of auditRoadNetwork(layout)) issue(fault.id, fault.issue);
    for (const pair of auditClearance(layout)) issue(pair, "deck-clearance");
    const layers = new Map<number, typeof layout>();
    for (const road of layout.roads) {
      const layerId = road.layerId ?? 0;
      if (!layers.has(layerId)) layers.set(layerId, { ...layout, roads: [] });
      layers.get(layerId)!.roads.push(road);
    }

    for (const [index, id] of city.storyCards.map(card => card.mission.missionId).sort().entries()) {
      if (id !== chapter?.missions[index]?.id) issue("storyCards", "missing-predecessor", id);
    }
    if (chapter && city.storyCards.length !== chapter.missions.length) issue("storyCards", "incomplete-chapter");
    const declared = new Set([...city.freeCards, ...city.rematchCards].map(card => card.mission.missionId));
    for (const template of [...FREE_TEMPLATES, ...REMATCHES]) {
      if (template.cityId === cityId && !declared.has(template.id)) issue("board", "missing-contract", template.id);
    }
    const check = (card: SeasonCard) => {
      const { mission, route } = card;
      const id = mission.missionId;
      const add = (path: string, code: string) => issue(path, code, id);
      if (cardIds.has(id)) add("id", "duplicate-id");
      cardIds.add(id);
      const ru = text[id];
      if (!ru || !ru[0].trim() || !ru[1].trim() || ru[0] !== card.title || ru[1] !== card.description) {
        add("ru", "missing-text");
      }
      if (route.mapId !== cityId || !Number.isInteger(route.trafficSeed)
        || mission.routeVersion < 1 || mission.rulesVersion !== 1 || !(mission.rules.timeLimit > 0)) add("route", "invalid-route");
      const onRoad = (point: {x: number; z: number}, label: string, edgeIds?: readonly string[], y?: number, layer?: number) => {
        const roads = layer === undefined ? layout.roads : layers.get(layer)?.roads ?? [];
        const support = roadSupportAt(roads, point.x, point.z, y === undefined ? Infinity : y + 0.4, edgeIds);
        if (!support || y !== undefined && Math.abs(support.height - y) > 0.5) add(label, "unavailable-road");
      };
      onRoad(route.spawn, "route.spawn");
      const roadConnection = (from: {x: number; z: number}, to: {x: number; z: number}, layer: number, path: string) => {
        const roads = layers.get(layer);
        if (!roads || !hasRoadConnection(roads, from, to)) add(path, "unreachable-road");
      };
      const gates = route.gates ?? [];
      const byId = new Map(gates.map(gate => [gate.id, gate]));
      if (gates.length !== byId.size) add("route.gates", "duplicate-gate");
      const gateRef = (reference: string, path: string) => {
        if (!byId.has(reference)) add(path, "missing-gate");
      };
      if (!route.firstGates?.length) add("route.firstGates", "missing-gate");
      route.firstGates?.forEach(id => {
        gateRef(id, "route.firstGates");
        const gate = byId.get(id);
        if (gate) roadConnection(route.spawn, gate.center, gate.layerId, id);
      });
      for (const gate of gates) {
        if (!validGate(gate)) add(gate.id, "invalid-gate");
        const { center, allowedEdges, forwardXZ, halfWidth, layerId } = gate;
        for (const side of [-1, 0, 1]) onRoad({
          x: center.x + side * forwardXZ.z * halfWidth,
          z: center.z - side * forwardXZ.x * halfWidth,
        }, gate.id, allowedEdges, center.y, layerId);
        gate.successors.forEach(id => {
          gateRef(id, gate.id);
          const next = byId.get(id);
          if (next && gate.layerId === next.layerId) roadConnection(gate.center, next.center, gate.layerId, id);
        });
      }
      const reaches = (start: string, target: string, seen = new Set<string>()): boolean => {
        if (start === target) return true;
        if (seen.has(start)) return false;
        seen.add(start);
        return byId.get(start)?.successors.some(next => reaches(next, target, seen)) ?? false;
      };
      if (mission.family === "delivery") {
        const { stops, showZones, base, routeStops } = mission.rules;
        if (!stops.length || !(base > 0)) add("rules.stops", "invalid-delivery");
        const first = route.firstGates ?? [];
        const checkStops = (chosen: typeof stops, starts: readonly string[]) => {
          for (const stop of chosen) {
            const { bay } = stop;
            onRoad(bay, stop.id, bay.edgeId ? [bay.edgeId] : undefined, undefined, bay.layerId);
            if (!stop.recipient || !Object.values(recipients).some(name => name === stop.recipient)) {
              add(stop.id, "missing-recipient");
            }
            for (const id of stop.requiredGates ?? []) {
              gateRef(id, stop.id);
              if (!starts.every(start => reaches(start, id))) add(stop.id, "unreachable-gate");
              const gate = byId.get(id);
              if (gate && gate.layerId === bay.layerId) roadConnection(gate.center, bay, bay.layerId, stop.id);
              starts = [id];
            }
          }
        };
        if (routeStops) {
          if (!first.includes(routeStops.selectorGate) || first.length < 2 || !routeStops.stops.length) add("rules.routeStops", "invalid-delivery");
          checkStops(stops, first.filter(id => id !== routeStops.selectorGate));
          checkStops(routeStops.stops, [routeStops.selectorGate]);
        } else checkStops(stops, first);
        for (const show of showZones) {
          if (!Object.hasOwn(recipients, show.payer)) add(show.id, "missing-payer");
          gateRef(show.entryGate, show.id);
          gateRef(show.exitGate, show.id);
          if (!reaches(show.entryGate, show.exitGate)) add(show.id, "unreachable-gate");
          if (show.line.length < 2 || !show.observerProtected) add(show.id, "invalid-show");
          show.line.forEach(point => onRoad(point, show.id));
        }
      } else {
        const scenario = route.competition;
        if (!scenario || scenario.family !== mission.family || scenario.routeVersion !== mission.routeVersion
          || scenario.name !== mission.rules.rival) {
          add("route.competition", "invalid-rival");
          return;
        }
        if (scenario.calmerPace !== undefined && !(scenario.calmerPace > 0 && scenario.calmerPace < 1)) {
          add("route.competition.calmerPace", "invalid-rival-pace");
        }
        onRoad(scenario.rivalSpawn, "route.competition.rivalSpawn");
        const line = scenario.line;
        if (line.length < 2) add("route.competition.line", "invalid-line");
        line.forEach(point => onRoad(point, "route.competition.line"));
        const scripts = scenario.family === "sprint" ? [scenario.sprint] : [scenario.lead, scenario.chase];
        for (const script of scripts) {
          if (!script.id || script.speed.length !== line.length
            || script.offset?.length !== line.length || script.speed.some(speed => !(speed > 0))) add(script.id, "invalid-line");
        }
        if (scenario.family === "sprint") {
          gateRef(scenario.playerStart, "playerStart");
          gateRef(scenario.rivalStart, "rivalStart");
          if (scenario.playerStart === scenario.rivalStart || scenario.sprint.role !== "sprint"
            || ![scenario.playerStart, scenario.rivalStart].every(start => reaches(start, scenario.merge))) {
            add("route.competition", "invalid-starts");
          }
        } else {
          if (scenario.lead.role !== "lead" || scenario.chase.role !== "chase" || scenario.arcs.length < 2) {
            add("route.competition", "invalid-roles");
          }
          for (const arc of scenario.arcs) for (const gate of [arc.entry, arc.apex, arc.exit]) gateRef(gate, "arc");
        }
      }
    };
    for (const card of city.storyCards) {
      const entry = STORY_BY_ID.get(card.mission.missionId);
      if (entry?.cityId !== cityId || entry.family !== card.mission.family
        || entry.rivalId && PILOTS[entry.rivalId] !== card.route.competition?.name) {
        issue("storyCards", "invalid-story-reference", card.mission.missionId);
      }
      check(card);
    }
    for (const card of city.freeCards) {
      const template = FREE_TEMPLATES.find(row => row.id === card.mission.missionId && row.cityId === cityId);
      if (!template || !city.storyCards.some(story => story.mission.missionId === template.routeRef) || card.mission.family !== "delivery"
        || template.cargoFamily === "M" && card.mission.rules.stops.length < 2
        || template.cargoFamily === "S" && card.mission.rules.showZones.length !== 1) {
        issue("freeCards", "invalid-free-reference", card.mission.missionId);
      }
      check(card);
    }
    for (const card of city.rematchCards) {
      const rematch = REMATCHES.find(row => row.id === card.mission.missionId && row.cityId === cityId);
      if (!rematch || rematch.family !== card.mission.family || PILOTS[rematch.rivalId] !== card.route.competition?.name
        || !city.storyCards.some(story => story.mission.missionId === rematch.routeRef)) {
        issue("rematchCards", "invalid-rematch-reference", card.mission.missionId);
      }
      check(card);
    }
  }
  return issues;
}

export function assertPublishedContent(catalog: readonly CityPackage[] = PUBLISHED_CONTENT): void {
  const issues = validateContent(catalog);
  if (issues.length) throw new Error(issues.map(issue =>
    [issue.cityId, issue.missionId, issue.path, issue.code].filter(Boolean).join(" / ")).join("\n"));
}
