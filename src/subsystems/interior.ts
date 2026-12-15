import * as THREE from 'three';
import type {
  ExplodePart,
  SubsystemBuildResult,
  Vec3Tuple,
  VehicleMaterials,
  VehicleSpec,
} from '../types/vehicle';

/**
 * Resolves an explode offset from spec.explodeParts with a sensible fallback.
 */
function resolveExplodeOffset(
  spec: VehicleSpec,
  keys: string[],
  fallback: Vec3Tuple
): THREE.Vector3 {
  if (spec.explodeParts) {
    for (const key of keys) {
      const tuple = spec.explodeParts[key];
      if (tuple && tuple.length === 3) {
        return new THREE.Vector3(tuple[0], tuple[1], tuple[2]);
      }
    }
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

/**
 * Registers a mesh for shadows and X-Ray subsystem targeting.
 */
function registerMesh(
  mesh: THREE.Mesh,
  xrayTargets: THREE.Mesh[],
  castShadow = true,
  receiveShadow = true
): THREE.Mesh {
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  xrayTargets.push(mesh);
  return mesh;
}

/**
 * 1. Halo Safety Structure
 * Sleek carbon-faired titanium Halo: angled central front pylon (z ≈ +0.60),
 * smooth horseshoe upper hoop wrapping cleanly around the cockpit opening,
 * rear twin mounting fairings, and horizontal aero winglets on the upper sides.
 */
function buildHalo(
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const haloGroup = new THREE.Group();
  haloGroup.name = 'halo_assembly';

  // Main horseshoe upper hoop (left rear -> front apex -> right rear)
  const hoopPoints: THREE.Vector3[] = [
    new THREE.Vector3(0.215, 0.625, -0.34),
    new THREE.Vector3(0.245, 0.725, -0.18),
    new THREE.Vector3(0.258, 0.778, 0.04),
    new THREE.Vector3(0.215, 0.785, 0.25),
    new THREE.Vector3(0.115, 0.775, 0.39),
    new THREE.Vector3(0.0, 0.768, 0.445),
    new THREE.Vector3(-0.115, 0.775, 0.39),
    new THREE.Vector3(-0.215, 0.785, 0.25),
    new THREE.Vector3(-0.258, 0.778, 0.04),
    new THREE.Vector3(-0.245, 0.725, -0.18),
    new THREE.Vector3(-0.215, 0.625, -0.34),
  ];
  const hoopCurve = new THREE.CatmullRomCurve3(hoopPoints, false, 'catmullrom', 0.5);

  // Outer sleek carbon-faired aero hoop (slightly flattened vertically for aero section)
  const hoopGeo = new THREE.TubeGeometry(hoopCurve, 72, 0.028, 16, false);
  hoopGeo.scale(1.0, 0.86, 1.0);
  // Compensate Y offset from scaling around origin
  hoopGeo.translate(0, 0.768 * (1 - 0.86), 0);
  const hoopMesh = registerMesh(
    new THREE.Mesh(hoopGeo, materials.carbonWeave),
    xrayTargets
  );
  hoopMesh.name = 'halo_hoop';
  haloGroup.add(hoopMesh);

  // Matte navy upper aero crown fairing strip along the outer-top of the Halo (matches RB20 livery)
  const fairingPoints = hoopPoints.map(
    (p) => new THREE.Vector3(p.x * 1.02, p.y + 0.011, p.z)
  );
  const fairingCurve = new THREE.CatmullRomCurve3(fairingPoints, false, 'catmullrom', 0.5);
  const fairingGeo = new THREE.TubeGeometry(fairingCurve, 64, 0.019, 12, false);
  fairingGeo.scale(1.0, 0.58, 1.0);
  fairingGeo.translate(0, 0.78 * (1 - 0.58), 0);
  const fairingMesh = registerMesh(
    new THREE.Mesh(fairingGeo, materials.navyPaint),
    xrayTargets
  );
  fairingMesh.name = 'halo_navy_fairing';
  haloGroup.add(fairingMesh);

  // Central angled front pylon (from tub front coaming z ≈ +0.60 up to hoop apex z ≈ +0.445)
  const pylonCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.575, 0.605),
    new THREE.Vector3(0, 0.645, 0.555),
    new THREE.Vector3(0, 0.72, 0.495),
    new THREE.Vector3(0, 0.768, 0.445),
  ]);
  const pylonGeo = new THREE.TubeGeometry(pylonCurve, 24, 0.022, 14, false);
  // Narrow laterally for an aerodynamic knife-edge profile (driver forward visibility)
  pylonGeo.scale(0.68, 1.0, 1.0);
  const pylonMesh = registerMesh(
    new THREE.Mesh(pylonGeo, materials.carbonWeave),
    xrayTargets
  );
  pylonMesh.name = 'halo_front_pylon';
  haloGroup.add(pylonMesh);

  // Front pylon base titanium mounting collar & aero fairing boot
  const baseBootGeo = new THREE.CylinderGeometry(0.024, 0.036, 0.055, 16);
  baseBootGeo.scale(0.85, 1.0, 1.45);
  const baseBoot = registerMesh(
    new THREE.Mesh(baseBootGeo, materials.navyPaint),
    xrayTargets
  );
  baseBoot.position.set(0, 0.585, 0.60);
  baseBoot.rotation.x = -0.45;
  haloGroup.add(baseBoot);

  const frontClevisGeo = new THREE.CylinderGeometry(0.016, 0.018, 0.026, 12);
  const frontClevis = registerMesh(
    new THREE.Mesh(frontClevisGeo, materials.brushedTitanium),
    xrayTargets
  );
  frontClevis.position.set(0, 0.568, 0.61);
  frontClevis.rotation.x = -0.45;
  haloGroup.add(frontClevis);

  // Front apex Y-junction sculpted fairing cap
  const apexCapGeo = new THREE.SphereGeometry(0.03, 16, 12);
  apexCapGeo.scale(1.15, 0.78, 1.25);
  const apexCap = registerMesh(
    new THREE.Mesh(apexCapGeo, materials.navyPaint),
    xrayTargets
  );
  apexCap.position.set(0, 0.77, 0.445);
  haloGroup.add(apexCap);

  // Symmetrical left (+1) and right (-1) rear mounting fairings, titanium clevises, and aero winglets
  for (const side of [1, -1]) {
    // Rear twin mounting fairing blending Halo into the rear cockpit shoulder
    const rearFairingGeo = new THREE.BoxGeometry(0.052, 0.068, 0.145);
    const rearFairing = registerMesh(
      new THREE.Mesh(rearFairingGeo, materials.navyPaint),
      xrayTargets
    );
    rearFairing.position.set(side * 0.218, 0.625, -0.345);
    rearFairing.rotation.x = 0.42;
    rearFairing.rotation.z = side * -0.14;
    haloGroup.add(rearFairing);

    // Titanium structural mounting boss & fastener pins
    const rearBossGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.044, 12);
    const rearBoss = registerMesh(
      new THREE.Mesh(rearBossGeo, materials.brushedTitanium),
      xrayTargets
    );
    rearBoss.rotation.z = Math.PI / 2;
    rearBoss.position.set(side * 0.218, 0.618, -0.345);
    haloGroup.add(rearBoss);

    // Small horizontal aero winglet ("boomerang" flow conditioner) on upper outer side
    const wingletShape = new THREE.Shape();
    wingletShape.moveTo(0, 0);
    wingletShape.quadraticCurveTo(0.032, 0.02, 0.036, 0.085);
    wingletShape.quadraticCurveTo(0.034, 0.16, 0.012, 0.21);
    wingletShape.lineTo(0, 0.19);
    wingletShape.closePath();

    const wingletGeo = new THREE.ExtrudeGeometry(wingletShape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelThickness: 0.002,
      bevelSize: 0.002,
      bevelSegments: 2,
    });
    // Orient winglet horizontally projecting outward from Halo side
    wingletGeo.rotateX(Math.PI / 2);
    if (side === -1) {
      wingletGeo.scale(-1, 1, 1);
    }
    const winglet = registerMesh(
      new THREE.Mesh(wingletGeo, materials.carbonGloss),
      xrayTargets
    );
    winglet.position.set(side * 0.262, 0.778, -0.05);
    winglet.rotation.y = side * -0.08;
    winglet.rotation.z = side * 0.06;
    winglet.name = side === 1 ? 'halo_winglet_left' : 'halo_winglet_right';
    haloGroup.add(winglet);

    // Small inner rear aero lip near headrest
    const rearLipGeo = new THREE.BoxGeometry(0.022, 0.007, 0.085);
    const rearLip = registerMesh(
      new THREE.Mesh(rearLipGeo, materials.carbonWeave),
      xrayTargets
    );
    rearLip.position.set(side * 0.242, 0.728, -0.185);
    rearLip.rotation.x = 0.36;
    haloGroup.add(rearLip);
  }

  return haloGroup;
}

/**
 * 2A. Sculpted U-Shaped Foam Headrest Collar
 * Wraps cleanly behind and alongside the driver's helmet with subtle livery accents.
 */
function buildHeadrestCollar(
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const headrestGroup = new THREE.Group();
  headrestGroup.name = 'headrest_collar';

  // U-shaped outer collar curve wrapping around the rear of the cockpit opening
  const collarPoints: THREE.Vector3[] = [
    new THREE.Vector3(0.188, 0.555, 0.04),
    new THREE.Vector3(0.192, 0.575, -0.08),
    new THREE.Vector3(0.175, 0.598, -0.22),
    new THREE.Vector3(0.105, 0.625, -0.305),
    new THREE.Vector3(0.0, 0.635, -0.325),
    new THREE.Vector3(-0.105, 0.625, -0.305),
    new THREE.Vector3(-0.175, 0.598, -0.22),
    new THREE.Vector3(-0.192, 0.575, -0.08),
    new THREE.Vector3(-0.188, 0.555, 0.04),
  ];
  const collarCurve = new THREE.CatmullRomCurve3(collarPoints, false, 'catmullrom', 0.5);

  // Main energy-absorbing foam collar wrapped in matte Alcantara
  const collarGeo = new THREE.TubeGeometry(collarCurve, 48, 0.036, 14, false);
  collarGeo.scale(1.0, 1.18, 1.0);
  collarGeo.translate(0, -0.60 * 0.18, 0);
  const collarMesh = registerMesh(
    new THREE.Mesh(collarGeo, materials.alcantara),
    xrayTargets
  );
  collarMesh.name = 'headrest_foam_collar';
  headrestGroup.add(collarMesh);

  // Outer painted carbon-navy backing shell behind headrest
  const shellPoints = collarPoints.map(
    (p) => new THREE.Vector3(p.x * 1.07, p.y + 0.015, p.z - 0.012)
  );
  const shellCurve = new THREE.CatmullRomCurve3(shellPoints, false, 'catmullrom', 0.5);
  const shellGeo = new THREE.TubeGeometry(shellCurve, 40, 0.022, 10, false);
  const shellMesh = registerMesh(
    new THREE.Mesh(shellGeo, materials.navyPaint),
    xrayTargets
  );
  headrestGroup.add(shellMesh);

  // Subtle crimson livery accent piping along the upper ridge of the headrest collar
  const accentPoints = collarPoints.slice(2, 7).map(
    (p) => new THREE.Vector3(p.x * 1.03, p.y + 0.034, p.z - 0.005)
  );
  const accentCurve = new THREE.CatmullRomCurve3(accentPoints, false, 'catmullrom', 0.5);
  const accentGeo = new THREE.TubeGeometry(accentCurve, 24, 0.006, 8, false);
  const accentMesh = registerMesh(
    new THREE.Mesh(accentGeo, materials.redBullRed),
    xrayTargets
  );
  headrestGroup.add(accentMesh);

  // Rear cushioned helmet headrest pad (center back)
  const padGeo = new THREE.BoxGeometry(0.16, 0.115, 0.048);
  const padMesh = registerMesh(
    new THREE.Mesh(padGeo, materials.alcantara),
    xrayTargets
  );
  padMesh.position.set(0, 0.59, -0.285);
  padMesh.rotation.x = 0.22;
  headrestGroup.add(padMesh);

  // Subtle yellow livery trim tab on top of center headrest pad
  const topTabGeo = new THREE.BoxGeometry(0.085, 0.01, 0.028);
  const topTab = registerMesh(
    new THREE.Mesh(topTabGeo, materials.redBullYellow),
    xrayTargets
  );
  topTab.position.set(0, 0.648, -0.295);
  headrestGroup.add(topTab);

  // Quick-release headrest locking pins (left & right)
  for (const side of [1, -1]) {
    const pinGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.016, 10);
    const pin = registerMesh(
      new THREE.Mesh(pinGeo, materials.anodizedRed),
      xrayTargets
    );
    pin.position.set(side * 0.195, 0.595, -0.06);
    headrestGroup.add(pin);
  }

  return headrestGroup;
}

/**
 * 2B. Contoured Carbon Bucket Seat & 6-Point Racing Harness
 * Reclined F1 seat shell, ribbed dark Alcantara bolsters, crimson 6-point belts,
 * and anodized aluminum quick-release camlock buckle.
 */
function buildSeatAndHarness(
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const seatGroup = new THREE.Group();
  seatGroup.name = 'seat_and_harness';

  // --- Reclined F1 Carbon Seat Shell (extruded side profile) ---
  // Profile in YZ plane (x = z, y = y) extruded across seat width
  const seatProfile = new THREE.Shape();
  // Start at top of backrest (z = -0.24, y = 0.54)
  seatProfile.moveTo(-0.24, 0.54);
  // Reclined backrest down to lower lumbar
  seatProfile.quadraticCurveTo(-0.18, 0.34, -0.06, 0.16);
  // Deep seat bucket bottom
  seatProfile.quadraticCurveTo(0.05, 0.095, 0.20, 0.12);
  // Raised under-thigh & knee support ramp
  seatProfile.quadraticCurveTo(0.36, 0.165, 0.48, 0.245);
  // Front lip thickness
  seatProfile.lineTo(0.47, 0.22);
  // Underside return contour
  seatProfile.quadraticCurveTo(0.34, 0.135, 0.19, 0.092);
  seatProfile.quadraticCurveTo(0.04, 0.068, -0.085, 0.14);
  seatProfile.quadraticCurveTo(-0.21, 0.32, -0.268, 0.53);
  seatProfile.closePath();

  const seatWidth = 0.34;
  const shellGeo = new THREE.ExtrudeGeometry(seatProfile, {
    depth: seatWidth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.01,
    bevelSegments: 3,
  });
  // Map shape X->Z, Y->Y, extrude Z->X centered on X=0
  shellGeo.translate(0, 0, -seatWidth / 2);
  shellGeo.rotateY(-Math.PI / 2);
  const shellMesh = registerMesh(
    new THREE.Mesh(shellGeo, materials.carbonMatte),
    xrayTargets
  );
  shellMesh.name = 'carbon_seat_shell';
  seatGroup.add(shellMesh);

  // Sculpted lateral side bolsters (left & right) cradling hips, ribs, and shoulders
  for (const side of [1, -1]) {
    // Hip/thigh bolster
    const hipBolsterCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.162, 0.48, -0.20),
      new THREE.Vector3(side * 0.172, 0.34, -0.10),
      new THREE.Vector3(side * 0.175, 0.21, 0.05),
      new THREE.Vector3(side * 0.162, 0.215, 0.24),
      new THREE.Vector3(side * 0.142, 0.27, 0.44),
    ]);
    const bolsterGeo = new THREE.TubeGeometry(hipBolsterCurve, 32, 0.028, 12, false);
    const bolsterMesh = registerMesh(
      new THREE.Mesh(bolsterGeo, materials.alcantara),
      xrayTargets
    );
    seatGroup.add(bolsterMesh);

    // Outer carbon bolster shell backing
    const outerBolsterCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.182, 0.485, -0.21),
      new THREE.Vector3(side * 0.192, 0.34, -0.105),
      new THREE.Vector3(side * 0.194, 0.205, 0.05),
      new THREE.Vector3(side * 0.178, 0.21, 0.24),
    ]);
    const outerBolsterGeo = new THREE.TubeGeometry(outerBolsterCurve, 24, 0.018, 10, false);
    const outerBolsterMesh = registerMesh(
      new THREE.Mesh(outerBolsterGeo, materials.carbonWeave),
      xrayTargets
    );
    seatGroup.add(outerBolsterMesh);
  }

  // Ribbed dark suede/Alcantara seat cushion ribs along backrest & thigh pan
  const backRibs: Array<{ y: number; z: number; rx: number; w: number }> = [
    { y: 0.47, z: -0.205, rx: 0.56, w: 0.25 },
    { y: 0.415, z: -0.175, rx: 0.58, w: 0.26 },
    { y: 0.36, z: -0.142, rx: 0.62, w: 0.27 },
    { y: 0.305, z: -0.106, rx: 0.68, w: 0.28 },
    { y: 0.25, z: -0.068, rx: 0.78, w: 0.28 },
    { y: 0.195, z: -0.022, rx: 0.96, w: 0.28 },
    { y: 0.145, z: 0.04, rx: 1.32, w: 0.28 },
    { y: 0.128, z: 0.115, rx: 1.56, w: 0.28 },
    { y: 0.138, z: 0.19, rx: 1.72, w: 0.27 },
    { y: 0.164, z: 0.265, rx: 1.84, w: 0.26 },
    { y: 0.196, z: 0.34, rx: 1.88, w: 0.25 },
    { y: 0.23, z: 0.41, rx: 1.92, w: 0.24 },
  ];
  for (const rib of backRibs) {
    const ribGeo = new THREE.BoxGeometry(rib.w, 0.042, 0.022);
    const ribMesh = registerMesh(
      new THREE.Mesh(ribGeo, materials.alcantara),
      xrayTargets
    );
    ribMesh.position.set(0, rib.y, rib.z);
    ribMesh.rotation.x = rib.rx;
    seatGroup.add(ribMesh);
  }

  // --- 6-Point Racing Harness ---
  const bucklePos = new THREE.Vector3(0, 0.228, 0.155);

  // Helper to build a flat ribbon-like belt strap along a 3D curve
  const buildBeltStrap = (
    points: THREE.Vector3[],
    mat: THREE.Material,
    width = 0.036,
    thickness = 0.006
  ): THREE.Mesh => {
    const curve = new THREE.CatmullRomCurve3(points);
    const geo = new THREE.TubeGeometry(curve, 24, 0.5, 8, false);
    // Flatten radial cross-section into a strap via custom scaling on attributes
    const pos = geo.attributes.position;
    const frames = curve.computeFrenetFrames(24, false);
    const radialSegments = 8;
    const v = new THREE.Vector3();
    for (let i = 0; i <= 24; i++) {
      const center = curve.getPointAt(i / 24);
      const normal = frames.normals[i];
      const binormal = frames.binormals[i];
      for (let j = 0; j <= radialSegments; j++) {
        const idx = i * (radialSegments + 1) + j;
        v.fromBufferAttribute(pos, idx).sub(center);
        const dn = v.dot(normal);
        const db = v.dot(binormal);
        // Keep belt flat against seat contour
        v.copy(center)
          .addScaledVector(normal, dn * thickness * 2.0)
          .addScaledVector(binormal, db * width);
        pos.setXYZ(idx, v.x, v.y, v.z);
      }
    }
    geo.computeVertexNormals();
    return registerMesh(new THREE.Mesh(geo, mat), xrayTargets);
  };

  for (const side of [1, -1]) {
    // Harness pass-through slot bezel in upper backrest
    const slotGeo = new THREE.BoxGeometry(0.056, 0.022, 0.018);
    const slotMesh = registerMesh(
      new THREE.Mesh(slotGeo, materials.brushedTitanium),
      xrayTargets
    );
    slotMesh.position.set(side * 0.082, 0.49, -0.215);
    slotMesh.rotation.x = 0.56;
    seatGroup.add(slotMesh);

    // Shoulder belt (crimson)
    const shoulderBelt = buildBeltStrap(
      [
        new THREE.Vector3(side * 0.082, 0.49, -0.205),
        new THREE.Vector3(side * 0.078, 0.40, -0.14),
        new THREE.Vector3(side * 0.064, 0.31, -0.05),
        new THREE.Vector3(side * 0.042, 0.255, 0.05),
        new THREE.Vector3(side * 0.022, bucklePos.y + 0.008, bucklePos.z - 0.015),
      ],
      materials.harnessRed,
      0.036,
      0.006
    );
    seatGroup.add(shoulderBelt);

    // Black Alcantara shoulder comfort pad over upper belt
    const padGeo = new THREE.BoxGeometry(0.048, 0.014, 0.12);
    const shoulderPad = registerMesh(
      new THREE.Mesh(padGeo, materials.alcantara),
      xrayTargets
    );
    shoulderPad.position.set(side * 0.075, 0.38, -0.12);
    shoulderPad.rotation.x = -0.92;
    seatGroup.add(shoulderPad);

    // Anodized aluminum belt length adjuster slide
    const adjusterGeo = new THREE.BoxGeometry(0.044, 0.01, 0.022);
    const adjuster = registerMesh(
      new THREE.Mesh(adjusterGeo, materials.anodizedAluminum),
      xrayTargets
    );
    adjuster.position.set(side * 0.054, 0.285, 0.0);
    adjuster.rotation.x = -0.72;
    seatGroup.add(adjuster);

    // Lap belt (crimson) from hip anchor to central buckle
    const lapBelt = buildBeltStrap(
      [
        new THREE.Vector3(side * 0.155, 0.185, 0.045),
        new THREE.Vector3(side * 0.105, 0.205, 0.105),
        new THREE.Vector3(side * 0.032, bucklePos.y, bucklePos.z),
      ],
      materials.harnessRed,
      0.032,
      0.0055
    );
    seatGroup.add(lapBelt);

    // Anti-submarine (crotch) strap rising from front seat pan to buckle
    const subBelt = buildBeltStrap(
      [
        new THREE.Vector3(side * 0.045, 0.148, 0.265),
        new THREE.Vector3(side * 0.032, 0.185, 0.215),
        new THREE.Vector3(side * 0.016, bucklePos.y - 0.004, bucklePos.z + 0.02),
      ],
      materials.harnessRed,
      0.024,
      0.005
    );
    seatGroup.add(subBelt);
  }

  // Central CNC Anodized Aluminum Quick-Release Camlock Buckle
  const buckleGroup = new THREE.Group();
  buckleGroup.position.copy(bucklePos);
  buckleGroup.rotation.x = -0.52;

  const buckleBodyGeo = new THREE.CylinderGeometry(0.034, 0.036, 0.016, 20);
  const buckleBody = registerMesh(
    new THREE.Mesh(buckleBodyGeo, materials.anodizedAluminum),
    xrayTargets
  );
  buckleGroup.add(buckleBody);

  const buckleRingGeo = new THREE.TorusGeometry(0.032, 0.004, 10, 24);
  buckleRingGeo.rotateX(Math.PI / 2);
  const buckleRing = registerMesh(
    new THREE.Mesh(buckleRingGeo, materials.chrome),
    xrayTargets
  );
  buckleRing.position.y = 0.007;
  buckleGroup.add(buckleRing);

  // Crimson anodized rotary release lever
  const releaseLeverGeo = new THREE.BoxGeometry(0.056, 0.009, 0.016);
  const releaseLever = registerMesh(
    new THREE.Mesh(releaseLeverGeo, materials.anodizedRed),
    xrayTargets
  );
  releaseLever.position.set(0, 0.011, 0);
  buckleGroup.add(releaseLever);

  const centerCapGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.012, 16);
  const centerCap = registerMesh(
    new THREE.Mesh(centerCapGeo, materials.carbonGloss),
    xrayTargets
  );
  centerCap.position.y = 0.012;
  buckleGroup.add(centerCap);

  seatGroup.add(buckleGroup);

  return seatGroup;
}

/**
 * 3. F1 Butterfly Steering Wheel & Angled Steering Column
 * Mounted so rotating `steering_wheel` around its local Z-axis turns the wheel smoothly.
 * Front faceplate faces -Z (toward the driver's eyes); rear paddles & column extend toward +Z.
 */
function buildSteeringAssembly(
  materials: VehicleMaterials,
  spec: VehicleSpec,
  xrayTargets: THREE.Mesh[]
): { assemblyGroup: THREE.Group; steeringWheelPivot: THREE.Group } {
  const swPos = spec.pivots?.steering_wheel ?? [0, 0.52, 0.45];

  const assemblyGroup = new THREE.Group();
  assemblyGroup.name = 'steering_assembly';

  // Tilted mount placed at the exact spec steering_wheel pivot position.
  // Positive X rotation tilts the -Z face upward toward the driver's helmet
  // and aims the +Z column shaft downward/forward into the front bulkhead.
  const columnTiltX = 0.25;
  const mountGroup = new THREE.Group();
  mountGroup.name = 'steering_column_mount';
  mountGroup.position.set(swPos[0], swPos[1], swPos[2]);
  mountGroup.rotation.x = columnTiltX;
  assemblyGroup.add(mountGroup);

  // Stationary steering column housing & carbon dash shroud (does not spin with wheel)
  const columnLength = 0.42;
  const columnGeo = new THREE.CylinderGeometry(0.018, 0.022, columnLength, 16);
  columnGeo.rotateX(Math.PI / 2);
  const columnMesh = registerMesh(
    new THREE.Mesh(columnGeo, materials.brushedTitanium),
    xrayTargets
  );
  columnMesh.position.set(0, 0, columnLength / 2 + 0.045);
  mountGroup.add(columnMesh);

  // Carbon-fiber upper dash cowl / telemetry hood over the steering column
  const cowlGeo = new THREE.CylinderGeometry(0.055, 0.072, 0.22, 18, 1, false, -Math.PI * 0.4, Math.PI * 0.8);
  cowlGeo.rotateX(Math.PI / 2);
  cowlGeo.rotateZ(Math.PI);
  const cowlMesh = registerMesh(
    new THREE.Mesh(cowlGeo, materials.carbonMatte),
    xrayTargets
  );
  cowlMesh.position.set(0, 0.015, 0.19);
  mountGroup.add(cowlMesh);

  // --- Rotating Steering Wheel Pivot (local Z-axis = steering axis) ---
  const steeringWheelPivot = new THREE.Group();
  steeringWheelPivot.name = 'steering_wheel';
  mountGroup.add(steeringWheelPivot);

  // Sculpted carbon-fiber butterfly faceplate (XY plane, thickness along Z)
  const plateShape = new THREE.Shape();
  // Top edge with raised shift-light brow
  plateShape.moveTo(-0.075, 0.072);
  plateShape.lineTo(0.075, 0.072);
  // Right upper shoulder curving into butterfly wing
  plateShape.quadraticCurveTo(0.118, 0.072, 0.136, 0.048);
  plateShape.quadraticCurveTo(0.145, 0.01, 0.136, -0.048);
  // Right lower horn
  plateShape.quadraticCurveTo(0.122, -0.074, 0.082, -0.072);
  // Bottom center cutout
  plateShape.quadraticCurveTo(0.048, -0.068, 0.036, -0.054);
  plateShape.lineTo(-0.036, -0.054);
  plateShape.quadraticCurveTo(-0.048, -0.068, -0.082, -0.072);
  // Left lower horn
  plateShape.quadraticCurveTo(-0.122, -0.074, -0.136, -0.048);
  plateShape.quadraticCurveTo(-0.145, 0.01, -0.136, 0.048);
  plateShape.quadraticCurveTo(-0.118, 0.072, -0.075, 0.072);

  // Cut out ergonomic thumb/grip windows on left & right sides
  for (const side of [1, -1]) {
    const hole = new THREE.Path();
    hole.moveTo(side * 0.088, 0.022);
    hole.quadraticCurveTo(side * 0.114, 0.022, side * 0.114, -0.002);
    hole.quadraticCurveTo(side * 0.114, -0.028, side * 0.088, -0.028);
    hole.quadraticCurveTo(side * 0.076, -0.002, side * 0.088, 0.022);
    plateShape.holes.push(hole);
  }

  const plateGeo = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 3,
  });
  plateGeo.translate(0, 0, -0.009);
  const plateMesh = registerMesh(
    new THREE.Mesh(plateGeo, materials.carbonWeave),
    xrayTargets
  );
  plateMesh.name = 'steering_wheel_faceplate';
  steeringWheelPivot.add(plateMesh);

  // Ergonomic rubber/Alcantara contoured side grips (left & right)
  for (const side of [1, -1]) {
    const gripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.122, 0.052, -0.002),
      new THREE.Vector3(side * 0.138, 0.022, -0.005),
      new THREE.Vector3(side * 0.14, -0.012, -0.004),
      new THREE.Vector3(side * 0.128, -0.054, -0.001),
    ]);
    const gripGeo = new THREE.TubeGeometry(gripCurve, 20, 0.016, 12, false);
    gripGeo.scale(0.85, 1.0, 1.15);
    const gripMesh = registerMesh(
      new THREE.Mesh(gripGeo, materials.alcantara),
      xrayTargets
    );
    steeringWheelPivot.add(gripMesh);

    // Thumb rest ridge
    const thumbGeo = new THREE.SphereGeometry(0.012, 10, 8);
    thumbGeo.scale(1.1, 0.7, 0.9);
    const thumbMesh = registerMesh(
      new THREE.Mesh(thumbGeo, materials.alcantara),
      xrayTargets
    );
    thumbMesh.position.set(side * 0.114, 0.032, -0.012);
    steeringWheelPivot.add(thumbMesh);
  }

  // --- Central Glowing OLED Telemetry Display (facing -Z toward driver) ---
  const bezelGeo = new THREE.BoxGeometry(0.112, 0.06, 0.006);
  const bezelMesh = registerMesh(
    new THREE.Mesh(bezelGeo, materials.carbonGloss),
    xrayTargets
  );
  bezelMesh.position.set(0, 0.016, -0.013);
  steeringWheelPivot.add(bezelMesh);

  const screenGeo = new THREE.PlaneGeometry(0.104, 0.052);
  const screenMesh = registerMesh(
    new THREE.Mesh(screenGeo, materials.steeringScreen),
    xrayTargets,
    false,
    false
  );
  screenMesh.position.set(0, 0.016, -0.0166);
  screenMesh.rotation.y = Math.PI; // Faces -Z (driver) with un-mirrored UVs
  screenMesh.name = 'steering_oled_display';
  steeringWheelPivot.add(screenMesh);

  // --- Row of 15 Physical LED Shift Lights Across Top Edge ---
  const ledBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2979ff,
    emissive: 0x2979ff,
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.1,
  });
  const ledBarGeo = new THREE.BoxGeometry(0.128, 0.012, 0.008);
  const ledBar = registerMesh(
    new THREE.Mesh(ledBarGeo, materials.carbonGloss),
    xrayTargets
  );
  ledBar.position.set(0, 0.058, -0.014);
  steeringWheelPivot.add(ledBar);

  const ledDotGeo = new THREE.SphereGeometry(0.0028, 8, 8);
  for (let i = 0; i < 15; i++) {
    const t = (i / 14) * 2 - 1; // -1..+1
    // From driver's perspective looking forward (+Z), driver-left is +X, driver-right is -X
    const x = -t * 0.054;
    const ledMat =
      i < 5
        ? materials.statusLedGreen
        : i < 10
          ? materials.rainLight
          : ledBlueMat;
    const dot = registerMesh(
      new THREE.Mesh(ledDotGeo, ledMat),
      xrayTargets,
      false,
      false
    );
    dot.position.set(x, 0.058, -0.0185);
    steeringWheelPivot.add(dot);
  }

  // --- Color-Coded Rotary Strategy Dials (Yellow, Red, Blue, Green) ---
  const dialBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1565c0,
    roughness: 0.3,
    metalness: 0.55,
  });
  const dialGreenMat = new THREE.MeshStandardMaterial({
    color: 0x00a859,
    roughness: 0.3,
    metalness: 0.55,
  });

  const rotarySpecs: Array<{ x: number; y: number; mat: THREE.Material; r?: number }> = [
    { x: 0.044, y: -0.032, mat: materials.redBullYellow }, // Driver-left yellow strat dial
    { x: 0.015, y: -0.035, mat: materials.redBullRed },    // Center-left red diff dial
    { x: -0.015, y: -0.035, mat: dialBlueMat },            // Center-right blue ERS dial
    { x: -0.044, y: -0.032, mat: dialGreenMat },           // Driver-right green brake-mig dial
  ];

  const dialOuterGeo = new THREE.CylinderGeometry(0.011, 0.012, 0.009, 14);
  dialOuterGeo.rotateX(Math.PI / 2);
  const dialCapGeo = new THREE.CylinderGeometry(0.0075, 0.0085, 0.012, 12);
  dialCapGeo.rotateX(Math.PI / 2);
  const pointerGeo = new THREE.BoxGeometry(0.0022, 0.009, 0.004);

  for (const dial of rotarySpecs) {
    const bezel = registerMesh(
      new THREE.Mesh(dialOuterGeo, materials.anodizedAluminum),
      xrayTargets
    );
    bezel.position.set(dial.x, dial.y, -0.015);
    steeringWheelPivot.add(bezel);

    const knob = registerMesh(
      new THREE.Mesh(dialCapGeo, dial.mat),
      xrayTargets
    );
    knob.position.set(dial.x, dial.y, -0.017);
    steeringWheelPivot.add(knob);

    const pointer = registerMesh(
      new THREE.Mesh(pointerGeo, materials.whitePaint),
      xrayTargets
    );
    pointer.position.set(dial.x, dial.y + 0.003, -0.0225);
    steeringWheelPivot.add(pointer);
  }

  // --- Thumb Rotary Encoders & Tactile Push Buttons ---
  const buttonSpecs: Array<{ x: number; y: number; mat: THREE.Material }> = [
    { x: 0.072, y: 0.042, mat: materials.redBullRed },     // OVT / Push-to-pass
    { x: 0.072, y: 0.022, mat: materials.redBullYellow },  // DRS
    { x: 0.072, y: 0.002, mat: dialBlueMat },              // Radio
    { x: -0.072, y: 0.042, mat: dialGreenMat },            // Pit Limiter
    { x: -0.072, y: 0.022, mat: materials.whitePaint },    // Neutral
    { x: -0.072, y: 0.002, mat: materials.redBullYellow }, // Confirm / Ack
  ];
  const btnGeo = new THREE.CylinderGeometry(0.0055, 0.006, 0.008, 12);
  btnGeo.rotateX(Math.PI / 2);
  for (const btn of buttonSpecs) {
    const mesh = registerMesh(new THREE.Mesh(btnGeo, btn.mat), xrayTargets);
    mesh.position.set(btn.x, btn.y, -0.0155);
    steeringWheelPivot.add(mesh);
  }

  // Upper thumb toggle wheels on left & right shoulders
  const thumbWheelGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 14);
  for (const side of [1, -1]) {
    const tw = registerMesh(
      new THREE.Mesh(thumbWheelGeo, materials.anodizedGold),
      xrayTargets
    );
    tw.position.set(side * 0.092, 0.046, -0.009);
    tw.rotation.z = Math.PI / 2;
    steeringWheelPivot.add(tw);
  }

  // --- Rear Quick-Release Hub & Carbon Gearshift / Clutch Paddles (+Z side) ---
  const qrHubGeo = new THREE.CylinderGeometry(0.028, 0.026, 0.048, 16);
  qrHubGeo.rotateX(Math.PI / 2);
  const qrHub = registerMesh(
    new THREE.Mesh(qrHubGeo, materials.anodizedGold),
    xrayTargets
  );
  qrHub.position.set(0, 0, 0.032);
  steeringWheelPivot.add(qrHub);

  const qrCollarGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.014, 16);
  qrCollarGeo.rotateX(Math.PI / 2);
  const qrCollar = registerMesh(
    new THREE.Mesh(qrCollarGeo, materials.anodizedRed),
    xrayTargets
  );
  qrCollar.position.set(0, 0, 0.046);
  steeringWheelPivot.add(qrCollar);

  for (const side of [1, -1]) {
    // Upper gearshift paddle (carbon-fiber rocker arm)
    const shiftPaddleGeo = new THREE.BoxGeometry(0.068, 0.024, 0.005);
    const shiftPaddle = registerMesh(
      new THREE.Mesh(shiftPaddleGeo, materials.carbonGloss),
      xrayTargets
    );
    shiftPaddle.position.set(side * 0.072, 0.022, 0.022);
    shiftPaddle.rotation.y = side * -0.18;
    steeringWheelPivot.add(shiftPaddle);

    // Paddle titanium hinge bracket
    const hingeGeo = new THREE.BoxGeometry(0.018, 0.014, 0.014);
    const hinge = registerMesh(
      new THREE.Mesh(hingeGeo, materials.brushedTitanium),
      xrayTargets
    );
    hinge.position.set(side * 0.034, 0.022, 0.016);
    steeringWheelPivot.add(hinge);

    // Lower clutch paddle with sculpted finger cup
    const clutchPaddleGeo = new THREE.BoxGeometry(0.056, 0.018, 0.005);
    const clutchPaddle = registerMesh(
      new THREE.Mesh(clutchPaddleGeo, materials.carbonWeave),
      xrayTargets
    );
    clutchPaddle.position.set(side * 0.066, -0.022, 0.024);
    clutchPaddle.rotation.y = side * -0.22;
    steeringWheelPivot.add(clutchPaddle);
  }

  return { assemblyGroup, steeringWheelPivot };
}

/**
 * 4. Footwell Pedal Box
 * CNC-machined aluminum throttle and brake pedals mounted inside the front tub footwell.
 */
function buildPedalBox(
  materials: VehicleMaterials,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const pedalGroup = new THREE.Group();
  pedalGroup.name = 'footwell_pedal_box';

  // Carbon-fiber heel rest tray inside the front footwell
  const heelTrayGeo = new THREE.BoxGeometry(0.24, 0.012, 0.22);
  const heelTray = registerMesh(
    new THREE.Mesh(heelTrayGeo, materials.carbonMatte),
    xrayTargets
  );
  heelTray.position.set(0, 0.115, 0.99);
  pedalGroup.add(heelTray);

  // CNC-machined aluminum pedal box floor plate
  const basePlateGeo = new THREE.BoxGeometry(0.23, 0.016, 0.19);
  const basePlate = registerMesh(
    new THREE.Mesh(basePlateGeo, materials.anodizedAluminum),
    xrayTargets
  );
  basePlate.position.set(0, 0.122, 1.18);
  pedalGroup.add(basePlate);

  // Side mounting stanchions & pivot shaft
  const pivotShaftGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.22, 12);
  pivotShaftGeo.rotateZ(Math.PI / 2);
  const pivotShaft = registerMesh(
    new THREE.Mesh(pivotShaftGeo, materials.chrome),
    xrayTargets
  );
  pivotShaft.position.set(0, 0.145, 1.16);
  pedalGroup.add(pivotShaft);

  // --- Brake Pedal (Driver-Left, +X) ---
  const brakeGroup = new THREE.Group();
  brakeGroup.position.set(0.058, 0.145, 1.16);

  // Sculpted machined aluminum arm
  const brakeArmGeo = new THREE.BoxGeometry(0.022, 0.145, 0.016);
  const brakeArm = registerMesh(
    new THREE.Mesh(brakeArmGeo, materials.anodizedAluminum),
    xrayTargets
  );
  brakeArm.position.set(0, 0.072, 0.008);
  brakeArm.rotation.x = 0.16;
  brakeGroup.add(brakeArm);

  // Wide ribbed CNC brake pedal face
  const brakeFaceGeo = new THREE.BoxGeometry(0.068, 0.098, 0.01);
  const brakeFace = registerMesh(
    new THREE.Mesh(brakeFaceGeo, materials.brushedTitanium),
    xrayTargets
  );
  brakeFace.position.set(0, 0.115, 0.005);
  brakeFace.rotation.x = 0.24;
  brakeGroup.add(brakeFace);

  // Grip ribs on brake face (facing -Z toward driver's left foot)
  for (let i = -2; i <= 2; i++) {
    const ribGeo = new THREE.BoxGeometry(0.058, 0.006, 0.005);
    const rib = registerMesh(
      new THREE.Mesh(ribGeo, materials.anodizedRed),
      xrayTargets
    );
    rib.position.set(0, 0.115 + i * 0.016, -0.002 + i * 0.0038);
    rib.rotation.x = 0.24;
    brakeGroup.add(rib);
  }

  // Twin master cylinder pushrods forward of brake pedal
  for (const offset of [-0.018, 0.018]) {
    const cylGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.09, 12);
    cylGeo.rotateX(Math.PI / 2);
    const cyl = registerMesh(
      new THREE.Mesh(cylGeo, materials.anodizedGold),
      xrayTargets
    );
    cyl.position.set(offset, 0.045, 0.065);
    brakeGroup.add(cyl);
  }
  pedalGroup.add(brakeGroup);

  // --- Throttle Pedal (Driver-Right, -X) ---
  const throttleGroup = new THREE.Group();
  throttleGroup.position.set(-0.058, 0.145, 1.175);

  // Taller slender machined throttle blade
  const throttleArmGeo = new THREE.BoxGeometry(0.018, 0.16, 0.014);
  const throttleArm = registerMesh(
    new THREE.Mesh(throttleArmGeo, materials.anodizedAluminum),
    xrayTargets
  );
  throttleArm.position.set(0, 0.08, 0.01);
  throttleArm.rotation.x = 0.18;
  throttleGroup.add(throttleArm);

  const throttleFaceGeo = new THREE.BoxGeometry(0.052, 0.125, 0.009);
  const throttleFace = registerMesh(
    new THREE.Mesh(throttleFaceGeo, materials.brushedTitanium),
    xrayTargets
  );
  throttleFace.position.set(0, 0.11, 0.008);
  throttleFace.rotation.x = 0.22;
  throttleGroup.add(throttleFace);

  // Side heel-stop lip on outer edge of throttle pedal
  const heelLipGeo = new THREE.BoxGeometry(0.007, 0.085, 0.022);
  const heelLip = registerMesh(
    new THREE.Mesh(heelLipGeo, materials.anodizedAluminum),
    xrayTargets
  );
  heelLip.position.set(-0.028, 0.095, -0.002);
  heelLip.rotation.x = 0.22;
  throttleGroup.add(heelLip);

  // Rotary throttle position sensor pot housing
  const sensorGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.024, 12);
  sensorGeo.rotateZ(Math.PI / 2);
  const sensor = registerMesh(
    new THREE.Mesh(sensorGeo, materials.anodizedGold),
    xrayTargets
  );
  sensor.position.set(-0.028, 0.015, 0.015);
  throttleGroup.add(sensor);

  pedalGroup.add(throttleGroup);

  return pedalGroup;
}

/**
 * Builds the complete procedural F1 Cockpit Interior, Halo & Telemetry Steering Wheel subsystem.
 */
export function buildInterior(
  materials: VehicleMaterials,
  spec: VehicleSpec
): SubsystemBuildResult {
  const group = new THREE.Group();
  group.name = 'subsystem_interior';

  const xrayTargets: THREE.Mesh[] = [];
  const explodeParts: ExplodePart[] = [];
  const pivots: Record<string, THREE.Object3D> = {};

  // 1. Halo Safety Structure
  const haloGroup = buildHalo(materials, xrayTargets);
  group.add(haloGroup);
  explodeParts.push({
    name: 'halo',
    object: haloGroup,
    basePos: haloGroup.position.clone(),
    explodeOffset: resolveExplodeOffset(spec, ['halo', 'interior_halo'], [0, 1.15, 0.05]),
  });

  // 2A. Sculpted U-Shaped Foam Headrest Collar
  const headrestGroup = buildHeadrestCollar(materials, xrayTargets);
  group.add(headrestGroup);
  explodeParts.push({
    name: 'headrest',
    object: headrestGroup,
    basePos: headrestGroup.position.clone(),
    explodeOffset: resolveExplodeOffset(
      spec,
      ['headrest', 'interior_headrest'],
      [0, 0.85, -0.18]
    ),
  });

  // 2B. Contoured Carbon Bucket Seat & 6-Point Racing Harness
  const seatGroup = buildSeatAndHarness(materials, xrayTargets);
  group.add(seatGroup);
  explodeParts.push({
    name: 'seat',
    object: seatGroup,
    basePos: seatGroup.position.clone(),
    explodeOffset: resolveExplodeOffset(
      spec,
      ['seat', 'interior_seat', 'interior'],
      [0, 0.58, -0.06]
    ),
  });

  // 3. F1 Butterfly Steering Wheel & Column (`steering_wheel` pivot)
  const { assemblyGroup, steeringWheelPivot } = buildSteeringAssembly(
    materials,
    spec,
    xrayTargets
  );
  group.add(assemblyGroup);
  pivots.steering_wheel = steeringWheelPivot;
  explodeParts.push({
    name: 'steering_wheel',
    object: assemblyGroup,
    basePos: assemblyGroup.position.clone(),
    explodeOffset: resolveExplodeOffset(
      spec,
      ['steering_wheel', 'interior_steering'],
      [0, 0.72, 0.25]
    ),
  });

  // 4. Footwell Pedal Box
  const pedalGroup = buildPedalBox(materials, xrayTargets);
  group.add(pedalGroup);
  explodeParts.push({
    name: 'pedals',
    object: pedalGroup,
    basePos: pedalGroup.position.clone(),
    explodeOffset: resolveExplodeOffset(
      spec,
      ['pedals', 'interior_pedals'],
      [0, 0.42, 0.48]
    ),
  });

  return {
    id: 'interior',
    group,
    pivots,
    explodeParts,
    xrayTargets,
  };
}
