import * as THREE from 'three';
import { buildChassis } from '../subsystems/chassis';
import { buildSuspension } from '../subsystems/suspension';
import { buildPowertrain } from '../subsystems/powertrain';
import { buildExteriorArmor } from '../subsystems/exteriorArmor';
import { buildInterior } from '../subsystems/interior';
import type {
  ExplodePart,
  SubsystemBuildResult,
  SubsystemId,
  VehicleMaterials,
  VehicleSpec,
} from '../types/vehicle';

export interface AssembledF1Car {
  root: THREE.Group;
  subsystems: Record<SubsystemId, SubsystemBuildResult>;
  pivots: Record<string, THREE.Object3D>;
  explodeParts: ExplodePart[];
  setExplode(amount: number): void;
  setXray(
    enabled: boolean,
    visibilityMap: Record<SubsystemId, boolean>,
    isolated?: SubsystemId | null
  ): void;
  setDrsOpen(open: boolean): void;
  setEngineCoverOpen(open: boolean): void;
  setNoseDetached(detached: boolean): void;
  updateAnimations(dt: number): void;
  updateDrivingVisuals(
    steerAngle: number,
    wheelSpinDelta: number,
    suspensionCompressions: [number, number, number, number]
  ): void;
  dispose(): void;
}

interface PivotRestPose {
  position: THREE.Vector3;
  rotation: THREE.Euler;
}

const SUBSYSTEM_IDS: SubsystemId[] = [
  'chassis',
  'suspension',
  'powertrain',
  'exteriorArmor',
  'interior',
];

function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * Math.min(dt, 0.1)));
}

export function assembleF1Car(
  materials: VehicleMaterials,
  spec: VehicleSpec
): AssembledF1Car {
  const root = new THREE.Group();
  root.name = 'F1_RB20_Root';

  const forwardSign = spec.dimensions.frontAxleZ >= 0 ? 1 : -1;

  // Build all 5 procedural subsystems
  const chassis = buildChassis(materials, spec);
  const suspension = buildSuspension(materials, spec);
  const powertrain = buildPowertrain(materials, spec);
  const exteriorArmor = buildExteriorArmor(materials, spec);
  const interior = buildInterior(materials, spec);

  const subsystems: Record<SubsystemId, SubsystemBuildResult> = {
    chassis,
    suspension,
    powertrain,
    exteriorArmor,
    interior,
  };

  const pivots: Record<string, THREE.Object3D> = {};
  const explodeParts: ExplodePart[] = [];
  const originalMaterials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const meshToSubsystem = new Map<THREE.Mesh, SubsystemId>();
  const xrayWireframes = new Map<THREE.Mesh, THREE.LineSegments>();

  // Shared cutaway materials
  const exteriorXrayMat = materials.createXrayMaterial(0x28c6ff);
  exteriorXrayMat.opacity = 0.16;
  exteriorXrayMat.emissiveIntensity = 0.42;

  const ghostXrayMat = materials.createXrayMaterial(0x5288c8);
  ghostXrayMat.opacity = 0.11;
  ghostXrayMat.emissiveIntensity = 0.2;

  const xrayEdgeMat = new THREE.LineBasicMaterial({
    color: 0x3ed8ff,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  // Mount subsystems and collect pivots, explodeParts, and original materials
  for (const id of SUBSYSTEM_IDS) {
    const sub = subsystems[id];
    sub.group.name = `Subsystem_${id}`;
    root.add(sub.group);

    for (const [key, obj] of Object.entries(sub.pivots)) {
      pivots[key] = obj;
    }

    for (const part of sub.explodeParts) {
      explodeParts.push({
        object: part.object,
        basePos: part.basePos.clone(),
        explodeOffset: part.explodeOffset.clone(),
        name: part.name,
      });
    }

    sub.group.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        const mat = node.material;
        const isTransparentDecal =
          !Array.isArray(mat) && (mat.transparent || mat.alphaTest > 0);
        node.castShadow = !isTransparentDecal;
        node.receiveShadow = true;

        originalMaterials.set(node, mat);
        meshToSubsystem.set(node, id);
      }
    });
  }

  // Record rest poses for all known pivots so animations never drift
  const pivotRest = new Map<string, PivotRestPose>();
  for (const [name, obj] of Object.entries(pivots)) {
    pivotRest.set(name, {
      position: obj.position.clone(),
      rotation: obj.rotation.clone(),
    });
  }

  // Animation state
  let targetExplode = 0;
  let currentExplode = 0;

  let targetDrs = 0;
  let currentDrs = 0;

  let targetEngineCover = 0;
  let currentEngineCover = 0;

  let targetNose = 0;
  let currentNose = 0;

  let wheelSpinAccum = 0;

  function ensureExteriorWireframe(mesh: THREE.Mesh): THREE.LineSegments {
    const existing = xrayWireframes.get(mesh);
    if (existing) return existing;
    const edges = new THREE.EdgesGeometry(mesh.geometry, 28);
    const lines = new THREE.LineSegments(edges, xrayEdgeMat);
    lines.name = `${mesh.name}_xrayEdges`;
    lines.raycast = () => {};
    mesh.add(lines);
    xrayWireframes.set(mesh, lines);
    return lines;
  }

  function applyExplode(t: number): void {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    // Smooth cubic ease for sleek industrial reveal
    const eased = clamped * clamped * (3 - 2 * clamped);
    for (const part of explodeParts) {
      part.object.position.set(
        part.basePos.x + part.explodeOffset.x * eased,
        part.basePos.y + part.explodeOffset.y * eased,
        part.basePos.z + part.explodeOffset.z * eased
      );
    }
  }

  function applyActuators(): void {
    // 1. DRS Flap
    const drs = pivots['drs_flap'];
    const drsRest = pivotRest.get('drs_flap');
    if (drs && drsRest) {
      drs.rotation.x = drsRest.rotation.x - currentDrs * 0.44 * forwardSign;
    }

    // 2. Engine Cover Hatch (only apply offset on top of explode when not fully exploded)
    const engineCover = pivots['engine_cover'];
    const coverRest = pivotRest.get('engine_cover');
    if (engineCover && coverRest) {
      // Find if engine_cover is also in explodeParts so we compose cleanly
      const explodeContribution = getExplodeOffsetForObject(engineCover, currentExplode);
      engineCover.position.set(
        coverRest.position.x + explodeContribution.x,
        coverRest.position.y + explodeContribution.y + currentEngineCover * 0.48,
        coverRest.position.z + explodeContribution.z - currentEngineCover * 0.22 * forwardSign
      );
      engineCover.rotation.x = coverRest.rotation.x - currentEngineCover * 0.22 * forwardSign;
    }

    // 3. Nose Cone Detach
    const nose = pivots['nose_cone'];
    const noseRest = pivotRest.get('nose_cone');
    if (nose && noseRest) {
      const explodeContribution = getExplodeOffsetForObject(nose, currentExplode);
      nose.position.set(
        noseRest.position.x + explodeContribution.x,
        noseRest.position.y + explodeContribution.y + currentNose * 0.22,
        noseRest.position.z + explodeContribution.z + currentNose * 0.58 * forwardSign
      );
    }
  }

  function getExplodeOffsetForObject(obj: THREE.Object3D, t: number): THREE.Vector3 {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const eased = clamped * clamped * (3 - 2 * clamped);
    for (const part of explodeParts) {
      if (part.object === obj) {
        return new THREE.Vector3(
          part.explodeOffset.x * eased,
          part.explodeOffset.y * eased,
          part.explodeOffset.z * eased
        );
      }
    }
    return new THREE.Vector3(0, 0, 0);
  }

  function setExplode(amount: number): void {
    targetExplode = THREE.MathUtils.clamp(amount, 0, 1);
  }

  function setDrsOpen(open: boolean): void {
    targetDrs = open ? 1 : 0;
  }

  function setEngineCoverOpen(open: boolean): void {
    targetEngineCover = open ? 1 : 0;
  }

  function setNoseDetached(detached: boolean): void {
    targetNose = detached ? 1 : 0;
  }

  function setXray(
    enabled: boolean,
    visibilityMap: Record<SubsystemId, boolean>,
    isolated: SubsystemId | null = null
  ): void {
    for (const id of SUBSYSTEM_IDS) {
      subsystems[id].group.visible = isolated ? id === isolated || visibilityMap[id] : visibilityMap[id];
    }

    originalMaterials.forEach((origMat, mesh) => {
      const subId = meshToSubsystem.get(mesh);
      if (!subId) return;

      const isTransparentDecal =
        !Array.isArray(origMat) && (origMat.transparent || origMat.alphaTest > 0);

      // Hide wireframe by default
      const wf = xrayWireframes.get(mesh);
      if (wf) wf.visible = false;

      if (isolated) {
        if (subId === isolated) {
          mesh.material = origMat;
          mesh.visible = true;
        } else {
          if (isTransparentDecal) {
            mesh.visible = false;
          } else {
            mesh.visible = true;
            mesh.material = ghostXrayMat;
          }
        }
        return;
      }

      if (enabled && subId === 'exteriorArmor') {
        if (isTransparentDecal) {
          // Hide opaque/sticker decals in X-ray so the cyan glass shell reads cleanly
          mesh.visible = false;
        } else {
          mesh.visible = true;
          mesh.material = exteriorXrayMat;
          const lines = ensureExteriorWireframe(mesh);
          lines.visible = true;
        }
      } else {
        mesh.visible = true;
        mesh.material = origMat;
      }
    });
  }

  function updateAnimations(dt: number): void {
    const prevExplode = currentExplode;
    const prevDrs = currentDrs;
    const prevCover = currentEngineCover;
    const prevNose = currentNose;

    currentExplode = damp(currentExplode, targetExplode, 7.5, dt);
    currentDrs = damp(currentDrs, targetDrs, 11, dt);
    currentEngineCover = damp(currentEngineCover, targetEngineCover, 6.5, dt);
    currentNose = damp(currentNose, targetNose, 7.0, dt);

    if (Math.abs(currentExplode - targetExplode) < 0.0005) currentExplode = targetExplode;
    if (Math.abs(currentDrs - targetDrs) < 0.0005) currentDrs = targetDrs;
    if (Math.abs(currentEngineCover - targetEngineCover) < 0.0005) {
      currentEngineCover = targetEngineCover;
    }
    if (Math.abs(currentNose - targetNose) < 0.0005) currentNose = targetNose;

    if (currentExplode !== prevExplode) {
      applyExplode(currentExplode);
    }
    if (
      currentExplode !== prevExplode ||
      currentDrs !== prevDrs ||
      currentEngineCover !== prevCover ||
      currentNose !== prevNose
    ) {
      applyActuators();
    }
  }

  function updateDrivingVisuals(
    steerAngle: number,
    wheelSpinDelta: number,
    suspensionCompressions: [number, number, number, number]
  ): void {
    wheelSpinAccum += wheelSpinDelta;

    // Front wheel steering knuckles
    const steerFL = pivots['steer_fl'];
    const steerFLRest = pivotRest.get('steer_fl');
    if (steerFL && steerFLRest) {
      steerFL.rotation.y = steerFLRest.rotation.y + steerAngle;
    }

    const steerFR = pivots['steer_fr'];
    const steerFRRest = pivotRest.get('steer_fr');
    if (steerFR && steerFRRest) {
      steerFR.rotation.y = steerFRRest.rotation.y + steerAngle;
    }

    // 4-wheel rotation
    const wheelKeys = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'] as const;
    for (const key of wheelKeys) {
      const wheel = pivots[key];
      const rest = pivotRest.get(key);
      if (wheel && rest) {
        wheel.rotation.x = rest.rotation.x + wheelSpinAccum * forwardSign;
      }
    }

    // Cockpit butterfly steering wheel
    const steeringWheel = pivots['steering_wheel'];
    const steeringWheelRest = pivotRest.get('steering_wheel');
    if (steeringWheel && steeringWheelRest) {
      steeringWheel.rotation.z = steeringWheelRest.rotation.z + steerAngle * 2.2 * forwardSign;
    }

    // 4-corner suspension vertical heave (only when not exploded)
    if (currentExplode < 0.02) {
      const suspKeys = [
        'suspension_fl',
        'suspension_fr',
        'suspension_rl',
        'suspension_rr',
      ] as const;
      for (let i = 0; i < 4; i++) {
        const key = suspKeys[i];
        const susp = pivots[key];
        const rest = pivotRest.get(key);
        if (susp && rest) {
          const comp = THREE.MathUtils.clamp(suspensionCompressions[i], 0, 1);
          // 0.35 = static ride height equilibrium; >0.35 compresses wheel upward
          const heaveY = (comp - 0.35) * 0.085;
          susp.position.y = rest.position.y + heaveY;
        }
      }
    }
  }

  function dispose(): void {
    exteriorXrayMat.dispose();
    ghostXrayMat.dispose();
    xrayEdgeMat.dispose();
    xrayWireframes.forEach((lines) => {
      lines.geometry.dispose();
    });
    xrayWireframes.clear();
  }

  return {
    root,
    subsystems,
    pivots,
    explodeParts,
    setExplode,
    setXray,
    setDrsOpen,
    setEngineCoverOpen,
    setNoseDetached,
    updateAnimations,
    updateDrivingVisuals,
    dispose,
  };
}
