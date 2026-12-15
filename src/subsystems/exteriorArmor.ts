import * as THREE from 'three';
import type {
  ExplodePart,
  SubsystemBuildResult,
  Vec3Tuple,
  VehicleMaterials,
  VehicleSpec,
} from '../types/vehicle';

interface LoftStation {
  z: number;
  points: Array<[number, number]>; // [x, y] ring ordered counter-clockwise when viewed from +Z
}

/**
 * Builds a smooth lofted BufferGeometry from an ordered list of cross-section rings along Z.
 * Each station must have the exact same number of profile points.
 */
function createLoftedGeometry(
  stations: LoftStation[],
  options: { closedRing?: boolean; capStart?: boolean; capEnd?: boolean } = {}
): THREE.BufferGeometry {
  const closedRing = options.closedRing ?? true;
  const capStart = options.capStart ?? false;
  const capEnd = options.capEnd ?? false;

  const numStations = stations.length;
  const ringCount = stations[0].points.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const zStart = stations[0].z;
  const zEnd = stations[numStations - 1].z;
  const zSpan = Math.abs(zEnd - zStart) || 1;

  for (let s = 0; s < numStations; s++) {
    const st = stations[s];
    const v = Math.abs(st.z - zStart) / zSpan;
    for (let i = 0; i < ringCount; i++) {
      const [x, y] = st.points[i];
      positions.push(x, y, st.z);
      uvs.push(i / (closedRing ? ringCount : Math.max(1, ringCount - 1)), v);
    }
  }

  const segsPerRing = closedRing ? ringCount : ringCount - 1;
  // Determine winding so outward normals point away from ring centroid
  const zSign = zEnd >= zStart ? 1 : -1;

  for (let s = 0; s < numStations - 1; s++) {
    const rowA = s * ringCount;
    const rowB = (s + 1) * ringCount;
    for (let i = 0; i < segsPerRing; i++) {
      const next = (i + 1) % ringCount;
      const a = rowA + i;
      const b = rowA + next;
      const c = rowB + next;
      const d = rowB + i;
      if (zSign > 0) {
        indices.push(a, b, c, a, c, d);
      } else {
        indices.push(a, c, b, a, d, c);
      }
    }
  }

  if (capStart && closedRing) {
    const st = stations[0];
    let cx = 0;
    let cy = 0;
    for (const [x, y] of st.points) {
      cx += x;
      cy += y;
    }
    cx /= ringCount;
    cy /= ringCount;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, st.z);
    uvs.push(0.5, 0.5);
    for (let i = 0; i < ringCount; i++) {
      const next = (i + 1) % ringCount;
      if (zSign > 0) {
        indices.push(centerIdx, next, i);
      } else {
        indices.push(centerIdx, i, next);
      }
    }
  }

  if (capEnd && closedRing) {
    const st = stations[numStations - 1];
    let cx = 0;
    let cy = 0;
    for (const [x, y] of st.points) {
      cx += x;
      cy += y;
    }
    cx /= ringCount;
    cy /= ringCount;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, st.z);
    uvs.push(0.5, 0.5);
    const base = (numStations - 1) * ringCount;
    for (let i = 0; i < ringCount; i++) {
      const next = (i + 1) % ringCount;
      if (zSign > 0) {
        indices.push(centerIdx, base + i, base + next);
      } else {
        indices.push(centerIdx, base + next, base + i);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a rounded super-ellipse ring (counter-clockwise in XY when viewed from +Z).
 */
function makeRoundedRectRing(
  halfW: number,
  yBottom: number,
  yTop: number,
  topCrown: number,
  sideBulge = 0.0,
  segments = 24
): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const yMid = (yBottom + yTop) * 0.5;
  const halfH = Math.max(0.008, (yTop - yBottom) * 0.5);

  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2; // 0 = +X, PI/2 = +Y
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    // Super-ellipse shaping: flatter bottom, sleek crowned top
    const expX = s < 0 ? 0.68 : 0.82;
    const expY = s < 0 ? 0.58 : 0.78;
    const sx = Math.sign(c) * Math.pow(Math.abs(c), expX);
    const sy = Math.sign(s) * Math.pow(Math.abs(s), expY);

    let x = sx * halfW;
    // Narrow upper shoulders slightly for sleek F1 monocoque/nose look
    if (s > 0.15) {
      x *= 1 - 0.14 * s;
    }
    x += Math.sign(c) * sideBulge * Math.pow(Math.max(0, 1 - Math.abs(s)), 1.5);

    let y = yMid + sy * halfH;
    if (s > 0) {
      y += topCrown * Math.pow(s, 1.4);
    }
    pts.push([x, y]);
  }
  return pts;
}

/**
 * Builds a cambered 3D airfoil wing spanning across X with optional chevron sweep,
 * vertical arch (anhedral/spoon), chord taper, and angle-of-attack twist.
 */
function createAirfoilWingGeometry(params: {
  span: number;
  spanSegments?: number;
  profileSegments?: number;
  chordAt: (tAbs: number) => number; // tAbs in [0, 1] from center to tip
  thicknessAt: (tAbs: number) => number;
  camberAt: (tAbs: number) => number;
  aoaAt: (tAbs: number) => number; // radians, positive tilts leading edge DOWN (downforce)
  zLeadingAt: (tAbs: number) => number;
  yLeadingAt: (tAbs: number) => number;
}): THREE.BufferGeometry {
  const spanSegs = params.spanSegments ?? 28;
  const profSegs = params.profileSegments ?? 18;
  const halfSpan = params.span * 0.5;

  // Build closed airfoil profile parameter u in [0, 1] around perimeter
  // Top surface from LE (0) to TE (1), then bottom surface from TE (1) to LE (0)
  const profileCount = profSegs * 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let ix = 0; ix <= spanSegs; ix++) {
    const uSpan = ix / spanSegs; // 0 (-X) to 1 (+X)
    const x = -halfSpan + uSpan * params.span;
    const tAbs = Math.abs(uSpan * 2 - 1);

    const chord = params.chordAt(tAbs);
    const thick = params.thicknessAt(tAbs);
    const camber = params.camberAt(tAbs);
    const aoa = params.aoaAt(tAbs);
    const zLE = params.zLeadingAt(tAbs);
    const yLE = params.yLeadingAt(tAbs);

    const cosA = Math.cos(aoa);
    const sinA = Math.sin(aoa);

    for (let ip = 0; ip < profileCount; ip++) {
      const isTop = ip < profSegs;
      const frac = isTop ? ip / profSegs : (profileCount - ip) / profSegs;
      // Cosine spacing concentrates points at leading & trailing edges
      const s = 0.5 * (1 - Math.cos(frac * Math.PI));

      // NACA-style symmetric thickness distribution
      const yt =
        5 *
        thick *
        (0.2969 * Math.sqrt(Math.max(0, s)) -
          0.126 * s -
          0.3516 * s * s +
          0.2843 * s * s * s -
          0.1036 * s * s * s * s);

      // Parabolic camber (inverted for F1 downforce: curved upward toward TE)
      const yc = camber * 4 * s * (1 - s);

      // Local coordinates: localZ goes from 0 (LE) to -chord (TE)
      const localZ = -s * chord;
      const localY = (isTop ? yt : -yt) + yc;

      // Rotate by aoa around X: positive aoa lifts trailing edge (+Y) for downforce
      const rotZ = localZ * cosA - localY * sinA;
      const rotY = -localZ * sinA + localY * cosA;

      positions.push(x, yLE + rotY, zLE + rotZ);
      uvs.push(uSpan, ip / profileCount);
    }
  }

  for (let ix = 0; ix < spanSegs; ix++) {
    const rowA = ix * profileCount;
    const rowB = (ix + 1) * profileCount;
    for (let ip = 0; ip < profileCount; ip++) {
      const next = (ip + 1) % profileCount;
      const a = rowA + ip;
      const b = rowA + next;
      const c = rowB + next;
      const d = rowB + ip;
      indices.push(a, c, b, a, d, c);
    }
  }

  // Cap left (-X) and right (+X) ends
  const addCap = (rowOffset: number, flip: boolean) => {
    let cy = 0;
    let cz = 0;
    const cx = positions[rowOffset * 3];
    for (let ip = 0; ip < profileCount; ip++) {
      cy += positions[(rowOffset + ip) * 3 + 1];
      cz += positions[(rowOffset + ip) * 3 + 2];
    }
    cy /= profileCount;
    cz /= profileCount;
    const cIdx = positions.length / 3;
    positions.push(cx, cy, cz);
    uvs.push(0.5, 0.5);
    for (let ip = 0; ip < profileCount; ip++) {
      const next = (ip + 1) % profileCount;
      if (flip) {
        indices.push(cIdx, rowOffset + next, rowOffset + ip);
      } else {
        indices.push(cIdx, rowOffset + ip, rowOffset + next);
      }
    }
  };
  addCap(0, false);
  addCap(spanSegs * profileCount, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a slightly curved decal plane (optionally horizontally flipped for mirrored graphics like charging bulls).
 */
function createDecalMesh(
  material: THREE.Material,
  width: number,
  height: number,
  options: { curveY?: number; flipU?: boolean; name?: string } = {}
): THREE.Mesh {
  const segX = 8;
  const segY = 4;
  const geo = new THREE.PlaneGeometry(width, height, segX, segY);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  if (options.curveY) {
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const normY = height > 0 ? y / (height * 0.5) : 0;
      const zCurve = -options.curveY * normY * normY;
      pos.setZ(i, zCurve);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  if (options.flipU) {
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, 1 - uv.getX(i));
    }
    uv.needsUpdate = true;
  }

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = options.name ?? 'livery_decal';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  return mesh;
}

function tupleToVec3(tuple: Vec3Tuple | undefined, fallback: Vec3Tuple): THREE.Vector3 {
  const t = tuple ?? fallback;
  return new THREE.Vector3(t[0], t[1], t[2]);
}

function registerMesh(
  mesh: THREE.Mesh,
  xrayTargets: THREE.Mesh[],
  options: { castShadow?: boolean; receiveShadow?: boolean; includeXray?: boolean } = {}
): THREE.Mesh {
  mesh.castShadow = options.castShadow ?? true;
  mesh.receiveShadow = options.receiveShadow ?? true;
  if (options.includeXray ?? true) {
    xrayTargets.push(mesh);
  }
  return mesh;
}

/**
 * Builds the procedural Red Bull Racing F1 Exterior Aero Bodywork & Livery subsystem.
 * Coordinate convention: Right-Handed Y-Up, meters, +Z forward, +Y up, +X driver-left.
 */
export function buildExteriorArmor(
  materials: VehicleMaterials,
  spec: VehicleSpec
): SubsystemBuildResult {
  const root = new THREE.Group();
  root.name = 'exteriorArmor';

  const pivots: Record<string, THREE.Object3D> = {};
  const explodeParts: ExplodePart[] = [];
  const xrayTargets: THREE.Mesh[] = [];

  const dims = spec.dimensions;
  const noseTipZ = dims?.noseTipZ ?? 2.92;
  const frontWingWidth = dims?.frontWingWidth ?? 1.98;
  const rearWingWidth = dims?.rearWingWidth ?? 1.04;

  // =========================================================================
  // 1. FORWARD UPPER MONOCOQUE COWL (fixed bridge from cockpit to nose cone)
  // =========================================================================
  const forwardCowlGroup = new THREE.Group();
  forwardCowlGroup.name = 'forward_cowl';
  {
    const cowlStations: LoftStation[] = [
      { z: 0.58, points: makeRoundedRectRing(0.285, 0.34, 0.565, 0.028, 0.01) },
      { z: 0.80, points: makeRoundedRectRing(0.272, 0.31, 0.555, 0.025, 0.008) },
      { z: 1.05, points: makeRoundedRectRing(0.252, 0.28, 0.535, 0.022, 0.006) },
      { z: 1.32, points: makeRoundedRectRing(0.228, 0.255, 0.505, 0.02, 0.004) },
      { z: 1.44, points: makeRoundedRectRing(0.216, 0.242, 0.488, 0.018, 0.003) },
    ];
    const cowlGeo = createLoftedGeometry(cowlStations, { closedRing: true, capStart: false, capEnd: false });
    const cowlMesh = registerMesh(new THREE.Mesh(cowlGeo, materials.navyPaint), xrayTargets);
    cowlMesh.name = 'forward_cowl_shell';
    forwardCowlGroup.add(cowlMesh);

    // TAG Heuer shield on upper forward cowl
    const tagDecal = createDecalMesh(materials.decals.tagHeuer, 0.22, 0.22, {
      name: 'decal_tag_heuer',
    });
    tagDecal.position.set(0, 0.546, 1.04);
    tagDecal.rotation.set(-Math.PI / 2 + 0.12, 0, 0);
    forwardCowlGroup.add(tagDecal);

    // Subtle crimson accent stripe along cockpit-side / forward cowl flanks
    for (const side of [1, -1]) {
      const stripeGeo = new THREE.BoxGeometry(0.008, 0.014, 0.62);
      const stripe = registerMesh(new THREE.Mesh(stripeGeo, materials.redBullRed), xrayTargets, {
        castShadow: false,
      });
      stripe.position.set(side * 0.262, 0.455, 0.96);
      stripe.rotation.y = side * -0.085;
      stripe.rotation.x = 0.09;
      forwardCowlGroup.add(stripe);

      // BYBIT compact on forward monocoque sides (behind front wheels, matching reference)
      const bybitSide = createDecalMesh(materials.decals.bybitCompact, 0.34, 0.105, {
        name: side > 0 ? 'decal_bybit_cowl_l' : 'decal_bybit_cowl_r',
      });
      bybitSide.position.set(side * 0.266, 0.415, 0.98);
      bybitSide.rotation.set(0, side * (Math.PI / 2 - 0.08), 0);
      forwardCowlGroup.add(bybitSide);
    }

    // Small pitot sensor mast on upper nose cowl
    const pitotBase = registerMesh(
      new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.085, 8), materials.carbonMatte),
      xrayTargets
    );
    pitotBase.position.set(0, 0.585, 0.86);
    pitotBase.rotation.x = -0.18;
    forwardCowlGroup.add(pitotBase);

    const pitotTip = registerMesh(
      new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.075, 8), materials.brushedTitanium),
      xrayTargets
    );
    pitotTip.position.set(0, 0.625, 0.885);
    pitotTip.rotation.x = Math.PI / 2;
    forwardCowlGroup.add(pitotTip);
  }
  root.add(forwardCowlGroup);

  // =========================================================================
  // 2. NOSE CONE (`nose_cone` pivot — detachable / explodable)
  // =========================================================================
  const nosePivotPos = tupleToVec3(spec.pivots?.nose_cone, [0, 0.32, 1.44]);
  const noseConePivot = new THREE.Group();
  noseConePivot.name = 'nose_cone';
  noseConePivot.position.copy(nosePivotPos);

  const noseWorldAlign = new THREE.Group();
  noseWorldAlign.position.set(-nosePivotPos.x, -nosePivotPos.y, -nosePivotPos.z);
  noseConePivot.add(noseWorldAlign);
  {
    // Rear matte navy section of nose cone (z = 1.42 -> 2.10)
    const noseNavyStations: LoftStation[] = [
      { z: 1.42, points: makeRoundedRectRing(0.218, 0.242, 0.490, 0.018) },
      { z: 1.62, points: makeRoundedRectRing(0.198, 0.222, 0.455, 0.017) },
      { z: 1.82, points: makeRoundedRectRing(0.178, 0.200, 0.415, 0.016) },
      { z: 1.98, points: makeRoundedRectRing(0.162, 0.184, 0.382, 0.015) },
      { z: 2.10, points: makeRoundedRectRing(0.150, 0.172, 0.356, 0.014) },
    ];
    const noseNavyMesh = registerMesh(
      new THREE.Mesh(
        createLoftedGeometry(noseNavyStations, { closedRing: true, capStart: true, capEnd: false }),
        materials.navyPaint
      ),
      xrayTargets
    );
    noseNavyMesh.name = 'nose_cone_navy';
    noseWorldAlign.add(noseNavyMesh);

    // Vibrant Red Bull Yellow nose tip section (z = 2.10 -> noseTipZ)
    const noseYellowStations: LoftStation[] = [
      { z: 2.10, points: makeRoundedRectRing(0.150, 0.172, 0.356, 0.014) },
      { z: 2.28, points: makeRoundedRectRing(0.132, 0.158, 0.314, 0.013) },
      { z: 2.48, points: makeRoundedRectRing(0.114, 0.144, 0.266, 0.012) },
      { z: 2.68, points: makeRoundedRectRing(0.095, 0.134, 0.218, 0.010) },
      { z: 2.83, points: makeRoundedRectRing(0.072, 0.128, 0.178, 0.008) },
      { z: noseTipZ - 0.02, points: makeRoundedRectRing(0.042, 0.126, 0.154, 0.005) },
      { z: noseTipZ, points: makeRoundedRectRing(0.016, 0.132, 0.144, 0.002) },
    ];
    const noseYellowMesh = registerMesh(
      new THREE.Mesh(
        createLoftedGeometry(noseYellowStations, { closedRing: true, capStart: false, capEnd: true }),
        materials.redBullYellow
      ),
      xrayTargets
    );
    noseYellowMesh.name = 'nose_cone_yellow_tip';
    noseWorldAlign.add(noseYellowMesh);

    // Small dark driver cooling vent slot near nose tip
    const tipVent = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.012, 0.032), materials.carbonMatte),
      xrayTargets,
      { castShadow: false }
    );
    tipVent.position.set(0, 0.168, noseTipZ - 0.11);
    tipVent.rotation.x = 0.26;
    noseWorldAlign.add(tipVent);

    // Driver Number #1 on top of navy nose
    const num1Decal = createDecalMesh(materials.decals.driverNumber1, 0.20, 0.20, {
      name: 'decal_driver_number_1',
    });
    num1Decal.position.set(0, 0.448, 1.72);
    num1Decal.rotation.set(-Math.PI / 2 + 0.21, 0, 0);
    noseWorldAlign.add(num1Decal);

    // Compact sponsor text bar ahead of #1 (Oracle/Bybit accent on upper nose)
    const noseOracle = createDecalMesh(materials.decals.oracle, 0.20, 0.052, {
      name: 'decal_nose_oracle',
    });
    noseOracle.position.set(0, 0.398, 1.96);
    noseOracle.rotation.set(-Math.PI / 2 + 0.22, 0, 0);
    noseWorldAlign.add(noseOracle);

    // Charging Red Bull silhouette on both yellow nose flanks (charging forward!)
    for (const side of [1, -1]) {
      const noseBull = createDecalMesh(materials.decals.bullSilhouette, 0.36, 0.175, {
        flipU: side < 0,
        name: side > 0 ? 'decal_nose_bull_l' : 'decal_nose_bull_r',
      });
      noseBull.position.set(side * 0.128, 0.242, 2.34);
      noseBull.rotation.set(0, side * (Math.PI / 2 - 0.095), side * -0.14);
      noseWorldAlign.add(noseBull);
    }

    // Small FIA nose camera pods mounted on sides of nose behind front axle
    for (const side of [1, -1]) {
      const camStalk = registerMesh(
        new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.016, 0.042), materials.carbonMatte),
        xrayTargets
      );
      camStalk.position.set(side * 0.205, 0.30, 1.66);
      noseWorldAlign.add(camStalk);

      const camPod = registerMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.085, 10), materials.carbonGloss),
        xrayTargets
      );
      camPod.rotation.x = Math.PI / 2;
      camPod.position.set(side * 0.235, 0.30, 1.66);
      noseWorldAlign.add(camPod);
    }
  }
  root.add(noseConePivot);
  pivots.nose_cone = noseConePivot;
  explodeParts.push({
    object: noseConePivot,
    basePos: noseConePivot.position.clone(),
    explodeOffset: tupleToVec3(spec.explodeParts?.nose_cone, [0, 0.08, 0.95]),
    name: 'nose_cone',
  });

  // =========================================================================
  // 3. MULTI-ELEMENT FRONT WING (4 cambered elements + S-curve endplates)
  // =========================================================================
  const frontWingGroup = new THREE.Group();
  frontWingGroup.name = 'front_wing';
  {
    const fwSpan = frontWingWidth - 0.04; // leave room for endplate thickness

    // Element 1: Mainplane (lowest, longest chord, central spoon dip under nose)
    const mainplaneGeo = createAirfoilWingGeometry({
      span: fwSpan,
      chordAt: (t) => 0.25 - 0.045 * t,
      thicknessAt: (t) => 0.022 - 0.004 * t,
      camberAt: () => 0.016,
      aoaAt: (t) => 0.08 + 0.04 * t,
      zLeadingAt: (t) => 2.86 - 0.14 * t * t,
      yLeadingAt: (t) => 0.072 + 0.028 * Math.pow(t, 1.4),
    });
    const mainplane = registerMesh(new THREE.Mesh(mainplaneGeo, materials.carbonWeave), xrayTargets);
    mainplane.name = 'front_wing_mainplane';
    frontWingGroup.add(mainplane);

    // Element 2: Second carbon flap
    const flap2Geo = createAirfoilWingGeometry({
      span: fwSpan - 0.02,
      chordAt: (t) => 0.165 - 0.025 * t,
      thicknessAt: () => 0.015,
      camberAt: () => 0.014,
      aoaAt: (t) => 0.17 + 0.06 * t,
      zLeadingAt: (t) => 2.66 - 0.12 * t * t,
      yLeadingAt: (t) => 0.112 + 0.032 * Math.pow(t, 1.3),
    });
    const flap2 = registerMesh(new THREE.Mesh(flap2Geo, materials.carbonWeave), xrayTargets);
    flap2.name = 'front_wing_flap_2';
    frontWingGroup.add(flap2);

    // Element 3: Third carbon flap
    const flap3Geo = createAirfoilWingGeometry({
      span: fwSpan - 0.03,
      chordAt: (t) => 0.145 - 0.02 * t,
      thicknessAt: () => 0.014,
      camberAt: () => 0.013,
      aoaAt: (t) => 0.26 + 0.08 * t,
      zLeadingAt: (t) => 2.52 - 0.10 * t * t,
      yLeadingAt: (t) => 0.148 + 0.036 * Math.pow(t, 1.3),
    });
    const flap3 = registerMesh(new THREE.Mesh(flap3Geo, materials.carbonWeave), xrayTargets);
    flap3.name = 'front_wing_flap_3';
    frontWingGroup.add(flap3);

    // Element 4: Uppermost high-camber flap (carries bold BYBIT decals)
    const flap4Geo = createAirfoilWingGeometry({
      span: fwSpan - 0.04,
      chordAt: (t) => 0.135 - 0.03 * t * t,
      thicknessAt: () => 0.013,
      camberAt: () => 0.012,
      aoaAt: (t) => 0.34 + 0.09 * t,
      zLeadingAt: (t) => 2.40 - 0.09 * t * t,
      yLeadingAt: (t) => 0.186 + 0.042 * Math.pow(t, 1.3),
    });
    const flap4 = registerMesh(new THREE.Mesh(flap4Geo, materials.carbonWeave), xrayTargets);
    flap4.name = 'front_wing_flap_4';
    frontWingGroup.add(flap4);

    // Crimson red racing stripe accents across front wing elements 2 & 3 (matching reference)
    for (const side of [1, -1]) {
      const stripe2 = registerMesh(
        new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.006, 0.042), materials.redBullRed),
        xrayTargets,
        { castShadow: false }
      );
      stripe2.position.set(side * 0.50, 0.148, 2.55);
      stripe2.rotation.set(0.22, side * -0.14, side * 0.035);
      frontWingGroup.add(stripe2);

      const stripe3 = registerMesh(
        new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.006, 0.038), materials.redBullRed),
        xrayTargets,
        { castShadow: false }
      );
      stripe3.position.set(side * 0.50, 0.188, 2.43);
      stripe3.rotation.set(0.30, side * -0.12, side * 0.04);
      frontWingGroup.add(stripe3);

      // BYBIT decal on upper front wing flap (both left and right sides)
      const fwBybit = createDecalMesh(materials.decals.bybit, 0.42, 0.11, {
        name: side > 0 ? 'decal_fw_bybit_l' : 'decal_fw_bybit_r',
      });
      fwBybit.position.set(side * 0.49, 0.242, 2.31);
      fwBybit.rotation.set(-Math.PI / 2 + 0.38, side * -0.10, side * 0.04);
      frontWingGroup.add(fwBybit);
    }

    // Twin central FIA nose-mount pylons connecting nose underside to mainplane
    const pylonShape = new THREE.Shape();
    pylonShape.moveTo(0, 0);
    pylonShape.lineTo(0.24, 0);
    pylonShape.lineTo(0.28, 0.12);
    pylonShape.lineTo(0.06, 0.13);
    pylonShape.closePath();
    const pylonGeo = new THREE.ExtrudeGeometry(pylonShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    pylonGeo.center();

    for (const side of [1, -1]) {
      const pylon = registerMesh(new THREE.Mesh(pylonGeo, materials.carbonMatte), xrayTargets);
      pylon.rotation.y = Math.PI / 2;
      pylon.position.set(side * 0.065, 0.135, 2.56);
      frontWingGroup.add(pylon);

      // Small metallic flap adjuster brackets
      for (const xFrac of [0.32, 0.68]) {
        const adj = registerMesh(
          new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.032, 0.05), materials.brushedTitanium),
          xrayTargets
        );
        adj.position.set(side * xFrac, 0.185, 2.40);
        frontWingGroup.add(adj);
      }
    }

    // Swept S-curve outer endplates + curved diveplanes
    const endplateShape = new THREE.Shape();
    endplateShape.moveTo(0.0, 0.0);
    endplateShape.lineTo(0.52, 0.0);
    endplateShape.quadraticCurveTo(0.56, 0.06, 0.48, 0.24);
    endplateShape.quadraticCurveTo(0.36, 0.30, 0.04, 0.26);
    endplateShape.quadraticCurveTo(-0.02, 0.18, 0.0, 0.0);

    const endplateGeo = new THREE.ExtrudeGeometry(endplateShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 3,
    });
    endplateGeo.translate(-0.26, 0, -0.008);

    const diveplaneShape = new THREE.Shape();
    diveplaneShape.moveTo(0, 0);
    diveplaneShape.quadraticCurveTo(0.18, 0.02, 0.36, 0.08);
    diveplaneShape.lineTo(0.35, 0.105);
    diveplaneShape.quadraticCurveTo(0.16, 0.045, 0, 0.022);
    diveplaneShape.closePath();
    const diveplaneGeo = new THREE.ExtrudeGeometry(diveplaneShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 2,
    });

    for (const side of [1, -1]) {
      const epGroup = new THREE.Group();
      epGroup.position.set(side * (fwSpan * 0.5 + 0.006), 0.075, 2.50);
      epGroup.rotation.z = side * -0.09; // subtle S-curve outward top flare

      const epMesh = registerMesh(new THREE.Mesh(endplateGeo, materials.navyPaint), xrayTargets);
      epMesh.rotation.y = Math.PI / 2;
      epMesh.name = side > 0 ? 'front_wing_endplate_l' : 'front_wing_endplate_r';
      epGroup.add(epMesh);

      // Carbon lower footplate lip
      const footplate = registerMesh(
        new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.014, 0.52), materials.carbonGloss),
        xrayTargets
      );
      footplate.position.set(side * 0.015, 0.006, 0.01);
      epGroup.add(footplate);

      // Curved outer diveplane (canard) — sweeps cleanly upward from front to rear on both sides
      const diveplane = registerMesh(new THREE.Mesh(diveplaneGeo, materials.carbonGloss), xrayTargets);
      diveplane.rotation.y = Math.PI / 2;
      diveplane.position.set(side > 0 ? 0.008 : -0.056, 0.045, 0.16);
      epGroup.add(diveplane);

      // Mobil 1 decal on outer face of front wing endplate
      const mobilFw = createDecalMesh(materials.decals.mobil1, 0.34, 0.105, {
        name: side > 0 ? 'decal_fw_mobil1_l' : 'decal_fw_mobil1_r',
      });
      mobilFw.position.set(side * 0.018, 0.165, -0.02);
      mobilFw.rotation.y = side * (Math.PI / 2);
      epGroup.add(mobilFw);

      // Claro decal on inner face of front wing endplate (matching reference image!)
      const claroFw = createDecalMesh(materials.decals.claro, 0.30, 0.095, {
        name: side > 0 ? 'decal_fw_claro_l' : 'decal_fw_claro_r',
      });
      claroFw.position.set(-side * 0.018, 0.165, -0.02);
      claroFw.rotation.y = -side * (Math.PI / 2);
      epGroup.add(claroFw);

      frontWingGroup.add(epGroup);
    }
  }
  root.add(frontWingGroup);
  explodeParts.push({
    object: frontWingGroup,
    basePos: frontWingGroup.position.clone(),
    explodeOffset: tupleToVec3(spec.explodeParts?.front_wing, [0, -0.05, 1.35]),
    name: 'front_wing',
  });

  // =========================================================================
  // 4. SCULPTED UNDERCUT SIDEPODS (Left +X and Right -X)
  // =========================================================================
  function buildSidepod(side: 1 | -1): THREE.Group {
    const spGroup = new THREE.Group();
    spGroup.name = side > 0 ? 'sidepod_left' : 'sidepod_right';

    // Build custom undercut cross-section ring for one sidepod
    const makeSidepodRing = (
      xInner: number,
      xOuterTop: number,
      xOuterMid: number,
      xOuterBot: number,
      yBot: number,
      yTop: number,
      gulleyDip: number
    ): Array<[number, number]> => {
      // Ordered counter-clockwise for side = +1; mirrored & reversed for side = -1
      const raw: Array<[number, number]> = [
        [xInner, yBot + 0.02],
        [xOuterBot * 0.68 + xInner * 0.32, yBot],
        [xOuterBot, yBot + 0.015],
        // Deep Red Bull undercut curve rising to outer shoulder
        [xOuterBot + (xOuterMid - xOuterBot) * 0.35, yBot + (yTop - yBot) * 0.22],
        [xOuterMid * 0.92, yBot + (yTop - yBot) * 0.44],
        [xOuterMid, yBot + (yTop - yBot) * 0.66],
        [xOuterTop, yBot + (yTop - yBot) * 0.86],
        [xOuterTop * 0.93 + xInner * 0.07, yTop - 0.008],
        // Waterslide / downwash upper deck dip
        [(xOuterTop + xInner) * 0.55, yTop - gulleyDip],
        [xInner + 0.06, yTop + 0.01],
        [xInner, yTop - 0.01],
        [xInner, (yTop + yBot) * 0.5],
      ];

      if (side > 0) {
        return raw;
      }
      // Mirror X and reverse winding to preserve outward normals
      return raw.map(([x, y]): [number, number] => [-x, y]).reverse();
    };

    // 10 stations from high-inlet leading edge (z = +0.58) to Coke-bottle rear (z = -1.42)
    // Stays strictly inside x <= 0.72 and narrows to x <= 0.36 before rear wheel (z = -1.44, x = 0.587)
    const spStations: LoftStation[] = [
      { z: 0.58, points: makeSidepodRing(0.28, 0.61, 0.58, 0.40, 0.30, 0.535, 0.004) },
      { z: 0.42, points: makeSidepodRing(0.28, 0.69, 0.71, 0.46, 0.22, 0.545, 0.008) },
      { z: 0.18, points: makeSidepodRing(0.28, 0.71, 0.73, 0.52, 0.16, 0.538, 0.016) },
      { z: -0.10, points: makeSidepodRing(0.27, 0.69, 0.71, 0.54, 0.145, 0.515, 0.022) },
      { z: -0.42, points: makeSidepodRing(0.25, 0.63, 0.65, 0.50, 0.14, 0.478, 0.026) },
      { z: -0.74, points: makeSidepodRing(0.22, 0.54, 0.56, 0.43, 0.135, 0.432, 0.022) },
      { z: -1.04, points: makeSidepodRing(0.19, 0.44, 0.46, 0.36, 0.13, 0.382, 0.015) },
      { z: -1.28, points: makeSidepodRing(0.17, 0.36, 0.38, 0.30, 0.13, 0.335, 0.008) },
      { z: -1.44, points: makeSidepodRing(0.15, 0.29, 0.30, 0.24, 0.135, 0.295, 0.004) },
    ];

    const spMesh = registerMesh(
      new THREE.Mesh(
        createLoftedGeometry(spStations, { closedRing: true, capStart: true, capEnd: true }),
        materials.navyPaint
      ),
      xrayTargets
    );
    spMesh.name = side > 0 ? 'sidepod_shell_l' : 'sidepod_shell_r';
    spGroup.add(spMesh);

    // Dark recessed cooling inlet mouth at leading edge (high-inlet shark-bite undercut)
    const inletRim = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.135, 0.055), materials.carbonMatte),
      xrayTargets
    );
    inletRim.position.set(side * 0.46, 0.445, 0.568);
    inletRim.rotation.y = side * -0.14;
    spGroup.add(inletRim);

    // Overhanging upper inlet visor lip (signature RB20 overbite)
    const overbiteLip = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.022, 0.12), materials.navyPaint),
      xrayTargets
    );
    overbiteLip.position.set(side * 0.465, 0.525, 0.61);
    overbiteLip.rotation.y = side * -0.14;
    overbiteLip.rotation.x = 0.06;
    spGroup.add(overbiteLip);

    // Recessed radiator face inside the inlet mouth
    const inletCore = registerMesh(
      new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.105), materials.radiatorCore),
      xrayTargets,
      { castShadow: false }
    );
    inletCore.position.set(side * 0.46, 0.445, 0.597);
    inletCore.rotation.y = side * -0.14;
    spGroup.add(inletCore);

    // Lower bargeboard / floor leading-edge aero winglet carrying yellow RAUCH badge
    const bargeShape = new THREE.Shape();
    bargeShape.moveTo(0, 0);
    bargeShape.lineTo(0.68, 0);
    bargeShape.quadraticCurveTo(0.72, 0.12, 0.56, 0.16);
    bargeShape.quadraticCurveTo(0.24, 0.18, 0.04, 0.12);
    bargeShape.closePath();
    const bargeGeo = new THREE.ExtrudeGeometry(bargeShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 2,
    });
    bargeGeo.translate(-0.34, 0, -0.011);

    const bargeMesh = registerMesh(new THREE.Mesh(bargeGeo, materials.carbonGloss), xrayTargets);
    bargeMesh.rotation.y = Math.PI / 2;
    bargeMesh.position.set(side * 0.725, 0.085, 0.34);
    spGroup.add(bargeMesh);

    // RAUCH yellow oval badge on lower leading-edge bargeboard (matches reference photo!)
    const rauchDecal = createDecalMesh(materials.decals.rauch, 0.25, 0.105, {
      name: side > 0 ? 'decal_rauch_l' : 'decal_rauch_r',
    });
    rauchDecal.position.set(side * 0.742, 0.155, 0.44);
    rauchDecal.rotation.y = side * (Math.PI / 2);
    spGroup.add(rauchDecal);

    // Bold white ORACLE wordmark along the sculpted sidepod flank
    const oracleDecal = createDecalMesh(materials.decals.oracle, 0.96, 0.24, {
      curveY: 0.012,
      name: side > 0 ? 'decal_oracle_l' : 'decal_oracle_r',
    });
    oracleDecal.position.set(side * 0.708, 0.365, -0.14);
    oracleDecal.rotation.set(0, side * (Math.PI / 2 - 0.145), side * 0.04);
    spGroup.add(oracleDecal);

    // ROKT decal on upper cockpit-side coaming
    const roktDecal = createDecalMesh(materials.decals.rokt, 0.28, 0.088, {
      name: side > 0 ? 'decal_rokt_l' : 'decal_rokt_r',
    });
    roktDecal.position.set(side * 0.338, 0.568, -0.12);
    roktDecal.rotation.y = side * (Math.PI / 2 - 0.04);
    spGroup.add(roktDecal);

    // Crimson "Red Bull" text on rear sidepod / engine-cover shoulder
    const rbTextDecal = createDecalMesh(materials.decals.redBullText, 0.42, 0.13, {
      name: side > 0 ? 'decal_redbull_text_l' : 'decal_redbull_text_r',
    });
    rbTextDecal.position.set(side * 0.535, 0.465, -0.82);
    rbTextDecal.rotation.set(0, side * (Math.PI / 2 - 0.24), side * 0.08);
    spGroup.add(rbTextDecal);

    return spGroup;
  }

  const sidepodLeft = buildSidepod(1);
  const sidepodRight = buildSidepod(-1);
  root.add(sidepodLeft, sidepodRight);

  explodeParts.push(
    {
      object: sidepodLeft,
      basePos: sidepodLeft.position.clone(),
      explodeOffset: tupleToVec3(spec.explodeParts?.sidepod_left, [0.85, 0.12, 0.0]),
      name: 'sidepod_left',
    },
    {
      object: sidepodRight,
      basePos: sidepodRight.position.clone(),
      explodeOffset: tupleToVec3(spec.explodeParts?.sidepod_right, [-0.85, 0.12, 0.0]),
      name: 'sidepod_right',
    }
  );

  // =========================================================================
  // 5. HINGED ENGINE COVER (`engine_cover` pivot) — opens upward/rearward
  // =========================================================================
  const engineCoverPivotPos = tupleToVec3(spec.pivots?.engine_cover, [0, 0.48, -1.68]);
  const engineCoverPivot = new THREE.Group();
  engineCoverPivot.name = 'engine_cover';
  engineCoverPivot.position.copy(engineCoverPivotPos);

  const engineCoverAlign = new THREE.Group();
  engineCoverAlign.position.set(
    -engineCoverPivotPos.x,
    -engineCoverPivotPos.y,
    -engineCoverPivotPos.z
  );
  engineCoverPivot.add(engineCoverAlign);
  {
    // Helper for the iconic tear-drop / airbox spine cross-section (high narrow crown, wider base)
    const makeAirboxRing = (
      baseHalfW: number,
      topHalfW: number,
      yBase: number,
      yTop: number
    ): Array<[number, number]> => {
      const segs = 20;
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1); // 0 (+X base) -> 0.5 (top center) -> 1 (-X base)
        const angle = t * Math.PI;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const widthBlend = baseHalfW * (1 - sinA * 0.72) + topHalfW * sinA * 0.72;
        const x = cosA * widthBlend;
        const y = yBase + Math.pow(sinA, 0.85) * (yTop - yBase);
        pts.push([x, y]);
      }
      // Close underside gently so it is a thin-walled hollow canopy over the V6
      return pts;
    };

    // 5a. Vibrant Red Bull Yellow roll-hoop airbox & upper bull hump (z = -0.16 -> -1.06)
    const airboxYellowStations: LoftStation[] = [
      { z: -0.16, points: makeAirboxRing(0.28, 0.135, 0.56, 0.885) },
      { z: -0.28, points: makeAirboxRing(0.31, 0.145, 0.54, 0.895) },
      { z: -0.50, points: makeAirboxRing(0.33, 0.140, 0.52, 0.875) },
      { z: -0.75, points: makeAirboxRing(0.32, 0.125, 0.49, 0.825) },
      { z: -0.96, points: makeAirboxRing(0.29, 0.105, 0.46, 0.755) },
      { z: -1.08, points: makeAirboxRing(0.27, 0.095, 0.44, 0.715) },
    ];
    const yellowAirboxGeo = createLoftedGeometry(airboxYellowStations, {
      closedRing: true,
      capStart: true,
      capEnd: false,
    });
    const yellowAirboxMesh = registerMesh(
      new THREE.Mesh(yellowAirboxGeo, materials.redBullYellow),
      xrayTargets
    );
    yellowAirboxMesh.name = 'engine_cover_yellow_airbox';
    engineCoverAlign.add(yellowAirboxMesh);

    // Roll-hoop oval carbon airbox intake opening at front face (z ≈ -0.15)
    const intakeRimGeo = new THREE.TorusGeometry(0.088, 0.022, 12, 24);
    intakeRimGeo.scale(1.18, 0.86, 1.0);
    const intakeRim = registerMesh(
      new THREE.Mesh(intakeRimGeo, materials.redBullYellow),
      xrayTargets
    );
    intakeRim.position.set(0, 0.795, -0.145);
    engineCoverAlign.add(intakeRim);

    // Dark recessed oval airbox cavity
    const intakeCavityGeo = new THREE.CylinderGeometry(0.082, 0.072, 0.16, 20);
    intakeCavityGeo.scale(1.15, 1.0, 0.82);
    const intakeCavity = registerMesh(
      new THREE.Mesh(intakeCavityGeo, materials.carbonMatte),
      xrayTargets,
      { castShadow: false }
    );
    intakeCavity.rotation.x = Math.PI / 2;
    intakeCavity.position.set(0, 0.795, -0.21);
    engineCoverAlign.add(intakeCavity);

    // Internal carbon divider blade inside airbox intake
    const intakeDivider = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.09), materials.carbonGloss),
      xrayTargets
    );
    intakeDivider.position.set(0, 0.77, -0.18);
    engineCoverAlign.add(intakeDivider);

    // 5b. Matte Navy tapered rear engine cover (z = -1.08 -> -1.90)
    const rearCoverStations: LoftStation[] = [
      { z: -1.08, points: makeAirboxRing(0.27, 0.095, 0.44, 0.715) },
      { z: -1.32, points: makeAirboxRing(0.24, 0.075, 0.40, 0.625) },
      { z: -1.58, points: makeAirboxRing(0.20, 0.058, 0.36, 0.525) },
      { z: -1.80, points: makeAirboxRing(0.16, 0.045, 0.33, 0.445) },
      { z: -1.92, points: makeAirboxRing(0.13, 0.036, 0.31, 0.405) },
    ];
    const rearCoverMesh = registerMesh(
      new THREE.Mesh(
        createLoftedGeometry(rearCoverStations, { closedRing: true, capStart: false, capEnd: true }),
        materials.navyPaint
      ),
      xrayTargets
    );
    rearCoverMesh.name = 'engine_cover_navy_tail';
    engineCoverAlign.add(rearCoverMesh);

    // Large iconic Crimson Red Bull charging bull graphics on both yellow engine cover flanks!
    for (const side of [1, -1]) {
      const coverBull = createDecalMesh(materials.decals.bullSilhouette, 0.74, 0.36, {
        flipU: side < 0,
        curveY: 0.025,
        name: side > 0 ? 'decal_engine_bull_l' : 'decal_engine_bull_r',
      });
      coverBull.position.set(side * 0.258, 0.695, -0.62);
      coverBull.rotation.set(0, side * (Math.PI / 2 - 0.06), side * -0.26);
      engineCoverAlign.add(coverBull);

      // Cooling louver gill panels on rear engine cover shoulders
      for (let g = 0; g < 6; g++) {
        const gill = registerMesh(
          new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.052), materials.carbonMatte),
          xrayTargets,
          { castShadow: false }
        );
        gill.position.set(side * (0.23 - g * 0.014), 0.55 - g * 0.024, -1.12 - g * 0.085);
        gill.rotation.set(0.22, side * -0.18, side * 0.45);
        engineCoverAlign.add(gill);
      }
    }

    // 5c. Carbon Shark Fin spine along rear engine cover
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.95, 0);
    finShape.lineTo(1.02, 0.21);
    finShape.quadraticCurveTo(0.65, 0.24, 0.10, 0.23);
    finShape.lineTo(0, 0.14);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.003,
      bevelSize: 0.003,
      bevelSegments: 2,
    });
    finGeo.translate(0, 0, -0.006);
    const sharkFin = registerMesh(new THREE.Mesh(finGeo, materials.carbonWeave), xrayTargets);
    sharkFin.name = 'shark_fin';
    sharkFin.rotation.y = Math.PI / 2;
    sharkFin.position.set(0, 0.52, -0.88);
    engineCoverAlign.add(sharkFin);

    // 5d. Top Black-and-Yellow F1 T-Cam Pod above airbox (height ~0.97m)
    const tCamGroup = new THREE.Group();
    tCamGroup.name = 't_cam_pod';
    tCamGroup.position.set(0, 0.89, -0.22);

    const tCamStalk = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.058, 0.075), materials.carbonGloss),
      xrayTargets
    );
    tCamStalk.position.y = 0.028;
    tCamGroup.add(tCamStalk);

    const tCamBar = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.048), materials.carbonGloss),
      xrayTargets
    );
    tCamBar.position.y = 0.062;
    tCamGroup.add(tCamBar);

    // Vibrant yellow top cap on T-cam (verifies championship car #1 look in reference image)
    const tCamYellowCap = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.244, 0.012, 0.050), materials.redBullYellow),
      xrayTargets
    );
    tCamYellowCap.position.y = 0.074;
    tCamGroup.add(tCamYellowCap);

    // Twin camera lens tips on T-cam ends
    for (const side of [1, -1]) {
      const lens = registerMesh(
        new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.054, 10), materials.carbonMatte),
        xrayTargets
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.set(side * 0.12, 0.065, 0.002);
      tCamGroup.add(lens);
    }
    engineCoverAlign.add(tCamGroup);
  }
  root.add(engineCoverPivot);
  pivots.engine_cover = engineCoverPivot;
  explodeParts.push({
    object: engineCoverPivot,
    basePos: engineCoverPivot.position.clone(),
    explodeOffset: tupleToVec3(spec.explodeParts?.engine_cover, [0, 0.92, -0.25]),
    name: 'engine_cover',
  });

  // =========================================================================
  // 5e. TWIN AERODYNAMIC SIDE MIRRORS (mounted flanking the cockpit)
  // =========================================================================
  const mirrorsGroup = new THREE.Group();
  mirrorsGroup.name = 'aero_mirrors';
  for (const side of [1, -1]) {
    const mGroup = new THREE.Group();
    mGroup.position.set(side * 0.44, 0.59, 0.34);

    // Lower carbon mounting stalk from sidepod/monocoque shoulder
    const lowerStalk = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.014, 0.036), materials.carbonGloss),
      xrayTargets
    );
    lowerStalk.position.set(-side * 0.065, -0.025, -0.01);
    lowerStalk.rotation.z = side * 0.28;
    mGroup.add(lowerStalk);

    // Outer aerodynamic mirror stay
    const outerStay = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.065, 0.032), materials.carbonGloss),
      xrayTargets
    );
    outerStay.position.set(side * 0.068, -0.035, 0);
    mGroup.add(outerStay);

    // Sculpted matte navy teardrop mirror housing
    const housingGeo = new THREE.BoxGeometry(0.135, 0.048, 0.068);
    const housing = registerMesh(new THREE.Mesh(housingGeo, materials.navyPaint), xrayTargets);
    housing.rotation.y = side * -0.14;
    mGroup.add(housing);

    // Upper aero mirror winglet
    const winglet = registerMesh(
      new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.008, 0.048), materials.carbonGloss),
      xrayTargets
    );
    winglet.position.set(0, 0.032, -0.005);
    winglet.rotation.y = side * -0.14;
    mGroup.add(winglet);

    // Chrome reflective mirror glass facing rearward (-Z)
    const mirrorGlass = registerMesh(
      new THREE.Mesh(new THREE.PlaneGeometry(0.118, 0.034), materials.chrome),
      xrayTargets,
      { castShadow: false }
    );
    mirrorGlass.position.set(0, 0, -0.035);
    mirrorGlass.rotation.y = Math.PI + side * -0.14;
    mGroup.add(mirrorGlass);

    mirrorsGroup.add(mGroup);
  }
  root.add(mirrorsGroup);
  explodeParts.push({
    object: mirrorsGroup,
    basePos: mirrorsGroup.position.clone(),
    explodeOffset: new THREE.Vector3(0, 0.45, 0.15),
    name: 'aero_mirrors',
  });

  // =========================================================================
  // 6. SWAN-NECK REAR WING + BEAM WING + FUNCTIONAL DRS FLAP (`drs_flap`)
  // =========================================================================
  const rearWingGroup = new THREE.Group();
  rearWingGroup.name = 'rear_wing';
  {
    const rwSpan = rearWingWidth - 0.03; // ~1.01m (well inside rear tires at ±0.587m)
    const drsPivotPos = tupleToVec3(spec.pivots?.drs_flap, [0, 0.90, -2.54]);

    // Anchor rear wing vertical/longitudinal stack cleanly around drsPivotPos
    const drsHingeY = THREE.MathUtils.clamp(drsPivotPos.y, 0.84, 0.95);
    const drsHingeZ = THREE.MathUtils.clamp(drsPivotPos.z, -2.60, -2.44);

    // 6a. Rear Wing Mainplane (spoon-shaped cambered carbon airfoil)
    const rwMainGeo = createAirfoilWingGeometry({
      span: rwSpan,
      chordAt: (t) => 0.28 - 0.045 * t * t,
      thicknessAt: () => 0.022,
      camberAt: (t) => 0.028 - 0.008 * t,
      aoaAt: (t) => 0.18 - 0.04 * t,
      zLeadingAt: () => drsHingeZ + 0.30,
      yLeadingAt: (t) => drsHingeY - 0.18 + 0.032 * t * t,
    });
    const rwMain = registerMesh(new THREE.Mesh(rwMainGeo, materials.carbonWeave), xrayTargets);
    rwMain.name = 'rear_wing_mainplane';
    rearWingGroup.add(rwMain);

    // 6b. Functional DRS Upper Flap (`drs_flap` pivot at trailing-edge hinge axis!)
    const drsPivot = new THREE.Group();
    drsPivot.name = 'drs_flap';
    drsPivot.position.set(0, drsHingeY, drsHingeZ);

    // Build DRS flap in local coordinates where trailing edge sits right at (0, 0, 0)
    // so rotating drsPivot around local X tilts the leading edge UP to open the DRS slot gap!
    const drsChord = 0.175;
    const drsFlapGeo = createAirfoilWingGeometry({
      span: rwSpan - 0.015,
      chordAt: () => drsChord,
      thicknessAt: () => 0.015,
      camberAt: () => 0.014,
      aoaAt: () => 0.42, // angled downforce position when closed
      zLeadingAt: () => drsChord * Math.cos(0.42),
      yLeadingAt: () => -drsChord * Math.sin(0.42),
    });
    const drsFlapMesh = registerMesh(new THREE.Mesh(drsFlapGeo, materials.navyGloss), xrayTargets);
    drsFlapMesh.name = 'drs_flap_blade';
    drsPivot.add(drsFlapMesh);

    // Bold BYBIT decal across DRS upper flap (front-top face for Hero 3/4 view + rear face!)
    const drsBybitFront = createDecalMesh(materials.decals.bybit, rwSpan * 0.84, 0.155, {
      name: 'decal_drs_bybit_front',
    });
    drsBybitFront.position.set(0, -0.022, 0.088);
    drsBybitFront.rotation.set(-Math.PI / 2 + 0.44, 0, 0);
    drsPivot.add(drsBybitFront);

    const drsBybitRear = createDecalMesh(materials.decals.bybit, rwSpan * 0.84, 0.155, {
      name: 'decal_drs_bybit_rear',
    });
    drsBybitRear.position.set(0, -0.048, 0.072);
    drsBybitRear.rotation.set(Math.PI / 2 + 0.44, 0, Math.PI);
    drsPivot.add(drsBybitRear);

    // Carbon DRS actuator linkage rod at centerline
    const drsRod = registerMesh(
      new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8), materials.brushedTitanium),
      xrayTargets
    );
    drsRod.position.set(0, -0.04, 0.11);
    drsRod.rotation.x = 0.35;
    drsPivot.add(drsRod);

    rearWingGroup.add(drsPivot);
    pivots.drs_flap = drsPivot;

    // 6c. Twin Swan-Neck Carbon Pylons + Central DRS Actuator Pod
    // Local +X maps to World -Z (rearward) under rotation.y = Math.PI / 2
    const swanShape = new THREE.Shape();
    swanShape.moveTo(0, 0);
    swanShape.lineTo(0.11, 0);
    swanShape.quadraticCurveTo(0.08, 0.22, 0.16, 0.36);
    swanShape.quadraticCurveTo(0.24, 0.46, 0.36, 0.43);
    swanShape.lineTo(0.36, 0.38);
    swanShape.quadraticCurveTo(0.25, 0.40, 0.18, 0.31);
    swanShape.quadraticCurveTo(0.12, 0.19, 0.0, 0);
    swanShape.closePath();

    const swanGeo = new THREE.ExtrudeGeometry(swanShape, {
      depth: 0.014,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 2,
    });
    swanGeo.translate(0, 0, -0.007);

    for (const side of [1, -1]) {
      const pylon = registerMesh(new THREE.Mesh(swanGeo, materials.carbonWeave), xrayTargets);
      pylon.name = side > 0 ? 'rear_wing_pylon_l' : 'rear_wing_pylon_r';
      pylon.rotation.y = Math.PI / 2;
      pylon.position.set(side * 0.075, 0.39, drsHingeZ + 0.56);
      rearWingGroup.add(pylon);
    }

    // Streamlined central DRS hydraulic actuator pod
    const drsPod = registerMesh(
      new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.15, 8, 14), materials.carbonGloss),
      xrayTargets
    );
    drsPod.rotation.x = Math.PI / 2 - 0.12;
    drsPod.position.set(0, drsHingeY - 0.055, drsHingeZ + 0.19);
    rearWingGroup.add(drsPod);

    // 6d. Curved Rear Wing Endplates with Mobil 1 decals
    const rwEpShape = new THREE.Shape();
    rwEpShape.moveTo(0.0, 0.0);
    rwEpShape.lineTo(0.24, 0.0);
    rwEpShape.quadraticCurveTo(0.38, 0.16, 0.42, 0.38);
    rwEpShape.quadraticCurveTo(0.43, 0.50, 0.36, 0.56);
    rwEpShape.lineTo(0.02, 0.54);
    rwEpShape.quadraticCurveTo(-0.04, 0.46, -0.02, 0.28);
    rwEpShape.quadraticCurveTo(0.0, 0.12, 0.0, 0.0);
    rwEpShape.closePath();

    const rwEpGeo = new THREE.ExtrudeGeometry(rwEpShape, {
      depth: 0.016,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 3,
    });
    rwEpGeo.translate(-0.20, 0, -0.008);

    for (const side of [1, -1]) {
      const epGroup = new THREE.Group();
      epGroup.position.set(side * (rwSpan * 0.5 + 0.008), drsHingeY - 0.50, drsHingeZ + 0.18);

      const epMesh = registerMesh(new THREE.Mesh(rwEpGeo, materials.navyPaint), xrayTargets);
      epMesh.name = side > 0 ? 'rear_wing_endplate_l' : 'rear_wing_endplate_r';
      epMesh.rotation.y = Math.PI / 2;
      epGroup.add(epMesh);

      // Mobil 1 decal on outer face of rear wing endplate (matching reference photo!)
      const mobilRw = createDecalMesh(materials.decals.mobil1, 0.32, 0.10, {
        name: side > 0 ? 'decal_rw_mobil1_l' : 'decal_rw_mobil1_r',
      });
      mobilRw.position.set(side * 0.018, 0.405, 0.01);
      mobilRw.rotation.y = side * (Math.PI / 2);
      epGroup.add(mobilRw);

      rearWingGroup.add(epGroup);
    }

    // 6e. Lower Twin-Element Beam Wing
    const beamSpan = rwSpan - 0.10;
    const beamLowerGeo = createAirfoilWingGeometry({
      span: beamSpan,
      chordAt: () => 0.18,
      thicknessAt: () => 0.016,
      camberAt: () => 0.016,
      aoaAt: () => 0.18,
      zLeadingAt: () => drsHingeZ + 0.34,
      yLeadingAt: () => 0.33,
    });
    const beamLower = registerMesh(new THREE.Mesh(beamLowerGeo, materials.carbonWeave), xrayTargets);
    beamLower.name = 'beam_wing_lower';
    rearWingGroup.add(beamLower);

    const beamUpperGeo = createAirfoilWingGeometry({
      span: beamSpan,
      chordAt: () => 0.145,
      thicknessAt: () => 0.014,
      camberAt: () => 0.014,
      aoaAt: () => 0.28,
      zLeadingAt: () => drsHingeZ + 0.22,
      yLeadingAt: () => 0.405,
    });
    const beamUpper = registerMesh(new THREE.Mesh(beamUpperGeo, materials.carbonWeave), xrayTargets);
    beamUpper.name = 'beam_wing_upper';
    rearWingGroup.add(beamUpper);
  }
  root.add(rearWingGroup);
  explodeParts.push({
    object: rearWingGroup,
    basePos: rearWingGroup.position.clone(),
    explodeOffset: tupleToVec3(spec.explodeParts?.rear_wing, [0, 0.38, -0.95]),
    name: 'rear_wing',
  });

  // Also allow forward cowl to lift slightly in exploded view so monocoque tub is revealed
  explodeParts.push({
    object: forwardCowlGroup,
    basePos: forwardCowlGroup.position.clone(),
    explodeOffset: new THREE.Vector3(0, 0.42, 0.22),
    name: 'forward_cowl',
  });

  return {
    id: 'exteriorArmor',
    group: root,
    pivots,
    explodeParts,
    xrayTargets,
  };
}
