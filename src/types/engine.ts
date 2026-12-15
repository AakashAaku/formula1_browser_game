import type { SubsystemId, VehicleTelemetry } from './vehicle';

export type EngineMode = 'showcase' | 'xray' | 'exploded' | 'drive';

export type ShowcaseCameraPreset =
  | 'hero'
  | 'front'
  | 'side'
  | 'rear'
  | 'top'
  | 'cockpit'
  | 'powertrain';

export type DriveCameraPreset = 'chase' | 'hood' | 'cockpit';

export type RendererType = 'WebGPU' | 'WebGL2';

export interface DriveControlsState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drs: boolean;
  reset: boolean;
}

export interface EngineTelemetry extends VehicleTelemetry {
  /** Longitudinal G-force alias (matches gLon in VehicleTelemetry) */
  gLong: number;
  /** 4-corner suspension compression 0..1: [FL, FR, RL, RR] */
  suspension: [number, number, number, number];
  /** Renderer badge string for HUD ('WebGPU' | 'WebGL2') */
  rendererType: RendererType;
}

export interface EngineState {
  mode: EngineMode;
  rendererType: RendererType;
  cameraPreset: ShowcaseCameraPreset;
  driveCamera: DriveCameraPreset;
  explodeAmount: number; // 0..1
  xrayEnabled: boolean;
  visibility: Record<SubsystemId, boolean>;
  isolatedSubsystem: SubsystemId | null;
  drsOpen: boolean;
  engineCoverOpen: boolean;
  noseDetached: boolean;
  wheelSpinEnabled: boolean;
  steerSweepDeg: number; // -25..+25
}

export interface F1EngineController {
  getState(): EngineState;
  setMode(mode: EngineMode): void;
  setCameraPreset(preset: ShowcaseCameraPreset): void;
  setDriveCamera(preset: DriveCameraPreset): void;
  cycleDriveCamera(): void;
  setExplode(amount: number): void;
  setXray(enabled: boolean): void;
  setSubsystemVisibility(id: SubsystemId, visible: boolean): void;
  setIsolatedSubsystem(id: SubsystemId | null): void;
  setDrsOpen(open: boolean): void;
  setEngineCoverOpen(open: boolean): void;
  setNoseDetached(detached: boolean): void;
  setWheelSpin(enabled: boolean): void;
  setSteerSweep(degrees: number): void;
  resetVehicle(): void;
  onStateChange(listener: (state: EngineState) => void): () => void;
  onTelemetry(listener: (telemetry: EngineTelemetry) => void): () => void;
  dispose(): void;
}
