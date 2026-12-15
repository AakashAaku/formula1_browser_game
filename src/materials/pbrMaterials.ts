import * as THREE from 'three';
import type { LiveryDecalMaterials, VehicleMaterials } from '../types/vehicle';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas context for procedural PBR texture.');
  }
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  options: {
    colorSpace?: THREE.ColorSpace;
    repeatX?: number;
    repeatY?: number;
    wrap?: boolean;
  } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.colorSpace ?? THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (options.wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates 2x2 twill carbon-fiber albedo, bump, and roughness maps.
 */
function createCarbonFiberTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const [albedoCanvas, aCtx] = createCanvas(size, size);
  const [bumpCanvas, bCtx] = createCanvas(size, size);
  const [roughCanvas, rCtx] = createCanvas(size, size);

  const cell = 16; // 16px per weave strand
  aCtx.fillStyle = '#12151b';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#606060';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#888888';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const ix = x / cell;
      const iy = y / cell;
      // 2x2 twill pattern: (ix + iy) % 4 < 2 => horizontal strand on top, else vertical
      const horiz = (ix + iy) % 4 < 2;

      const gradA = horiz
        ? aCtx.createLinearGradient(x, y, x + cell, y)
        : aCtx.createLinearGradient(x, y, x, y + cell);
      if (horiz) {
        gradA.addColorStop(0, '#14171e');
        gradA.addColorStop(0.5, '#2b303c');
        gradA.addColorStop(1, '#14171e');
      } else {
        gradA.addColorStop(0, '#0f1217');
        gradA.addColorStop(0.5, '#212630');
        gradA.addColorStop(1, '#0f1217');
      }
      aCtx.fillStyle = gradA;
      aCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

      // Subtle fiber micro-lines
      aCtx.strokeStyle = 'rgba(255,255,255,0.04)';
      aCtx.lineWidth = 1;
      for (let s = 3; s < cell - 2; s += 3) {
        aCtx.beginPath();
        if (horiz) {
          aCtx.moveTo(x + 1, y + s);
          aCtx.lineTo(x + cell - 1, y + s);
        } else {
          aCtx.moveTo(x + s, y + 1);
          aCtx.lineTo(x + s, y + cell - 1);
        }
        aCtx.stroke();
      }

      // Bump height
      const gradB = horiz
        ? bCtx.createLinearGradient(x, y, x + cell, y)
        : bCtx.createLinearGradient(x, y, x, y + cell);
      gradB.addColorStop(0, '#454545');
      gradB.addColorStop(0.5, '#d8d8d8');
      gradB.addColorStop(1, '#454545');
      bCtx.fillStyle = gradB;
      bCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);

      // Roughness variation (anisotropic sheen feel)
      rCtx.fillStyle = horiz ? '#585858' : '#7c7c7c';
      rCtx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
    }
  }

  return {
    map: configureTexture(albedoCanvas, { wrap: true, repeatX: 12, repeatY: 12 }),
    bumpMap: configureTexture(bumpCanvas, {
      colorSpace: THREE.NoColorSpace,
      wrap: true,
      repeatX: 12,
      repeatY: 12,
    }),
    roughnessMap: configureTexture(roughCanvas, {
      colorSpace: THREE.NoColorSpace,
      wrap: true,
      repeatX: 12,
      repeatY: 12,
    }),
  };
}

/**
 * Generates brushed metal streaks for titanium and aluminum parts.
 */
function createBrushedMetalTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#9aa0aa';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const shade = 135 + Math.floor(Math.sin(y * 1.7) * 14 + (Math.cos(y * 5.3) * 10));
    ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 8})`;
    ctx.fillRect(0, y, 256, 1);
  }
  return configureTexture(canvas, { wrap: true, repeatX: 4, repeatY: 4 });
}

/**
 * Heat-tinted Inconel / titanium exhaust gradient texture.
 */
function createHeatTintedExhaustTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 128);
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0.0, '#b5a48b');
  grad.addColorStop(0.25, '#9d7448');
  grad.addColorStop(0.5, '#6b5374');
  grad.addColorStop(0.75, '#4c658a');
  grad.addColorStop(1.0, '#7c6a58');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 128);

  // Weld seams
  ctx.strokeStyle = 'rgba(30, 20, 15, 0.35)';
  ctx.lineWidth = 3;
  for (let x = 64; x < 512; x += 96) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  return configureTexture(canvas, { wrap: true, repeatX: 2, repeatY: 1 });
}

/**
 * Procedural radiator / intercooler fin core texture.
 */
function createRadiatorCoreTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 8) {
    ctx.fillStyle = '#8b939e';
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = '#474e59';
    for (let x = 0; x < 256; x += 6) {
      ctx.fillRect(x, y + 2, 2, 6);
    }
  }
  return configureTexture(canvas, { wrap: true, repeatX: 3, repeatY: 3 });
}

/**
 * Procedural F1 slick tire tread texture (subtle rubber grain + mold seam).
 */
function createTireTreadTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512, 512);
  const [bCanvas, bCtx] = createCanvas(512, 512);

  ctx.fillStyle = '#17181c';
  ctx.fillRect(0, 0, 512, 512);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 512, 512);

  // Subtle circumferential rubber scrubbing bands
  for (let x = 0; x < 512; x += 2) {
    const v = 20 + Math.floor(Math.sin(x * 0.12) * 4 + Math.cos(x * 0.45) * 3);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, 0, 2, 512);
    const bv = 120 + Math.floor(Math.sin(x * 0.3) * 14);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, 0, 2, 512);
  }

  // Slight darker center wear band
  const centerGrad = ctx.createLinearGradient(0, 0, 512, 0);
  centerGrad.addColorStop(0, 'rgba(0,0,0,0.22)');
  centerGrad.addColorStop(0.2, 'rgba(255,255,255,0.03)');
  centerGrad.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  centerGrad.addColorStop(0.8, 'rgba(255,255,255,0.03)');
  centerGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = centerGrad;
  ctx.fillRect(0, 0, 512, 512);

  return {
    map: configureTexture(canvas, { wrap: true, repeatX: 1, repeatY: 2 }),
    bumpMap: configureTexture(bCanvas, {
      colorSpace: THREE.NoColorSpace,
      wrap: true,
      repeatX: 1,
      repeatY: 2,
    }),
  };
}

/**
 * Procedural Pirelli P-Zero Medium (Yellow) tire sidewall radial texture.
 * Mapped cleanly onto a planar circular ring / cylinder cap.
 */
function createTireSidewallTexture(): THREE.CanvasTexture {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = '#15171b';
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric sidewall molding rings
  for (let r = 300; r <= 490; r += 18) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Pirelli Yellow curved arc segments (top-right and bottom-left)
  const yellow = '#FFD200';
  const ringR = 415;
  ctx.strokeStyle = yellow;
  ctx.lineWidth = 22;
  ctx.lineCap = 'butt';

  // Two long yellow sidewall stripes leaving gaps for PIRELLI & P ZERO
  ctx.beginPath();
  ctx.arc(cx, cy, ringR, -Math.PI * 0.28, Math.PI * 0.28);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, ringR, Math.PI * 0.72, Math.PI * 1.28);
  ctx.stroke();

  // Helper to draw curved text along circle
  const drawArcText = (text: string, radius: number, startAngle: number, step: number) => {
    ctx.save();
    ctx.fillStyle = yellow;
    ctx.font = '900 44px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const total = (text.length - 1) * step;
    for (let i = 0; i < text.length; i++) {
      const angle = startAngle - total / 2 + i * step;
      ctx.save();
      ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.rotate(angle + Math.PI / 2);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  drawArcText('PIRELLI', 415, -Math.PI / 2, 0.088);
  drawArcText('P ZERO', 415, Math.PI / 2, 0.095);

  // Inner red rim accent ring (matches RB20 wheel cover red outer lip in reference image)
  ctx.beginPath();
  ctx.arc(cx, cy, 318, 0, Math.PI * 2);
  ctx.strokeStyle = '#DC0000';
  ctx.lineWidth = 14;
  ctx.stroke();

  return configureTexture(canvas);
}

/**
 * Procedural carbon-ceramic cross-drilled F1 brake disc texture.
 */
function createBrakeDiscTexture(): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = '#2d3038';
  ctx.fillRect(0, 0, size, size);

  // Concentric wear grooves
  for (let r = 110; r < 245; r += 3) {
    const shade = 44 + (r % 9) * 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Cross-drilled ventilation holes
  ctx.fillStyle = '#0c0d10';
  const spokes = 24;
  for (let i = 0; i < spokes; i++) {
    const baseAngle = (i / spokes) * Math.PI * 2;
    for (let j = 0; j < 4; j++) {
      const r = 135 + j * 28;
      const a = baseAngle + j * 0.055;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Inner bell hat
  ctx.beginPath();
  ctx.arc(cx, cy, 102, 0, Math.PI * 2);
  ctx.fillStyle = '#474c56';
  ctx.fill();

  return configureTexture(canvas);
}

/**
 * Procedural F1 steering wheel OLED telemetry screen texture.
 */
function createSteeringScreenTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 256);

  ctx.fillStyle = '#070a10';
  ctx.fillRect(0, 0, 512, 256);

  // Top RPM shift lights
  const ledColors = [
    '#00e676', '#00e676', '#00e676', '#00e676', '#00e676',
    '#ff1744', '#ff1744', '#ff1744', '#ff1744', '#ff1744',
    '#2979ff', '#2979ff', '#2979ff', '#2979ff', '#2979ff',
  ];
  for (let i = 0; i < 15; i++) {
    ctx.fillStyle = ledColors[i];
    ctx.beginPath();
    ctx.arc(36 + i * 31.5, 22, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Border boxes
  ctx.strokeStyle = '#1e2c44';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 42, 488, 202);

  // Center gear readout
  ctx.fillStyle = '#fcd700';
  ctx.font = '900 118px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('7', 256, 136);

  // Left metrics (Speed / Delta)
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7aa2f7';
  ctx.font = '700 20px monospace';
  ctx.fillText('KM/H', 26, 72);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px monospace';
  ctx.fillText('318', 26, 114);

  ctx.fillStyle = '#00e676';
  ctx.font = '700 28px monospace';
  ctx.fillText('-0.24', 26, 172);

  ctx.fillStyle = '#9aa5ce';
  ctx.font = '700 18px monospace';
  ctx.fillText('ERS 84%', 26, 220);

  // Right metrics (DRS / BBAL / TYRE)
  ctx.textAlign = 'right';
  ctx.fillStyle = '#00e676';
  ctx.font = '800 24px monospace';
  ctx.fillText('DRS RDY', 486, 74);

  ctx.fillStyle = '#ff9e64';
  ctx.font = '700 22px monospace';
  ctx.fillText('BB 56.5%', 486, 118);

  ctx.fillStyle = '#e0af68';
  ctx.font = '700 22px monospace';
  ctx.fillText('T 98°C', 486, 162);

  ctx.fillStyle = '#f7768e';
  ctx.font = '700 18px monospace';
  ctx.fillText('STRAT 5', 486, 220);

  return configureTexture(canvas);
}

/**
 * Creates a transparent decal material with polygonOffset to prevent Z-fighting.
 */
function makeDecalMaterial(canvas: HTMLCanvasElement, roughness = 0.35): THREE.MeshStandardMaterial {
  const map = configureTexture(canvas);
  return new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    alphaTest: 0.04,
    roughness,
    metalness: 0.08,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function createLiveryDecals(): LiveryDecalMaterials {
  // 1. ORACLE (crisp white sidepod wordmark)
  const [oracleC, oracleCtx] = createCanvas(1024, 256);
  oracleCtx.clearRect(0, 0, 1024, 256);
  oracleCtx.fillStyle = '#F4F7FC';
  oracleCtx.font = '700 154px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  oracleCtx.textAlign = 'center';
  oracleCtx.textBaseline = 'middle';
  oracleCtx.fillText('ORACLE', 512, 134);

  // 2. BYBIT (rear wing / front wing bold wordmark with yellow I bar)
  const [bybitC, bybitCtx] = createCanvas(1024, 256);
  bybitCtx.clearRect(0, 0, 1024, 256);
  bybitCtx.font = '900 165px "Arial Black", Impact, sans-serif';
  bybitCtx.textBaseline = 'middle';
  bybitCtx.textAlign = 'left';
  bybitCtx.fillStyle = '#FFFFFF';
  bybitCtx.fillText('BYB', 150, 136);
  bybitCtx.fillStyle = '#FCD700';
  bybitCtx.fillRect(610, 52, 34, 152);
  bybitCtx.fillStyle = '#FFFFFF';
  bybitCtx.fillText('T', 666, 136);

  // 3. BYBIT compact (cockpit & front wing)
  const [bybitSmallC, bsCtx] = createCanvas(512, 160);
  bsCtx.clearRect(0, 0, 512, 160);
  bsCtx.font = '900 96px "Arial Black", Impact, sans-serif';
  bsCtx.textBaseline = 'middle';
  bsCtx.fillStyle = '#FFFFFF';
  bsCtx.fillText('BYB', 65, 84);
  bsCtx.fillStyle = '#FCD700';
  bsCtx.fillRect(326, 36, 20, 92);
  bsCtx.fillStyle = '#FFFFFF';
  bsCtx.fillText('T', 358, 84);

  // 4. Mobil 1 (endplate logo)
  const [mobilC, mobilCtx] = createCanvas(512, 160);
  mobilCtx.clearRect(0, 0, 512, 160);
  mobilCtx.fillStyle = '#FFFFFF';
  mobilCtx.font = 'italic 800 84px "Segoe UI", Arial, sans-serif';
  mobilCtx.textAlign = 'left';
  mobilCtx.textBaseline = 'middle';
  mobilCtx.fillText('Mobil', 36, 82);
  mobilCtx.strokeStyle = '#FFFFFF';
  mobilCtx.lineWidth = 6;
  mobilCtx.strokeRect(334, 30, 112, 100);
  mobilCtx.fillStyle = '#DC0000';
  mobilCtx.font = 'italic 900 86px "Arial Black", sans-serif';
  mobilCtx.textAlign = 'center';
  mobilCtx.fillText('1', 390, 84);

  // 5. RAUCH (yellow oval badge on floor/bargeboard)
  const [rauchC, rauchCtx] = createCanvas(512, 220);
  rauchCtx.clearRect(0, 0, 512, 220);
  rauchCtx.fillStyle = '#FCD700';
  rauchCtx.strokeStyle = '#DC0000';
  rauchCtx.lineWidth = 10;
  rauchCtx.beginPath();
  rauchCtx.ellipse(256, 110, 224, 86, 0, 0, Math.PI * 2);
  rauchCtx.fill();
  rauchCtx.stroke();
  rauchCtx.fillStyle = '#DC0000';
  rauchCtx.font = '900 92px "Arial Black", sans-serif';
  rauchCtx.textAlign = 'center';
  rauchCtx.textBaseline = 'middle';
  rauchCtx.fillText('RAUCH', 256, 114);

  // 6. ROKT (cockpit side)
  const [roktC, roktCtx] = createCanvas(512, 160);
  roktCtx.clearRect(0, 0, 512, 160);
  roktCtx.fillStyle = '#FFFFFF';
  roktCtx.font = '800 96px "Segoe UI", Arial, sans-serif';
  roktCtx.textAlign = 'center';
  roktCtx.textBaseline = 'middle';
  roktCtx.fillText('ROKT', 256, 84);

  // 7. Red Bull text (rear engine cover)
  const [rbTextC, rbCtx] = createCanvas(512, 160);
  rbCtx.clearRect(0, 0, 512, 160);
  rbCtx.fillStyle = '#E10600';
  rbCtx.font = '900 92px "Arial Black", Impact, sans-serif';
  rbCtx.textAlign = 'center';
  rbCtx.textBaseline = 'middle';
  rbCtx.fillText('Red Bull', 256, 84);

  // 8. Charging Red Bull silhouette with yellow sun disc
  const [bullC, bullCtx] = createCanvas(1024, 512);
  bullCtx.clearRect(0, 0, 1024, 512);
  // Yellow sun backdrop
  bullCtx.fillStyle = '#FCD700';
  bullCtx.beginPath();
  bullCtx.arc(410, 265, 195, 0, Math.PI * 2);
  bullCtx.fill();

  // Stylized charging bull silhouette (facing left/forward)
  bullCtx.save();
  bullCtx.fillStyle = '#DC0000';
  bullCtx.strokeStyle = '#FCD700';
  bullCtx.lineWidth = 10;
  bullCtx.lineJoin = 'round';
  bullCtx.beginPath();
  // Head & horns charging forward-left
  bullCtx.moveTo(125, 290);
  bullCtx.quadraticCurveTo(165, 235, 240, 230);
  // Horn sweep
  bullCtx.lineTo(155, 185);
  bullCtx.quadraticCurveTo(215, 185, 285, 210);
  // Muscular shoulder & hump
  bullCtx.quadraticCurveTo(365, 130, 515, 150);
  // Back & hindquarters
  bullCtx.quadraticCurveTo(660, 165, 765, 220);
  // Whipping tail
  bullCtx.quadraticCurveTo(845, 180, 900, 240);
  bullCtx.quadraticCurveTo(845, 225, 785, 255);
  // Rear legs kicking back
  bullCtx.lineTo(860, 385);
  bullCtx.lineTo(790, 395);
  bullCtx.lineTo(705, 315);
  bullCtx.lineTo(745, 420);
  bullCtx.lineTo(680, 420);
  bullCtx.lineTo(615, 325);
  // Belly
  bullCtx.quadraticCurveTo(490, 330, 415, 315);
  // Front legs lunging
  bullCtx.lineTo(440, 435);
  bullCtx.lineTo(375, 435);
  bullCtx.lineTo(325, 335);
  bullCtx.lineTo(255, 415);
  bullCtx.lineTo(195, 405);
  bullCtx.lineTo(255, 310);
  // Snout
  bullCtx.quadraticCurveTo(175, 325, 125, 290);
  bullCtx.closePath();
  bullCtx.fill();
  bullCtx.stroke();
  bullCtx.restore();

  // 9. Driver Number #1 (bold crimson italic with white trim)
  const [numC, numCtx] = createCanvas(256, 256);
  numCtx.clearRect(0, 0, 256, 256);
  numCtx.font = 'italic 900 200px "Arial Black", Impact, sans-serif';
  numCtx.textAlign = 'center';
  numCtx.textBaseline = 'middle';
  numCtx.lineWidth = 10;
  numCtx.strokeStyle = '#FFFFFF';
  numCtx.strokeText('1', 128, 138);
  numCtx.fillStyle = '#E10600';
  numCtx.fillText('1', 128, 138);

  // 10. TAG Heuer shield
  const [tagC, tagCtx] = createCanvas(256, 256);
  tagCtx.clearRect(0, 0, 256, 256);
  tagCtx.fillStyle = '#008751';
  tagCtx.fillRect(28, 28, 200, 96);
  tagCtx.fillStyle = '#DC0000';
  tagCtx.beginPath();
  tagCtx.moveTo(28, 124);
  tagCtx.lineTo(228, 124);
  tagCtx.lineTo(228, 180);
  tagCtx.lineTo(128, 228);
  tagCtx.lineTo(28, 180);
  tagCtx.closePath();
  tagCtx.fill();
  tagCtx.fillStyle = '#FFFFFF';
  tagCtx.font = '900 62px "Arial Black", sans-serif';
  tagCtx.textAlign = 'center';
  tagCtx.textBaseline = 'middle';
  tagCtx.fillText('TAG', 128, 78);
  tagCtx.font = '800 36px Arial, sans-serif';
  tagCtx.fillText('HEUER', 128, 165);

  // 11. Claro (front wing inner endplate)
  const [claroC, claroCtx] = createCanvas(512, 160);
  claroCtx.clearRect(0, 0, 512, 160);
  claroCtx.fillStyle = '#FFFFFF';
  claroCtx.font = '800 92px "Segoe UI", Arial, sans-serif';
  claroCtx.textAlign = 'center';
  claroCtx.textBaseline = 'middle';
  claroCtx.fillText('Claro', 240, 88);
  claroCtx.strokeStyle = '#FFFFFF';
  claroCtx.lineWidth = 8;
  for (let i = 0; i < 3; i++) {
    const a = -0.7 + i * 0.5;
    claroCtx.beginPath();
    claroCtx.moveTo(390 + Math.cos(a) * 18, 62 + Math.sin(a) * 18);
    claroCtx.lineTo(390 + Math.cos(a) * 44, 62 + Math.sin(a) * 44);
    claroCtx.stroke();
  }

  return {
    oracle: makeDecalMaterial(oracleC, 0.3),
    bybit: makeDecalMaterial(bybitC, 0.3),
    bybitCompact: makeDecalMaterial(bybitSmallC, 0.3),
    mobil1: makeDecalMaterial(mobilC, 0.3),
    rauch: makeDecalMaterial(rauchC, 0.25),
    rokt: makeDecalMaterial(roktC, 0.3),
    redBullText: makeDecalMaterial(rbTextC, 0.3),
    bullSilhouette: makeDecalMaterial(bullC, 0.35),
    driverNumber1: makeDecalMaterial(numC, 0.3),
    tagHeuer: makeDecalMaterial(tagC, 0.3),
    claro: makeDecalMaterial(claroC, 0.3),
  };
}

/**
 * Helper to create a translucent glowing X-Ray cutaway material.
 */
export function createXrayMaterial(colorHex = 0x2ec4ff): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.32,
    roughness: 0.15,
    metalness: 0.05,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Builds the complete procedural PBR material & texture library for the Red Bull F1 car.
 */
export function createVehicleMaterials(): VehicleMaterials {
  const carbonTex = createCarbonFiberTextures();
  const brushedTex = createBrushedMetalTexture();
  const exhaustTex = createHeatTintedExhaustTexture();
  const radiatorTex = createRadiatorCoreTexture();
  const treadTex = createTireTreadTexture();
  const sidewallTex = createTireSidewallTexture();
  const brakeDiscTex = createBrakeDiscTexture();
  const screenTex = createSteeringScreenTexture();
  const decals = createLiveryDecals();

  const navyPaint = new THREE.MeshPhysicalMaterial({
    color: 0x0d1b38,
    roughness: 0.42,
    metalness: 0.22,
    clearcoat: 0.28,
    clearcoatRoughness: 0.45,
  });

  const navyGloss = new THREE.MeshPhysicalMaterial({
    color: 0x0b1730,
    roughness: 0.22,
    metalness: 0.28,
    clearcoat: 0.75,
    clearcoatRoughness: 0.15,
  });

  const redBullYellow = new THREE.MeshPhysicalMaterial({
    color: 0xfcd700,
    roughness: 0.32,
    metalness: 0.08,
    clearcoat: 0.4,
    clearcoatRoughness: 0.28,
  });

  const redBullRed = new THREE.MeshPhysicalMaterial({
    color: 0xdc0000,
    roughness: 0.3,
    metalness: 0.12,
    clearcoat: 0.45,
    clearcoatRoughness: 0.24,
  });

  const whitePaint = new THREE.MeshStandardMaterial({
    color: 0xf2f5fa,
    roughness: 0.35,
    metalness: 0.05,
  });

  const carbonWeave = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: carbonTex.map,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.008,
    roughnessMap: carbonTex.roughnessMap,
    roughness: 0.45,
    metalness: 0.18,
    clearcoat: 0.42,
    clearcoatRoughness: 0.3,
  });

  const carbonMatte = new THREE.MeshStandardMaterial({
    color: 0xc8ced8,
    map: carbonTex.map,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.01,
    roughness: 0.68,
    metalness: 0.12,
  });

  const carbonGloss = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: carbonTex.map,
    bumpMap: carbonTex.bumpMap,
    bumpScale: 0.006,
    roughness: 0.25,
    metalness: 0.22,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });

  const kevlarGold = new THREE.MeshStandardMaterial({
    color: 0xd9a738,
    roughness: 0.32,
    metalness: 0.78,
  });

  const brushedTitanium = new THREE.MeshStandardMaterial({
    color: 0xbac0ca,
    map: brushedTex,
    roughness: 0.34,
    metalness: 0.86,
  });

  const heatTintedExhaust = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: exhaustTex,
    roughness: 0.28,
    metalness: 0.9,
  });

  const anodizedAluminum = new THREE.MeshStandardMaterial({
    color: 0x8e95a3,
    map: brushedTex,
    roughness: 0.38,
    metalness: 0.82,
  });

  const anodizedRed = new THREE.MeshStandardMaterial({
    color: 0xdc0000,
    roughness: 0.25,
    metalness: 0.75,
  });

  const anodizedGold = new THREE.MeshStandardMaterial({
    color: 0xd4a437,
    roughness: 0.28,
    metalness: 0.82,
  });

  const chrome = new THREE.MeshStandardMaterial({
    color: 0xeaf0f8,
    roughness: 0.08,
    metalness: 0.98,
  });

  const radiatorCore = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: radiatorTex,
    roughness: 0.5,
    metalness: 0.7,
  });

  const tireTread = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: treadTex.map,
    bumpMap: treadTex.bumpMap,
    bumpScale: 0.006,
    roughness: 0.76,
    metalness: 0.04,
  });

  const tireSidewall = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: sidewallTex,
    roughness: 0.65,
    metalness: 0.04,
  });

  const brakeDisc = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: brakeDiscTex,
    roughness: 0.48,
    metalness: 0.62,
  });

  const brakeCaliper = new THREE.MeshStandardMaterial({
    color: 0xb89a52,
    roughness: 0.3,
    metalness: 0.78,
  });

  const wheelCover = new THREE.MeshPhysicalMaterial({
    color: 0x161920,
    map: carbonTex.map,
    roughness: 0.42,
    metalness: 0.24,
    clearcoat: 0.35,
    clearcoatRoughness: 0.35,
  });

  const alcantara = new THREE.MeshStandardMaterial({
    color: 0x1a1c22,
    roughness: 0.92,
    metalness: 0.02,
  });

  const harnessRed = new THREE.MeshStandardMaterial({
    color: 0xcc1111,
    roughness: 0.8,
    metalness: 0.04,
  });

  const steeringScreen = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: screenTex,
    emissive: 0xffffff,
    emissiveMap: screenTex,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.05,
  });

  const rainLight = new THREE.MeshStandardMaterial({
    color: 0xff1111,
    emissive: 0xff1818,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.1,
  });

  const statusLedGreen = new THREE.MeshStandardMaterial({
    color: 0x00ff7f,
    emissive: 0x00e676,
    emissiveIntensity: 1.8,
    roughness: 0.2,
    metalness: 0.1,
  });

  const allMaterials: THREE.Material[] = [
    navyPaint,
    navyGloss,
    redBullYellow,
    redBullRed,
    whitePaint,
    carbonWeave,
    carbonMatte,
    carbonGloss,
    kevlarGold,
    brushedTitanium,
    heatTintedExhaust,
    anodizedAluminum,
    anodizedRed,
    anodizedGold,
    chrome,
    radiatorCore,
    tireTread,
    tireSidewall,
    brakeDisc,
    brakeCaliper,
    wheelCover,
    alcantara,
    harnessRed,
    steeringScreen,
    rainLight,
    statusLedGreen,
    ...Object.values(decals),
  ];

  const allTextures: THREE.Texture[] = [
    carbonTex.map,
    carbonTex.bumpMap,
    carbonTex.roughnessMap,
    brushedTex,
    exhaustTex,
    radiatorTex,
    treadTex.map,
    treadTex.bumpMap,
    sidewallTex,
    brakeDiscTex,
    screenTex,
    ...Object.values(decals)
      .map((m) => m.map)
      .filter((t): t is THREE.Texture => Boolean(t)),
  ];

  return {
    navyPaint,
    navyGloss,
    redBullYellow,
    redBullRed,
    whitePaint,
    carbonWeave,
    carbonMatte,
    carbonGloss,
    kevlarGold,
    brushedTitanium,
    heatTintedExhaust,
    anodizedAluminum,
    anodizedRed,
    anodizedGold,
    chrome,
    radiatorCore,
    tireTread,
    tireSidewall,
    brakeDisc,
    brakeCaliper,
    wheelCover,
    alcantara,
    harnessRed,
    steeringScreen,
    rainLight,
    statusLedGreen,
    decals,
    createXrayMaterial,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
      allMaterials.forEach((m) => m.dispose());
    },
  };
}
