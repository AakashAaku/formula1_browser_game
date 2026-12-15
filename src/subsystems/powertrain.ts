import * as THREE from 'three';
import type {
  ExplodePart,
  SubsystemBuildResult,
  Vec3Tuple,
  VehicleMaterials,
  VehicleSpec,
} from '../types/vehicle';

/**
 * Resolves an explode offset vector from spec.explodeParts using candidate keys,
 * falling back to a clean default offset if no matching key is present.
 */
function getExplodeOffset(
  spec: VehicleSpec,
  candidateKeys: string[],
  fallback: Vec3Tuple
): THREE.Vector3 {
  const map = spec.explodeParts;
  if (map) {
    for (const key of candidateKeys) {
      const tuple = map[key];
      if (tuple) {
        return new THREE.Vector3(tuple[0], tuple[1], tuple[2]);
      }
    }
  }
  return new THREE.Vector3(fallback[0], fallback[1], fallback[2]);
}

/**
 * Helper to create a shadow-casting mesh, attach it to a parent, and register it in xrayTargets.
 */
function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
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
 * Helper to create a smooth TubeGeometry along 3D Catmull-Rom control points.
 */
function addTube(
  parent: THREE.Object3D,
  points: Vec3Tuple[],
  radius: number,
  material: THREE.Material,
  xrayTargets: THREE.Mesh[],
  name: string,
  tubularSegments = 28,
  radialSegments = 12
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z))
  );
  const geom = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  return addMesh(parent, geom, material, xrayTargets, name);
}

/**
 * Builds the 1.6L 90-degree V6 Internal Combustion Engine, Intake Plenum,
 * and Split-Turbocharger + MGU-H assembly.
 * Positioned along z = -0.45 to -1.08, y = 0.14 to 0.72, x = +/-0.22.
 */
function buildV6AndTurbo(
  materials: VehicleMaterials,
  hvOrangeMat: THREE.Material,
  darkHoseMat: THREE.Material,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powertrain_v6_ice';

  // 1. Lower crankcase & dry-sump oil pan (ribbed aluminum/titanium casting)
  const sumpGeom = new THREE.BoxGeometry(0.24, 0.085, 0.56);
  const sump = addMesh(group, sumpGeom, materials.anodizedAluminum, xrayTargets, 'v6_dry_sump');
  sump.position.set(0, 0.175, -0.76);

  // Sump structural cooling ribs
  for (let i = 0; i < 6; i++) {
    const rib = addMesh(
      group,
      new THREE.BoxGeometry(0.258, 0.014, 0.018),
      materials.brushedTitanium,
      xrayTargets,
      `v6_sump_rib_${i}`
    );
    rib.position.set(0, 0.16, -0.54 - i * 0.088);
  }

  // Main V6 engine crankcase core
  const blockCore = addMesh(
    group,
    new THREE.BoxGeometry(0.21, 0.13, 0.54),
    materials.brushedTitanium,
    xrayTargets,
    'v6_crankcase_core'
  );
  blockCore.position.set(0, 0.275, -0.76);

  // Front timing cover & rear bellhousing flange
  const frontCover = addMesh(
    group,
    new THREE.BoxGeometry(0.23, 0.21, 0.032),
    materials.anodizedAluminum,
    xrayTargets,
    'v6_front_timing_cover'
  );
  frontCover.position.set(0, 0.26, -0.48);

  const rearFlange = addMesh(
    group,
    new THREE.CylinderGeometry(0.145, 0.155, 0.038, 20),
    materials.brushedTitanium,
    xrayTargets,
    'v6_rear_bellhousing_flange'
  );
  rearFlange.rotation.x = Math.PI / 2;
  rearFlange.position.set(0, 0.27, -1.045);

  // Gold Kevlar thermal barrier bulkhead plate at front of V6
  const thermalBulkhead = addMesh(
    group,
    new THREE.BoxGeometry(0.32, 0.24, 0.008),
    materials.kevlarGold,
    xrayTargets,
    'v6_thermal_bulkhead'
  );
  thermalBulkhead.position.set(0, 0.27, -0.458);

  // 2. Twin 90-degree V cylinder banks (+/-45 deg from vertical)
  const bankSides: Array<{ sign: 1 | -1; label: string }> = [
    { sign: 1, label: 'left' },
    { sign: -1, label: 'right' },
  ];

  for (const { sign, label } of bankSides) {
    const bankGroup = new THREE.Group();
    bankGroup.name = `v6_bank_${label}`;
    // Pivot along crankshaft centerline
    bankGroup.position.set(0, 0.255, -0.76);
    bankGroup.rotation.z = -sign * (Math.PI / 4); // +X bank tilts toward +X (-Z rot), -X bank toward -X
    group.add(bankGroup);

    // Cylinder bank aluminum casting
    const bankBlock = addMesh(
      bankGroup,
      new THREE.BoxGeometry(0.135, 0.15, 0.50),
      materials.anodizedAluminum,
      xrayTargets,
      `v6_bank_block_${label}`
    );
    bankBlock.position.set(0, 0.105, 0);

    // 3 individual cylinder barrels & head fins
    for (let c = 0; c < 3; c++) {
      const cz = 0.15 - c * 0.15;
      const barrel = addMesh(
        bankGroup,
        new THREE.CylinderGeometry(0.056, 0.058, 0.11, 16),
        materials.brushedTitanium,
        xrayTargets,
        `v6_cyl_${label}_${c}`
      );
      barrel.position.set(0, 0.105, cz);

      // Coil pack / spark plug cap on top of cam cover
      const coil = addMesh(
        bankGroup,
        new THREE.CylinderGeometry(0.015, 0.017, 0.028, 12),
        materials.anodizedRed,
        xrayTargets,
        `v6_coil_${label}_${c}`
      );
      coil.position.set(0, 0.235, cz);

      // Fuel rail injector boss on inner V side
      const injector = addMesh(
        bankGroup,
        new THREE.CylinderGeometry(0.008, 0.008, 0.04, 8),
        materials.anodizedGold,
        xrayTargets,
        `v6_injector_${label}_${c}`
      );
      injector.position.set(-sign * 0.052, 0.185, cz);
      injector.rotation.z = sign * 0.45;
    }

    // Sculpted carbon-fiber / magnesium cam cover
    const camCover = addMesh(
      bankGroup,
      new THREE.BoxGeometry(0.142, 0.052, 0.49),
      materials.carbonWeave,
      xrayTargets,
      `v6_cam_cover_${label}`
    );
    camCover.position.set(0, 0.205, 0);

    // Machined titanium fastener bolts along cam cover perimeter
    for (let b = 0; b < 5; b++) {
      const bz = 0.20 - b * 0.10;
      for (const bx of [-0.06, 0.06]) {
        const bolt = addMesh(
          bankGroup,
          new THREE.CylinderGeometry(0.0045, 0.0045, 0.01, 6),
          materials.chrome,
          xrayTargets,
          `v6_cam_bolt_${label}_${b}_${bx > 0 ? 'o' : 'i'}`
        );
        bolt.position.set(bx, 0.233, bz);
      }
    }

    // High-pressure direct-injection fuel rail
    const fuelRail = addMesh(
      bankGroup,
      new THREE.CylinderGeometry(0.009, 0.009, 0.44, 10),
      materials.anodizedGold,
      xrayTargets,
      `v6_fuel_rail_${label}`
    );
    fuelRail.rotation.x = Math.PI / 2;
    fuelRail.position.set(-sign * 0.062, 0.205, 0);
  }

  // 3. Carbon-fiber Intake Plenum, Velocity Stacks & Roll-Hoop Airbox Snorkel
  const plenumBody = addMesh(
    group,
    new THREE.BoxGeometry(0.24, 0.095, 0.48),
    materials.carbonWeave,
    xrayTargets,
    'v6_intake_plenum'
  );
  plenumBody.position.set(0, 0.515, -0.75);

  // Tapered upper carbon plenum cap
  const plenumCap = addMesh(
    group,
    new THREE.CylinderGeometry(0.085, 0.135, 0.48, 12, 1, false),
    materials.carbonGloss,
    xrayTargets,
    'v6_intake_plenum_cap'
  );
  plenumCap.rotation.x = Math.PI / 2;
  plenumCap.scale.set(1.15, 1.0, 0.52);
  plenumCap.position.set(0, 0.575, -0.75);

  // 6 machined titanium velocity stack trumpets bridging plenum to cylinder heads
  for (const { sign, label } of bankSides) {
    for (let c = 0; c < 3; c++) {
      const cz = -0.61 - c * 0.15;
      const stack = addMesh(
        group,
        new THREE.CylinderGeometry(0.022, 0.027, 0.09, 14),
        materials.brushedTitanium,
        xrayTargets,
        `v6_velocity_stack_${label}_${c}`
      );
      stack.position.set(sign * 0.078, 0.455, cz);
      stack.rotation.z = sign * 0.36;
    }
  }

  // Forward-swept airbox intake snorkel rising toward the roll-hoop airbox (y <= 0.72)
  addTube(
    group,
    [
      [0, 0.56, -0.58],
      [0, 0.62, -0.47],
      [0, 0.68, -0.37],
      [0, 0.70, -0.30],
    ],
    0.058,
    materials.carbonWeave,
    xrayTargets,
    'v6_airbox_snorkel',
    18,
    14
  );

  // Carbon-fiber intake bellmouth ring at snorkel entrance
  const airboxRing = addMesh(
    group,
    new THREE.TorusGeometry(0.056, 0.009, 10, 20),
    materials.anodizedRed,
    xrayTargets,
    'v6_airbox_inlet_ring'
  );
  airboxRing.position.set(0, 0.70, -0.30);

  // 4. Split-Turbocharger (Front Compressor + Central MGU-H + Rear Turbine)
  // Front compressor volute snail housing (cold side, z = -0.53, y = 0.39)
  const compressorScroll = addMesh(
    group,
    new THREE.TorusGeometry(0.058, 0.028, 14, 24),
    materials.anodizedAluminum,
    xrayTargets,
    'turbo_compressor_scroll'
  );
  compressorScroll.position.set(0, 0.385, -0.53);

  const compressorCore = addMesh(
    group,
    new THREE.CylinderGeometry(0.044, 0.05, 0.055, 18),
    materials.brushedTitanium,
    xrayTargets,
    'turbo_compressor_core'
  );
  compressorCore.rotation.x = Math.PI / 2;
  compressorCore.position.set(0, 0.385, -0.53);

  // Central MGU-H electric motor-generator nestled in the V-valley
  const mguhBody = addMesh(
    group,
    new THREE.CylinderGeometry(0.048, 0.048, 0.28, 18),
    materials.brushedTitanium,
    xrayTargets,
    'mguh_motor_body'
  );
  mguhBody.rotation.x = Math.PI / 2;
  mguhBody.position.set(0, 0.385, -0.76);

  // MGU-H cooling fin rings & HV orange collar
  for (let i = 0; i < 4; i++) {
    const fin = addMesh(
      group,
      new THREE.TorusGeometry(0.051, 0.005, 8, 18),
      i === 1 ? hvOrangeMat : materials.anodizedAluminum,
      xrayTargets,
      `mguh_ring_${i}`
    );
    fin.position.set(0, 0.385, -0.66 - i * 0.068);
  }

  // Turbo drive shaft linking compressor -> MGU-H -> turbine
  const turboShaft = addMesh(
    group,
    new THREE.CylinderGeometry(0.014, 0.014, 0.52, 12),
    materials.chrome,
    xrayTargets,
    'turbo_central_shaft'
  );
  turboShaft.rotation.x = Math.PI / 2;
  turboShaft.position.set(0, 0.385, -0.78);

  // Rear hot-side turbine snail housing (heat-tinted Inconel/titanium, z = -1.03, y = 0.385)
  const turbineScroll = addMesh(
    group,
    new THREE.TorusGeometry(0.06, 0.03, 14, 24),
    materials.heatTintedExhaust,
    xrayTargets,
    'turbo_turbine_scroll'
  );
  turbineScroll.position.set(0, 0.385, -1.03);

  const turbineCenter = addMesh(
    group,
    new THREE.CylinderGeometry(0.046, 0.046, 0.06, 18),
    materials.heatTintedExhaust,
    xrayTargets,
    'turbo_turbine_center'
  );
  turbineCenter.rotation.x = Math.PI / 2;
  turbineCenter.position.set(0, 0.385, -1.03);

  // Intercooler charge pipes (from compressor out to sidepod intercooler & back to plenum)
  addTube(
    group,
    [
      [0.055, 0.40, -0.53],
      [0.18, 0.42, -0.50],
      [0.27, 0.38, -0.46],
      [0.33, 0.34, -0.42],
    ],
    0.022,
    materials.brushedTitanium,
    xrayTargets,
    'turbo_charge_pipe_out',
    20,
    10
  );

  addTube(
    group,
    [
      [-0.33, 0.34, -0.46],
      [-0.25, 0.43, -0.50],
      [-0.14, 0.51, -0.54],
      [-0.08, 0.53, -0.58],
    ],
    0.024,
    materials.carbonWeave,
    xrayTargets,
    'turbo_charge_pipe_return',
    20,
    10
  );

  // Anodized red coupler clamps on charge pipes
  for (const [cx, cy, cz, label] of [
    [0.14, 0.415, -0.51, 'charge_clamp_out'],
    [-0.14, 0.51, -0.54, 'charge_clamp_in'],
  ] as Array<[number, number, number, string]>) {
    const clamp = addMesh(
      group,
      new THREE.CylinderGeometry(0.028, 0.028, 0.032, 12),
      materials.anodizedRed,
      xrayTargets,
      label
    );
    clamp.rotation.z = Math.PI / 2;
    clamp.position.set(cx, cy, cz);
  }

  // Oil breather / crankcase vent line
  addTube(
    group,
    [
      [0.12, 0.25, -0.54],
      [0.16, 0.32, -0.50],
      [0.11, 0.44, -0.52],
    ],
    0.008,
    darkHoseMat,
    xrayTargets,
    'v6_breather_hose',
    14,
    8
  );

  return group;
}

/**
 * Builds the 6-into-1 Heat-Tinted Titanium Exhaust System:
 * sculpted primary headers on both cylinder banks merging into the rear turbine,
 * plus central main tailpipe and twin wastegate pipes.
 */
function buildExhaustSystem(
  materials: VehicleMaterials,
  spec: VehicleSpec,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powertrain_exhaust';

  const rearAxleZ = spec.dimensions.rearAxleZ ?? -1.80;
  const tailExitZ = rearAxleZ - 0.12; // ~ -1.92m, cleanly at rear crash structure

  const bankSides: Array<{ sign: 1 | -1; label: string }> = [
    { sign: 1, label: 'left' },
    { sign: -1, label: 'right' },
  ];

  for (const { sign, label } of bankSides) {
    // 3 primary exhaust header tubes per bank (cylinders front, mid, rear)
    const cylZPositions = [-0.61, -0.76, -0.91];
    cylZPositions.forEach((cz, idx) => {
      const spreadX = sign * (0.215 + idx * 0.008);
      const midY = 0.275 + idx * 0.018;
      addTube(
        group,
        [
          [sign * 0.165, 0.34, cz],
          [spreadX, 0.315, cz - 0.03],
          [sign * 0.21, midY, cz - 0.11],
          [sign * 0.145, 0.325, -0.97],
          [sign * 0.068, 0.375, -1.03],
        ],
        0.0185,
        materials.heatTintedExhaust,
        xrayTargets,
        `exhaust_header_${label}_${idx}`,
        24,
        10
      );

      // Machined header port flange at cylinder head
      const portFlange = addMesh(
        group,
        new THREE.CylinderGeometry(0.025, 0.025, 0.012, 12),
        materials.brushedTitanium,
        xrayTargets,
        `exhaust_flange_${label}_${idx}`
      );
      portFlange.rotation.z = sign * (Math.PI / 4);
      portFlange.position.set(sign * 0.168, 0.34, cz);
    });

    // 3-into-1 collector merge cone into turbine volute
    const collector = addMesh(
      group,
      new THREE.CylinderGeometry(0.024, 0.036, 0.11, 14),
      materials.heatTintedExhaust,
      xrayTargets,
      `exhaust_collector_${label}`
    );
    collector.rotation.x = Math.PI / 2;
    collector.rotation.z = sign * 0.42;
    collector.position.set(sign * 0.105, 0.355, -1.00);

    // Twin wastegate bypass pipes flanking main tailpipe
    addTube(
      group,
      [
        [sign * 0.068, 0.355, -1.05],
        [sign * 0.072, 0.365, -1.30],
        [sign * 0.062, 0.372, -1.60],
        [sign * 0.056, 0.378, tailExitZ + 0.03],
      ],
      0.014,
      materials.heatTintedExhaust,
      xrayTargets,
      `exhaust_wastegate_${label}`,
      24,
      10
    );

    // Wastegate tip ring
    const wgTip = addMesh(
      group,
      new THREE.TorusGeometry(0.014, 0.0025, 8, 16),
      materials.brushedTitanium,
      xrayTargets,
      `exhaust_wastegate_tip_${label}`
    );
    wgTip.position.set(sign * 0.056, 0.378, tailExitZ + 0.03);
  }

  // Central main titanium tailpipe exiting straight aft above gearbox
  addTube(
    group,
    [
      [0, 0.388, -1.05],
      [0, 0.398, -1.32],
      [0, 0.405, -1.62],
      [0, 0.412, tailExitZ],
    ],
    0.038,
    materials.heatTintedExhaust,
    xrayTargets,
    'exhaust_main_tailpipe',
    28,
    16
  );

  // Main tailpipe dark interior bore + machined outer lip
  const tailTipLip = addMesh(
    group,
    new THREE.TorusGeometry(0.038, 0.004, 10, 22),
    materials.brushedTitanium,
    xrayTargets,
    'exhaust_main_tip_lip'
  );
  tailTipLip.position.set(0, 0.412, tailExitZ);

  // Titanium V-band clamp rings along main tailpipe
  for (const cz of [-1.14, -1.48, -1.78]) {
    const vband = addMesh(
      group,
      new THREE.TorusGeometry(0.041, 0.0045, 8, 20),
      materials.brushedTitanium,
      xrayTargets,
      `exhaust_vband_${Math.abs(Math.round(cz * 100))}`
    );
    vband.position.set(0, 0.402, cz);
  }

  return group;
}

/**
 * Builds the Hybrid ERS Energy Store (ES) Battery Pack & Control Electronics (CE)
 * located forward under the fuel cell area (z = -0.06 to -0.43, y = 0.13 to 0.25).
 */
function buildEnergyStore(
  materials: VehicleMaterials,
  hvOrangeMat: THREE.Material,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powertrain_energy_store';

  // Main carbon-fiber ballistic battery enclosure
  const esBox = addMesh(
    group,
    new THREE.BoxGeometry(0.30, 0.105, 0.36),
    materials.carbonWeave,
    xrayTargets,
    'ers_battery_enclosure'
  );
  esBox.position.set(0, 0.185, -0.25);

  // High-voltage orange protective top lid & warning rails
  const hvLid = addMesh(
    group,
    new THREE.BoxGeometry(0.26, 0.016, 0.30),
    hvOrangeMat,
    xrayTargets,
    'ers_hv_top_plate'
  );
  hvLid.position.set(0, 0.242, -0.25);

  // Control Electronics (CE) inverter module mounted atop the rear of the ES
  const ceModule = addMesh(
    group,
    new THREE.BoxGeometry(0.21, 0.042, 0.14),
    materials.anodizedAluminum,
    xrayTargets,
    'ers_control_electronics'
  );
  ceModule.position.set(0, 0.268, -0.33);

  // Cooling fins on CE inverter
  for (let i = 0; i < 7; i++) {
    const fin = addMesh(
      group,
      new THREE.BoxGeometry(0.20, 0.012, 0.006),
      materials.brushedTitanium,
      xrayTargets,
      `ers_ce_fin_${i}`
    );
    fin.position.set(0, 0.292, -0.275 - i * 0.018);
  }

  // Lateral HV orange warning stripes on ES casing
  for (const sign of [1, -1]) {
    const stripe = addMesh(
      group,
      new THREE.BoxGeometry(0.008, 0.026, 0.32),
      hvOrangeMat,
      xrayTargets,
      `ers_hv_stripe_${sign > 0 ? 'left' : 'right'}`
    );
    stripe.position.set(sign * 0.152, 0.185, -0.25);
  }

  // Twin braided High-Voltage Orange power cables routing aft to MGU-K & MGU-H
  addTube(
    group,
    [
      [0.09, 0.255, -0.39],
      [0.14, 0.255, -0.47],
      [0.19, 0.245, -0.58],
      [0.215, 0.23, -0.68],
    ],
    0.011,
    hvOrangeMat,
    xrayTargets,
    'ers_hv_cable_mguk',
    18,
    8
  );

  addTube(
    group,
    [
      [-0.07, 0.265, -0.39],
      [-0.06, 0.34, -0.48],
      [-0.04, 0.39, -0.58],
      [-0.02, 0.39, -0.65],
    ],
    0.01,
    hvOrangeMat,
    xrayTargets,
    'ers_hv_cable_mguh',
    18,
    8
  );

  return group;
}

/**
 * Builds the cylindrical MGU-K (Motor Generator Unit - Kinetic)
 * mounted on the driver-left (+X) lower flank of the V6 crankcase.
 */
function buildMguk(
  materials: VehicleMaterials,
  hvOrangeMat: THREE.Material,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powertrain_mgu_k';

  // Main cylindrical motor housing
  const body = addMesh(
    group,
    new THREE.CylinderGeometry(0.052, 0.052, 0.22, 20),
    materials.brushedTitanium,
    xrayTargets,
    'mguk_housing'
  );
  body.rotation.x = Math.PI / 2;
  body.position.set(0.205, 0.215, -0.78);

  // Machined cooling ribs along MGU-K stator
  for (let i = 0; i < 6; i++) {
    const rib = addMesh(
      group,
      new THREE.TorusGeometry(0.055, 0.0045, 8, 20),
      i === 2 || i === 3 ? hvOrangeMat : materials.anodizedAluminum,
      xrayTargets,
      `mguk_cooling_rib_${i}`
    );
    rib.position.set(0.205, 0.215, -0.70 - i * 0.032);
  }

  // Anodized gold & red end bells
  const frontCap = addMesh(
    group,
    new THREE.CylinderGeometry(0.046, 0.052, 0.024, 18),
    materials.anodizedGold,
    xrayTargets,
    'mguk_front_cap'
  );
  frontCap.rotation.x = Math.PI / 2;
  frontCap.position.set(0.205, 0.215, -0.66);

  const rearCap = addMesh(
    group,
    new THREE.CylinderGeometry(0.052, 0.044, 0.024, 18),
    materials.anodizedRed,
    xrayTargets,
    'mguk_rear_cap'
  );
  rearCap.rotation.x = Math.PI / 2;
  rearCap.position.set(0.205, 0.215, -0.90);

  // Gear-drive transfer casing bridging MGU-K to V6 crankshaft
  const gearBridge = addMesh(
    group,
    new THREE.BoxGeometry(0.095, 0.075, 0.055),
    materials.anodizedAluminum,
    xrayTargets,
    'mguk_gear_bridge'
  );
  gearBridge.position.set(0.145, 0.215, -0.68);

  // HV junction box on top of MGU-K
  const hvJunction = addMesh(
    group,
    new THREE.BoxGeometry(0.038, 0.028, 0.065),
    hvOrangeMat,
    xrayTargets,
    'mguk_hv_junction'
  );
  hvJunction.position.set(0.205, 0.272, -0.74);

  return group;
}

/**
 * Builds one angled Sidepod Radiator & Intercooler assembly (left +X or right -X)
 * tucked cleanly inside the sculpted undercut sidepod bounds (|x| <= 0.56, y = 0.16..0.44).
 */
function buildSidepodRadiator(
  side: 1 | -1,
  materials: VehicleMaterials,
  darkHoseMat: THREE.Material,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const label = side > 0 ? 'left' : 'right';
  const group = new THREE.Group();
  group.name = `powertrain_radiator_${label}`;

  // Angled core sub-group positioned cleanly inside sidepod
  const radUnit = new THREE.Group();
  radUnit.position.set(side * 0.425, 0.295, -0.44);
  // Tilted rearward (pitch) & angled inward toward centerline (yaw) like RB20 sidepod cores
  radUnit.rotation.set(-0.36, -side * 0.22, -side * 0.12);
  group.add(radUnit);

  // Primary water/coolant radiator fin core
  const mainCore = addMesh(
    radUnit,
    new THREE.BoxGeometry(0.175, 0.24, 0.052),
    materials.radiatorCore,
    xrayTargets,
    `radiator_core_${label}`
  );
  mainCore.position.set(0, 0, 0);

  // Welded brushed aluminum upper and lower end tanks
  const topTank = addMesh(
    radUnit,
    new THREE.BoxGeometry(0.184, 0.032, 0.062),
    materials.anodizedAluminum,
    xrayTargets,
    `radiator_top_tank_${label}`
  );
  topTank.position.set(0, 0.132, 0);

  const botTank = addMesh(
    radUnit,
    new THREE.BoxGeometry(0.184, 0.032, 0.062),
    materials.anodizedAluminum,
    xrayTargets,
    `radiator_bot_tank_${label}`
  );
  botTank.position.set(0, -0.132, 0);

  // Aluminum side reinforcement rails
  for (const rx of [-0.09, 0.09]) {
    const rail = addMesh(
      radUnit,
      new THREE.BoxGeometry(0.01, 0.26, 0.058),
      materials.brushedTitanium,
      xrayTargets,
      `radiator_rail_${label}_${rx > 0 ? 'o' : 'i'}`
    );
    rail.position.set(rx, 0, 0);
  }

  // Secondary stacked oil cooler / charge-air intercooler tucked just behind main core
  const secondaryCore = addMesh(
    radUnit,
    new THREE.BoxGeometry(0.145, 0.14, 0.036),
    materials.radiatorCore,
    xrayTargets,
    `intercooler_core_${label}`
  );
  secondaryCore.position.set(-side * 0.01, -0.02, -0.062);

  const secTopTank = addMesh(
    radUnit,
    new THREE.BoxGeometry(0.152, 0.022, 0.044),
    materials.anodizedAluminum,
    xrayTargets,
    `intercooler_top_tank_${label}`
  );
  secTopTank.position.set(-side * 0.01, 0.06, -0.062);

  const secBotTank = addMesh(
    radUnit,
    new THREE.BoxGeometry(0.152, 0.022, 0.044),
    materials.anodizedAluminum,
    xrayTargets,
    `intercooler_bot_tank_${label}`
  );
  secBotTank.position.set(-side * 0.01, -0.10, -0.062);

  // Carbon-fiber floor mounting stay
  const mountStay = addMesh(
    group,
    new THREE.BoxGeometry(0.018, 0.06, 0.22),
    materials.carbonMatte,
    xrayTargets,
    `radiator_mount_stay_${label}`
  );
  mountStay.position.set(side * 0.42, 0.165, -0.44);

  // Upper & lower coolant hoses connecting radiator tanks to V6 engine block
  addTube(
    group,
    [
      [side * 0.35, 0.39, -0.47],
      [side * 0.26, 0.39, -0.52],
      [side * 0.18, 0.35, -0.56],
      [side * 0.12, 0.32, -0.58],
    ],
    0.016,
    darkHoseMat,
    xrayTargets,
    `radiator_hose_upper_${label}`,
    16,
    10
  );

  addTube(
    group,
    [
      [side * 0.36, 0.19, -0.44],
      [side * 0.27, 0.185, -0.52],
      [side * 0.19, 0.185, -0.60],
      [side * 0.13, 0.19, -0.64],
    ],
    0.017,
    darkHoseMat,
    xrayTargets,
    `radiator_hose_lower_${label}`,
    16,
    10
  );

  // Anodized red hose fittings on radiator side
  const upperFitting = addMesh(
    group,
    new THREE.CylinderGeometry(0.021, 0.021, 0.026, 12),
    materials.anodizedRed,
    xrayTargets,
    `radiator_fitting_upper_${label}`
  );
  upperFitting.rotation.z = Math.PI / 2;
  upperFitting.position.set(side * 0.33, 0.39, -0.48);

  const lowerFitting = addMesh(
    group,
    new THREE.CylinderGeometry(0.022, 0.022, 0.026, 12),
    materials.anodizedRed,
    xrayTargets,
    `radiator_fitting_lower_${label}`
  );
  lowerFitting.rotation.z = Math.PI / 2;
  lowerFitting.position.set(side * 0.34, 0.19, -0.45);

  return group;
}

/**
 * Builds the 8-Speed Carbon-Fiber Gearbox Cassette extending from the rear of the V6
 * (z = -1.06) to the rear axle (z = spec.dimensions.rearAxleZ ≈ -1.80) with
 * structural cooling ribs, differential stub flanges, and rear suspension mounting lugs.
 */
function buildGearbox(
  materials: VehicleMaterials,
  spec: VehicleSpec,
  xrayTargets: THREE.Mesh[]
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'powertrain_gearbox';

  const rearAxleZ = spec.dimensions.rearAxleZ ?? -1.80;
  const frontZ = -1.065;
  const rearZ = rearAxleZ - 0.09; // ~ -1.89m
  const length = Math.abs(frontZ - rearZ);
  const midZ = (frontZ + rearZ) * 0.5;

  // Tapered main structural carbon-fiber gearbox casing (4-sided frustum rotated along Z)
  const casingGeom = new THREE.CylinderGeometry(0.112, 0.168, length, 6, 1, false);
  // Rotate so top face (radius 0.112) points toward -Z (rear) and bottom (0.168) toward +Z (front)
  casingGeom.rotateX(-Math.PI / 2);
  casingGeom.rotateZ(Math.PI / 6); // flat top/bottom
  const casing = addMesh(group, casingGeom, materials.carbonWeave, xrayTargets, 'gearbox_carbon_casing');
  casing.scale.set(0.95, 0.82, 1.0);
  casing.position.set(0, 0.255, midZ);

  // Front bellhousing adapter ring mating to V6 rear flange
  const bellhousing = addMesh(
    group,
    new THREE.CylinderGeometry(0.148, 0.156, 0.055, 20),
    materials.carbonMatte,
    xrayTargets,
    'gearbox_bellhousing'
  );
  bellhousing.rotation.x = Math.PI / 2;
  bellhousing.position.set(0, 0.265, frontZ - 0.025);

  // Structural circumferential stiffening ribs along the tapered carbon gearbox
  const ribCount = 6;
  for (let i = 0; i < ribCount; i++) {
    const t = (i + 1) / (ribCount + 1);
    const rz = frontZ - t * length;
    const halfW = THREE.MathUtils.lerp(0.148, 0.102, t);
    const halfH = THREE.MathUtils.lerp(0.122, 0.088, t);
    const rib = addMesh(
      group,
      new THREE.BoxGeometry(halfW * 2.08, halfH * 2.02, 0.016),
      materials.carbonMatte,
      xrayTargets,
      `gearbox_rib_${i}`
    );
    rib.position.set(0, 0.255, rz);
  }

  // Gold Kevlar reflective heat-shield strip along the top of the gearbox under the exhaust tailpipe
  const heatShield = addMesh(
    group,
    new THREE.BoxGeometry(0.14, 0.008, length * 0.88),
    materials.kevlarGold,
    xrayTargets,
    'gearbox_exhaust_heat_shield'
  );
  heatShield.position.set(0, 0.352, midZ);

  // Rear differential housing & output driveshaft flanges at rearAxleZ
  const diffHousing = addMesh(
    group,
    new THREE.CylinderGeometry(0.068, 0.068, 0.23, 18),
    materials.anodizedAluminum,
    xrayTargets,
    'gearbox_diff_housing'
  );
  diffHousing.rotation.z = Math.PI / 2;
  diffHousing.position.set(0, 0.305, rearAxleZ);

  for (const sign of [1, -1]) {
    const sideLabel = sign > 0 ? 'left' : 'right';

    // Driveshaft tripod output cup
    const stubFlange = addMesh(
      group,
      new THREE.CylinderGeometry(0.036, 0.036, 0.038, 16),
      materials.brushedTitanium,
      xrayTargets,
      `gearbox_diff_stub_${sideLabel}`
    );
    stubFlange.rotation.z = Math.PI / 2;
    stubFlange.position.set(sign * 0.128, 0.305, rearAxleZ);

    // Titanium rear suspension mounting lugs (upper & lower wishbone pickups)
    const lugPositions: Array<[number, number, string]> = [
      [0.345, rearAxleZ + 0.14, 'upper_fwd'],
      [0.345, rearAxleZ - 0.05, 'upper_aft'],
      [0.175, rearAxleZ + 0.16, 'lower_fwd'],
      [0.175, rearAxleZ - 0.04, 'lower_aft'],
    ];

    for (const [ly, lz, tag] of lugPositions) {
      const lug = addMesh(
        group,
        new THREE.BoxGeometry(0.036, 0.026, 0.038),
        materials.brushedTitanium,
        xrayTargets,
        `gearbox_susp_lug_${sideLabel}_${tag}`
      );
      lug.position.set(sign * 0.112, ly, lz);

      // Anodized pivot pin inside each clevis lug
      const pin = addMesh(
        group,
        new THREE.CylinderGeometry(0.006, 0.006, 0.044, 8),
        materials.anodizedGold,
        xrayTargets,
        `gearbox_susp_pin_${sideLabel}_${tag}`
      );
      pin.rotation.x = Math.PI / 2;
      pin.position.set(sign * 0.122, ly, lz);
    }
  }

  // Seamless-shift hydraulic actuator manifold on right flank of gearbox
  const actuatorBlock = addMesh(
    group,
    new THREE.BoxGeometry(0.048, 0.068, 0.16),
    materials.anodizedAluminum,
    xrayTargets,
    'gearbox_hydraulic_actuator'
  );
  actuatorBlock.position.set(-0.132, 0.26, -1.42);

  // Rear crash-structure mounting bulkhead plate
  const rearBulkhead = addMesh(
    group,
    new THREE.BoxGeometry(0.185, 0.175, 0.022),
    materials.brushedTitanium,
    xrayTargets,
    'gearbox_rear_bulkhead'
  );
  rearBulkhead.position.set(0, 0.255, rearZ);

  return group;
}

/**
 * Builds the complete procedural 1.6L V6 Turbo-Hybrid Power Unit, Exhaust,
 * Sidepod Cooling & 8-Speed Carbon Gearbox subsystem.
 */
export function buildPowertrain(
  materials: VehicleMaterials,
  spec: VehicleSpec
): SubsystemBuildResult {
  const root = new THREE.Group();
  root.name = 'subsystem_powertrain';

  const xrayTargets: THREE.Mesh[] = [];
  const explodeParts: ExplodePart[] = [];

  // Local specialty materials for HV ERS safety orange & matte coolant hoses
  const hvOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xff5a00,
    emissive: 0x331000,
    emissiveIntensity: 0.35,
    roughness: 0.36,
    metalness: 0.18,
  });

  const darkHoseMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    roughness: 0.72,
    metalness: 0.08,
  });

  // 1. V6 ICE + Turbocharger & MGU-H
  const v6Group = buildV6AndTurbo(materials, hvOrangeMat, darkHoseMat, xrayTargets);
  root.add(v6Group);
  explodeParts.push({
    object: v6Group,
    basePos: v6Group.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_v6', 'v6_engine', 'v6', 'engine', 'ice', 'powerUnit'],
      [0, 0.46, -0.06]
    ),
    name: 'v6_ice_turbo',
  });

  // 2. 6-into-1 Heat-Tinted Titanium Exhaust + Wastegates
  const exhaustGroup = buildExhaustSystem(materials, spec, xrayTargets);
  root.add(exhaustGroup);
  explodeParts.push({
    object: exhaustGroup,
    basePos: exhaustGroup.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_exhaust', 'exhaust', 'exhaustHeaders'],
      [0, 0.72, -0.32]
    ),
    name: 'exhaust_system',
  });

  // 3. Hybrid ERS Energy Store (ES) Battery Pack & HV Cables
  const esGroup = buildEnergyStore(materials, hvOrangeMat, xrayTargets);
  root.add(esGroup);
  explodeParts.push({
    object: esGroup,
    basePos: esGroup.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_ers', 'powertrain_es', 'energyStore', 'energy_store', 'ers', 'battery'],
      [0, 0.24, 0.36]
    ),
    name: 'energy_store',
  });

  // 4. MGU-K Kinetic Motor-Generator
  const mgukGroup = buildMguk(materials, hvOrangeMat, xrayTargets);
  root.add(mgukGroup);
  explodeParts.push({
    object: mgukGroup,
    basePos: mgukGroup.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_mguk', 'mgu_k', 'mguk'],
      [0.44, 0.28, -0.04]
    ),
    name: 'mgu_k',
  });

  // 5. Sidepod Cooling (Left +X and Right -X Radiators & Intercoolers)
  const radLeft = buildSidepodRadiator(1, materials, darkHoseMat, xrayTargets);
  root.add(radLeft);
  explodeParts.push({
    object: radLeft,
    basePos: radLeft.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_radiator_l', 'radiator_left', 'radiatorLeft', 'radiator_l', 'cooling_left'],
      [0.64, 0.26, 0.04]
    ),
    name: 'radiator_left',
  });

  const radRight = buildSidepodRadiator(-1, materials, darkHoseMat, xrayTargets);
  root.add(radRight);
  explodeParts.push({
    object: radRight,
    basePos: radRight.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_radiator_r', 'radiator_right', 'radiatorRight', 'radiator_r', 'cooling_right'],
      [-0.64, 0.26, 0.04]
    ),
    name: 'radiator_right',
  });

  // 6. 8-Speed Carbon-Fiber Gearbox Cassette
  const gearboxGroup = buildGearbox(materials, spec, xrayTargets);
  root.add(gearboxGroup);
  explodeParts.push({
    object: gearboxGroup,
    basePos: gearboxGroup.position.clone(),
    explodeOffset: getExplodeOffset(
      spec,
      ['powertrain_gearbox', 'gearbox', 'transmission'],
      [0, 0.18, -0.74]
    ),
    name: 'gearbox',
  });

  return {
    id: 'powertrain',
    group: root,
    pivots: {},
    explodeParts,
    xrayTargets,
  };
}
