import './hud.css';
import type {
  DriveCameraPreset,
  EngineMode,
  EngineState,
  EngineTelemetry,
  F1EngineController,
  RendererType,
  ShowcaseCameraPreset,
} from '../types/engine';
import type { SubsystemId, VehicleTelemetry } from '../types/vehicle';

const MODE_TABS: Array<{ id: EngineMode; label: string }> = [
  { id: 'showcase', label: 'SHOWCASE' },
  { id: 'xray', label: 'X-RAY' },
  { id: 'exploded', label: 'EXPLODED' },
  { id: 'drive', label: 'DRIVE' },
];

const CAMERA_PRESETS: Array<{ id: ShowcaseCameraPreset; label: string; wide?: boolean }> = [
  { id: 'hero', label: 'Hero 3/4', wide: true },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
  { id: 'rear', label: 'Rear' },
  { id: 'top', label: 'Top' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'powertrain', label: 'Powertrain' },
];

const DRIVE_CAMERAS: Array<{ id: DriveCameraPreset; label: string }> = [
  { id: 'chase', label: 'Chase' },
  { id: 'hood', label: 'Hood' },
  { id: 'cockpit', label: 'Cockpit' },
];

const SUBSYSTEMS: Array<{ id: SubsystemId; label: string }> = [
  { id: 'chassis', label: 'Chassis' },
  { id: 'suspension', label: 'Suspension' },
  { id: 'powertrain', label: 'Powertrain' },
  { id: 'exteriorArmor', label: 'Exterior Aero' },
  { id: 'interior', label: 'Interior' },
];

const RPM_MIN = 4000;
const RPM_MAX = 13500;
const RPM_LED_COUNT = 15;
const GFORCE_MAX = 3.5;
const GFORCE_CENTER = 39;
const GFORCE_RADIUS = 30;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isEngineTelemetry(t: VehicleTelemetry | EngineTelemetry): t is EngineTelemetry {
  return 'suspension' in t || 'rendererType' in t || 'gLong' in t;
}

export class HudUI {
  private readonly container: HTMLElement;
  private readonly engine: F1EngineController;
  private readonly root: HTMLDivElement;

  private readonly unsubState: () => void;
  private readonly unsubTelemetry: () => void;

  private currentState: EngineState;
  private inspectorCollapsed = false;
  private userToggledInspector = false;
  private xrayListExpanded = false;

  // Topbar refs
  private readonly rendererPill: HTMLDivElement;
  private readonly rendererText: HTMLSpanElement;
  private readonly fpsVal: HTMLSpanElement;
  private readonly modeButtons = new Map<EngineMode, HTMLButtonElement>();

  // Inspector refs
  private readonly inspectorEl: HTMLElement;
  private readonly collapseBtn: HTMLButtonElement;
  private readonly cameraSection: HTMLElement;
  private readonly cameraButtons = new Map<ShowcaseCameraPreset, HTMLButtonElement>();
  private readonly explodeSection: HTMLElement;
  private readonly explodeSlider: HTMLInputElement;
  private readonly explodeValueEl: HTMLSpanElement;
  private readonly explodeQuickBtns = new Map<number, HTMLButtonElement>();

  // X-Ray refs
  private readonly xraySection: HTMLElement;
  private readonly xrayMasterBtn: HTMLButtonElement;
  private readonly xrayExpandBtn: HTMLButtonElement;
  private readonly xraySublist: HTMLDivElement;
  private readonly subsystemVisBtns = new Map<SubsystemId, HTMLButtonElement>();
  private readonly subsystemIsoBtns = new Map<SubsystemId, HTMLButtonElement>();

  // Actuator refs
  private readonly drsBtn: HTMLButtonElement;
  private readonly engineCoverBtn: HTMLButtonElement;
  private readonly noseConeBtn: HTMLButtonElement;
  private readonly wheelSpinBtn: HTMLButtonElement;
  private readonly steerSlider: HTMLInputElement;
  private readonly steerValueEl: HTMLSpanElement;

  // Drive telemetry refs
  private readonly driveDock: HTMLDivElement;
  private readonly rpmLedsWrap: HTMLDivElement;
  private readonly rpmLeds: HTMLDivElement[] = [];
  private readonly rpmReadout: HTMLDivElement;
  private readonly speedValEl: HTMLDivElement;
  private readonly gearValEl: HTMLDivElement;
  private readonly throttleFill: HTMLDivElement;
  private readonly brakeFill: HTMLDivElement;
  private readonly drsBadge: HTMLDivElement;
  private readonly gDot: SVGCircleElement;
  private readonly gLatEl: HTMLElement;
  private readonly gLonEl: HTMLElement;
  private readonly suspFills: HTMLDivElement[] = [];
  private readonly driveCamButtons = new Map<DriveCameraPreset, HTMLButtonElement>();

  constructor(container: HTMLElement, engine: F1EngineController) {
    this.container = container;
    this.engine = engine;
    this.currentState = engine.getState();

    this.root = document.createElement('div');
    this.root.className = 'rb-hud';

    // 1. TOP HEADER BAR
    const topbar = document.createElement('header');
    topbar.className = 'rb-topbar';

    const brand = document.createElement('div');
    brand.className = 'rb-brand';
    brand.innerHTML = `
      <div class="rb-brand-stripe" aria-hidden="true"></div>
      <div class="rb-brand-title">ORACLE RED BULL <span>//</span> RB20 PROCEDURAL</div>
    `;

    const modeTabs = document.createElement('nav');
    modeTabs.className = 'rb-mode-tabs';
    modeTabs.setAttribute('aria-label', 'Application Mode');
    for (const tab of MODE_TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rb-mode-tab';
      btn.dataset.mode = tab.id;
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        this.engine.setMode(tab.id);
      });
      this.modeButtons.set(tab.id, btn);
      modeTabs.appendChild(btn);
    }

    const statusGroup = document.createElement('div');
    statusGroup.className = 'rb-status-group';

    this.rendererPill = document.createElement('div');
    this.rendererPill.className = 'rb-pill rb-pill--renderer';
    this.rendererPill.dataset.renderer = this.currentState.rendererType;
    const dot = document.createElement('span');
    dot.className = 'rb-pill-dot';
    this.rendererText = document.createElement('span');
    this.rendererText.textContent = this.currentState.rendererType.toUpperCase();
    this.rendererPill.append(dot, this.rendererText);

    const fpsPill = document.createElement('div');
    fpsPill.className = 'rb-pill rb-pill--fps';
    this.fpsVal = document.createElement('strong');
    this.fpsVal.textContent = '60';
    const fpsUnit = document.createElement('span');
    fpsUnit.textContent = 'FPS';
    fpsPill.append(this.fpsVal, fpsUnit);

    statusGroup.append(this.rendererPill, fpsPill);
    topbar.append(brand, modeTabs, statusGroup);

    // 2. MIDDLE ROW + RIGHT INSPECTOR PANEL
    const middleRow = document.createElement('div');
    middleRow.className = 'rb-middle-row';

    const inspectorWrap = document.createElement('div');
    inspectorWrap.className = 'rb-inspector-wrap';

    this.inspectorEl = document.createElement('aside');
    this.inspectorEl.className = 'rb-inspector';
    this.inspectorEl.setAttribute('aria-label', 'Vehicle Inspector');

    const inspectorHeader = document.createElement('div');
    inspectorHeader.className = 'rb-inspector-header';

    const inspectorTitle = document.createElement('div');
    inspectorTitle.className = 'rb-inspector-title';
    inspectorTitle.textContent = 'INSPECTOR';

    this.collapseBtn = document.createElement('button');
    this.collapseBtn.type = 'button';
    this.collapseBtn.className = 'rb-collapse-btn';
    this.collapseBtn.textContent = 'HIDE';
    this.collapseBtn.addEventListener('click', () => {
      this.userToggledInspector = true;
      this.setInspectorCollapsed(!this.inspectorCollapsed);
    });

    inspectorHeader.append(inspectorTitle, this.collapseBtn);

    const inspectorBody = document.createElement('div');
    inspectorBody.className = 'rb-inspector-body';

    // 2a. Camera Presets
    this.cameraSection = document.createElement('section');
    this.cameraSection.className = 'rb-section';
    this.cameraSection.innerHTML = `
      <div class="rb-section-head">
        <span class="rb-section-label">Camera Presets</span>
      </div>
    `;
    const camGrid = document.createElement('div');
    camGrid.className = 'rb-cam-grid';
    for (const preset of CAMERA_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = preset.wide ? 'rb-btn rb-btn--wide' : 'rb-btn';
      btn.dataset.camera = preset.id;
      btn.textContent = preset.label;
      btn.addEventListener('click', () => {
        this.engine.setCameraPreset(preset.id);
      });
      this.cameraButtons.set(preset.id, btn);
      camGrid.appendChild(btn);
    }
    this.cameraSection.appendChild(camGrid);

    // 2b. Exploded View Slider
    this.explodeSection = document.createElement('section');
    this.explodeSection.className = 'rb-section';

    const explodeHead = document.createElement('div');
    explodeHead.className = 'rb-section-head';
    const explodeLabel = document.createElement('span');
    explodeLabel.className = 'rb-section-label';
    explodeLabel.textContent = 'Exploded View';
    this.explodeValueEl = document.createElement('span');
    this.explodeValueEl.className = 'rb-section-value';
    this.explodeValueEl.textContent = '0%';
    explodeHead.append(explodeLabel, this.explodeValueEl);

    const explodeSliderRow = document.createElement('div');
    explodeSliderRow.className = 'rb-slider-row';
    this.explodeSlider = document.createElement('input');
    this.explodeSlider.type = 'range';
    this.explodeSlider.className = 'rb-range';
    this.explodeSlider.min = '0';
    this.explodeSlider.max = '100';
    this.explodeSlider.step = '1';
    this.explodeSlider.value = '0';
    this.explodeSlider.setAttribute('aria-label', 'Exploded View Percentage');
    this.explodeSlider.addEventListener('input', () => {
      const pct = Number(this.explodeSlider.value);
      this.engine.setExplode(pct / 100);
    });

    const quickRow = document.createElement('div');
    quickRow.className = 'rb-quick-row';
    for (const pct of [0, 50, 100]) {
      const qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 'rb-btn';
      qBtn.dataset.explode = String(pct);
      qBtn.textContent = `${pct}%`;
      qBtn.addEventListener('click', () => {
        this.engine.setExplode(pct / 100);
      });
      this.explodeQuickBtns.set(pct, qBtn);
      quickRow.appendChild(qBtn);
    }

    explodeSliderRow.append(this.explodeSlider, quickRow);
    this.explodeSection.append(explodeHead, explodeSliderRow);

    // 2c. X-Ray Subsystem Cutaways
    this.xraySection = document.createElement('section');
    this.xraySection.className = 'rb-section';

    const xrayHead = document.createElement('div');
    xrayHead.className = 'rb-section-head';
    const xrayLabel = document.createElement('span');
    xrayLabel.className = 'rb-section-label';
    xrayLabel.textContent = 'X-Ray Cutaways';

    const xrayHeadActions = document.createElement('div');
    xrayHeadActions.className = 'rb-toggle-actions';

    this.xrayMasterBtn = document.createElement('button');
    this.xrayMasterBtn.type = 'button';
    this.xrayMasterBtn.className = 'rb-switch-btn';
    this.xrayMasterBtn.dataset.actuator = 'xray-master';
    this.xrayMasterBtn.textContent = 'OFF';
    this.xrayMasterBtn.addEventListener('click', () => {
      this.engine.setXray(!this.currentState.xrayEnabled);
    });

    this.xrayExpandBtn = document.createElement('button');
    this.xrayExpandBtn.type = 'button';
    this.xrayExpandBtn.className = 'rb-section-toggle-btn';
    this.xrayExpandBtn.textContent = '▸';
    this.xrayExpandBtn.title = 'Toggle subsystem list';
    this.xrayExpandBtn.addEventListener('click', () => {
      this.xrayListExpanded = !this.xrayListExpanded;
      this.updateXrayListVisibility();
    });

    xrayHeadActions.append(this.xrayMasterBtn, this.xrayExpandBtn);
    xrayHead.append(xrayLabel, xrayHeadActions);

    this.xraySublist = document.createElement('div');
    this.xraySublist.className = 'rb-toggle-list rb-xray-sublist is-collapsed';
    for (const sub of SUBSYSTEMS) {
      const row = document.createElement('div');
      row.className = 'rb-toggle-row';

      const name = document.createElement('span');
      name.className = 'rb-toggle-name';
      name.textContent = sub.label;

      const actions = document.createElement('div');
      actions.className = 'rb-toggle-actions';

      const isoBtn = document.createElement('button');
      isoBtn.type = 'button';
      isoBtn.className = 'rb-iso-btn';
      isoBtn.title = `Isolate ${sub.label}`;
      isoBtn.textContent = 'ISO';
      isoBtn.addEventListener('click', () => {
        const nextIso = this.currentState.isolatedSubsystem === sub.id ? null : sub.id;
        this.engine.setIsolatedSubsystem(nextIso);
      });

      const visBtn = document.createElement('button');
      visBtn.type = 'button';
      visBtn.className = 'rb-switch-btn';
      visBtn.dataset.subsystem = sub.id;
      visBtn.textContent = 'SHOWN';
      visBtn.addEventListener('click', () => {
        const currentlyVisible = this.currentState.visibility[sub.id];
        this.engine.setSubsystemVisibility(sub.id, !currentlyVisible);
      });

      this.subsystemIsoBtns.set(sub.id, isoBtn);
      this.subsystemVisBtns.set(sub.id, visBtn);
      actions.append(isoBtn, visBtn);
      row.append(name, actions);
      this.xraySublist.appendChild(row);
    }

    this.xraySection.append(xrayHead, this.xraySublist);

    // 2d. Mechanical Actuators
    const actuatorsSection = document.createElement('section');
    actuatorsSection.className = 'rb-section';
    actuatorsSection.innerHTML = `
      <div class="rb-section-head">
        <span class="rb-section-label">Mechanical Actuators</span>
      </div>
    `;

    const actuatorList = document.createElement('div');
    actuatorList.className = 'rb-toggle-list';

    this.drsBtn = this.createActuatorRow(actuatorList, 'DRS Flap', 'drs', () => {
      this.engine.setDrsOpen(!this.currentState.drsOpen);
    });
    this.engineCoverBtn = this.createActuatorRow(actuatorList, 'Engine Cover Hatch', 'engine-cover', () => {
      this.engine.setEngineCoverOpen(!this.currentState.engineCoverOpen);
    });
    this.noseConeBtn = this.createActuatorRow(actuatorList, 'Nose Cone', 'nose-cone', () => {
      this.engine.setNoseDetached(!this.currentState.noseDetached);
    });
    this.wheelSpinBtn = this.createActuatorRow(actuatorList, 'Wheel Spin', 'wheel-spin', () => {
      this.engine.setWheelSpin(!this.currentState.wheelSpinEnabled);
    });

    // Steering Sweep slider
    const steerRow = document.createElement('div');
    steerRow.className = 'rb-slider-row';
    steerRow.style.marginTop = '4px';

    const steerHead = document.createElement('div');
    steerHead.className = 'rb-section-head';
    const steerLabel = document.createElement('span');
    steerLabel.className = 'rb-toggle-name';
    steerLabel.textContent = 'Steering Sweep';
    this.steerValueEl = document.createElement('span');
    this.steerValueEl.className = 'rb-section-value';
    this.steerValueEl.style.cursor = 'pointer';
    this.steerValueEl.title = 'Click to center steering (0°)';
    this.steerValueEl.textContent = '0°';
    this.steerValueEl.addEventListener('click', () => {
      this.engine.setSteerSweep(0);
    });
    steerHead.append(steerLabel, this.steerValueEl);

    this.steerSlider = document.createElement('input');
    this.steerSlider.type = 'range';
    this.steerSlider.className = 'rb-range';
    this.steerSlider.dataset.actuator = 'steer-sweep';
    this.steerSlider.min = '-25';
    this.steerSlider.max = '25';
    this.steerSlider.step = '1';
    this.steerSlider.value = '0';
    this.steerSlider.setAttribute('aria-label', 'Steering Sweep Angle');
    this.steerSlider.addEventListener('input', () => {
      this.engine.setSteerSweep(Number(this.steerSlider.value));
    });

    steerRow.append(steerHead, this.steerSlider);
    actuatorsSection.append(actuatorList, steerRow);

    inspectorBody.append(this.cameraSection, this.explodeSection, this.xraySection, actuatorsSection);
    this.inspectorEl.append(inspectorHeader, inspectorBody);
    inspectorWrap.appendChild(this.inspectorEl);
    middleRow.appendChild(inspectorWrap);

    // 3. DRIVE MODE TELEMETRY CLUSTER
    this.driveDock = document.createElement('div');
    this.driveDock.className = 'rb-drive-dock is-hidden';

    const cluster = document.createElement('section');
    cluster.className = 'rb-telemetry-cluster';
    cluster.setAttribute('aria-label', 'Drive Telemetry');

    // 3a. Horizontal F1 LED RPM Bar
    const rpmStrip = document.createElement('div');
    rpmStrip.className = 'rb-rpm-strip';

    this.rpmLedsWrap = document.createElement('div');
    this.rpmLedsWrap.className = 'rb-rpm-leds';
    for (let i = 0; i < RPM_LED_COUNT; i++) {
      const led = document.createElement('div');
      const colorClass = i < 5 ? 'is-green' : i < 10 ? 'is-red' : 'is-blue';
      led.className = `rb-rpm-led ${colorClass}`;
      this.rpmLeds.push(led);
      this.rpmLedsWrap.appendChild(led);
    }

    this.rpmReadout = document.createElement('div');
    this.rpmReadout.className = 'rb-rpm-readout';
    this.rpmReadout.innerHTML = '4,000<span>RPM</span>';
    rpmStrip.append(this.rpmLedsWrap, this.rpmReadout);

    // 3b. Main Telemetry Grid
    const telemetryGrid = document.createElement('div');
    telemetryGrid.className = 'rb-telemetry-grid';

    // Pedals + DRS
    const pedalsBlock = document.createElement('div');
    pedalsBlock.className = 'rb-pedals-block';

    const pedalsBars = document.createElement('div');
    pedalsBars.className = 'rb-pedals-bars';

    const thrCol = this.createVerticalBar('THR', 'rb-vbar-fill--throttle');
    const brkCol = this.createVerticalBar('BRK', 'rb-vbar-fill--brake');
    this.throttleFill = thrCol.fill;
    this.brakeFill = brkCol.fill;
    pedalsBars.append(thrCol.el, brkCol.el);

    this.drsBadge = document.createElement('div');
    this.drsBadge.className = 'rb-drs-badge';
    this.drsBadge.textContent = 'DRS STANDBY';

    pedalsBlock.append(pedalsBars, this.drsBadge);

    // Speed + Gear
    const speedGear = document.createElement('div');
    speedGear.className = 'rb-speed-gear';

    const speedBox = document.createElement('div');
    speedBox.className = 'rb-speed-box';
    this.speedValEl = document.createElement('div');
    this.speedValEl.className = 'rb-speed-val';
    this.speedValEl.textContent = '0';
    const speedUnit = document.createElement('div');
    speedUnit.className = 'rb-speed-unit';
    speedUnit.textContent = 'KM/H';
    speedBox.append(this.speedValEl, speedUnit);

    const gearBox = document.createElement('div');
    gearBox.className = 'rb-gear-box';
    const gearLabel = document.createElement('div');
    gearLabel.className = 'rb-gear-label';
    gearLabel.textContent = 'GEAR';
    this.gearValEl = document.createElement('div');
    this.gearValEl.className = 'rb-gear-val';
    this.gearValEl.textContent = 'N';
    gearBox.append(gearLabel, this.gearValEl);

    speedGear.append(speedBox, gearBox);

    // 2D G-Force Meter (SVG)
    const gforceBlock = document.createElement('div');
    gforceBlock.className = 'rb-gforce-block';
    gforceBlock.innerHTML = `
      <svg class="rb-gforce-svg" viewBox="0 0 78 78" aria-label="2D G-Force Meter">
        <circle cx="39" cy="39" r="34" fill="rgba(4, 7, 14, 0.72)" stroke="rgba(255,255,255,0.16)" stroke-width="1" />
        <circle cx="39" cy="39" r="22" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="1" stroke-dasharray="2 2" />
        <circle cx="39" cy="39" r="11" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="1" />
        <line x1="5" y1="39" x2="73" y2="39" stroke="rgba(255,255,255,0.12)" stroke-width="1" />
        <line x1="39" y1="5" x2="39" y2="73" stroke="rgba(255,255,255,0.12)" stroke-width="1" />
        <circle class="rb-gforce-dot" cx="39" cy="39" r="4.5" fill="#FCD700" stroke="#DC0000" stroke-width="1.5" />
      </svg>
      <div class="rb-gforce-readout">
        <span>LAT <strong data-g="lat">0.0</strong>G</span>
        <span>LON <strong data-g="lon">0.0</strong>G</span>
      </div>
    `;
    this.gDot = gforceBlock.querySelector('.rb-gforce-dot') as SVGCircleElement;
    this.gLatEl = gforceBlock.querySelector('[data-g="lat"]') as HTMLElement;
    this.gLonEl = gforceBlock.querySelector('[data-g="lon"]') as HTMLElement;

    // 4-Corner Suspension Compression
    const suspBlock = document.createElement('div');
    suspBlock.className = 'rb-susp-block';
    const suspTitle = document.createElement('div');
    suspTitle.className = 'rb-susp-title';
    suspTitle.textContent = 'SUSPENSION';

    const suspGrid = document.createElement('div');
    suspGrid.className = 'rb-susp-grid';
    for (const corner of ['FL', 'FR', 'RL', 'RR']) {
      const col = document.createElement('div');
      col.className = 'rb-susp-col';
      const track = document.createElement('div');
      track.className = 'rb-susp-track';
      const fill = document.createElement('div');
      fill.className = 'rb-susp-fill';
      track.appendChild(fill);
      const lbl = document.createElement('span');
      lbl.className = 'rb-susp-label';
      lbl.textContent = corner;
      col.append(track, lbl);
      this.suspFills.push(fill);
      suspGrid.appendChild(col);
    }
    suspBlock.append(suspTitle, suspGrid);

    telemetryGrid.append(pedalsBlock, speedGear, gforceBlock, suspBlock);
    cluster.append(rpmStrip, telemetryGrid);

    // 3c. Drive Controls Footer Strip
    const driveFooter = document.createElement('div');
    driveFooter.className = 'rb-drive-footer';

    const driveActions = document.createElement('div');
    driveActions.className = 'rb-drive-actions';

    const driveCams = document.createElement('div');
    driveCams.className = 'rb-drive-cams';
    for (const cam of DRIVE_CAMERAS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'rb-btn';
      btn.dataset.driveCamera = cam.id;
      btn.textContent = cam.label;
      btn.addEventListener('click', () => {
        this.engine.setDriveCamera(cam.id);
      });
      this.driveCamButtons.set(cam.id, btn);
      driveCams.appendChild(btn);
    }

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'rb-btn rb-btn--danger';
    resetBtn.dataset.action = 'reset';
    resetBtn.textContent = 'RESET CAR';
    resetBtn.addEventListener('click', () => {
      this.engine.resetVehicle();
    });

    driveActions.append(driveCams, resetBtn);

    const keybinds = document.createElement('div');
    keybinds.className = 'rb-keybinds';
    keybinds.innerHTML = `
      <span><kbd>WASD/Arrows</kbd>Drive</span>
      <span><kbd>Space</kbd>Brake</span>
      <span><kbd>E</kbd>DRS</span>
      <span><kbd>C</kbd>Cam</span>
      <span><kbd>R</kbd>Reset</span>
    `;

    driveFooter.append(driveActions, keybinds);
    this.driveDock.append(cluster, driveFooter);

    this.root.append(topbar, middleRow, this.driveDock);
    this.container.appendChild(this.root);

    // Subscribe to engine state & telemetry
    this.unsubState = this.engine.onStateChange((state) => {
      this.syncState(state);
    });
    this.unsubTelemetry = this.engine.onTelemetry((telemetry) => {
      this.updateTelemetry(telemetry);
    });

    // Apply initial state
    this.syncState(this.currentState);
  }

  private createActuatorRow(
    parent: HTMLElement,
    label: string,
    actuatorKey: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const row = document.createElement('div');
    row.className = 'rb-toggle-row';
    const name = document.createElement('span');
    name.className = 'rb-toggle-name';
    name.textContent = label;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rb-switch-btn';
    btn.dataset.actuator = actuatorKey;
    btn.addEventListener('click', onClick);
    row.append(name, btn);
    parent.appendChild(row);
    return btn;
  }

  private createVerticalBar(
    label: string,
    fillClass: string,
  ): { el: HTMLDivElement; fill: HTMLDivElement } {
    const col = document.createElement('div');
    col.className = 'rb-vbar-col';
    const track = document.createElement('div');
    track.className = 'rb-vbar-track';
    const fill = document.createElement('div');
    fill.className = `rb-vbar-fill ${fillClass}`;
    track.appendChild(fill);
    const lbl = document.createElement('span');
    lbl.className = 'rb-vbar-label';
    lbl.textContent = label;
    col.append(track, lbl);
    return { el: col, fill };
  }

  private setInspectorCollapsed(collapsed: boolean): void {
    this.inspectorCollapsed = collapsed;
    this.inspectorEl.classList.toggle('is-collapsed', collapsed);
    this.collapseBtn.textContent = collapsed ? 'OPEN' : 'HIDE';
  }

  private updateXrayListVisibility(): void {
    const show = this.xrayListExpanded || this.currentState.mode === 'xray';
    this.xraySublist.classList.toggle('is-collapsed', !show);
    this.xrayExpandBtn.textContent = show ? '▾' : '▸';
  }

  private updateRendererBadge(rendererType: RendererType): void {
    this.rendererPill.dataset.renderer = rendererType;
    this.rendererText.textContent = rendererType.toUpperCase();
  }

  private syncState(state: EngineState): void {
    const prevMode = this.currentState.mode;
    this.currentState = state;

    // Renderer status
    this.updateRendererBadge(state.rendererType);

    // Mode tabs
    for (const [mode, btn] of this.modeButtons) {
      btn.classList.toggle('is-active', mode === state.mode);
    }

    // Drive telemetry dock visibility
    const isDrive = state.mode === 'drive';
    this.driveDock.classList.toggle('is-hidden', !isDrive);

    // Auto-collapse inspector when entering drive mode (unless user manually toggled in this mode)
    if (prevMode !== state.mode) {
      this.userToggledInspector = false;
      if (isDrive) {
        this.setInspectorCollapsed(true);
      } else {
        this.setInspectorCollapsed(false);
      }
    } else if (!this.userToggledInspector && isDrive && !this.inspectorCollapsed) {
      this.setInspectorCollapsed(true);
    }

    // Camera presets
    this.cameraSection.style.display = isDrive ? 'none' : '';
    for (const [preset, btn] of this.cameraButtons) {
      btn.classList.toggle('is-active', preset === state.cameraPreset);
    }

    // Drive camera switcher
    for (const [preset, btn] of this.driveCamButtons) {
      btn.classList.toggle('is-active', preset === state.driveCamera);
    }

    // Exploded view slider & highlights
    const explodePct = Math.round(clamp(state.explodeAmount, 0, 1) * 100);
    this.explodeSlider.value = String(explodePct);
    this.explodeValueEl.textContent = `${explodePct}%`;
    this.explodeSection.classList.toggle('is-highlighted', state.mode === 'exploded');
    for (const [pct, btn] of this.explodeQuickBtns) {
      btn.classList.toggle('is-active', Math.abs(explodePct - pct) <= 1);
    }

    // X-Ray section & subsystem cutaways
    this.xraySection.classList.toggle('is-highlighted-cyan', state.mode === 'xray' || state.xrayEnabled);
    this.xrayMasterBtn.textContent = state.xrayEnabled ? 'ACTIVE' : 'OFF';
    this.xrayMasterBtn.classList.toggle('is-on-cyan', state.xrayEnabled);
    this.updateXrayListVisibility();

    for (const sub of SUBSYSTEMS) {
      const visBtn = this.subsystemVisBtns.get(sub.id);
      const isoBtn = this.subsystemIsoBtns.get(sub.id);
      const isVisible = state.visibility[sub.id];
      const isIsolated = state.isolatedSubsystem === sub.id;

      if (visBtn) {
        visBtn.textContent = isVisible ? 'SHOWN' : 'HIDDEN';
        visBtn.classList.toggle('is-on-cyan', isVisible);
      }
      if (isoBtn) {
        isoBtn.classList.toggle('is-active', isIsolated);
      }
    }

    // Mechanical Actuators
    this.drsBtn.textContent = state.drsOpen ? 'OPEN' : 'CLOSED';
    this.drsBtn.classList.toggle('is-on', state.drsOpen);

    this.engineCoverBtn.textContent = state.engineCoverOpen ? 'OPEN' : 'CLOSED';
    this.engineCoverBtn.classList.toggle('is-on', state.engineCoverOpen);

    this.noseConeBtn.textContent = state.noseDetached ? 'DETACHED' : 'ATTACHED';
    this.noseConeBtn.classList.toggle('is-on-red', state.noseDetached);

    this.wheelSpinBtn.textContent = state.wheelSpinEnabled ? 'SPINNING' : 'STATIC';
    this.wheelSpinBtn.classList.toggle('is-on', state.wheelSpinEnabled);

    const steerDeg = Math.round(clamp(state.steerSweepDeg, -25, 25));
    this.steerSlider.value = String(steerDeg);
    this.steerValueEl.textContent = `${steerDeg > 0 ? '+' : ''}${steerDeg}°`;
  }

  public updateTelemetry(telemetry: VehicleTelemetry | EngineTelemetry): void {
    // Topbar FPS & renderer
    const fps = Number.isFinite(telemetry.fps) ? Math.round(telemetry.fps) : 0;
    this.fpsVal.textContent = String(fps);

    if (isEngineTelemetry(telemetry) && telemetry.rendererType) {
      this.updateRendererBadge(telemetry.rendererType);
    } else if (telemetry.rendererBackend) {
      this.updateRendererBadge(telemetry.rendererBackend === 'WebGPU' ? 'WebGPU' : 'WebGL2');
    }

    // Speed & Gear
    const speed = Math.round(Math.max(0, telemetry.speedKmh));
    this.speedValEl.textContent = String(speed);
    this.gearValEl.textContent =
      telemetry.gear < 0 ? 'R' : telemetry.gear === 0 ? 'N' : String(telemetry.gear);

    // RPM LED Bar (4,000 - 13,500 RPM)
    const rpm = clamp(telemetry.rpm, 0, RPM_MAX);
    const rpmNorm = clamp((rpm - RPM_MIN) / (RPM_MAX - RPM_MIN), 0, 1);
    const litCount = Math.round(rpmNorm * RPM_LED_COUNT);
    for (let i = 0; i < RPM_LED_COUNT; i++) {
      this.rpmLeds[i].classList.toggle('is-lit', i < litCount);
    }
    this.rpmLedsWrap.classList.toggle('is-shift-flash', rpm >= 12750);
    this.rpmReadout.innerHTML = `${Math.round(rpm).toLocaleString()}<span>RPM</span>`;

    // Throttle & Brake bars
    const throttlePct = clamp(telemetry.throttle, 0, 1) * 100;
    const brakePct = clamp(telemetry.brake, 0, 1) * 100;
    this.throttleFill.style.height = `${throttlePct.toFixed(1)}%`;
    this.brakeFill.style.height = `${brakePct.toFixed(1)}%`;

    // DRS Active Badge
    this.drsBadge.classList.toggle('is-active', telemetry.drsActive);
    this.drsBadge.textContent = telemetry.drsActive ? 'DRS ACTIVE' : 'DRS STANDBY';

    // 2D G-Force Meter
    const gLat = Number.isFinite(telemetry.gLat) ? telemetry.gLat : 0;
    const gLongRaw = isEngineTelemetry(telemetry) && typeof telemetry.gLong === 'number'
      ? telemetry.gLong
      : telemetry.gLon;
    const gLong = Number.isFinite(gLongRaw) ? gLongRaw : 0;

    let nx = gLat / GFORCE_MAX;
    let ny = -gLong / GFORCE_MAX;
    const mag = Math.hypot(nx, ny);
    if (mag > 1) {
      nx /= mag;
      ny /= mag;
    }
    this.gDot.setAttribute('cx', (GFORCE_CENTER + nx * GFORCE_RADIUS).toFixed(1));
    this.gDot.setAttribute('cy', (GFORCE_CENTER + ny * GFORCE_RADIUS).toFixed(1));
    this.gLatEl.textContent = `${gLat >= 0 ? '+' : ''}${gLat.toFixed(1)}`;
    this.gLonEl.textContent = `${gLong >= 0 ? '+' : ''}${gLong.toFixed(1)}`;

    // 4-Corner Suspension Compression
    const susp = isEngineTelemetry(telemetry) && Array.isArray(telemetry.suspension)
      ? telemetry.suspension
      : [0.25, 0.25, 0.25, 0.25];
    for (let i = 0; i < 4; i++) {
      const val = clamp(susp[i] ?? 0, 0, 1);
      const fill = this.suspFills[i];
      fill.style.height = `${(val * 100).toFixed(1)}%`;
      fill.classList.toggle('is-heavy', val >= 0.65 && val < 0.88);
      fill.classList.toggle('is-max', val >= 0.88);
    }
  }

  public destroy(): void {
    this.unsubState();
    this.unsubTelemetry();
    if (this.root.parentNode === this.container) {
      this.container.removeChild(this.root);
    }
  }
}
