import * as THREE from 'three';
import { Scenario } from './types';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

export function createRunwayTexture(sc: Scenario): THREE.CanvasTexture {
  const w = 1024;
  const h = 4096;
  const [canvas, ctx] = makeCanvas(w, h);

  // Asphalt base
  ctx.fillStyle = sc.timeOfDay === 'night' ? '#232830' : '#2f343b';
  ctx.fillRect(0, 0, w, h);

  // Subtle asphalt grain
  for (let i = 0; i < 42000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const shade = 38 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Note: PlaneGeometry mapped so y=0 (top of canvas) is FAR END (-Z), y=h (bottom) is THRESHOLD (+Z)
  const pxPerM = h / sc.runwayLengthM;
  const toCanvasY = (distFromThresholdM: number) => h - distFromThresholdM * pxPerM;

  // Touchdown rubber skid marks
  const tdStart = toCanvasY(520);
  const tdEnd = toCanvasY(180);
  const gradSkid = ctx.createLinearGradient(0, tdEnd, 0, tdStart);
  gradSkid.addColorStop(0, 'rgba(10,10,12,0)');
  gradSkid.addColorStop(0.35, 'rgba(10,10,12,0.55)');
  gradSkid.addColorStop(0.75, 'rgba(12,12,14,0.38)');
  gradSkid.addColorStop(1, 'rgba(10,10,12,0)');
  ctx.fillStyle = gradSkid;
  ctx.fillRect(w * 0.24, tdStart, w * 0.19, tdEnd - tdStart);
  ctx.fillRect(w * 0.57, tdStart, w * 0.19, tdEnd - tdStart);

  // Edge solid white lines
  ctx.fillStyle = 'rgba(242,244,248,0.9)';
  ctx.fillRect(46, 0, 18, h);
  ctx.fillRect(w - 64, 0, 18, h);

  // Threshold Piano Keys (near bottom = threshold)
  const pianoBottom = toCanvasY(12);
  const pianoHeight = 52 * pxPerM;
  const keyCount = 12;
  const usableW = w - 180;
  const step = usableW / keyCount;
  for (let i = 0; i < keyCount; i++) {
    if (i === keyCount / 2 - 1 || i === keyCount / 2) continue; // center gap
    ctx.fillRect(90 + i * step + 8, pianoBottom - pianoHeight, step - 18, pianoHeight);
  }

  // Runway number stencil (e.g. "20", "27", "34", "28R")
  const rwyNum = sc.id === 'nag-bom-route' ? '27' : sc.runwayLabel.split(' ')[1] || '20';
  ctx.save();
  ctx.fillStyle = 'rgba(242,244,248,0.88)';
  ctx.font = 'bold 165px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.translate(w / 2, toCanvasY(120));
  ctx.scale(1, 1.35);
  ctx.fillText(rwyNum, 0, 0);
  ctx.restore();

  // Touchdown Zone Bars (150m, 450m, 600m)
  const tdzDists = [190, 450, 610];
  for (const d of tdzDists) {
    const cy = toCanvasY(d);
    const bh = 28 * pxPerM;
    ctx.fillRect(w * 0.16, cy - bh, 38, bh);
    ctx.fillRect(w * 0.22, cy - bh, 38, bh);
    ctx.fillRect(w * 0.78 - 38, cy - bh, 38, bh);
    ctx.fillRect(w * 0.84 - 38, cy - bh, 38, bh);
  }

  // Aiming Point big white rectangles (matching scenario.aimPointM)
  const aimY = toCanvasY(sc.aimPointM);
  const aimH = 48 * pxPerM;
  ctx.fillRect(w * 0.16, aimY - aimH / 2, 130, aimH);
  ctx.fillRect(w * 0.84 - 130, aimY - aimH / 2, 130, aimH);

  // Dashed Centerline
  const dashLen = 30 * pxPerM;
  const gapLen = 24 * pxPerM;
  for (let d = 190; d < sc.runwayLengthM - 90; d += 54) {
    const y = toCanvasY(d);
    ctx.fillRect(w / 2 - 9, y - dashLen, 18, dashLen);
  }

  // Red Target Parking Box (signature Final Approach visual!)
  const boxTopY = toCanvasY(sc.targetBoxStartM + sc.targetBoxLengthM);
  const boxBotY = toCanvasY(sc.targetBoxStartM);
  const boxH = boxBotY - boxTopY;

  ctx.fillStyle = 'rgba(220, 48, 56, 0.34)';
  ctx.fillRect(66, boxTopY, w - 132, boxH);

  // Diagonal warning hatching inside box
  ctx.save();
  ctx.beginPath();
  ctx.rect(66, boxTopY, w - 132, boxH);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 86, 86, 0.36)';
  ctx.lineWidth = 18;
  for (let x = -boxH; x < w + boxH; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x, boxTopY);
    ctx.lineTo(x + boxH, boxBotY);
    ctx.stroke();
  }
  ctx.restore();

  // Crisp glowing red box border
  ctx.strokeStyle = '#ff4b4f';
  ctx.lineWidth = 18;
  ctx.strokeRect(72, boxTopY + 6, w - 144, boxH - 12);

  // Far-end stop bar
  ctx.fillStyle = '#ff383c';
  ctx.fillRect(64, toCanvasY(sc.runwayLengthM - 15), w - 128, 18);

  // Suppress unused variable warning
  void gapLen;

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFarmlandTexture(sc: Scenario): THREE.CanvasTexture {
  const size = 1024;
  const [canvas, ctx] = makeCanvas(size, size);

  const palettes: Record<Scenario['timeOfDay'], string[]> = {
    sunset: ['#4d6235', '#5d733e', '#7c6f44', '#655c37', '#3f522d', '#8c7d49'],
    dawn: ['#476639', '#5a7846', '#797d4d', '#546b3e', '#3e5932', '#8a8652'],
    fog: ['#5b6f54', '#687b5e', '#747a5e', '#56684f', '#6f775d', '#627158'],
    night: ['#162120', '#1b2824', '#222c26', '#182223', '#131b1c', '#202822'],
  };
  const cols = palettes[sc.timeOfDay];

  ctx.fillStyle = cols[0];
  ctx.fillRect(0, 0, size, size);

  // Patchwork fields grid
  const grid = 8;
  const cell = size / grid;
  for (let gx = 0; gx < grid; gx++) {
    for (let gy = 0; gy < grid; gy++) {
      const col = cols[(gx * 5 + gy * 3 + Math.floor(Math.random() * 3)) % cols.length];
      ctx.fillStyle = col;
      ctx.fillRect(gx * cell, gy * cell, cell, cell);

      // Crop rows inside field
      const horiz = (gx + gy) % 2 === 0;
      ctx.fillStyle = sc.timeOfDay === 'night' ? 'rgba(255,255,255,0.03)' : 'rgba(255,250,210,0.06)';
      for (let r = 0; r < cell; r += 8) {
        if (horiz) ctx.fillRect(gx * cell, gy * cell + r, cell, 2);
        else ctx.fillRect(gx * cell + r, gy * cell, 2, cell);
      }

      // Field hedgerow border
      ctx.strokeStyle = sc.timeOfDay === 'night' ? 'rgba(8,12,12,0.55)' : 'rgba(32,42,20,0.38)';
      ctx.lineWidth = 3;
      ctx.strokeRect(gx * cell, gy * cell, cell, cell);
    }
  }

  // City lights on Mumbai night map
  if (sc.timeOfDay === 'night') {
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 1 + Math.random() * 2.2;
      ctx.fillStyle = Math.random() > 0.35 ? 'rgba(255,205,120,0.75)' : 'rgba(180,220,255,0.65)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createSkyGradientTexture(sc: Scenario): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(64, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  const top = '#' + sc.skyTop.toString(16).padStart(6, '0');
  const mid = '#' + sc.skyMid.toString(16).padStart(6, '0');
  const hor = '#' + sc.skyHorizon.toString(16).padStart(6, '0');
  grad.addColorStop(0.0, top);
  grad.addColorStop(0.38, mid);
  grad.addColorStop(0.55, hor);
  grad.addColorStop(0.75, hor);
  grad.addColorStop(1.0, mid);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createShadowBlobTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export function createFuselageTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);

  // Clean pearl-white upper fuselage
  ctx.fillStyle = '#f2f5f7';
  ctx.fillRect(0, 0, 1024, 512);

  // Lower silver-grey belly
  ctx.fillStyle = '#cad2d9';
  ctx.fillRect(0, 290, 1024, 222);

  // Sleek emerald + teal airline cheatline (nod to Final Approach palette!)
  ctx.fillStyle = '#0f8a5f';
  ctx.fillRect(0, 265, 1024, 18);
  ctx.fillStyle = '#14b87a';
  ctx.fillRect(0, 283, 1024, 8);
  ctx.fillStyle = '#1f2d36';
  ctx.fillRect(0, 260, 1024, 5);

  // Cabin passenger windows along both sides
  ctx.fillStyle = '#1d2d3a';
  for (let x = 140; x < 840; x += 26) {
    ctx.beginPath();
    ctx.roundRect(x, 222, 11, 18, 5);
    ctx.fill();
  }

  // Subtle panel seam lines
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 2;
  for (let x = 100; x < 980; x += 120) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
