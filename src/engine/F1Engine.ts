import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import specData from '../spec.json';
import { createVehicleMaterials } from '../materials/pbrMaterials';
import { assembleF1Car, type AssembledF1Car } from '../vehicle/assembleCar';
import {
  buildTrackEnvironment,
  RaycastF1Simulator,
  type TrackEnvironment,
} from '../physics/raycastDrive';
import type { SubsystemId, VehicleMaterials, VehicleSpec } from '../types/vehicle';
import type {
  DriveCameraPreset,
  DriveControlsState,
  EngineMode,
  EngineState,
  EngineTelemetry,
  F1EngineController,
  RendererType,
  ShowcaseCameraPreset,
} from '../types/engine';

interface RendererLike {
  domElement: HTMLCanvasElement;
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
  shadowMap: { enabled: boolean; type?: THREE.ShadowMapType };
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  outputColorSpace: string;
}

interface CameraGoal {
  position: THREE.Vector3;
  target: THREE.Vector3;
  active: boolean;
}

const SHOWCASE_CAMERA_PRESETS: Record<
  ShowcaseCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  // Matches the iconic Red Bull F1 studio 3/4 hero angle
  hero: { pos: [4.25, 1.48, 4.35], target: [0, 0.44, 0.15] },
  front: { pos: [0, 0.85, 5.4], target: [0, 0.42, 0.2] },
  side: { pos: [6.8, 1.15, 0.2], target: [-0.25, 0.46, 0.1] },
  rear: { pos: [-3.4, 1.45, -4.65], target: [0, 0.48, -0.3] },
  top: { pos: [0.01, 6.8, 0.25], target: [0, 0.3, 0.15] },
  cockpit: { pos: [0.78, 1.18, -0.78], target: [0, 0.56, 0.55] },
  powertrain: { pos: [2.15, 1.32, -1.65], target: [0, 0.48, -0.75] },
};

const DRIVE_CAMERAS: DriveCameraPreset[] = ['chase', 'hood', 'cockpit'];

function createStudioBackgroundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#0a1224');
    grad.addColorStop(0.45, '#162442');
    grad.addColorStop(0.75, '#253963');
    grad.addColorStop(1.0, '#131d33');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStudioFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 16, 256, 256, 256);
    grad.addColorStop(0, '#364d78');
    grad.addColorStop(0.45, '#233352');
    grad.addColorStop(0.8, '#141e34');
    grad.addColorStop(1, '#0b1222');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle studio technical grid ring
    ctx.strokeStyle = 'rgba(130, 175, 240, 0.08)';
    ctx.lineWidth = 1.5;
    for (const r of [90, 145, 200]) {
      ctx.beginPath();
      ctx.arc(256, 256, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class F1Engine implements F1EngineController {
  private readonly container: HTMLElement;
  private readonly spec: VehicleSpec;

  private renderer!: RendererLike;
  private rendererType: RendererType = 'WebGL2';
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;

  private materials!: VehicleMaterials;
  private car!: AssembledF1Car;
  private studioGroup!: THREE.Group;
  private trackEnv!: TrackEnvironment;
  private simulator!: RaycastF1Simulator;

  private studioBgTex: THREE.CanvasTexture | null = null;
  private studioFloorTex: THREE.CanvasTexture | null = null;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private driveSkyColor = new THREE.Color(0x16243d);
  private driveFog = new THREE.FogExp2(0x16243d, 0.0042);

  private rafId: number | null = null;
  private lastTime = 0;
  private fps = 60;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private telemetryTimer = 0;
  private disposed = false;

  private state: EngineState = {
    mode: 'showcase',
    rendererType: 'WebGL2',
    cameraPreset: 'hero',
    driveCamera: 'chase',
    explodeAmount: 0,
    xrayEnabled: false,
    visibility: {
      chassis: true,
      suspension: true,
      powertrain: true,
      exteriorArmor: true,
      interior: true,
    },
    isolatedSubsystem: null,
    drsOpen: false,
    engineCoverOpen: false,
    noseDetached: false,
    wheelSpinEnabled: false,
    steerSweepDeg: 0,
  };

  private readonly cameraGoal: CameraGoal = {
    position: new THREE.Vector3(4.25, 1.48, 4.35),
    target: new THREE.Vector3(0, 0.44, 0.15),
    active: false,
  };

  // Drive mode input state
  private readonly keysDown = new Set<string>();
  private driveDrsRequested = false;
  private driveResetRequested = false;
  private readonly chaseCamPos = new THREE.Vector3();
  private readonly chaseCamLook = new THREE.Vector3();

  private readonly stateListeners = new Set<(state: EngineState) => void>();
  private readonly telemetryListeners = new Set<(telemetry: EngineTelemetry) => void>();

  constructor(container: HTMLElement) {
    this.container = container;
    this.spec = specData as unknown as VehicleSpec;
  }

  public async init(): Promise<void> {
    this.scene = new THREE.Scene();
    this.studioBgTex = createStudioBackgroundTexture();
    this.scene.background = this.studioBgTex;

    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.08, 650);
    const hero = SHOWCASE_CAMERA_PRESETS.hero;
    this.camera.position.set(...hero.pos);

    await this.initRenderer(width, height);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.492;
    this.controls.minDistance = 1.4;
    this.controls.maxDistance = 16;
    this.controls.target.set(...hero.target);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.cameraGoal.active = false;
    });

    this.setupLightingAndStudio();

    // Build procedural PBR materials & full 5-subsystem Red Bull F1 car
    this.materials = createVehicleMaterials();
    this.car = assembleF1Car(this.materials, this.spec);
    this.scene.add(this.car.root);

    // Build procedural F1 test circuit & Raycast physics simulator (hidden in showcase)
    this.trackEnv = buildTrackEnvironment();
    this.trackEnv.group.visible = false;
    this.scene.add(this.trackEnv.group);
    this.simulator = new RaycastF1Simulator(this.spec);

    this.bindEvents();
    this.emitState();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private async initRenderer(width: number, height: number): Promise<void> {
    let webgpuReady = false;
    const useExperimentalWebGPU =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('renderer') === 'webgpu';

    if (useExperimentalWebGPU && typeof navigator !== 'undefined' && 'gpu' in navigator) {
      try {
        const gpuNav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown | null> } };
        const adapter = await gpuNav.gpu?.requestAdapter();
        if (adapter) {
          const webgpuMod = await import('three/webgpu');
          const WebGPURendererCtor = (
            webgpuMod as unknown as {
              WebGPURenderer: new (opts: { antialias?: boolean; forceWebGL?: boolean }) => RendererLike & {
                init(): Promise<void>;
              };
            }
          ).WebGPURenderer;

          if (WebGPURendererCtor) {
            const gpuRenderer = new WebGPURendererCtor({ antialias: true });
            gpuRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            gpuRenderer.setSize(width, height);
            gpuRenderer.toneMapping = THREE.ACESFilmicToneMapping;
            gpuRenderer.toneMappingExposure = 1.15;
            gpuRenderer.outputColorSpace = THREE.SRGBColorSpace;
            gpuRenderer.shadowMap.enabled = true;
            await gpuRenderer.init();
            this.renderer = gpuRenderer;
            this.rendererType = 'WebGPU';
            webgpuReady = true;
          }
        }
      } catch (err) {
        console.warn('[F1Engine] WebGPU unavailable, falling back to WebGL2:', err);
      }
    }

    if (!webgpuReady) {
      const glRenderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      glRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      glRenderer.setSize(width, height);
      glRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      glRenderer.toneMappingExposure = 1.16;
      glRenderer.outputColorSpace = THREE.SRGBColorSpace;
      glRenderer.shadowMap.enabled = true;
      glRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

      // Procedural PMREM studio HDRI environment
      const pmrem = new THREE.PMREMGenerator(glRenderer);
      this.envRenderTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      pmrem.dispose();

      this.renderer = glRenderer;
      this.rendererType = 'WebGL2';
    }

    this.state.rendererType = this.rendererType;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);
  }

  private setupLightingAndStudio(): void {
    // 3-point studio lighting + hemisphere/ambient fill matching the reference photo's blue-steel studio sheen
    const ambient = new THREE.AmbientLight(0xd0e2ff, 0.6);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xe4eeff, 0x263a62, 1.35);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff8ee, 2.75);
    keyLight.position.set(6.5, 9.5, 7.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 35;
    const d = 5.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6ea8ff, 1.9);
    rimLight.position.set(-7.5, 5.2, -6.5);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x9ec0ff, 1.15);
    fillLight.position.set(-5.5, 3.0, 6.0);
    this.scene.add(fillLight);

    const overheadStrip = new THREE.PointLight(0xffffff, 18, 20, 1.6);
    overheadStrip.position.set(0, 4.8, 0.5);
    this.scene.add(overheadStrip);

    // Studio showcase cyclorama & reflective blue-grey floor
    this.studioGroup = new THREE.Group();
    this.studioGroup.name = 'Studio_Showcase_Stage';

    this.studioFloorTex = createStudioFloorTexture();
    const floorGeo = new THREE.CircleGeometry(28, 72);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: this.studioFloorTex,
      color: 0x3b4f78,
      roughness: 0.24,
      metalness: 0.18,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.002;
    floor.receiveShadow = true;
    this.studioGroup.add(floor);

    // Subtle glowing studio turntable accent ring around the car
    const ringGeo = new THREE.RingGeometry(3.45, 3.49, 96);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x5d8ef0,
      transparent: true,
      opacity: 0.28,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.003;
    this.studioGroup.add(ring);

    this.scene.add(this.studioGroup);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  private readonly handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    this.keysDown.add(code);

    if (this.state.mode === 'drive') {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'KeyE') {
        this.driveDrsRequested = !this.driveDrsRequested;
      } else if (code === 'KeyC') {
        this.cycleDriveCamera();
      } else if (code === 'KeyR') {
        this.driveResetRequested = true;
      }
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
  };

  private readDriveControls(): DriveControlsState {
    const throttle =
      this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp') ? 1 : 0;
    const brake =
      this.keysDown.has('KeyS') ||
      this.keysDown.has('ArrowDown') ||
      this.keysDown.has('Space')
        ? 1
        : 0;
    const left =
      this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft') ? 1 : 0;
    const right =
      this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight') ? 1 : 0;

    const reset = this.driveResetRequested;
    this.driveResetRequested = false;

    return {
      throttle,
      brake,
      steer: left - right,
      drs: this.driveDrsRequested,
      reset,
    };
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    // FPS tracking
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    this.car.updateAnimations(dt);

    if (this.state.mode === 'drive') {
      const controls = this.readDriveControls();
      const pose = this.simulator.step(dt, controls, this.trackEnv.sampledPoints);

      this.car.root.position.copy(pose.position);
      this.car.root.quaternion.copy(pose.quaternion);
      this.car.updateDrivingVisuals(
        pose.steerAngle,
        pose.wheelSpinDelta,
        pose.suspension
      );

      const telemetry = this.simulator.getTelemetry(this.rendererType, this.fps);
      this.car.setDrsOpen(telemetry.drsActive);
      this.updateDriveCamera(dt, pose.position, pose.quaternion);

      this.telemetryTimer += dt;
      if (this.telemetryTimer >= 0.05) {
        this.telemetryTimer = 0;
        this.emitTelemetry(telemetry);
      }
    } else {
      // Studio modes: showcase / xray / exploded
      const spinDelta = this.state.wheelSpinEnabled ? dt * 9.5 : 0;
      const steerRad = THREE.MathUtils.degToRad(this.state.steerSweepDeg);
      this.car.updateDrivingVisuals(steerRad, spinDelta, [0.35, 0.35, 0.35, 0.35]);

      if (this.cameraGoal.active) {
        const alpha = 1 - Math.exp(-6.5 * dt);
        this.camera.position.lerp(this.cameraGoal.position, alpha);
        this.controls.target.lerp(this.cameraGoal.target, alpha);
        if (
          this.camera.position.distanceTo(this.cameraGoal.position) < 0.015 &&
          this.controls.target.distanceTo(this.cameraGoal.target) < 0.015
        ) {
          this.cameraGoal.active = false;
        }
      }
      this.controls.update();

      this.telemetryTimer += dt;
      if (this.telemetryTimer >= 0.25) {
        this.telemetryTimer = 0;
        this.emitTelemetry({
          speedKmh: 0,
          rpm: 4200,
          gear: 0,
          throttle: 0,
          brake: 0,
          steerAngle: steerRad,
          drsActive: this.state.drsOpen,
          ersCharge: 0.9,
          downforceN: 0,
          gLat: 0,
          gLon: 0,
          gLong: 0,
          suspension: [0.35, 0.35, 0.35, 0.35],
          rendererBackend: this.rendererType === 'WebGPU' ? 'WebGPU' : 'WebGL',
          rendererType: this.rendererType,
          fps: Math.round(this.fps),
        });
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateDriveCamera(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion
  ): void {
    const forwardSign = this.spec.dimensions.frontAxleZ >= 0 ? 1 : -1;
    let localOffset: THREE.Vector3;
    let localLook: THREE.Vector3;
    let stiffness = 9;

    if (this.state.driveCamera === 'hood') {
      localOffset = new THREE.Vector3(0, 1.12, -0.55 * forwardSign);
      localLook = new THREE.Vector3(0, 0.65, 16 * forwardSign);
      stiffness = 22;
    } else if (this.state.driveCamera === 'cockpit') {
      localOffset = new THREE.Vector3(0, 0.88, -0.1 * forwardSign);
      localLook = new THREE.Vector3(0, 0.72, 18 * forwardSign);
      stiffness = 28;
    } else {
      // Chase camera (framed above bottom telemetry HUD so full car + DRS wing stays visible)
      localOffset = new THREE.Vector3(0, 2.7, -7.4 * forwardSign);
      localLook = new THREE.Vector3(0, 0.25, 4.2 * forwardSign);
      stiffness = 8.5;
    }

    const desiredPos = localOffset.applyQuaternion(carQuat).add(carPos);
    const desiredLook = localLook.applyQuaternion(carQuat).add(carPos);

    const alpha = 1 - Math.exp(-stiffness * dt);
    if (this.chaseCamPos.lengthSq() < 0.001) {
      this.chaseCamPos.copy(desiredPos);
      this.chaseCamLook.copy(desiredLook);
    } else {
      this.chaseCamPos.lerp(desiredPos, alpha);
      this.chaseCamLook.lerp(desiredLook, alpha);
    }

    this.camera.position.copy(this.chaseCamPos);
    this.camera.lookAt(this.chaseCamLook);
  }

  private emitState(): void {
    const snapshot: EngineState = {
      ...this.state,
      visibility: { ...this.state.visibility },
    };
    this.stateListeners.forEach((cb) => cb(snapshot));
  }

  private emitTelemetry(telemetry: EngineTelemetry): void {
    this.telemetryListeners.forEach((cb) => cb(telemetry));
  }

  // ---- F1EngineController Public API ----

  public getState(): EngineState {
    return {
      ...this.state,
      visibility: { ...this.state.visibility },
    };
  }

  public setMode(mode: EngineMode): void {
    if (this.state.mode === mode) return;
    const prevMode = this.state.mode;
    this.state.mode = mode;

    if (mode === 'drive') {
      // Reset explode/xray/hatches for clean driving
      this.state.explodeAmount = 0;
      this.state.xrayEnabled = false;
      this.state.isolatedSubsystem = null;
      this.state.engineCoverOpen = false;
      this.state.noseDetached = false;
      this.state.visibility = {
        chassis: true,
        suspension: true,
        powertrain: true,
        exteriorArmor: true,
        interior: true,
      };
      this.car.setExplode(0);
      this.car.setXray(false, this.state.visibility, null);
      this.car.setEngineCoverOpen(false);
      this.car.setNoseDetached(false);

      this.studioGroup.visible = false;
      this.trackEnv.group.visible = true;
      this.scene.background = this.driveSkyColor;
      this.scene.fog = this.driveFog;
      this.controls.enabled = false;

      this.simulator.reset();
      this.driveDrsRequested = false;
      this.chaseCamPos.set(0, 0, 0);
    } else {
      if (prevMode === 'drive') {
        this.studioGroup.visible = true;
        this.trackEnv.group.visible = false;
        this.scene.background = this.studioBgTex;
        this.scene.fog = null;
        this.controls.enabled = true;
        this.car.root.position.set(0, 0, 0);
        this.car.root.quaternion.identity();
        this.car.setDrsOpen(this.state.drsOpen);
        this.setCameraPreset('hero');
      }

      if (mode === 'xray') {
        this.state.xrayEnabled = true;
        this.state.explodeAmount = 0;
        this.car.setExplode(0);
        this.car.setXray(true, this.state.visibility, this.state.isolatedSubsystem);
      } else if (mode === 'exploded') {
        this.state.xrayEnabled = false;
        this.state.isolatedSubsystem = null;
        if (this.state.explodeAmount < 0.1) {
          this.state.explodeAmount = 0.85;
        }
        this.car.setXray(false, this.state.visibility, null);
        this.car.setExplode(this.state.explodeAmount);
        this.cameraGoal.position.set(5.35, 1.85, 5.45);
        this.cameraGoal.target.set(-0.25, 0.55, 0.1);
        this.cameraGoal.active = true;
      } else {
        // showcase
        this.state.xrayEnabled = false;
        this.state.isolatedSubsystem = null;
        this.state.explodeAmount = 0;
        this.car.setExplode(0);
        this.car.setXray(false, this.state.visibility, null);
      }
    }

    this.emitState();
  }

  public setCameraPreset(preset: ShowcaseCameraPreset): void {
    this.state.cameraPreset = preset;
    const cfg = SHOWCASE_CAMERA_PRESETS[preset];
    if (cfg) {
      this.cameraGoal.position.set(...cfg.pos);
      this.cameraGoal.target.set(...cfg.target);
      this.cameraGoal.active = true;
    }
    this.emitState();
  }

  public setDriveCamera(preset: DriveCameraPreset): void {
    this.state.driveCamera = preset;
    this.chaseCamPos.set(0, 0, 0);
    this.emitState();
  }

  public cycleDriveCamera(): void {
    const idx = DRIVE_CAMERAS.indexOf(this.state.driveCamera);
    const next = DRIVE_CAMERAS[(idx + 1) % DRIVE_CAMERAS.length];
    this.setDriveCamera(next);
  }

  public setExplode(amount: number): void {
    this.state.explodeAmount = THREE.MathUtils.clamp(amount, 0, 1);
    this.car.setExplode(this.state.explodeAmount);
    this.emitState();
  }

  public setXray(enabled: boolean): void {
    this.state.xrayEnabled = enabled;
    this.car.setXray(enabled, this.state.visibility, this.state.isolatedSubsystem);
    this.emitState();
  }

  public setSubsystemVisibility(id: SubsystemId, visible: boolean): void {
    this.state.visibility[id] = visible;
    this.car.setXray(
      this.state.xrayEnabled,
      this.state.visibility,
      this.state.isolatedSubsystem
    );
    this.emitState();
  }

  public setIsolatedSubsystem(id: SubsystemId | null): void {
    this.state.isolatedSubsystem = id;
    this.car.setXray(this.state.xrayEnabled, this.state.visibility, id);
    this.emitState();
  }

  public setDrsOpen(open: boolean): void {
    this.state.drsOpen = open;
    this.car.setDrsOpen(open);
    this.emitState();
  }

  public setEngineCoverOpen(open: boolean): void {
    this.state.engineCoverOpen = open;
    this.car.setEngineCoverOpen(open);
    this.emitState();
  }

  public setNoseDetached(detached: boolean): void {
    this.state.noseDetached = detached;
    this.car.setNoseDetached(detached);
    this.emitState();
  }

  public setWheelSpin(enabled: boolean): void {
    this.state.wheelSpinEnabled = enabled;
    this.emitState();
  }

  public setSteerSweep(degrees: number): void {
    this.state.steerSweepDeg = THREE.MathUtils.clamp(degrees, -25, 25);
    this.emitState();
  }

  public resetVehicle(): void {
    this.simulator.reset();
    this.driveDrsRequested = false;
    this.chaseCamPos.set(0, 0, 0);
  }

  public onStateChange(listener: (state: EngineState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.getState());
    return () => this.stateListeners.delete(listener);
  }

  public onTelemetry(listener: (telemetry: EngineTelemetry) => void): () => void {
    this.telemetryListeners.add(listener);
    return () => this.telemetryListeners.delete(listener);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.controls?.dispose();
    this.car?.dispose();
    this.trackEnv?.dispose();
    this.studioBgTex?.dispose();
    this.studioFloorTex?.dispose();
    this.envRenderTarget?.dispose();
    this.renderer?.dispose();
  }
}
