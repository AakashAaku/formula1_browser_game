import * as THREE from 'three';
import type {
  ExplodePart,
  PivotName,
  SubsystemBuildResult,
  Vec3Tuple,
  VehicleMaterials,
  VehicleSpec,
} from '../types/vehicle';

interface CornerConfig {
  key: 'fl' | 'fr' | 'rl' | 'rr';
  isFront: boolean;
  /** +1 for driver-left (+X), -1 for driver-right (-X) */
  sideSign: 1 | -1;
}

const CORNERS: CornerConfig[] = [
  { key: 'fl', isFront: true, sideSign: 1 },
  { key: 'fr', isFront: true, sideSign: -1 },
  { key: 'rl', isFront: false, sideSign: 1 },
  { key: 'rr', isFront: false, sideSign: -1 },
];

function tupleToVec3(tuple: Vec3Tuple | undefined, fallback: Vec3Tuple): THREE.Vector3 {
  const t = tuple ?? fallback;
  return new THREE.Vector3(t[0], t[1], t[2]);
}

/**
 * Creates a symmetric streamlined F1 airfoil cross-section in the XY plane
 * (X = chord along airflow, Y = vertical thickness).
 */
function createAirfoilShape(chord: number, thickness: number): THREE.Shape {
  const halfC = chord * 0.5;
  const halfT = thickness * 0.5;
  const shape = new THREE.Shape();

  // Leading edge (+X) to trailing edge (-X), upper surface then lower surface
  shape.moveTo(halfC, 0);
  shape.bezierCurveTo(halfC, halfT * 0.95, halfC * 0.25, halfT, -halfC * 0.15, halfT * 0.88);
  shape.bezierCurveTo(-halfC * 0.65, halfT * 0.6, -halfC * 0.92, halfT * 0.2, -halfC, 0);
  shape.bezierCurveTo(-halfC * 0.92, -halfT * 0.2, -halfC * 0.65, -halfT * 0.6, -halfC * 0.15, -halfT * 0.88);
  shape.bezierCurveTo(halfC * 0.25, -halfT, halfC, -halfT * 0.95, halfC, 0);

  return shape;
}

/**
 * Builds an airfoil-section carbon suspension link between two 3D points,
 * complete with machined titanium rod-end clevises at both ends.
 */
function createSuspensionLink(
  start: THREE.Vector3,
  end: THREE.Vector3,
  chord: number,
  thickness: number,
  armMaterial: THREE.Material,
  clevisMaterial: THREE.Material,
  name: string,
  xrayTargets: THREE.Mesh[],
  isRoundRod = false
): THREE.Group {
  const linkGroup = new THREE.Group();
  linkGroup.name = name;

  const dir = new THREE.Vector3().subVectors(end, start);
  const fullLength = dir.length();
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);

  const span = dir.clone().normalize();
  const upHint = new THREE.Vector3(0, 1, 0);
  let chordAxis = new THREE.Vector3().crossVectors(upHint, span);
  if (chordAxis.lengthSq() < 1e-5) {
    chordAxis.set(0, 0, 1);
  } else {
    chordAxis.normalize();
  }
  const thicknessAxis = new THREE.Vector3().crossVectors(span, chordAxis).normalize();

  const basis = new THREE.Matrix4().makeBasis(chordAxis, thicknessAxis, span);
  const quat = new THREE.Quaternion().setFromRotationMatrix(basis);

  const bodyLen = Math.max(0.02, fullLength - 0.036);
  let armGeo: THREE.BufferGeometry;
  if (isRoundRod) {
    armGeo = new THREE.CylinderGeometry(thickness * 0.5, thickness * 0.5, bodyLen, 16);
    armGeo.rotateX(Math.PI / 2); // Align cylinder length with local +Z (span)
  } else {
    const shape = createAirfoilShape(chord, thickness);
    armGeo = new THREE.ExtrudeGeometry(shape, {
      depth: bodyLen,
      steps: 1,
      bevelEnabled: false,
      curveSegments: 10,
    });
    armGeo.translate(0, 0, -bodyLen * 0.5);
  }

  const armMesh = new THREE.Mesh(armGeo, armMaterial);
  armMesh.name = `${name}_beam`;
  armMesh.position.copy(mid);
  armMesh.quaternion.copy(quat);
  armMesh.castShadow = true;
  armMesh.receiveShadow = true;
  linkGroup.add(armMesh);
  xrayTargets.push(armMesh);

  // Titanium clevis / rod-end joints at inboard and outboard mounts
  const clevisRadius = Math.max(0.0085, thickness * 0.56);
  const clevisGeo = new THREE.CylinderGeometry(clevisRadius, clevisRadius, 0.026, 12);
  clevisGeo.rotateX(Math.PI / 2);

  for (const [idx, pt] of [start, end].entries()) {
    const offsetPt = pt.clone().lerp(mid, 0.015 / Math.max(fullLength, 0.05));
    const clevis = new THREE.Mesh(clevisGeo, clevisMaterial);
    clevis.name = `${name}_clevis_${idx}`;
    clevis.position.copy(offsetPt);
    clevis.quaternion.copy(quat);
    clevis.castShadow = true;
    clevis.receiveShadow = true;
    linkGroup.add(clevis);
    xrayTargets.push(clevis);
  }

  return linkGroup;
}

/**
 * Builds a complete 18-inch Pirelli P-Zero Medium Slick tire, matte-black
 * aero wheel cover, crimson red rim accent ring, and yellow-ringed center-lock nut.
 * Local origin is the wheel center; axle is along the X-axis.
 * Outboard face points along `sideSign * +X`.
 */
function buildTireAndAeroWheel(
  corner: CornerConfig,
  tireWidth: number,
  outerRadius: number,
  rimRadius: number,
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const { key, sideSign } = corner;
  const halfW = tireWidth * 0.5;
  const tireAssembly = new THREE.Group();
  tireAssembly.name = `tire_assembly_${key}`;

  // 1. Rounded-shoulder 18-inch slick tire carcass via LatheGeometry
  // Lathe profile: x = radius from axle, y = axial coord (-halfW = inboard, +halfW = outboard).
  // Ordering from -halfW to +halfW on outer surface gives outward-facing normals.
  const rBead = rimRadius * 0.99;
  const rSideMid = rimRadius + (outerRadius - rimRadius) * 0.52;
  const rShoulder = outerRadius - 0.012;
  const rCrown = outerRadius;
  const bulgeW = halfW * 1.03;

  const tireProfile: THREE.Vector2[] = [
    new THREE.Vector2(rBead, -halfW * 0.92),
    new THREE.Vector2(rSideMid, -bulgeW),
    new THREE.Vector2(rShoulder, -halfW * 0.95),
    new THREE.Vector2(rCrown - 0.002, -halfW * 0.78),
    new THREE.Vector2(rCrown, -halfW * 0.35),
    new THREE.Vector2(rCrown, halfW * 0.35),
    new THREE.Vector2(rCrown - 0.002, halfW * 0.78),
    new THREE.Vector2(rShoulder, halfW * 0.95),
    new THREE.Vector2(rSideMid, bulgeW),
    new THREE.Vector2(rBead, halfW * 0.92),
    // Inner bead return (seals tire onto rim barrel)
    new THREE.Vector2(rBead - 0.014, halfW * 0.88),
    new THREE.Vector2(rBead - 0.014, -halfW * 0.88),
    new THREE.Vector2(rBead, -halfW * 0.92),
  ];

  const tireGeo = new THREE.LatheGeometry(tireProfile, 56);
  // Rotate lathe Y-axis to local X-axis so +Y maps to sideSign * +X (outboard)
  tireGeo.rotateZ(-sideSign * (Math.PI / 2));

  const tireMesh = new THREE.Mesh(tireGeo, materials.tireTread);
  tireMesh.name = `tire_slick_${key}`;
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  tireAssembly.add(tireMesh);
  xrayTargets.push(tireMesh);

  // 2. Pirelli P-Zero Medium (Yellow) sidewall rings on outer & inner faces
  // pbrMaterials.ts tireSidewall texture has Pirelli yellow arc at r = 415/512 (0.81)
  // and red inner accent at r = 318/512 (0.62).
  const sidewallOuterR = outerRadius * 0.965;
  const sidewallInnerR = rimRadius * 0.95;
  const sidewallGeo = new THREE.RingGeometry(sidewallInnerR, sidewallOuterR, 64, 1);

  // Outer sidewall (faces outboard = sideSign * +X)
  const outerSidewall = new THREE.Mesh(sidewallGeo, materials.tireSidewall);
  outerSidewall.name = `tire_sidewall_outer_${key}`;
  outerSidewall.position.x = sideSign * (bulgeW + 0.0018);
  outerSidewall.rotation.y = sideSign * (Math.PI / 2);
  outerSidewall.castShadow = false;
  outerSidewall.receiveShadow = true;
  tireAssembly.add(outerSidewall);
  xrayTargets.push(outerSidewall);

  // Inner sidewall (faces inboard = -sideSign * +X)
  const innerSidewall = new THREE.Mesh(sidewallGeo, materials.tireSidewall);
  innerSidewall.name = `tire_sidewall_inner_${key}`;
  innerSidewall.position.x = -sideSign * (bulgeW + 0.0018);
  innerSidewall.rotation.y = -sideSign * (Math.PI / 2);
  innerSidewall.castShadow = false;
  innerSidewall.receiveShadow = true;
  tireAssembly.add(innerSidewall);
  xrayTargets.push(innerSidewall);

  // 3. Forged 18-inch inner rim barrel (structural alloy drum inside tire)
  const barrelProfile: THREE.Vector2[] = [
    new THREE.Vector2(rimRadius * 0.93, -halfW * 0.88),
    new THREE.Vector2(rimRadius * 0.99, -halfW * 0.88),
    new THREE.Vector2(rimRadius * 0.99, halfW * 0.86),
    new THREE.Vector2(rimRadius * 0.91, halfW * 0.86),
    new THREE.Vector2(rimRadius * 0.89, halfW * 0.55),
    new THREE.Vector2(rimRadius * 0.89, -halfW * 0.84),
    new THREE.Vector2(rimRadius * 0.93, -halfW * 0.88),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 48);
  barrelGeo.rotateZ(-sideSign * (Math.PI / 2));

  const barrelMesh = new THREE.Mesh(barrelGeo, materials.carbonMatte);
  barrelMesh.name = `rim_barrel_${key}`;
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  tireAssembly.add(barrelMesh);
  xrayTargets.push(barrelMesh);

  // 4. Sculpted matte-black aerodynamic wheel cover (matches RB20 reference photo)
  // Profile from center-lock recess out to the recessed outer rim lip
  const coverOutX = halfW * 0.86;
  const coverProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.036, coverOutX - 0.055), // Deep center-lock hub pocket floor
    new THREE.Vector2(0.058, coverOutX - 0.052), // Center pocket inner collar
    new THREE.Vector2(0.072, coverOutX - 0.014), // Tapered bevel rising out of center pocket
    new THREE.Vector2(0.115, coverOutX + 0.004), // Smooth domed aero cover crown
    new THREE.Vector2(0.168, coverOutX - 0.002), // Outer aero cover face
    new THREE.Vector2(0.184, coverOutX - 0.016), // Recessed aerodynamic step channel
    new THREE.Vector2(rimRadius * 0.92, coverOutX - 0.012), // Outer mounting flange
    new THREE.Vector2(rimRadius * 0.96, coverOutX + 0.004), // Outer rim lip
    new THREE.Vector2(rimRadius * 0.96, coverOutX - 0.006),
    new THREE.Vector2(0.036, coverOutX - 0.062),
  ];
  const coverGeo = new THREE.LatheGeometry(coverProfile, 48);
  coverGeo.rotateZ(-sideSign * (Math.PI / 2));

  const coverMesh = new THREE.Mesh(coverGeo, materials.wheelCover);
  coverMesh.name = `aero_wheel_cover_${key}`;
  coverMesh.castShadow = true;
  coverMesh.receiveShadow = true;
  tireAssembly.add(coverMesh);
  xrayTargets.push(coverMesh);

  // 5. Crisp 3D crimson red outer rim accent ring (#DC0000) matching reference image
  const redRingGeo = new THREE.TorusGeometry(rimRadius * 0.94, 0.0065, 16, 64);
  redRingGeo.rotateY(Math.PI / 2);
  const redRingMesh = new THREE.Mesh(redRingGeo, materials.redBullRed);
  redRingMesh.name = `rim_red_accent_${key}`;
  redRingMesh.position.x = sideSign * (coverOutX + 0.006);
  redRingMesh.castShadow = true;
  redRingMesh.receiveShadow = true;
  tireAssembly.add(redRingMesh);
  xrayTargets.push(redRingMesh);

  // Subtle recessed dark-carbon inner accent ring inside the wheel cover
  const innerStepRingGeo = new THREE.TorusGeometry(rimRadius * 0.72, 0.0035, 12, 48);
  innerStepRingGeo.rotateY(Math.PI / 2);
  const innerStepRing = new THREE.Mesh(innerStepRingGeo, materials.carbonGloss);
  innerStepRing.name = `cover_accent_ring_${key}`;
  innerStepRing.position.x = sideSign * (coverOutX + 0.001);
  tireAssembly.add(innerStepRing);
  xrayTargets.push(innerStepRing);

  // 6. Metallic center-lock nut with vibrant yellow locking ring (matches reference photo)
  const nutBaseX = sideSign * (coverOutX - 0.036);

  // Yellow center-lock collar ring
  const yellowNutRingGeo = new THREE.TorusGeometry(0.044, 0.0065, 14, 32);
  yellowNutRingGeo.rotateY(Math.PI / 2);
  const yellowNutRing = new THREE.Mesh(yellowNutRingGeo, materials.redBullYellow);
  yellowNutRing.name = `center_lock_yellow_ring_${key}`;
  yellowNutRing.position.x = sideSign * (coverOutX - 0.024);
  yellowNutRing.castShadow = true;
  yellowNutRing.receiveShadow = true;
  tireAssembly.add(yellowNutRing);
  xrayTargets.push(yellowNutRing);

  // Machined 12-spline titanium center-lock nut
  const nutGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.034, 12);
  nutGeo.rotateZ(Math.PI / 2);
  const nutMesh = new THREE.Mesh(nutGeo, materials.brushedTitanium);
  nutMesh.name = `center_lock_nut_${key}`;
  nutMesh.position.x = nutBaseX;
  nutMesh.castShadow = true;
  nutMesh.receiveShadow = true;
  tireAssembly.add(nutMesh);
  xrayTargets.push(nutMesh);

  // Central hollow spindle cap with anodized red safety clip
  const spindleCapGeo = new THREE.CylinderGeometry(0.017, 0.017, 0.038, 18);
  spindleCapGeo.rotateZ(Math.PI / 2);
  const spindleCap = new THREE.Mesh(spindleCapGeo, materials.anodizedAluminum);
  spindleCap.name = `center_lock_spindle_${key}`;
  spindleCap.position.x = nutBaseX;
  tireAssembly.add(spindleCap);
  xrayTargets.push(spindleCap);

  return tireAssembly;
}

/**
 * Builds the cross-drilled carbon-ceramic brake disc and titanium bell hat.
 * Mounted on the spinning wheel pivot so it rotates with the wheel.
 */
function buildBrakeDisc(
  corner: CornerConfig,
  tireWidth: number,
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const { key, isFront, sideSign } = corner;
  const discGroup = new THREE.Group();
  discGroup.name = `brake_disc_assembly_${key}`;

  const discRadius = isFront ? 0.164 : 0.158;
  const discThickness = isFront ? 0.032 : 0.028;
  // Positioned inboard inside the 18-inch rim cavity
  const discOffsetX = -sideSign * (tireWidth * 0.24);

  // Main carbon-ceramic rotor (cylinder caps show cross-drilled brakeDisc texture)
  const rotorGeo = new THREE.CylinderGeometry(discRadius, discRadius, discThickness, 40);
  rotorGeo.rotateZ(Math.PI / 2);
  const rotorMesh = new THREE.Mesh(rotorGeo, materials.brakeDisc);
  rotorMesh.name = `brake_disc_${key}`;
  rotorMesh.position.x = discOffsetX;
  rotorMesh.castShadow = true;
  rotorMesh.receiveShadow = true;
  discGroup.add(rotorMesh);
  xrayTargets.push(rotorMesh);

  // Machined titanium brake bell hat
  const bellGeo = new THREE.CylinderGeometry(0.088, 0.096, discThickness + 0.024, 24);
  bellGeo.rotateZ(Math.PI / 2);
  const bellMesh = new THREE.Mesh(bellGeo, materials.brushedTitanium);
  bellMesh.name = `brake_bell_${key}`;
  bellMesh.position.x = discOffsetX + sideSign * 0.008;
  bellMesh.castShadow = true;
  bellMesh.receiveShadow = true;
  discGroup.add(bellMesh);
  xrayTargets.push(bellMesh);

  // 10 floating titanium bobbins around the bell hat
  const bobbinGeo = new THREE.CylinderGeometry(0.0055, 0.0055, discThickness + 0.006, 8);
  bobbinGeo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const bobbin = new THREE.Mesh(bobbinGeo, materials.anodizedGold);
    bobbin.name = `brake_bobbin_${key}_${i}`;
    bobbin.position.set(discOffsetX, Math.sin(a) * 0.094, Math.cos(a) * 0.094);
    discGroup.add(bobbin);
    xrayTargets.push(bobbin);
  }

  return discGroup;
}

/**
 * Builds the non-spinning upright assembly:
 * - Machined aluminum/titanium upright & clevis mounts
 * - Low-CoG Brembo-style 6-piston brake caliper
 * - Carbon-fiber brake cooling duct/scoop & cake-tin fairing
 * - Rear brake duct aero winglets (rear corners)
 */
function buildUprightAndBrakeSystem(
  corner: CornerConfig,
  tireWidth: number,
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const { key, isFront, sideSign } = corner;
  const uprightGroup = new THREE.Group();
  uprightGroup.name = `upright_assembly_${key}`;

  const discOffsetX = -sideSign * (tireWidth * 0.24);
  const uprightX = -sideSign * (tireWidth * 0.42);
  const discRadius = isFront ? 0.164 : 0.158;

  // 1. Machined hub carrier & upright vertical spine
  const hubGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.09, 20);
  hubGeo.rotateZ(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, materials.anodizedAluminum);
  hubMesh.name = `upright_hub_${key}`;
  hubMesh.position.set(uprightX + sideSign * 0.02, 0, 0);
  hubMesh.castShadow = true;
  hubMesh.receiveShadow = true;
  uprightGroup.add(hubMesh);
  xrayTargets.push(hubMesh);

  // Vertical upright structural column (connects upper & lower wishbone clevises)
  const spineGeo = new THREE.BoxGeometry(0.044, 0.275, 0.082);
  const spineMesh = new THREE.Mesh(spineGeo, materials.anodizedAluminum);
  spineMesh.name = `upright_spine_${key}`;
  spineMesh.position.set(uprightX, 0.005, 0);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  uprightGroup.add(spineMesh);
  xrayTargets.push(spineMesh);

  // Upper and lower titanium clevis extensions
  const clevisGeo = new THREE.BoxGeometry(0.055, 0.026, 0.052);
  const upperClevis = new THREE.Mesh(clevisGeo, materials.brushedTitanium);
  upperClevis.name = `upright_upper_clevis_${key}`;
  upperClevis.position.set(uprightX - sideSign * 0.015, 0.132, 0);
  upperClevis.castShadow = true;
  uprightGroup.add(upperClevis);
  xrayTargets.push(upperClevis);

  const lowerClevis = new THREE.Mesh(clevisGeo, materials.brushedTitanium);
  lowerClevis.name = `upright_lower_clevis_${key}`;
  lowerClevis.position.set(uprightX - sideSign * 0.015, -0.132, 0);
  lowerClevis.castShadow = true;
  uprightGroup.add(lowerClevis);
  xrayTargets.push(lowerClevis);

  // 2. Brembo-style 6-piston F1 brake caliper (mounted low-center for low CoG!)
  const caliperGroup = new THREE.Group();
  caliperGroup.name = `brake_caliper_${key}`;
  // Position at ~5:30 clock position (low and slightly forward)
  const calAngle = -Math.PI * 0.42;
  const calRadius = discRadius - 0.018;
  caliperGroup.position.set(discOffsetX, Math.sin(calAngle) * calRadius, Math.cos(calAngle) * calRadius);
  caliperGroup.rotation.x = -calAngle - Math.PI * 0.5;

  // Main caliper monobloc bridge straddling the rotor
  const caliperBodyGeo = new THREE.BoxGeometry(0.072, 0.056, 0.145);
  const caliperBody = new THREE.Mesh(caliperBodyGeo, materials.brakeCaliper);
  caliperBody.name = `caliper_body_${key}`;
  caliperBody.castShadow = true;
  caliperBody.receiveShadow = true;
  caliperGroup.add(caliperBody);
  xrayTargets.push(caliperBody);

  // 3 sculpted cooling ribs / piston housings per side
  const pistonGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.082, 12);
  pistonGeo.rotateZ(Math.PI / 2);
  for (let p = -1; p <= 1; p++) {
    const piston = new THREE.Mesh(pistonGeo, materials.anodizedGold);
    piston.name = `caliper_piston_${key}_${p + 1}`;
    piston.position.set(0, -0.005, p * 0.042);
    piston.castShadow = true;
    caliperGroup.add(piston);
    xrayTargets.push(piston);
  }

  // Anodized red hydraulic banjo fitting & titanium bleed nipple
  const banjoGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.022, 10);
  const banjo = new THREE.Mesh(banjoGeo, materials.anodizedRed);
  banjo.name = `caliper_banjo_${key}`;
  banjo.position.set(-sideSign * 0.032, 0.032, 0.045);
  caliperGroup.add(banjo);
  xrayTargets.push(banjo);

  uprightGroup.add(caliperGroup);

  // 3. Carbon-fiber brake cooling duct / scoop & inner cake-tin fairing
  const ductX = uprightX - sideSign * 0.038;

  // Inner carbon cake-tin shroud (partial drum backing plate shielding the brake disc)
  const cakeTinGeo = new THREE.CylinderGeometry(
    discRadius + 0.022,
    discRadius + 0.022,
    0.045,
    32,
    1,
    false,
    0,
    Math.PI * 1.45
  );
  cakeTinGeo.rotateZ(Math.PI / 2);
  const cakeTin = new THREE.Mesh(cakeTinGeo, materials.carbonMatte);
  cakeTin.name = `brake_caketin_${key}`;
  cakeTin.position.set(discOffsetX - sideSign * 0.014, 0, 0);
  cakeTin.rotation.x = 0.55;
  cakeTin.castShadow = true;
  cakeTin.receiveShadow = true;
  uprightGroup.add(cakeTin);
  xrayTargets.push(cakeTin);

  // Forward-facing carbon brake cooling air scoop (inboard of upright)
  const scoopShape = new THREE.Shape();
  scoopShape.moveTo(0, -0.055);
  scoopShape.lineTo(0.048, -0.055);
  scoopShape.quadraticCurveTo(0.062, 0, 0.048, 0.075);
  scoopShape.lineTo(0, 0.075);
  scoopShape.closePath();

  const scoopGeo = new THREE.ExtrudeGeometry(scoopShape, {
    depth: 0.13,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  scoopGeo.translate(-0.024, 0, -0.055);
  const scoopMesh = new THREE.Mesh(scoopGeo, materials.carbonWeave);
  scoopMesh.name = `brake_cooling_scoop_${key}`;
  scoopMesh.position.set(ductX - sideSign * 0.015, 0.02, 0.055);
  scoopMesh.scale.x = sideSign;
  scoopMesh.castShadow = true;
  scoopMesh.receiveShadow = true;
  uprightGroup.add(scoopMesh);
  xrayTargets.push(scoopMesh);

  // Dark inner intake aperture inside scoop
  const intakeGeo = new THREE.PlaneGeometry(0.038, 0.105);
  const intakeMesh = new THREE.Mesh(intakeGeo, materials.alcantara);
  intakeMesh.name = `brake_scoop_aperture_${key}`;
  intakeMesh.position.set(ductX - sideSign * 0.015, 0.028, 0.132);
  uprightGroup.add(intakeMesh);
  xrayTargets.push(intakeMesh);

  // Rear brake duct stacked carbon aero winglets (distinctive F1 rear upright detail)
  if (!isFront) {
    for (let w = 0; w < 3; w++) {
      const wingletGeo = new THREE.BoxGeometry(0.065, 0.006, 0.14 - w * 0.018);
      const winglet = new THREE.Mesh(wingletGeo, materials.carbonWeave);
      winglet.name = `rear_brake_winglet_${key}_${w}`;
      winglet.position.set(ductX - sideSign * 0.032, -0.095 + w * 0.042, -0.055);
      winglet.rotation.x = 0.14;
      winglet.castShadow = true;
      winglet.receiveShadow = true;
      uprightGroup.add(winglet);
      xrayTargets.push(winglet);
    }
  }

  return uprightGroup;
}

/**
 * Builds the carbon-fiber suspension wishbones, pull-rod (front), push-rod (rear),
 * steering track rod (front), driveshaft & toe-link (rear) in world space for one corner.
 */
function buildSuspensionArms(
  corner: CornerConfig,
  wheelCenter: THREE.Vector3,
  tireWidth: number,
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const { key, isFront, sideSign } = corner;
  const armsGroup = new THREE.Group();
  armsGroup.name = `suspension_arms_${key}`;

  const s = sideSign;
  const wz = wheelCenter.z;
  const wy = wheelCenter.y;
  // Outboard attachment X at the upright clevises (inboard of wheel center)
  const outX = wheelCenter.x - s * (tireWidth * 0.44);

  if (isFront) {
    // --- FRONT PULL-ROD SUSPENSION (RB20 architecture) ---
    const tubFrontX = s * 0.22;
    const tubRearX = s * 0.27;

    // Upper Wishbone (anti-dive carbon A-arm)
    const upperOut = new THREE.Vector3(outX, wy + 0.132, wz);
    const upperInFront = new THREE.Vector3(tubFrontX, wy + 0.145, wz + 0.18);
    const upperInRear = new THREE.Vector3(tubRearX, wy + 0.105, wz - 0.34);

    armsGroup.add(
      createSuspensionLink(
        upperInFront,
        upperOut,
        0.048,
        0.013,
        materials.carbonWeave,
        materials.brushedTitanium,
        `front_upper_wishbone_fwd_${key}`,
        xrayTargets
      )
    );
    armsGroup.add(
      createSuspensionLink(
        upperInRear,
        upperOut,
        0.052,
        0.014,
        materials.carbonWeave,
        materials.brushedTitanium,
        `front_upper_wishbone_aft_${key}`,
        xrayTargets
      )
    );

    // Lower Wishbone (wide-chord structural carbon A-arm)
    const lowerOut = new THREE.Vector3(outX, wy - 0.132, wz);
    const lowerInFront = new THREE.Vector3(s * 0.21, wy - 0.125, wz + 0.16);
    const lowerInRear = new THREE.Vector3(s * 0.26, wy - 0.132, wz - 0.36);

    armsGroup.add(
      createSuspensionLink(
        lowerInFront,
        lowerOut,
        0.052,
        0.014,
        materials.carbonWeave,
        materials.brushedTitanium,
        `front_lower_wishbone_fwd_${key}`,
        xrayTargets
      )
    );
    armsGroup.add(
      createSuspensionLink(
        lowerInRear,
        lowerOut,
        0.056,
        0.015,
        materials.carbonWeave,
        materials.brushedTitanium,
        `front_lower_wishbone_aft_${key}`,
        xrayTargets
      )
    );

    // Pull-rod: diagonally downward from upper upright to lower monocoque bulkhead
    const pullRodOut = new THREE.Vector3(outX - s * 0.01, wy + 0.105, wz + 0.035);
    const pullRodIn = new THREE.Vector3(s * 0.20, wy - 0.145, wz - 0.08);
    armsGroup.add(
      createSuspensionLink(
        pullRodIn,
        pullRodOut,
        0.034,
        0.012,
        materials.carbonGloss,
        materials.brushedTitanium,
        `front_pullrod_${key}`,
        xrayTargets
      )
    );

    // Steering track rod (tie-rod) from steering rack to front upright steering arm
    const trackIn = new THREE.Vector3(s * 0.23, wy - 0.025, wz - 0.09);
    const trackOut = new THREE.Vector3(outX, wy - 0.02, wz - 0.055);
    armsGroup.add(
      createSuspensionLink(
        trackIn,
        trackOut,
        0.036,
        0.011,
        materials.carbonMatte,
        materials.brushedTitanium,
        `front_trackrod_${key}`,
        xrayTargets
      )
    );
  } else {
    // --- REAR PUSH-ROD SUSPENSION (RB20 architecture) ---
    const gboxFrontX = s * 0.19;
    const gboxRearX = s * 0.15;

    // Rear Upper Wishbone
    const upperOut = new THREE.Vector3(outX, wy + 0.132, wz);
    const upperInFront = new THREE.Vector3(gboxFrontX, wy + 0.125, wz + 0.36);
    const upperInRear = new THREE.Vector3(gboxRearX, wy + 0.115, wz - 0.22);

    armsGroup.add(
      createSuspensionLink(
        upperInFront,
        upperOut,
        0.052,
        0.014,
        materials.carbonWeave,
        materials.brushedTitanium,
        `rear_upper_wishbone_fwd_${key}`,
        xrayTargets
      )
    );
    armsGroup.add(
      createSuspensionLink(
        upperInRear,
        upperOut,
        0.048,
        0.014,
        materials.carbonWeave,
        materials.brushedTitanium,
        `rear_upper_wishbone_aft_${key}`,
        xrayTargets
      )
    );

    // Rear Lower Wishbone
    const lowerOut = new THREE.Vector3(outX, wy - 0.132, wz);
    const lowerInFront = new THREE.Vector3(gboxFrontX, wy - 0.138, wz + 0.38);
    const lowerInRear = new THREE.Vector3(gboxRearX, wy - 0.136, wz - 0.24);

    armsGroup.add(
      createSuspensionLink(
        lowerInFront,
        lowerOut,
        0.056,
        0.015,
        materials.carbonWeave,
        materials.brushedTitanium,
        `rear_lower_wishbone_fwd_${key}`,
        xrayTargets
      )
    );
    armsGroup.add(
      createSuspensionLink(
        lowerInRear,
        lowerOut,
        0.052,
        0.015,
        materials.carbonWeave,
        materials.brushedTitanium,
        `rear_lower_wishbone_aft_${key}`,
        xrayTargets
      )
    );

    // Rear Push-rod: diagonally upward from lower upright to upper gearbox rocker mount
    const pushRodOut = new THREE.Vector3(outX - s * 0.01, wy - 0.105, wz + 0.02);
    const pushRodIn = new THREE.Vector3(s * 0.17, wy + 0.145, wz + 0.14);
    armsGroup.add(
      createSuspensionLink(
        pushRodIn,
        pushRodOut,
        0.036,
        0.013,
        materials.carbonGloss,
        materials.brushedTitanium,
        `rear_pushrod_${key}`,
        xrayTargets
      )
    );

    // Rear Toe-link (slender carbon control link behind lower wishbone)
    const toeIn = new THREE.Vector3(gboxRearX, wy - 0.085, wz - 0.26);
    const toeOut = new THREE.Vector3(outX, wy - 0.082, wz - 0.075);
    armsGroup.add(
      createSuspensionLink(
        toeIn,
        toeOut,
        0.03,
        0.01,
        materials.carbonMatte,
        materials.brushedTitanium,
        `rear_toelink_${key}`,
        xrayTargets
      )
    );

    // Driveshaft (half-shaft) connecting differential output to rear wheel hub
    const diffOut = new THREE.Vector3(s * 0.16, wy, wz);
    const hubIn = new THREE.Vector3(outX + s * 0.02, wy, wz);
    armsGroup.add(
      createSuspensionLink(
        diffOut,
        hubIn,
        0.034,
        0.032,
        materials.carbonMatte,
        materials.brushedTitanium,
        `rear_driveshaft_${key}`,
        xrayTargets,
        true
      )
    );

    // Machined CV joint tripod boots at differential and hub ends of driveshaft
    const bootGeo = new THREE.CylinderGeometry(0.028, 0.024, 0.048, 16);
    bootGeo.rotateZ(Math.PI / 2);
    for (const [bIdx, bPos] of [
      new THREE.Vector3(s * 0.185, wy, wz),
      new THREE.Vector3(outX - s * 0.01, wy, wz),
    ].entries()) {
      const boot = new THREE.Mesh(bootGeo, materials.brushedTitanium);
      boot.name = `rear_driveshaft_cv_${key}_${bIdx}`;
      boot.position.copy(bPos);
      boot.castShadow = true;
      boot.receiveShadow = true;
      armsGroup.add(boot);
      xrayTargets.push(boot);
    }
  }

  return armsGroup;
}

/**
 * Builds the complete procedural F1 Pushrod/Pullrod Suspension, Brakes &
 * 18-inch Pirelli P-Zero Medium Slick Wheels subsystem.
 */
export function buildSuspension(
  materials: VehicleMaterials,
  spec: VehicleSpec
): SubsystemBuildResult {
  const group = new THREE.Group();
  group.name = 'suspension_subsystem';

  const pivots: Record<string, THREE.Object3D> = {};
  const explodeParts: ExplodePart[] = [];
  const xrayTargets: THREE.Mesh[] = [];

  const outerRadius = spec.dimensions.wheelRadius || 0.36;
  const rimRadius = spec.dimensions.rimRadius || 0.2286; // 18-inch F1 rim
  const frontTireWidth = spec.dimensions.frontTireWidth || 0.305;
  const rearTireWidth = spec.dimensions.rearTireWidth || 0.405;
  const frontHalfTrack = (spec.dimensions.frontTrack || 1.62) * 0.5;
  const rearHalfTrack = (spec.dimensions.rearTrack || 1.58) * 0.5;
  const frontAxleZ = spec.dimensions.frontAxleZ ?? 1.8;
  const rearAxleZ = spec.dimensions.rearAxleZ ?? -1.8;

  for (const corner of CORNERS) {
    const { key, isFront, sideSign } = corner;
    const tireWidth = isFront ? frontTireWidth : rearTireWidth;
    const defaultX = sideSign * (isFront ? frontHalfTrack : rearHalfTrack);
    const defaultZ = isFront ? frontAxleZ : rearAxleZ;
    const defaultCenter: Vec3Tuple = [defaultX, outerRadius, defaultZ];

    const suspPivotName = `suspension_${key}` as PivotName;
    const wheelPivotName = `wheel_${key}` as PivotName;

    const suspPos = tupleToVec3(spec.pivots?.[suspPivotName], defaultCenter);
    const wheelPos = tupleToVec3(spec.pivots?.[wheelPivotName], defaultCenter);

    // 1. Vertical heave pivot group: suspension_fl / fr / rl / rr
    const suspGroup = new THREE.Group();
    suspGroup.name = suspPivotName;
    suspGroup.position.copy(suspPos);
    group.add(suspGroup);
    pivots[suspPivotName] = suspGroup;

    // 2. Steering pivot (front only) & rolling wheel pivot
    let uprightParent: THREE.Group = suspGroup;
    let wheelParent: THREE.Group = suspGroup;
    let wheelLocalOffset = new THREE.Vector3().subVectors(wheelPos, suspPos);

    if (isFront) {
      const steerPivotName = `steer_${key}` as PivotName;
      const steerPos = tupleToVec3(spec.pivots?.[steerPivotName], defaultCenter);
      const steerGroup = new THREE.Group();
      steerGroup.name = steerPivotName;
      steerGroup.position.subVectors(steerPos, suspPos);
      suspGroup.add(steerGroup);
      pivots[steerPivotName] = steerGroup;

      uprightParent = steerGroup;
      wheelParent = steerGroup;
      wheelLocalOffset = new THREE.Vector3().subVectors(wheelPos, steerPos);
    }

    // Non-spinning upright, 6-piston Brembo caliper & carbon brake cooling duct
    const uprightAssembly = buildUprightAndBrakeSystem(corner, tireWidth, materials, xrayTargets);
    uprightParent.add(uprightAssembly);

    // Rolling X-axis pivot: wheel_fl / fr / rl / rr
    const wheelGroup = new THREE.Group();
    wheelGroup.name = wheelPivotName;
    wheelGroup.position.copy(wheelLocalOffset);
    wheelParent.add(wheelGroup);
    pivots[wheelPivotName] = wheelGroup;

    // Spinning cross-drilled carbon-ceramic brake disc & titanium bell hat
    const brakeDiscAssembly = buildBrakeDisc(corner, tireWidth, materials, xrayTargets);
    wheelGroup.add(brakeDiscAssembly);

    // Spinning Pirelli P-Zero slick tire, aero wheel cover, red rim ring & center-lock nut
    const tireAssembly = buildTireAndAeroWheel(
      corner,
      tireWidth,
      outerRadius,
      rimRadius,
      materials,
      xrayTargets
    );
    wheelGroup.add(tireAssembly);

    // 3. Carbon suspension wishbones, pull-rod/push-rod, track rod / driveshaft
    const armsGroup = buildSuspensionArms(corner, wheelPos, tireWidth, materials, xrayTargets);
    group.add(armsGroup);

    // 4. Explode vectors (respect spec.explodeParts with clean layered fallbacks)
    const specCornerExplode =
      spec.explodeParts?.[wheelPivotName] ?? spec.explodeParts?.[suspPivotName];
    const cornerExplode = tupleToVec3(specCornerExplode, [
      sideSign * 0.55,
      0.04,
      isFront ? 0.16 : -0.16,
    ]);

    // Upright + brake assembly moves outward by 60% of the corner explode vector
    const uprightExplodeOffset = cornerExplode.clone().multiplyScalar(0.6);
    explodeParts.push({
      object: suspGroup,
      basePos: suspGroup.position.clone(),
      explodeOffset: uprightExplodeOffset,
      name: suspPivotName,
    });

    // Tire & aero wheel slides an additional 40% straight off the axle spindle
    // (along local X) to reveal the cross-drilled brake disc & Brembo caliper!
    const tireSlideDistance = Math.max(0.22, Math.abs(cornerExplode.x) * 0.45);
    explodeParts.push({
      object: tireAssembly,
      basePos: tireAssembly.position.clone(),
      explodeOffset: new THREE.Vector3(sideSign * tireSlideDistance, 0, 0),
      name: `tire_${key}`,
    });

    // Carbon suspension arms explode outward midway between tub and upright
    const armsExplode = tupleToVec3(spec.explodeParts?.[`suspension_arms_${key}`], [
      sideSign * 0.24,
      0.02,
      isFront ? 0.06 : -0.06,
    ]);
    explodeParts.push({
      object: armsGroup,
      basePos: armsGroup.position.clone(),
      explodeOffset: armsExplode,
      name: `suspension_arms_${key}`,
    });
  }

  return {
    id: 'suspension',
    group,
    pivots,
    explodeParts,
    xrayTargets,
  };
}
