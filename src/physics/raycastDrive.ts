import * as THREE from 'three';
import type { DriveControlsState, EngineTelemetry, RendererType } from '../types/engine';
import type { VehicleSpec } from '../types/vehicle';

export interface RaycastDrivePose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  steerAngle: number;
  wheelSpinDelta: number;
  suspension: [number, number, number, number];
  heading: number;
}

const TRACK_HALF_WIDTH = 7.8;

/**
 * Deterministic undulating F1 test circuit terrain height.
 * Flat along the start/finish straight (x near 0, z in [-55, 70]),
 * with smooth sweeping elevation crests and dips around the rest of the circuit.
 */
export function getTerrainHeight(x: number, z: number): number {
  // Distance from the flat start/finish zone
  const dxStraight = Math.max(0, Math.abs(x) - 18);
  const dzStraight = z < -55 ? -55 - z : z > 70 ? z - 70 : 0;
  const distFromFlat = Math.hypot(dxStraight, dzStraight);
  const blend = THREE.MathUtils.smoothstep(distFromFlat, 0, 48);

  const hills =
    Math.sin(x * 0.017) * Math.cos(z * 0.014) * 2.4 +
    Math.sin((x + z) * 0.011) * 1.45 +
    Math.cos(x * 0.032 - z * 0.021) * 0.55;

  return hills * blend;
}

/**
 * Computes terrain surface normal via central finite differences.
 */
export function getTerrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const eps = 0.6;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  return out.set(hL - hR, 2 * eps, hD - hU).normalize();
}

/**
 * Closed-loop F1 test circuit centerline waypoints (clockwise in XZ, starting at (0, 0) heading +Z).
 */
function createCircuitSpline(): THREE.CatmullRomCurve3 {
  const rawPts: Array<[number, number]> = [
    [0, -45],
    [0, 55],       // Main start/finish straight (+Z)
    [8, 108],      // Turn 1 heavy braking entry
    [45, 132],     // Turn 1-2 sweeping right-hander
    [102, 118],    // Fast back-stretch entry
    [140, 74],     // High-speed esses entry
    [122, 18],     // Inner technical apex
    [152, -38],    // Sweeping outer parabola
    [126, -104],   // Southern banked hairpin
    [66, -124],    // Exit chicane approach
    [18, -98],     // Final corner onto main straight
  ];

  const pts3 = rawPts.map(([x, z]) => new THREE.Vector3(x, getTerrainHeight(x, z), z));
  return new THREE.CatmullRomCurve3(pts3, true, 'catmullrom', 0.45);
}

function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);

  // Dark F1 asphalt base
  ctx.fillStyle = '#1e2128';
  ctx.fillRect(0, 0, 512, 512);

  // Aggregate tarmac grain
  for (let i = 0; i < 14000; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137 + Math.floor(i / 512) * 29) % 512;
    const shade = 24 + (i % 22);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle rubbered-in dark racing groove down center
  const groove = ctx.createLinearGradient(0, 0, 512, 0);
  groove.addColorStop(0, 'rgba(0,0,0,0)');
  groove.addColorStop(0.28, 'rgba(8,9,12,0.35)');
  groove.addColorStop(0.5, 'rgba(6,7,10,0.45)');
  groove.addColorStop(0.72, 'rgba(8,9,12,0.35)');
  groove.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, 512, 512);

  // Crisp FIA white track boundary lines
  ctx.fillStyle = '#e8ecf2';
  ctx.fillRect(14, 0, 10, 512);
  ctx.fillRect(488, 0, 10, 512);

  // Subtle dashed centerline guide
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  for (let y = 0; y < 512; y += 64) {
    ctx.fillRect(254, y, 4, 28);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createKerbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#dc0000';
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillStyle = '#f2f5fa';
    ctx.fillRect(0, 128, 64, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createStartBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0a1326';
    ctx.fillRect(0, 0, 1024, 192);
    ctx.fillStyle = '#fcd700';
    ctx.fillRect(0, 0, 1024, 12);
    ctx.fillStyle = '#dc0000';
    ctx.fillRect(0, 180, 1024, 12);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 58px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ORACLE RED BULL  //  F1 TEST CIRCUIT', 512, 98);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDistanceBoardTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f4f6fa';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#dc0000';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = '#0c1220';
    ctx.font = '900 78px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface TrackEnvironment {
  group: THREE.Group;
  spline: THREE.CatmullRomCurve3;
  sampledPoints: THREE.Vector3[];
  dispose(): void;
}

/**
 * Builds the procedural F1 test circuit (terrain, asphalt ribbon, kerbs, barriers,
 * start/finish gantry, and braking distance markers) for Drive mode.
 */
export function buildTrackEnvironment(): TrackEnvironment {
  const group = new THREE.Group();
  group.name = 'F1_Test_Circuit';

  const spline = createCircuitSpline();
  const segments = 260;
  const sampledPoints: THREE.Vector3[] = [];
  const disposables: Array<{ dispose(): void }> = [];

  // 1. Undulating surrounding terrain (grass / gravel infield & hillside)
  const terrainSize = 460;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 110, 110);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrassA = new THREE.Color(0x1b2b20);
  const cGrassB = new THREE.Color(0x233829);
  const cGravel = new THREE.Color(0x3a3e46);
  const tmpCol = new THREE.Color();

  // Pre-sample spline points for coloring run-off zones
  for (let i = 0; i < segments; i++) {
    sampledPoints.push(spline.getPointAt(i / segments));
  }

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i) + 65; // center terrain around circuit centroid
    const z = posAttr.getZ(i);
    posAttr.setX(i, x);
    // Offset terrain slightly below asphalt to eliminate z-fighting
    const h = getTerrainHeight(x, z) - 0.14;
    posAttr.setY(i, h);

    // Quick coarse distance to track for gravel run-off tinting
    let minD2 = Infinity;
    for (let j = 0; j < sampledPoints.length; j += 3) {
      const sp = sampledPoints[j];
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < minD2) minD2 = d2;
    }
    const dist = Math.sqrt(minD2);
    if (dist < TRACK_HALF_WIDTH + 6.5) {
      tmpCol.copy(cGravel);
    } else {
      const n = 0.5 + 0.5 * Math.sin(x * 0.06) * Math.cos(z * 0.06);
      tmpCol.lerpColors(cGrassA, cGrassB, n);
    }
    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // 2. Asphalt Track Ribbon + Red/White Kerbs + Outer Barriers
  const trackVerts: number[] = [];
  const trackUvs: number[] = [];
  const trackIndices: number[] = [];

  const kerbVerts: number[] = [];
  const kerbUvs: number[] = [];
  const kerbIndices: number[] = [];

  const barrierVerts: number[] = [];
  const barrierIndices: number[] = [];

  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const right = new THREE.Vector3();
  let accumDist = 0;
  let prevPt = spline.getPointAt(0);

  for (let i = 0; i <= segments; i++) {
    const t = (i % segments) / segments;
    const pt = spline.getPointAt(t);
    spline.getTangentAt(t, tangent).normalize();
    right.crossVectors(tangent, up).normalize();

    if (i > 0) {
      accumDist += pt.distanceTo(prevPt);
    }
    prevPt = pt;

    // Asphalt left & right edges
    const lx = pt.x - right.x * TRACK_HALF_WIDTH;
    const lz = pt.z - right.z * TRACK_HALF_WIDTH;
    const rx = pt.x + right.x * TRACK_HALF_WIDTH;
    const rz = pt.z + right.z * TRACK_HALF_WIDTH;
    const ly = getTerrainHeight(lx, lz) + 0.02;
    const ry = getTerrainHeight(rx, rz) + 0.02;

    trackVerts.push(lx, ly, lz, rx, ry, rz);
    trackUvs.push(0, accumDist / 12, 1, accumDist / 12);

    // Kerbs (both sides, 1.05m wide, slightly raised)
    const kerbW = 1.05;
    const lKerbOutX = pt.x - right.x * (TRACK_HALF_WIDTH + kerbW);
    const lKerbOutZ = pt.z - right.z * (TRACK_HALF_WIDTH + kerbW);
    const rKerbOutX = pt.x + right.x * (TRACK_HALF_WIDTH + kerbW);
    const rKerbOutZ = pt.z + right.z * (TRACK_HALF_WIDTH + kerbW);

    kerbVerts.push(
      lx, ly + 0.04, lz,
      lKerbOutX, getTerrainHeight(lKerbOutX, lKerbOutZ) + 0.08, lKerbOutZ,
      rx, ry + 0.04, rz,
      rKerbOutX, getTerrainHeight(rKerbOutX, rKerbOutZ) + 0.08, rKerbOutZ
    );
    kerbUvs.push(
      0, accumDist / 3.2,
      1, accumDist / 3.2,
      0, accumDist / 3.2,
      1, accumDist / 3.2
    );

    // Outer & inner safety barrier walls (4.2m outside track edges)
    const wallOffset = TRACK_HALF_WIDTH + 4.4;
    const wallH = 1.15;
    const lwX = pt.x - right.x * wallOffset;
    const lwZ = pt.z - right.z * wallOffset;
    const lwY = getTerrainHeight(lwX, lwZ) - 0.1;

    const rwX = pt.x + right.x * wallOffset;
    const rwZ = pt.z + right.z * wallOffset;
    const rwY = getTerrainHeight(rwX, rwZ) - 0.1;

    barrierVerts.push(
      lwX, lwY, lwZ,
      lwX, lwY + wallH, lwZ,
      rwX, rwY, rwZ,
      rwX, rwY + wallH, rwZ
    );

    if (i < segments) {
      const v0 = i * 2;
      trackIndices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);

      const k0 = i * 4;
      // Left kerb strip
      kerbIndices.push(k0, k0 + 1, k0 + 4, k0 + 1, k0 + 5, k0 + 4);
      // Right kerb strip
      kerbIndices.push(k0 + 2, k0 + 6, k0 + 3, k0 + 3, k0 + 6, k0 + 7);

      const b0 = i * 4;
      // Left barrier wall (facing inward)
      barrierIndices.push(b0, b0 + 4, b0 + 1, b0 + 1, b0 + 4, b0 + 5);
      // Right barrier wall (facing inward)
      barrierIndices.push(b0 + 2, b0 + 3, b0 + 6, b0 + 3, b0 + 7, b0 + 6);
    }
  }

  const asphaltTex = createAsphaltTexture();
  const trackGeo = new THREE.BufferGeometry();
  trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(trackVerts, 3));
  trackGeo.setAttribute('uv', new THREE.Float32BufferAttribute(trackUvs, 2));
  trackGeo.setIndex(trackIndices);
  trackGeo.computeVertexNormals();

  const trackMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    roughness: 0.78,
    metalness: 0.08,
  });
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.receiveShadow = true;
  group.add(trackMesh);
  disposables.push(asphaltTex, trackGeo, trackMat);

  const kerbTex = createKerbTexture();
  const kerbGeo = new THREE.BufferGeometry();
  kerbGeo.setAttribute('position', new THREE.Float32BufferAttribute(kerbVerts, 3));
  kerbGeo.setAttribute('uv', new THREE.Float32BufferAttribute(kerbUvs, 2));
  kerbGeo.setIndex(kerbIndices);
  kerbGeo.computeVertexNormals();

  const kerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const kerbMesh = new THREE.Mesh(kerbGeo, kerbMat);
  kerbMesh.receiveShadow = true;
  group.add(kerbMesh);
  disposables.push(kerbTex, kerbGeo, kerbMat);

  const barrierGeo = new THREE.BufferGeometry();
  barrierGeo.setAttribute('position', new THREE.Float32BufferAttribute(barrierVerts, 3));
  barrierGeo.setIndex(barrierIndices);
  barrierGeo.computeVertexNormals();

  const barrierMat = new THREE.MeshStandardMaterial({
    color: 0xcbd2dd,
    roughness: 0.55,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const barrierMesh = new THREE.Mesh(barrierGeo, barrierMat);
  barrierMesh.castShadow = true;
  barrierMesh.receiveShadow = true;
  group.add(barrierMesh);
  disposables.push(barrierGeo, barrierMat);

  // 3. Start / Finish Gantry at z = +16 (just ahead of starting grid at z = 0)
  const gantry = new THREE.Group();
  const gantryZ = 16;
  const gantryY = getTerrainHeight(0, gantryZ);
  gantry.position.set(0, gantryY, gantryZ);

  const pillarGeo = new THREE.BoxGeometry(0.65, 7.2, 0.65);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x1a2234,
    roughness: 0.4,
    metalness: 0.75,
  });
  const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
  leftPillar.position.set(-TRACK_HALF_WIDTH - 1.4, 3.6, 0);
  leftPillar.castShadow = true;
  const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
  rightPillar.position.set(TRACK_HALF_WIDTH + 1.4, 3.6, 0);
  rightPillar.castShadow = true;

  const spanW = (TRACK_HALF_WIDTH + 1.8) * 2;
  const beamGeo = new THREE.BoxGeometry(spanW, 1.85, 0.85);
  const bannerTex = createStartBannerTexture();
  const beamSideMat = new THREE.MeshStandardMaterial({ color: 0x101828, roughness: 0.45, metalness: 0.6 });
  const beamFaceMat = new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.35, metalness: 0.15 });
  const beamMesh = new THREE.Mesh(beamGeo, [
    beamSideMat,
    beamSideMat,
    beamSideMat,
    beamSideMat,
    beamFaceMat,
    beamFaceMat,
  ]);
  beamMesh.position.set(0, 6.4, 0);
  beamMesh.castShadow = true;

  // 5 FIA starting light pods under the gantry
  const podGeo = new THREE.BoxGeometry(0.45, 0.9, 0.3);
  const podMat = new THREE.MeshStandardMaterial({ color: 0x0d1016, roughness: 0.4, metalness: 0.5 });
  const lightGeo = new THREE.CircleGeometry(0.14, 16);
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0x00e676,
    emissive: 0x00e676,
    emissiveIntensity: 1.8,
  });

  for (let i = -2; i <= 2; i++) {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(i * 1.15, 5.15, 0);
    gantry.add(pod);

    const lampF = new THREE.Mesh(lightGeo, lightMat);
    lampF.position.set(i * 1.15, 5.15, -0.16);
    lampF.rotation.y = Math.PI;
    gantry.add(lampF);

    const lampB = new THREE.Mesh(lightGeo, lightMat);
    lampB.position.set(i * 1.15, 5.15, 0.16);
    gantry.add(lampB);
  }

  gantry.add(leftPillar, rightPillar, beamMesh);
  group.add(gantry);
  disposables.push(pillarGeo, pillarMat, beamGeo, bannerTex, beamSideMat, beamFaceMat, podGeo, podMat, lightGeo, lightMat);

  // 4. Braking distance marker boards (150m, 100m, 50m approaching Turn 1)
  const boardGeo = new THREE.BoxGeometry(1.7, 0.9, 0.12);
  const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 1.2, 8);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x8e95a3, metalness: 0.8, roughness: 0.35 });
  const markers: Array<{ label: string; z: number }> = [
    { label: '150', z: 42 },
    { label: '100', z: 62 },
    { label: '50', z: 82 },
  ];

  for (const m of markers) {
    const bTex = createDistanceBoardTexture(m.label);
    const bMat = new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.4 });
    const board = new THREE.Mesh(boardGeo, bMat);
    const bx = -TRACK_HALF_WIDTH - 2.2;
    const by = getTerrainHeight(bx, m.z);
    board.position.set(bx, by + 1.15, m.z);
    board.castShadow = true;

    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(bx, by + 0.55, m.z);
    group.add(board, post);
    disposables.push(bTex, bMat);
  }
  disposables.push(boardGeo, postGeo, postMat);

  return {
    group,
    spline,
    sampledPoints,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Playable 4-wheel Raycast Vehicle Physics simulator for the F1 RB20.
 */
export class RaycastF1Simulator {
  private readonly spec: VehicleSpec;
  private readonly forwardSign: number;

  // Chassis rigid state
  private readonly position = new THREE.Vector3(0, 0, 0);
  private readonly velocity = new THREE.Vector3(0, 0, 0);
  private heading = 0; // 0 = aligned with +Z (when forwardSign === 1)
  private pitch = 0;
  private roll = 0;
  private pitchVel = 0;
  private rollVel = 0;
  private heave = 0;
  private heaveVel = 0;

  // Vehicle mechanical state
  private steerAngle = 0;
  private gear = 1;
  private rpm = 4400;
  private ersCharge = 0.88;
  private drsActive = false;
  private gLat = 0;
  private gLong = 0;
  private downforceN = 0;
  private suspension: [number, number, number, number] = [0.35, 0.35, 0.35, 0.35];

  // Smoothed inputs
  private throttleSmooth = 0;
  private brakeSmooth = 0;

  // Cached temp vectors
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpNormal = new THREE.Vector3();

  // 8-speed F1 gear top speeds (m/s)
  private readonly gearMaxSpeedMs = [0, 27, 41, 55, 68, 80, 91, 100, 108];

  constructor(spec: VehicleSpec) {
    this.spec = spec;
    this.forwardSign = spec.dimensions.frontAxleZ >= 0 ? 1 : -1;
    this.reset();
  }

  public reset(): void {
    this.position.set(0, getTerrainHeight(0, 0), 0);
    this.velocity.set(0, 0, 0);
    this.heading = 0;
    this.pitch = 0;
    this.roll = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.heave = 0;
    this.heaveVel = 0;
    this.steerAngle = 0;
    this.gear = 1;
    this.rpm = 4400;
    this.ersCharge = 0.9;
    this.drsActive = false;
    this.gLat = 0;
    this.gLong = 0;
    this.downforceN = 0;
    this.suspension = [0.35, 0.35, 0.35, 0.35];
    this.throttleSmooth = 0;
    this.brakeSmooth = 0;
  }

  public getHeading(): number {
    return this.heading;
  }

  public getPosition(): THREE.Vector3 {
    return this.position;
  }

  public step(
    dtRaw: number,
    controls: DriveControlsState,
    trackPoints?: THREE.Vector3[]
  ): RaycastDrivePose {
    const dt = Math.min(dtRaw, 0.05);
    if (controls.reset) {
      this.reset();
    }

    // Smooth throttle/brake pedals
    this.throttleSmooth = THREE.MathUtils.lerp(this.throttleSmooth, controls.throttle, 1 - Math.exp(-14 * dt));
    this.brakeSmooth = THREE.MathUtils.lerp(this.brakeSmooth, controls.brake, 1 - Math.exp(-16 * dt));

    // Car forward & right unit vectors in XZ plane
    const fwdX = Math.sin(this.heading) * this.forwardSign;
    const fwdZ = Math.cos(this.heading) * this.forwardSign;
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    // Decompose current velocity into local forward & lateral components
    let vForward = this.velocity.x * fwdX + this.velocity.z * fwdZ;
    let vLateral = this.velocity.x * rightX + this.velocity.z * rightZ;
    const speedMs = Math.hypot(vForward, vLateral);

    // DRS activates only above 80 km/h when requested and not braking hard
    this.drsActive = controls.drs && vForward > 22 && this.brakeSmooth < 0.2;

    // Speed-sensitive steering (max 24 deg at low speed, 7.5 deg at 320 km/h)
    const speedFactor = THREE.MathUtils.clamp(speedMs / 90, 0, 1);
    const maxSteer = THREE.MathUtils.lerp(0.42, 0.13, speedFactor * 0.85);
    const targetSteer = controls.steer * maxSteer;
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer, 1 - Math.exp(-12 * dt));

    // Aerodynamics (F1 ground-effect downforce & drag)
    const airDensity = 1.225;
    const clA = this.drsActive ? 2.65 : 3.45;
    const cdA = this.drsActive ? 0.78 : 1.02;
    this.downforceN = 0.5 * airDensity * clA * vForward * Math.abs(vForward);
    const aeroDragN = 0.5 * airDensity * cdA * vForward * Math.abs(vForward);

    // Off-track surface check (gentle extra drag on grass)
    let offTrack = false;
    if (trackPoints && trackPoints.length > 0) {
      let minDistSq = Infinity;
      for (let i = 0; i < trackPoints.length; i += 2) {
        const p = trackPoints[i];
        const d2 = (this.position.x - p.x) ** 2 + (this.position.z - p.z) ** 2;
        if (d2 < minDistSq) minDistSq = d2;
      }
      offTrack = minDistSq > (TRACK_HALF_WIDTH + 1.4) ** 2;

      // Soft outer safety barrier containment (prevent leaving circuit)
      if (minDistSq > (TRACK_HALF_WIDTH + 4.0) ** 2) {
        // Nudge velocity gently inward toward nearest track point
        let nearest = trackPoints[0];
        let bestD2 = Infinity;
        for (let i = 0; i < trackPoints.length; i++) {
          const p = trackPoints[i];
          const d2 = (this.position.x - p.x) ** 2 + (this.position.z - p.z) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            nearest = p;
          }
        }
        const toTrackX = nearest.x - this.position.x;
        const toTrackZ = nearest.z - this.position.z;
        const len = Math.hypot(toTrackX, toTrackZ) || 1;
        this.position.x = nearest.x - (toTrackX / len) * (TRACK_HALF_WIDTH + 3.9);
        this.position.z = nearest.z - (toTrackZ / len) * (TRACK_HALF_WIDTH + 3.9);
        vForward *= 0.82;
        vLateral *= 0.4;
      }
    }

    // Powertrain longitudinal force (1,000 HP hybrid V6 + MGU-K)
    const mass = 798;
    const gravity = 9.81;
    const totalNormalForce = mass * gravity + Math.max(0, this.downforceN);
    const surfaceGrip = offTrack ? 0.72 : 1.0;

    // Engine drive force curves nicely down as speed approaches top speed
    const maxSpeedMs = this.drsActive ? 97.5 : 88.5; // ~351 km/h with DRS, ~318 km/h without
    const speedRatio = THREE.MathUtils.clamp(vForward / maxSpeedMs, 0, 1.1);
    const engineForce =
      this.throttleSmooth * (13800 * (1 - 0.58 * speedRatio * speedRatio) + (this.drsActive ? 1400 : 0));

    // Carbon-ceramic F1 brakes (up to ~4.8G peak deceleration!)
    let brakeForce = 0;
    if (this.brakeSmooth > 0.02) {
      if (vForward > 0.6) {
        brakeForce = -this.brakeSmooth * (28500 + this.downforceN * 0.9);
      } else if (this.throttleSmooth < 0.05) {
        // Reverse gear
        brakeForce = -this.brakeSmooth * 4800;
      }
    }

    // Rolling resistance + engine braking
    const rollingDrag = -vForward * (offTrack ? 260 : 52) - Math.sign(vForward) * 180;
    const netLongForce = engineForce + brakeForce - aeroDragN + (Math.abs(vForward) > 0.1 ? rollingDrag : 0);

    const prevVForward = vForward;
    vForward += (netLongForce / mass) * dt;
    if (this.throttleSmooth < 0.02 && this.brakeSmooth < 0.02 && Math.abs(vForward) < 0.15) {
      vForward = 0;
    }
    vForward = THREE.MathUtils.clamp(vForward, -18, maxSpeedMs + 3);

    // Steering & Ackermann bicycle yaw dynamics with high-downforce tire grip
    const wheelbase = this.spec.dimensions.wheelbase || 3.6;
    if (Math.abs(vForward) > 0.1) {
      const yawRate = (vForward / wheelbase) * Math.tan(this.steerAngle) * surfaceGrip;
      this.heading += yawRate * dt * this.forwardSign;

      // Lateral G-force
      const rawGLat = (vForward * yawRate) / gravity;
      this.gLat = THREE.MathUtils.lerp(this.gLat, THREE.MathUtils.clamp(rawGLat, -5.5, 5.5), 1 - Math.exp(-10 * dt));
    } else {
      this.gLat = THREE.MathUtils.lerp(this.gLat, 0, 1 - Math.exp(-8 * dt));
    }

    // Damp residual lateral slip quickly (high lateral tire stiffness)
    const latGripRate = (8.5 + (totalNormalForce / (mass * gravity)) * 2.2) * surfaceGrip;
    vLateral *= Math.exp(-latGripRate * dt);

    // Longitudinal G-force
    const rawGLong = (vForward - prevVForward) / Math.max(dt, 0.001) / gravity;
    this.gLong = THREE.MathUtils.lerp(this.gLong, THREE.MathUtils.clamp(rawGLong, -5.5, 2.8), 1 - Math.exp(-10 * dt));

    // Reconstruct world XZ velocity & integrate position
    const newFwdX = Math.sin(this.heading) * this.forwardSign;
    const newFwdZ = Math.cos(this.heading) * this.forwardSign;
    const newRightX = Math.cos(this.heading);
    const newRightZ = -Math.sin(this.heading);

    this.velocity.x = newFwdX * vForward + newRightX * vLateral;
    this.velocity.z = newFwdZ * vForward + newRightZ * vLateral;

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // 4-Wheel Raycast Suspension Solver
    const halfTrackF = (this.spec.dimensions.frontTrack || 1.65) * 0.5;
    const halfTrackR = (this.spec.dimensions.rearTrack || 1.62) * 0.5;
    const zF = this.spec.dimensions.frontAxleZ;
    const zR = this.spec.dimensions.rearAxleZ;

    // Corner local offsets: FL (-X, +zF), FR (+X, +zF), RL (-X, +zR), RR (+X, +zR)
    const corners: Array<[number, number]> = [
      [-halfTrackF, zF],
      [halfTrackF, zF],
      [-halfTrackR, zR],
      [halfTrackR, zR],
    ];

    const centerGroundY = getTerrainHeight(this.position.x, this.position.z);
    const cornerHeights: [number, number, number, number] = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = corners[i];
      const wx = this.position.x + newRightX * lx + newFwdX * (lz * this.forwardSign);
      const wz = this.position.z + newRightZ * lx + newFwdZ * (lz * this.forwardSign);
      cornerHeights[i] = getTerrainHeight(wx, wz);
    }

    // Spring-damper chassis heave
    const targetHeave = (cornerHeights[0] + cornerHeights[1] + cornerHeights[2] + cornerHeights[3]) * 0.25 - centerGroundY;
    const aeroSquat = -THREE.MathUtils.clamp(this.downforceN / 22000, 0, 0.035);
    const heaveForce = (targetHeave + aeroSquat - this.heave) * 140 - this.heaveVel * 18;
    this.heaveVel += heaveForce * dt;
    this.heave += this.heaveVel * dt;
    this.position.y = centerGroundY + this.heave;

    // Terrain slope pitch & roll + dynamic acceleration/braking pitch & cornering roll
    const terrainPitch = Math.atan2(
      (cornerHeights[2] + cornerHeights[3]) * 0.5 - (cornerHeights[0] + cornerHeights[1]) * 0.5,
      wheelbase
    );
    const terrainRoll = Math.atan2(
      (cornerHeights[0] + cornerHeights[2]) * 0.5 - (cornerHeights[1] + cornerHeights[3]) * 0.5,
      halfTrackF * 2
    );

    const dynamicPitch = -this.gLong * 0.014; // nose dives under braking, lifts under acceleration
    const dynamicRoll = this.gLat * 0.011;   // stiff F1 anti-roll bars

    const pitchAcc = (terrainPitch + dynamicPitch - this.pitch) * 95 - this.pitchVel * 14;
    const rollAcc = (terrainRoll + dynamicRoll - this.roll) * 110 - this.rollVel * 15;
    this.pitchVel += pitchAcc * dt;
    this.rollVel += rollAcc * dt;
    this.pitch += this.pitchVel * dt;
    this.roll += this.rollVel * dt;

    // Compute per-corner suspension compression [FL, FR, RL, RR] in 0..1
    const baseComp = 0.35 + THREE.MathUtils.clamp(this.downforceN / 28000, 0, 0.25);
    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const isLeft = i % 2 === 0;
      const bump = (cornerHeights[i] - this.position.y) * 2.2;
      const longTransfer = (isFront ? -this.gLong : this.gLong) * 0.09;
      const latTransfer = (isLeft ? this.gLat : -this.gLat) * 0.07;
      this.suspension[i] = THREE.MathUtils.clamp(
        baseComp + bump + longTransfer + latTransfer,
        0.04,
        0.98
      );
    }

    // 8-speed automatic gearbox & RPM calculation
    if (vForward < -0.5) {
      this.gear = -1;
      this.rpm = 4600 + Math.abs(vForward) * 320;
    } else if (Math.abs(vForward) < 0.35 && this.throttleSmooth < 0.05) {
      this.gear = 0;
      this.rpm = THREE.MathUtils.lerp(this.rpm, 4200, 1 - Math.exp(-8 * dt));
    } else {
      if (this.gear <= 0) this.gear = 1;
      const curMax = this.gearMaxSpeedMs[this.gear];
      const prevMax = this.gear > 1 ? this.gearMaxSpeedMs[this.gear - 1] * 0.76 : 0;
      const gearFrac = THREE.MathUtils.clamp((vForward - prevMax) / Math.max(curMax - prevMax, 1), 0, 1.15);
      const targetRpm = 4500 + gearFrac * 8800;
      this.rpm = THREE.MathUtils.lerp(this.rpm, THREE.MathUtils.clamp(targetRpm, 4200, 13500), 1 - Math.exp(-16 * dt));

      if (this.rpm > 12650 && this.gear < 8) {
        this.gear++;
        this.rpm = 9200;
      } else if (this.rpm < 7100 && this.gear > 1 && vForward < this.gearMaxSpeedMs[this.gear - 1] * 0.88) {
        this.gear--;
        this.rpm = 10400;
      }
    }

    // ERS battery harvest on braking, deploy under full throttle
    if (this.brakeSmooth > 0.15 && vForward > 8) {
      this.ersCharge = Math.min(1, this.ersCharge + dt * 0.14);
    } else if (this.throttleSmooth > 0.85 && vForward > 25) {
      this.ersCharge = Math.max(0.12, this.ersCharge - dt * 0.035);
    }

    // Build orientation quaternion
    this.tmpEuler.set(this.pitch * this.forwardSign, this.heading, this.roll, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);

    const wheelRadius = this.spec.dimensions.wheelRadius || 0.36;
    const wheelSpinDelta = (vForward * dt) / wheelRadius;

    return {
      position: this.position.clone(),
      quaternion: this.tmpQuat.clone(),
      steerAngle: this.steerAngle,
      wheelSpinDelta,
      suspension: [
        this.suspension[0],
        this.suspension[1],
        this.suspension[2],
        this.suspension[3],
      ],
      heading: this.heading,
    };
  }

  public getTelemetry(rendererType: RendererType, fps: number): EngineTelemetry {
    const speedKmh = Math.hypot(this.velocity.x, this.velocity.z) * 3.6;
    return {
      speedKmh,
      rpm: Math.round(this.rpm),
      gear: this.gear,
      throttle: this.throttleSmooth,
      brake: this.brakeSmooth,
      steerAngle: this.steerAngle,
      drsActive: this.drsActive,
      ersCharge: this.ersCharge,
      downforceN: Math.round(this.downforceN),
      gLat: this.gLat,
      gLon: this.gLong,
      gLong: this.gLong,
      suspension: [
        this.suspension[0],
        this.suspension[1],
        this.suspension[2],
        this.suspension[3],
      ],
      rendererBackend: rendererType === 'WebGPU' ? 'WebGPU' : 'WebGL',
      rendererType,
      fps: Math.round(fps),
    };
  }

  public getSurfaceNormalAtCar(): THREE.Vector3 {
    return getTerrainNormal(this.position.x, this.position.z, this.tmpNormal);
  }
}
