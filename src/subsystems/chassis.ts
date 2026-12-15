import * as THREE from 'three';
import type {
  ExplodePart,
  SubsystemBuildResult,
  Vec3Tuple,
  VehicleMaterials,
  VehicleSpec,
} from '../types/vehicle';

interface LoftVertex {
  x: number;
  y: number;
  z: number;
}

/**
 * Helper to attach a mesh to a parent, enable shadows, and register it for X-Ray mode.
 */
function addMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  parent: THREE.Object3D,
  xrayTargets: THREE.Mesh[],
  name: string
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  xrayTargets.push(mesh);
  return mesh;
}

/**
 * Builds a smooth lofted BufferGeometry from ordered cross-section rings.
 * Rings must progress from +Z (front) to -Z (rear), with ring vertices ordered
 * counter-clockwise when viewed from +Z (+X -> +Y -> -X -> -Y) for outward normals.
 */
function createLoftedGeometry(
  rings: LoftVertex[][],
  closedLoop = true,
  capStart = false,
  capEnd = false,
  uvScale = 1.0
): THREE.BufferGeometry {
  const numRings = rings.length;
  const ptsPerRing = rings[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Compute cumulative arc lengths for clean non-stretched carbon weave UVs
  const ringV: number[] = [0];
  for (let i = 1; i < numRings; i++) {
    const prev = rings[i - 1][0];
    const curr = rings[i][0];
    const dz = Math.hypot(curr.x - prev.x, curr.y - prev.y, curr.z - prev.z);
    ringV.push(ringV[i - 1] + dz * uvScale);
  }

  for (let i = 0; i < numRings; i++) {
    const ring = rings[i];
    let uAccum = 0;
    for (let j = 0; j < ptsPerRing; j++) {
      const p = ring[j];
      if (j > 0) {
        const prev = ring[j - 1];
        uAccum += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) * uvScale;
      }
      positions.push(p.x, p.y, p.z);
      uvs.push(uAccum, ringV[i]);
    }
  }

  const segCount = closedLoop ? ptsPerRing : ptsPerRing - 1;
  for (let i = 0; i < numRings - 1; i++) {
    const rowA = i * ptsPerRing;
    const rowB = (i + 1) * ptsPerRing;
    for (let j = 0; j < segCount; j++) {
      const jNext = (j + 1) % ptsPerRing;
      const a = rowA + j;
      const b = rowA + jNext;
      const c = rowB + j;
      const d = rowB + jNext;
      indices.push(a, c, d);
      indices.push(a, d, b);
    }
  }

  // Optional planar end caps (fan from centroid)
  const addCap = (ring: LoftVertex[], flipWinding: boolean) => {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of ring) {
      cx += p.x;
      cy += p.y;
      cz += p.z;
    }
    cx /= ring.length;
    cy /= ring.length;
    cz /= ring.length;

    const centerIdx = positions.length / 3;
    positions.push(cx, cy, cz);
    uvs.push(cx * uvScale, cy * uvScale);

    const baseIdx = positions.length / 3;
    for (const p of ring) {
      positions.push(p.x, p.y, p.z);
      uvs.push(p.x * uvScale, p.y * uvScale);
    }

    for (let j = 0; j < ring.length; j++) {
      const jNext = (j + 1) % ring.length;
      if (flipWinding) {
        indices.push(centerIdx, baseIdx + jNext, baseIdx + j);
      } else {
        indices.push(centerIdx, baseIdx + j, baseIdx + jNext);
      }
    }
  };

  if (capStart && closedLoop) {
    addCap(rings[0], false);
  }
  if (capEnd && closedLoop) {
    addCap(rings[numRings - 1], true);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Generates a smooth rounded-trapezoid closed cross-section for the closed front/rear
 * sections of the carbon-fiber monocoque tub.
 */
function makeClosedTubRing(
  z: number,
  yBottom: number,
  yMid: number,
  yTop: number,
  wBottom: number,
  wMid: number,
  wTop: number
): LoftVertex[] {
  // 16 vertices ordered CCW when viewed from +Z:
  // +X bottom -> +X mid -> +X top -> top center -> -X top -> -X mid -> -X bottom -> bottom center
  const pts: [number, number][] = [
    [0, yBottom],
    [wBottom * 0.65, yBottom],
    [wBottom, yBottom + (yMid - yBottom) * 0.12],
    [wMid * 0.96, yBottom + (yMid - yBottom) * 0.55],
    [wMid, yMid],
    [wMid * 0.94, yMid + (yTop - yMid) * 0.45],
    [wTop, yTop - (yTop - yMid) * 0.14],
    [wTop * 0.55, yTop],
    [0, yTop + 0.014],
    [-wTop * 0.55, yTop],
    [-wTop, yTop - (yTop - yMid) * 0.14],
    [-wMid * 0.94, yMid + (yTop - yMid) * 0.45],
    [-wMid, yMid],
    [-wMid * 0.96, yBottom + (yMid - yBottom) * 0.55],
    [-wBottom, yBottom + (yMid - yBottom) * 0.12],
    [-wBottom * 0.65, yBottom],
  ];
  return pts.map(([x, y]) => ({ x, y, z }));
}

/**
 * Generates a U-shaped hollow cross-section (outer skin + top coaming lip + inner tub wall + inner floor)
 * for the open cockpit survival cell section so the interior seat and driver cell sit inside cleanly.
 */
function makeOpenCockpitRing(
  z: number,
  yBottom: number,
  yMid: number,
  yRim: number,
  wBottom: number,
  wMid: number,
  wRimOuter: number,
  wallThickness = 0.034
): LoftVertex[] {
  const wRimInner = wRimOuter - wallThickness;
  const wMidInner = wMid - wallThickness - 0.012;
  const yFloorInner = yBottom + 0.032;

  // Closed polygon tracing CCW around the U-wall cross-section when viewed from +Z:
  // Start at outer bottom center -> +X outer wall -> +X top rim -> +X inner wall -> inner floor -> -X inner wall -> -X top rim -> -X outer wall
  const pts: [number, number][] = [
    [0, yBottom],
    [wBottom * 0.65, yBottom],
    [wBottom, yBottom + 0.035],
    [wMid, yMid],
    [wMid * 0.96, yMid + (yRim - yMid) * 0.55],
    [wRimOuter, yRim - 0.015],
    [wRimOuter - wallThickness * 0.45, yRim + 0.008],
    [wRimInner, yRim - 0.006],
    [wMidInner, yMid],
    [wMidInner * 0.85, yFloorInner + 0.025],
    [0, yFloorInner],
    [-wMidInner * 0.85, yFloorInner + 0.025],
    [-wMidInner, yMid],
    [-wRimInner, yRim - 0.006],
    [-(wRimOuter - wallThickness * 0.45), yRim + 0.008],
    [-wRimOuter, yRim - 0.015],
    [-wMid * 0.96, yMid + (yRim - yMid) * 0.55],
    [-wMid, yMid],
    [-wBottom, yBottom + 0.035],
    [-wBottom * 0.65, yBottom],
  ];
  return pts.map(([x, y]) => ({ x, y, z }));
}

/**
 * Creates a curved aerodynamic fin (Venturi floor fence or strake) with real thickness
 * along a 2D (x, z) path and height profile.
 */
function createCurvedFinGeometry(
  samples: Array<{ x: number; z: number; yBottom: number; yTop: number }>,
  thickness = 0.008
): THREE.BufferGeometry {
  const halfT = thickness * 0.5;
  const rings: LoftVertex[][] = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    // Outward normal in XZ plane perpendicular to tangent (front->rear)
    // Tangent goes roughly (0, -1), so right-hand perpendicular (+X) is (-tz, tx)
    const nx = (-tz / len) * halfT;
    const nz = (tx / len) * halfT;

    // 4-point closed rectangle CCW when viewed from +Z: (+normal bottom, +normal top, -normal top, -normal bottom)
    rings.push([
      { x: s.x + nx, y: s.yBottom, z: s.z + nz },
      { x: s.x + nx, y: s.yTop, z: s.z + nz },
      { x: s.x - nx, y: s.yTop, z: s.z - nz },
      { x: s.x - nx, y: s.yBottom, z: s.z - nz },
    ]);
  }

  return createLoftedGeometry(rings, true, true, true, 2.0);
}

/**
 * Helper to resolve explode offsets from spec.json with safe fallback vectors.
 */
function resolveExplodeOffset(
  spec: VehicleSpec,
  keys: string[],
  fallback: Vec3Tuple
): THREE.Vector3 {
  for (const key of keys) {
    const val = spec.explodeParts?.[key];
    if (val) {
      return new THREE.Vector3(val[0], val[1], val[2]);
    }
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

/**
 * Builds the 100% procedural F1 Carbon-Fiber Monocoque Survival Cell,
 * Venturi Ground-Effect Floor, Rear Diffuser & FIA Rain Light, and Titanium Skid Plank.
 */
export function buildChassis(
  materials: VehicleMaterials,
  spec: VehicleSpec
): SubsystemBuildResult {
  const group = new THREE.Group();
  group.name = 'subsystem_chassis';

  const xrayTargets: THREE.Mesh[] = [];
  const explodeParts: ExplodePart[] = [];

  const floorHalfW = (spec.dimensions?.floorWidth ?? 1.6) * 0.5;
  const rideH = spec.dimensions?.rideHeight ?? 0.04;

  // =========================================================================
  // 1. CARBON-FIBER MONOCOQUE SURVIVAL CELL (TUB) + SIS SPARS
  // =========================================================================
  const monocoqueGroup = new THREE.Group();
  monocoqueGroup.name = 'chassis_monocoque';
  group.add(monocoqueGroup);

  // 1A. Front closed survival cell (front bulkhead z=+1.95 to cockpit brow z=+0.55)
  const frontTubRings: LoftVertex[][] = [
    makeClosedTubRing(1.95, 0.21, 0.35, 0.48, 0.145, 0.168, 0.135),
    makeClosedTubRing(1.75, 0.19, 0.355, 0.515, 0.165, 0.195, 0.155),
    makeClosedTubRing(1.48, 0.165, 0.365, 0.555, 0.192, 0.232, 0.188),
    makeClosedTubRing(1.15, 0.135, 0.38, 0.59, 0.228, 0.272, 0.22),
    makeClosedTubRing(0.82, 0.115, 0.4, 0.615, 0.258, 0.302, 0.248),
    makeClosedTubRing(0.55, 0.11, 0.42, 0.628, 0.272, 0.315, 0.265),
  ];
  const frontTubGeom = createLoftedGeometry(frontTubRings, true, true, false, 1.4);
  addMesh(frontTubGeom, materials.carbonWeave, monocoqueGroup, xrayTargets, 'monocoque_front_cell');

  // 1B. Open cockpit survival cell (z=+0.55 to z=-0.15) with genuine hollow interior
  const cockpitRings: LoftVertex[][] = [
    makeOpenCockpitRing(0.55, 0.11, 0.42, 0.625, 0.272, 0.315, 0.268),
    makeOpenCockpitRing(0.38, 0.11, 0.425, 0.605, 0.276, 0.318, 0.272),
    makeOpenCockpitRing(0.18, 0.11, 0.425, 0.592, 0.278, 0.32, 0.274),
    makeOpenCockpitRing(0.0, 0.112, 0.428, 0.608, 0.276, 0.318, 0.272),
    makeOpenCockpitRing(-0.15, 0.115, 0.432, 0.638, 0.272, 0.314, 0.268),
  ];
  const cockpitGeom = createLoftedGeometry(cockpitRings, true, false, false, 1.4);
  addMesh(cockpitGeom, materials.carbonWeave, monocoqueGroup, xrayTargets, 'monocoque_cockpit_cell');

  // 1C. Rear survival cell / fuel cell bay (z=-0.15 to rear engine bulkhead z=-0.35)
  const rearTubRings: LoftVertex[][] = [
    makeClosedTubRing(-0.15, 0.115, 0.432, 0.642, 0.272, 0.314, 0.265),
    makeClosedTubRing(-0.25, 0.118, 0.435, 0.652, 0.268, 0.308, 0.258),
    makeClosedTubRing(-0.35, 0.12, 0.435, 0.655, 0.262, 0.3, 0.248),
  ];
  const rearTubGeom = createLoftedGeometry(rearTubRings, true, false, true, 1.4);
  addMesh(rearTubGeom, materials.carbonWeave, monocoqueGroup, xrayTargets, 'monocoque_fuel_cell_bay');

  // 1D. Smooth beveled upper cockpit coaming rim
  const coamingCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.248, 0.642, -0.15),
    new THREE.Vector3(-0.254, 0.612, 0.02),
    new THREE.Vector3(-0.256, 0.598, 0.2),
    new THREE.Vector3(-0.252, 0.614, 0.42),
    new THREE.Vector3(-0.215, 0.63, 0.545),
    new THREE.Vector3(0.0, 0.638, 0.575),
    new THREE.Vector3(0.215, 0.63, 0.545),
    new THREE.Vector3(0.252, 0.614, 0.42),
    new THREE.Vector3(0.256, 0.598, 0.2),
    new THREE.Vector3(0.254, 0.612, 0.02),
    new THREE.Vector3(0.248, 0.642, -0.15),
  ]);
  const coamingGeom = new THREE.TubeGeometry(coamingCurve, 56, 0.019, 10, false);
  addMesh(coamingGeom, materials.carbonGloss, monocoqueGroup, xrayTargets, 'monocoque_cockpit_coaming');

  // 1E. Front Bulkhead Plate & Nose-Cone Mounting Studs (z = +1.95)
  const frontPlateGeom = new THREE.BoxGeometry(0.28, 0.23, 0.022);
  const frontPlate = addMesh(
    frontPlateGeom,
    materials.carbonMatte,
    monocoqueGroup,
    xrayTargets,
    'monocoque_front_bulkhead'
  );
  frontPlate.position.set(0, 0.345, 1.952);

  const studGeom = new THREE.CylinderGeometry(0.011, 0.011, 0.045, 12);
  studGeom.rotateX(Math.PI / 2);
  const frontStudPositions: Vec3Tuple[] = [
    [0.105, 0.42, 1.975],
    [-0.105, 0.42, 1.975],
    [0.11, 0.265, 1.975],
    [-0.11, 0.265, 1.975],
  ];
  frontStudPositions.forEach(([x, y, z], idx) => {
    const stud = addMesh(
      studGeom,
      materials.brushedTitanium,
      monocoqueGroup,
      xrayTargets,
      `monocoque_front_stud_${idx}`
    );
    stud.position.set(x, y, z);
  });

  // 1F. Rear Engine Bulkhead Plate, Kevlar Gold Heatshield & Engine Mounting Bosses (z = -0.35)
  const heatshieldGeom = new THREE.BoxGeometry(0.49, 0.46, 0.014);
  const heatshield = addMesh(
    heatshieldGeom,
    materials.kevlarGold,
    monocoqueGroup,
    xrayTargets,
    'monocoque_rear_heatshield'
  );
  heatshield.position.set(0, 0.385, -0.358);

  const engineBossGeom = new THREE.CylinderGeometry(0.022, 0.026, 0.036, 14);
  engineBossGeom.rotateX(Math.PI / 2);
  const engineBossPositions: Vec3Tuple[] = [
    [0.21, 0.56, -0.368],
    [-0.21, 0.56, -0.368],
    [0.22, 0.19, -0.368],
    [-0.22, 0.19, -0.368],
  ];
  engineBossPositions.forEach(([x, y, z], idx) => {
    const boss = addMesh(
      engineBossGeom,
      materials.anodizedAluminum,
      monocoqueGroup,
      xrayTargets,
      `monocoque_engine_boss_${idx}`
    );
    boss.position.set(x, y, z);
  });

  // 1G. Primary Roll-Hoop Structural Pyramid (sits above rear bulkhead z = -0.24)
  const rollHoopCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.15, 0.64, -0.24),
    new THREE.Vector3(-0.08, 0.86, -0.26),
    new THREE.Vector3(0.0, 0.91, -0.27),
    new THREE.Vector3(0.08, 0.86, -0.26),
    new THREE.Vector3(0.15, 0.64, -0.24),
  ]);
  const rollHoopGeom = new THREE.TubeGeometry(rollHoopCurve, 24, 0.024, 10, false);
  addMesh(rollHoopGeom, materials.carbonGloss, monocoqueGroup, xrayTargets, 'monocoque_roll_hoop');

  // 1H. Side Impact Crash Structure (SIS) Spars (Left +X and Right -X)
  for (const side of [-1, 1] as const) {
    const tag = side > 0 ? 'L' : 'R';

    // Upper SIS carbon spar (swept slightly rearward for sidepod undercut packaging)
    const upperSisGeom = new THREE.CylinderGeometry(0.02, 0.03, 0.36, 12);
    upperSisGeom.rotateZ(Math.PI / 2);
    const upperSis = addMesh(
      upperSisGeom,
      materials.carbonMatte,
      monocoqueGroup,
      xrayTargets,
      `monocoque_sis_upper_${tag}`
    );
    upperSis.position.set(side * 0.455, 0.475, 0.16);
    upperSis.rotation.y = side * -0.14;

    // Titanium root clevis collar on upper SIS
    const clevisGeom = new THREE.CylinderGeometry(0.036, 0.036, 0.04, 12);
    clevisGeom.rotateZ(Math.PI / 2);
    const upperClevis = addMesh(
      clevisGeom,
      materials.brushedTitanium,
      monocoqueGroup,
      xrayTargets,
      `monocoque_sis_upper_clevis_${tag}`
    );
    upperClevis.position.set(side * 0.305, 0.475, 0.185);

    // Lower SIS carbon spar (heavier FIA impact tube at floor level)
    const lowerSisGeom = new THREE.CylinderGeometry(0.024, 0.034, 0.39, 12);
    lowerSisGeom.rotateZ(Math.PI / 2);
    const lowerSis = addMesh(
      lowerSisGeom,
      materials.carbonMatte,
      monocoqueGroup,
      xrayTargets,
      `monocoque_sis_lower_${tag}`
    );
    lowerSis.position.set(side * 0.465, 0.215, 0.3);
    lowerSis.rotation.y = side * -0.08;

    // Diagonal rear structural tie-brace from lower SIS tip back to rear tub
    const braceStart = new THREE.Vector3(side * 0.63, 0.215, 0.28);
    const braceEnd = new THREE.Vector3(side * 0.3, 0.215, -0.08);
    const braceCurve = new THREE.LineCurve3(braceStart, braceEnd);
    const braceGeom = new THREE.TubeGeometry(braceCurve, 6, 0.015, 8, false);
    addMesh(braceGeom, materials.carbonWeave, monocoqueGroup, xrayTargets, `monocoque_sis_brace_${tag}`);

    // Outer vertical SIS tip link connecting upper & lower crash spars
    const tipLinkCurve = new THREE.LineCurve3(
      new THREE.Vector3(side * 0.625, 0.475, 0.135),
      new THREE.Vector3(side * 0.645, 0.215, 0.285)
    );
    const tipLinkGeom = new THREE.TubeGeometry(tipLinkCurve, 6, 0.013, 8, false);
    addMesh(tipLinkGeom, materials.anodizedAluminum, monocoqueGroup, xrayTargets, `monocoque_sis_link_${tag}`);
  }

  // =========================================================================
  // 2. VENTURI GROUND-EFFECT FLOOR + EDGE WINGS + 3 FENCES PER SIDE
  // =========================================================================
  const floorGroup = new THREE.Group();
  floorGroup.name = 'chassis_venturi_floor';
  group.add(floorGroup);

  // 2A. Sculpted Full-Width Carbon Venturi Floor (z = +1.08 bib to z = -1.42 diffuser throat)
  const floorEdgeInner = floorHalfW - 0.13; // Main floor body width; outer 0.13m is stepped edge wing
  const floorStations: Array<{
    z: number;
    halfW: number;
    centerYBot: number;
    centerYTop: number;
    tunnelArchY: number;
    edgeYBot: number;
    edgeYTop: number;
  }> = [
    // Front T-tray / bib tip
    { z: 1.08, halfW: 0.155, centerYBot: rideH + 0.004, centerYTop: rideH + 0.026, tunnelArchY: rideH + 0.014, edgeYBot: rideH + 0.008, edgeYTop: rideH + 0.028 },
    { z: 0.88, halfW: 0.22, centerYBot: rideH + 0.003, centerYTop: rideH + 0.032, tunnelArchY: rideH + 0.045, edgeYBot: rideH + 0.018, edgeYTop: rideH + 0.042 },
    // Venturi tunnel throat entry flare
    { z: 0.66, halfW: floorEdgeInner, centerYBot: rideH + 0.002, centerYTop: rideH + 0.036, tunnelArchY: rideH + 0.082, edgeYBot: rideH + 0.032, edgeYTop: rideH + 0.072 },
    { z: 0.35, halfW: floorEdgeInner, centerYBot: rideH + 0.002, centerYTop: rideH + 0.036, tunnelArchY: rideH + 0.068, edgeYBot: rideH + 0.025, edgeYTop: rideH + 0.062 },
    // Venturi low-pressure pinch throat
    { z: -0.08, halfW: floorEdgeInner, centerYBot: rideH + 0.002, centerYTop: rideH + 0.034, tunnelArchY: rideH + 0.042, edgeYBot: rideH + 0.02, edgeYTop: rideH + 0.056 },
    { z: -0.58, halfW: floorEdgeInner, centerYBot: rideH + 0.002, centerYTop: rideH + 0.034, tunnelArchY: rideH + 0.048, edgeYBot: rideH + 0.022, edgeYTop: rideH + 0.058 },
    { z: -1.12, halfW: floorEdgeInner, centerYBot: rideH + 0.004, centerYTop: rideH + 0.038, tunnelArchY: rideH + 0.065, edgeYBot: rideH + 0.03, edgeYTop: rideH + 0.068 },
    // Taper inward ahead of rear tires to meet diffuser
    { z: -1.32, halfW: 0.54, centerYBot: rideH + 0.012, centerYTop: rideH + 0.046, tunnelArchY: rideH + 0.082, edgeYBot: rideH + 0.042, edgeYTop: rideH + 0.078 },
    { z: -1.42, halfW: 0.5, centerYBot: rideH + 0.024, centerYTop: rideH + 0.058, tunnelArchY: rideH + 0.095, edgeYBot: rideH + 0.052, edgeYTop: rideH + 0.088 },
  ];

  const floorRings: LoftVertex[][] = floorStations.map((st) => {
    const w = st.halfW;
    const cW = Math.min(0.165, w * 0.42);
    const tW = cW + (w - cW) * 0.52;
    const yBotCenter = st.centerYBot;
    const yTopCenter = st.centerYTop;
    const yBotTunnel = st.tunnelArchY * 0.65 + st.centerYBot * 0.35;
    const yTopTunnel = Math.max(st.tunnelArchY + 0.024, st.edgeYTop + 0.012);

    // 14-point CCW ring (viewed from +Z) with central reference plane & twin Venturi tunnel arches
    const pts: [number, number][] = [
      [0, yBotCenter],
      [cW, yBotCenter],
      [tW, yBotTunnel],
      [w, st.edgeYBot],
      [w, st.edgeYTop],
      [tW, yTopTunnel],
      [cW, yTopCenter + 0.015],
      [0, yTopCenter],
      [-cW, yTopCenter + 0.015],
      [-tW, yTopTunnel],
      [-w, st.edgeYTop],
      [-w, st.edgeYBot],
      [-tW, yBotTunnel],
      [-cW, yBotCenter],
    ];
    return pts.map(([x, y]) => ({ x, y, z: st.z }));
  });

  const mainFloorGeom = createLoftedGeometry(floorRings, true, true, true, 1.2);
  addMesh(mainFloorGeom, materials.carbonWeave, floorGroup, xrayTargets, 'floor_venturi_main');

  // 2B. T-Tray / Bib Vertical Titanium Stay Rod
  const bibStayGeom = new THREE.CylinderGeometry(0.008, 0.008, 0.14, 10);
  const bibStay = addMesh(
    bibStayGeom,
    materials.brushedTitanium,
    floorGroup,
    xrayTargets,
    'floor_bib_stay'
  );
  bibStay.position.set(0, rideH + 0.095, 1.02);

  // 2C. Stepped Outer Floor Edge Wing, Curled Floor Edge Strakes & 3 Venturi Fences per side
  for (const side of [-1, 1] as const) {
    const tag = side > 0 ? 'L' : 'R';

    // Stepped outer edge wing (separated from main floor by aero slot)
    const edgeWingInnerX = floorEdgeInner + 0.016;
    const edgeWingOuterX = floorHalfW;
    const edgeWingZ: Array<{ z: number; innerX: number; outerX: number; yBot: number; yTop: number }> = [
      { z: 0.56, innerX: edgeWingInnerX, outerX: edgeWingOuterX - 0.03, yBot: rideH + 0.034, yTop: rideH + 0.056 },
      { z: 0.2, innerX: edgeWingInnerX, outerX: edgeWingOuterX, yBot: rideH + 0.028, yTop: rideH + 0.054 },
      { z: -0.35, innerX: edgeWingInnerX, outerX: edgeWingOuterX, yBot: rideH + 0.024, yTop: rideH + 0.05 },
      { z: -0.88, innerX: edgeWingInnerX, outerX: edgeWingOuterX - 0.01, yBot: rideH + 0.03, yTop: rideH + 0.058 },
      { z: -1.14, innerX: edgeWingInnerX - 0.02, outerX: edgeWingOuterX - 0.065, yBot: rideH + 0.042, yTop: rideH + 0.068 },
    ];

    const edgeWingRings: LoftVertex[][] = edgeWingZ.map((s) => {
      // Ensure CCW winding for both +X and -X sides
      const x1 = side * s.innerX;
      const x2 = side * s.outerX;
      const xMin = Math.min(x1, x2);
      const xMax = Math.max(x1, x2);
      const yMinLeft = side > 0 ? s.yBot : s.yBot + 0.01;
      const yMinRight = side > 0 ? s.yBot + 0.01 : s.yBot;
      const yMaxLeft = side > 0 ? s.yTop : s.yTop + 0.016;
      const yMaxRight = side > 0 ? s.yTop + 0.016 : s.yTop;
      return [
        { x: xMax, y: yMinRight, z: s.z },
        { x: xMax, y: yMaxRight, z: s.z },
        { x: xMin, y: yMaxLeft, z: s.z },
        { x: xMin, y: yMinLeft, z: s.z },
      ];
    });
    const edgeWingGeom = createLoftedGeometry(edgeWingRings, true, true, true, 1.5);
    addMesh(edgeWingGeom, materials.carbonGloss, floorGroup, xrayTargets, `floor_edge_wing_${tag}`);

    // Curled outer floor edge strake / vortex scroll lip
    const curlCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (floorHalfW - 0.025), rideH + 0.058, 0.55),
      new THREE.Vector3(side * floorHalfW, rideH + 0.072, 0.18),
      new THREE.Vector3(side * (floorHalfW + 0.006), rideH + 0.068, -0.36),
      new THREE.Vector3(side * (floorHalfW - 0.005), rideH + 0.078, -0.88),
      new THREE.Vector3(side * (floorHalfW - 0.055), rideH + 0.088, -1.14),
    ]);
    const curlGeom = new THREE.TubeGeometry(curlCurve, 32, 0.014, 8, false);
    addMesh(curlGeom, materials.carbonGloss, floorGroup, xrayTargets, `floor_edge_curl_${tag}`);

    // 4 Titanium L-brackets bridging the floor-edge slot
    const bracketZs = [0.36, -0.05, -0.48, -0.88];
    const bracketGeom = new THREE.BoxGeometry(0.038, 0.01, 0.022);
    bracketZs.forEach((bz, idx) => {
      const bracket = addMesh(
        bracketGeom,
        materials.brushedTitanium,
        floorGroup,
        xrayTargets,
        `floor_edge_bracket_${tag}_${idx}`
      );
      bracket.position.set(side * (floorEdgeInner + 0.008), rideH + 0.056, bz);
    });

    // Rear floor-stay titanium tie-rod ahead of rear wheel
    const stayCurve = new THREE.LineCurve3(
      new THREE.Vector3(side * (floorHalfW - 0.14), rideH + 0.072, -1.04),
      new THREE.Vector3(side * 0.36, 0.34, -0.98)
    );
    const stayGeom = new THREE.TubeGeometry(stayCurve, 4, 0.006, 8, false);
    addMesh(stayGeom, materials.brushedTitanium, floorGroup, xrayTargets, `floor_stay_rod_${tag}`);

    // 3 Curved Leading-Edge Venturi Floor Fences at the tunnel throat (per side)
    // Fence 1 (Inner): guides inboard Venturi airflow
    const fence1Samples = [
      { x: side * 0.21, z: 0.84, yBottom: rideH + 0.012, yTop: rideH + 0.15 },
      { x: side * 0.235, z: 0.68, yBottom: rideH + 0.014, yTop: rideH + 0.145 },
      { x: side * 0.275, z: 0.50, yBottom: rideH + 0.016, yTop: rideH + 0.125 },
      { x: side * 0.305, z: 0.32, yBottom: rideH + 0.02, yTop: rideH + 0.095 },
    ];
    addMesh(
      createCurvedFinGeometry(fence1Samples, 0.008),
      materials.carbonWeave,
      floorGroup,
      xrayTargets,
      `floor_venturi_fence_inner_${tag}`
    );

    // Fence 2 (Middle): primary tunnel throat vortex generator
    const fence2Samples = [
      { x: side * 0.34, z: 0.78, yBottom: rideH + 0.014, yTop: rideH + 0.168 },
      { x: side * 0.39, z: 0.62, yBottom: rideH + 0.016, yTop: rideH + 0.162 },
      { x: side * 0.455, z: 0.46, yBottom: rideH + 0.02, yTop: rideH + 0.138 },
      { x: side * 0.505, z: 0.30, yBottom: rideH + 0.022, yTop: rideH + 0.105 },
    ];
    addMesh(
      createCurvedFinGeometry(fence2Samples, 0.009),
      materials.carbonWeave,
      floorGroup,
      xrayTargets,
      `floor_venturi_fence_mid_${tag}`
    );

    // Fence 3 (Outer): prominent outwash floor-fence / bargeboard fairing
    const fence3Samples = [
      { x: side * 0.48, z: 0.73, yBottom: rideH + 0.016, yTop: rideH + 0.188 },
      { x: side * 0.59, z: 0.58, yBottom: rideH + 0.02, yTop: rideH + 0.182 },
      { x: side * 0.70, z: 0.44, yBottom: rideH + 0.024, yTop: rideH + 0.156 },
      { x: side * (floorHalfW - 0.025), z: 0.28, yBottom: rideH + 0.028, yTop: rideH + 0.112 },
    ];
    addMesh(
      createCurvedFinGeometry(fence3Samples, 0.011),
      materials.carbonGloss,
      floorGroup,
      xrayTargets,
      `floor_venturi_fence_outer_${tag}`
    );
  }

  // =========================================================================
  // 3. REAR VENTURI DIFFUSER + 5 STRAKES + CRASH ATTENUATOR + FIA RAIN LIGHT
  // =========================================================================
  const diffuserGroup = new THREE.Group();
  diffuserGroup.name = 'chassis_rear_diffuser';
  group.add(diffuserGroup);

  // 3A. Upswept Rear Diffuser Shell (z = -1.38 to z = -2.28)
  const diffStations = [
    { z: -1.38, halfW: 0.5, yCeiling: 0.088, yOuter: 0.082, thickness: 0.018 },
    { z: -1.62, halfW: 0.505, yCeiling: 0.142, yOuter: 0.118, thickness: 0.018 },
    { z: -1.88, halfW: 0.51, yCeiling: 0.218, yOuter: 0.172, thickness: 0.017 },
    { z: -2.1, halfW: 0.515, yCeiling: 0.292, yOuter: 0.232, thickness: 0.016 },
    { z: -2.28, halfW: 0.515, yCeiling: 0.342, yOuter: 0.275, thickness: 0.015 },
  ];

  const diffRings: LoftVertex[][] = diffStations.map((st) => {
    const w = st.halfW;
    const t = st.thickness;
    const yC = st.yCeiling;
    const yO = st.yOuter;
    const yDrop = Math.max(rideH + 0.018, yO - 0.11); // Side skirt drops toward ground

    // Twin-tunnel arched diffuser roof + vertical outer walls (CCW viewed from +Z)
    const pts: [number, number][] = [
      // Underside (from center -> +X arch -> +X skirt bottom)
      [0, yC - 0.025],
      [w * 0.45, yC],
      [w - t, yO],
      [w - t, yDrop],
      [w, yDrop],
      // Outer +X wall up & across top roof
      [w, yO + t],
      [w * 0.45, yC + t],
      [0, yC - 0.025 + t],
      [-w * 0.45, yC + t],
      [-w, yO + t],
      // Outer -X wall down & back to underside
      [-w, yDrop],
      [-(w - t), yDrop],
      [-(w - t), yO],
      [-w * 0.45, yC],
    ];
    return pts.map(([x, y]) => ({ x, y, z: st.z }));
  });

  const diffShellGeom = createLoftedGeometry(diffRings, true, false, false, 1.4);
  addMesh(diffShellGeom, materials.carbonWeave, diffuserGroup, xrayTargets, 'diffuser_upswept_tunnels');

  // 3B. Diffuser Trailing-Edge Gurney Flap Lip
  const gurneyGeom = new THREE.BoxGeometry(1.03, 0.024, 0.012);
  const gurney = addMesh(
    gurneyGeom,
    materials.carbonGloss,
    diffuserGroup,
    xrayTargets,
    'diffuser_gurney_flap'
  );
  gurney.position.set(0, 0.354, -2.282);

  // 3C. Exactly 5 Vertical Carbon Diffuser Strakes
  const strakeXs = [-0.42, -0.22, 0.0, 0.22, 0.42];
  strakeXs.forEach((sx, idx) => {
    const isCenter = idx === 2;
    const strakeSamples = [
      { x: sx, z: -1.42, yBottom: rideH + 0.022, yTop: isCenter ? 0.092 : 0.105 },
      { x: sx, z: -1.68, yBottom: rideH + 0.032, yTop: isCenter ? 0.148 : 0.168 },
      { x: sx, z: -1.96, yBottom: rideH + 0.055, yTop: isCenter ? 0.225 : 0.248 },
      { x: sx, z: -2.26, yBottom: rideH + 0.088, yTop: isCenter ? 0.312 : 0.335 },
    ];
    addMesh(
      createCurvedFinGeometry(strakeSamples, isCenter ? 0.012 : 0.008),
      materials.carbonGloss,
      diffuserGroup,
      xrayTargets,
      `diffuser_strake_${idx + 1}`
    );
  });

  // 3D. Central Rear Crash Attenuator Box (FIA Rear Impact Structure)
  const crashRings: LoftVertex[][] = [
    makeClosedTubRing(-1.72, 0.225, 0.3, 0.375, 0.085, 0.095, 0.075),
    makeClosedTubRing(-2.05, 0.242, 0.305, 0.368, 0.068, 0.076, 0.062),
    makeClosedTubRing(-2.41, 0.258, 0.306, 0.354, 0.044, 0.048, 0.042),
  ];
  const crashGeom = createLoftedGeometry(crashRings, true, true, true, 1.8);
  addMesh(crashGeom, materials.carbonMatte, diffuserGroup, xrayTargets, 'diffuser_crash_attenuator');

  // 3E. Glowing Red FIA Rain Light LED Module at the rear tip of the crash attenuator
  const rainBezelGeom = new THREE.BoxGeometry(0.068, 0.086, 0.024);
  const rainBezel = addMesh(
    rainBezelGeom,
    materials.carbonGloss,
    diffuserGroup,
    xrayTargets,
    'diffuser_rain_light_housing'
  );
  rainBezel.position.set(0, 0.306, -2.42);

  // Main glowing LED backplate
  const rainFaceGeom = new THREE.BoxGeometry(0.052, 0.07, 0.008);
  const rainFace = addMesh(
    rainFaceGeom,
    materials.rainLight,
    diffuserGroup,
    xrayTargets,
    'diffuser_rain_light_led_panel'
  );
  rainFace.position.set(0, 0.306, -2.433);

  // 3x4 individual raised glowing LED diodes for close-up FIA authenticity
  const ledDotGeom = new THREE.CylinderGeometry(0.005, 0.005, 0.006, 8);
  ledDotGeom.rotateX(Math.PI / 2);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const dot = addMesh(
        ledDotGeom,
        materials.rainLight,
        diffuserGroup,
        xrayTargets,
        `diffuser_rain_led_${row}_${col}`
      );
      dot.position.set(
        (col - 1) * 0.015,
        0.306 + (row - 1.5) * 0.015,
        -2.438
      );
    }
  }

  // =========================================================================
  // 4. TITANIUM SKID PLANK (CENTRAL UNDERBODY WEAR PLANK + SKID BLOCKS)
  // =========================================================================
  const skidPlankGroup = new THREE.Group();
  skidPlankGroup.name = 'chassis_skid_plank';
  group.add(skidPlankGroup);

  // 4A. Central FIA Wear Plank (width 0.30m, z = +1.04 to z = -1.40)
  const plankLength = 2.44;
  const plankCenterZ = (1.04 + -1.4) * 0.5; // -0.18
  const plankGeom = new THREE.BoxGeometry(0.3, 0.011, plankLength);
  const plankMesh = addMesh(
    plankGeom,
    materials.carbonMatte,
    skidPlankGroup,
    xrayTargets,
    'skid_plank_core'
  );
  plankMesh.position.set(0, rideH - 0.003, plankCenterZ);

  // Tapered front bib nose tip of the plank
  const plankNoseGeom = new THREE.BoxGeometry(0.24, 0.01, 0.14);
  const plankNose = addMesh(
    plankNoseGeom,
    materials.brushedTitanium,
    skidPlankGroup,
    xrayTargets,
    'skid_plank_front_bib_guard'
  );
  plankNose.position.set(0, rideH - 0.004, 1.02);

  // 4B. 6 Machined Titanium Skid Blocks (spark-generating underbody wear blocks)
  const skidBlockZs = [0.82, 0.38, -0.04, -0.48, -0.92, -1.3];
  const skidBlockGeom = new THREE.BoxGeometry(0.26, 0.008, 0.18);
  const boltHoleGeom = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);

  skidBlockZs.forEach((bz, idx) => {
    const block = addMesh(
      skidBlockGeom,
      materials.brushedTitanium,
      skidPlankGroup,
      xrayTargets,
      `skid_titanium_block_${idx + 1}`
    );
    block.position.set(0, rideH - 0.006, bz);

    // Recessed FIA plank thickness inspection ring
    const ring = addMesh(
      boltHoleGeom,
      materials.anodizedAluminum,
      skidPlankGroup,
      xrayTargets,
      `skid_inspection_boss_${idx + 1}`
    );
    ring.position.set(0, rideH - 0.007, bz);
  });

  // =========================================================================
  // 5. EXPLODE PARTS REGISTRATION
  // =========================================================================
  const monocoqueOffset = resolveExplodeOffset(
    spec,
    ['monocoque', 'chassis'],
    spec.subsystems?.chassis?.explodeOffset ?? [0, 0, 0]
  );
  const floorOffset = resolveExplodeOffset(
    spec,
    ['floor', 'venturiFloor', 'underfloor'],
    [0, -0.48, 0]
  );
  const diffuserOffset = resolveExplodeOffset(
    spec,
    ['diffuser', 'rearDiffuser'],
    [0, -0.32, -0.58]
  );
  const skidPlankOffset = resolveExplodeOffset(
    spec,
    ['skidPlank', 'plank', 'floor'],
    [0, -0.72, 0]
  );

  const registerExplode = (object: THREE.Object3D, explodeOffset: THREE.Vector3, name: string) => {
    explodeParts.push({
      object,
      basePos: object.position.clone(),
      explodeOffset,
      name,
    });
  };

  registerExplode(monocoqueGroup, monocoqueOffset, 'monocoque');
  registerExplode(floorGroup, floorOffset, 'floor');
  registerExplode(diffuserGroup, diffuserOffset, 'diffuser');
  registerExplode(skidPlankGroup, skidPlankOffset, 'skidPlank');

  return {
    id: 'chassis',
    group,
    pivots: {},
    explodeParts,
    xrayTargets,
  };
}
