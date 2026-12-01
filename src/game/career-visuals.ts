import * as THREE from "three";
import { SOCHI_DRIFT_ARCS, type SochiDriftGate } from "./sochi-drift-chain";
import type { CityPoint } from "./map-layouts";

const HEIGHT = 0.19;
const GATE_HALF_WIDTH = 5;
const DASH_LENGTH = 2.2;
const DASH_SPACING = 4;
const GATE_CLEARANCE = 1;

function addStripe(positions: number[], a: CityPoint, b: CityPoint, width: number): void {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (b.z - a.z) / length * width / 2;
  const z = (a.x - b.x) / length * width / 2;
  positions.push(
    a.x + x, HEIGHT, a.z + z, a.x - x, HEIGHT, a.z - z, b.x + x, HEIGHT, b.z + z,
    a.x - x, HEIGHT, a.z - z, b.x - x, HEIGHT, b.z - z, b.x + x, HEIGHT, b.z + z,
  );
}

function createMarking(name: string, positions: number[], color: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
  mesh.name = name;
  return mesh;
}

function createGate(name: string, at: CityPoint, neighbor: CityPoint, color: number, halfWidth = GATE_HALF_WIDTH, width = .5): THREE.Mesh {
  const length = Math.hypot(neighbor.x - at.x, neighbor.z - at.z);
  const x = (neighbor.z - at.z) / length * halfWidth;
  const z = (at.x - neighbor.x) / length * halfWidth;
  const positions: number[] = [];
  addStripe(positions, { x: at.x - x, z: at.z - z }, { x: at.x + x, z: at.z + z }, width);
  return createMarking(name, positions, color);
}

function createGuide(line: readonly CityPoint[], name: string, color: number): THREE.Mesh {

  const lengths = line.slice(1).map((point, i) => Math.hypot(point.x - line[i].x, point.z - line[i].z));
  const dashLimit = lengths.reduce((total, length) => total + length, 0) - GATE_CLEARANCE;
  const positions: number[] = [];
  let segmentStart = 0;
  let dashStart = GATE_CLEARANCE;
  for (const [i, length] of lengths.entries()) {
    const a = line[i];
    const b = line[i + 1];
    const segmentEnd = segmentStart + length;
    const pointAt = (distance: number) => {
      const t = (distance - segmentStart) / length;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };
    // Carry the dash phase across the sampled curve and split each dash at bends.
    while (dashStart < Math.min(segmentEnd, dashLimit)) {
      const dashEnd = dashStart + DASH_LENGTH;
      addStripe(positions, pointAt(Math.max(dashStart, segmentStart)), pointAt(Math.min(dashEnd, segmentEnd, dashLimit)), 0.65);
      if (dashEnd > segmentEnd) break;
      dashStart += DASH_SPACING;
    }
    segmentStart = segmentEnd;
  }
  return createMarking(name, positions, color);
}

export function buildCareerDriftMarkings(line: readonly CityPoint[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "career-drift-markings";
  if (line.length < 2) return group;
  group.add(
    createGuide(line, "career-drift-guide", 0xe77aff),
    createGate("career-drift-entry", line[0], line[1], 0x5ef5ff),
    createGate("career-drift-exit", line[line.length - 1], line[line.length - 2], 0xffcc72),
  );
  return group;
}

export function buildDepotMarking(line: readonly CityPoint[]): THREE.Mesh {
  return createGuide(line, "career-depot-guide", 0xffcc72);
}

function createSochiGate(name: string, gate: SochiDriftGate, color: number, width: number): THREE.Mesh {
  return createGate(name, gate, { x: gate.x + gate.dx, z: gate.z + gate.dz }, color, gate.halfWidth, width);
}

export function buildSochiDriftMarkings(): THREE.Group {
  const group = new THREE.Group();
  group.name = "career-drift-markings";
  for (const [index, arc] of SOCHI_DRIFT_ARCS.entries()) {
    const name = `sochi-drift-${index + 1}`;
    group.add(
      createGuide(arc.line, `${name}-guide`, 0xe77aff),
      createSochiGate(`${name}-entry`, arc.entry, 0x5ef5ff, .5),
      createSochiGate(`${name}-apex`, arc.apex, 0xe77aff, .22),
      createSochiGate(`${name}-exit`, arc.exit, 0xffcc72, .5),
    );
  }
  group.add(createGuide([SOCHI_DRIFT_ARCS[0].exit, SOCHI_DRIFT_ARCS[1].entry], "sochi-drift-transition", 0xffcc72));
  return group;
}
