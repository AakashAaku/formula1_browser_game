import type * as THREE from 'three';

export type Vec3Tuple = [number, number, number];

export type SubsystemId =
  | 'chassis'
  | 'suspension'
  | 'powertrain'
  | 'exteriorArmor'
  | 'interior';

export type PivotName =
  | 'wheel_fl'
  | 'wheel_fr'
  | 'wheel_rl'
  | 'wheel_rr'
  | 'steer_fl'
  | 'steer_fr'
  | 'drs_flap'
  | 'engine_cover'
  | 'nose_cone'
  | 'steering_wheel'
  | 'suspension_fl'
  | 'suspension_fr'
  | 'suspension_rl'
  | 'suspension_rr';

export interface SubsystemBounds {
  min: Vec3Tuple;
  max: Vec3Tuple;
  explodeOffset: Vec3Tuple;
}

export interface VehicleSpec {
  vehicle: {
    name: string;
    season: number;
    driverNumber: number;
  };
  coordinates: {
    handedness: string;
    units: string;
    up: string;
    forward: string;
    rear: string;
    driverLeft: string;
    driverRight: string;
    origin: string;
    note: string;
  };
  dimensions: {
    length: number;
    width: number;
    height: number;
    wheelbase: number;
    frontAxleZ: number;
    rearAxleZ: number;
    frontOverhang: number;
    rearOverhang: number;
    noseTipZ: number;
    rearWingTrailingZ: number;
    frontTrack: number;
    rearTrack: number;
    wheelRadius: number;
    rimRadius: number;
    frontTireWidth: number;
    rearTireWidth: number;
    rideHeight: number;
    frontWingWidth: number;
    rearWingWidth: number;
    floorWidth: number;
  };
  colors: {
    navyMatte: string;
    navyDeep: string;
    yellow: string;
    red: string;
    carbonDark: string;
    carbonWeave: string;
    titanium: string;
    exhaustHeat: string;
    tireRubber: string;
    pirelliYellow: string;
    brakeDisc: string;
    brakeCaliper: string;
  };
  subsystems: Record<SubsystemId, SubsystemBounds>;
  explodeParts: Record<string, Vec3Tuple>;
  pivots: Record<PivotName, Vec3Tuple>;
}

export interface ExplodePart {
  object: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  name?: string;
}

export interface SubsystemBuildResult {
  id: SubsystemId;
  group: THREE.Group;
  pivots: Record<string, THREE.Object3D>;
  explodeParts: ExplodePart[];
  xrayTargets: THREE.Mesh[];
}

export interface LiveryDecalMaterials {
  oracle: THREE.MeshStandardMaterial;
  bybit: THREE.MeshStandardMaterial;
  bybitCompact: THREE.MeshStandardMaterial;
  mobil1: THREE.MeshStandardMaterial;
  rauch: THREE.MeshStandardMaterial;
  rokt: THREE.MeshStandardMaterial;
  redBullText: THREE.MeshStandardMaterial;
  bullSilhouette: THREE.MeshStandardMaterial;
  driverNumber1: THREE.MeshStandardMaterial;
  tagHeuer: THREE.MeshStandardMaterial;
  claro: THREE.MeshStandardMaterial;
}

export interface VehicleMaterials {
  // Body paints
  navyPaint: THREE.MeshPhysicalMaterial;
  navyGloss: THREE.MeshPhysicalMaterial;
  redBullYellow: THREE.MeshPhysicalMaterial;
  redBullRed: THREE.MeshPhysicalMaterial;
  whitePaint: THREE.MeshStandardMaterial;

  // Carbon & composites
  carbonWeave: THREE.MeshPhysicalMaterial;
  carbonMatte: THREE.MeshStandardMaterial;
  carbonGloss: THREE.MeshPhysicalMaterial;
  kevlarGold: THREE.MeshStandardMaterial;

  // Metals & mechanical
  brushedTitanium: THREE.MeshStandardMaterial;
  heatTintedExhaust: THREE.MeshStandardMaterial;
  anodizedAluminum: THREE.MeshStandardMaterial;
  anodizedRed: THREE.MeshStandardMaterial;
  anodizedGold: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  radiatorCore: THREE.MeshStandardMaterial;

  // Tires & brakes
  tireTread: THREE.MeshStandardMaterial;
  tireSidewall: THREE.MeshStandardMaterial;
  brakeDisc: THREE.MeshStandardMaterial;
  brakeCaliper: THREE.MeshStandardMaterial;
  wheelCover: THREE.MeshPhysicalMaterial;

  // Interior & emissives
  alcantara: THREE.MeshStandardMaterial;
  harnessRed: THREE.MeshStandardMaterial;
  steeringScreen: THREE.MeshStandardMaterial;
  rainLight: THREE.MeshStandardMaterial;
  statusLedGreen: THREE.MeshStandardMaterial;

  // Procedural sponsor & livery decals
  decals: LiveryDecalMaterials;

  // Utilities
  createXrayMaterial: (colorHex: number) => THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export type AppMode = 'showcase' | 'drive';
export type CameraPreset = 'hero' | 'front' | 'side' | 'rear' | 'top' | 'cockpit' | 'chase';

export interface VehicleTelemetry {
  speedKmh: number;
  rpm: number;
  gear: number; // -1 = R, 0 = N, 1..8 = forward gears
  throttle: number; // 0..1
  brake: number; // 0..1
  steerAngle: number; // radians, +left / -right
  drsActive: boolean;
  ersCharge: number; // 0..1
  downforceN: number;
  gLat: number;
  gLon: number;
  rendererBackend: 'WebGPU' | 'WebGL';
  fps: number;
}
