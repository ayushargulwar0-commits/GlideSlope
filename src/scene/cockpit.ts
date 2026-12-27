import * as THREE from 'three';
import { FLAPS_SPECS, FlightTelemetry, Scenario } from '../types';

export class VirtualCockpit {
  public readonly group = new THREE.Group();

  // Live Canvas Displays
  private pfdCanvas: HTMLCanvasElement;
  private pfdCtx: CanvasRenderingContext2D;
  private pfdTex: THREE.CanvasTexture;

  private ndCanvas: HTMLCanvasElement;
  private ndCtx: CanvasRenderingContext2D;
  private ndTex: THREE.CanvasTexture;

  private eicasCanvas: HTMLCanvasElement;
  private eicasCtx: CanvasRenderingContext2D;
  private eicasTex: THREE.CanvasTexture;

  // Animated 3D cockpit controls
  private yokeColumn!: THREE.Group;
  private yokeWheel!: THREE.Group;
  private throttleLeverL!: THREE.Mesh;
  private throttleLeverR!: THREE.Mesh;
  private gearLever!: THREE.Mesh;
  private gearLeds: THREE.Mesh[] = [];
  private flapLever!: THREE.Mesh;
  private warnLightMesh!: THREE.Mesh;
  private masterCautionMesh!: THREE.Mesh;

  private frameCounter = 0;

  constructor() {
    this.pfdCanvas = document.createElement('canvas');
    this.pfdCanvas.width = 512;
    this.pfdCanvas.height = 512;
    this.pfdCtx = this.pfdCanvas.getContext('2d')!;
    this.pfdTex = new THREE.CanvasTexture(this.pfdCanvas);
    this.pfdTex.colorSpace = THREE.SRGBColorSpace;

    this.ndCanvas = document.createElement('canvas');
    this.ndCanvas.width = 512;
    this.ndCanvas.height = 512;
    this.ndCtx = this.ndCanvas.getContext('2d')!;
    this.ndTex = new THREE.CanvasTexture(this.ndCanvas);
    this.ndTex.colorSpace = THREE.SRGBColorSpace;

    this.eicasCanvas = document.createElement('canvas');
    this.eicasCanvas.width = 384;
    this.eicasCanvas.height = 512;
    this.eicasCtx = this.eicasCanvas.getContext('2d')!;
    this.eicasTex = new THREE.CanvasTexture(this.eicasCanvas);
    this.eicasTex.colorSpace = THREE.SRGBColorSpace;

    this.buildLighting();
    this.buildShell();
    this.buildPanels();
    this.buildControls();
    this.group.visible = false;
  }

  private buildLighting(): void {
    // Soft flight-deck floodlight so panel housings, bezels, yoke & levers have crisp 3D depth!
    const domeLight = new THREE.PointLight(0xdce8f8, 2.8, 5.5);
    domeLight.position.set(0, 0.48, -0.35);
    this.group.add(domeLight);

    const fillLight = new THREE.PointLight(0xffe6c2, 1.4, 4.5);
    fillLight.position.set(0.35, -0.1, -0.2);
    this.group.add(fillLight);
  }

  private buildShell(): void {
    // Rich Boeing/Airbus slate-grey cockpit materials (never pitch black!)
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x2e3740, roughness: 0.78, metalness: 0.14 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x3f4a55, roughness: 0.65, metalness: 0.2 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x252d35, roughness: 0.72, metalness: 0.15 });

    // Wide Glareshield Lip — low profile so the runway stays clearly visible even in a nose-up flare!
    const glare = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.05, 0.44), dashMat);
    glare.position.set(0, -0.185, -0.92);
    this.group.add(glare);

    // Sleek Autopilot MCP bar embedded on glare shield edge
    const mcp = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.055, 0.12), trimMat);
    mcp.position.set(0, -0.17, -0.78);
    this.group.add(mcp);

    // Main angled solid instrument fascia directly underneath glare shield (zero black gap!)
    const panelBack = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.56, 0.18), dashMat);
    panelBack.position.set(0, -0.44, -0.90);
    panelBack.rotation.x = -0.10;
    this.group.add(panelBack);

    // Lower deck shelf closing bottom cleanly (shifted slightly right under levers)
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.52), trimMat);
    pedestal.position.set(0.62, -0.66, -0.60);
    this.group.add(pedestal);

    // Outer A-Pillars ONLY (NO center pillar blocking the runway & PAPI lights!)
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1.35, 0.08), pillarMat);
    leftPillar.position.set(-1.12, 0.42, -0.82);
    leftPillar.rotation.z = -0.34;
    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.065, 1.35, 0.08), pillarMat);
    rightPillar.position.set(1.12, 0.42, -0.82);
    rightPillar.rotation.z = 0.34;

    // Slim upper canopy brow
    const upperBrow = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.28), pillarMat);
    upperBrow.position.set(0, 0.88, -0.78);

    // Subtle thin side window framing (left/right edges)
    const sideLeft = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.9), dashMat);
    sideLeft.position.set(-1.26, -0.32, -0.62);
    const sideRight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, 0.9), dashMat);
    sideRight.position.set(1.26, -0.32, -0.62);

    this.group.add(leftPillar, rightPillar, upperBrow, sideLeft, sideRight);

    // Overhead slim magnetic compass pod high up off the runway sightline
    const compassBox = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.08, 0.09), trimMat);
    compassBox.position.set(0.0, 0.72, -0.78);
    this.group.add(compassBox);
  }

  private buildPanels(): void {
    const bezelMat = new THREE.MeshStandardMaterial({ color: 0x1a222a, roughness: 0.48, metalness: 0.35 });

    // PFD Screen — cleanly framed right above the yoke & systems dock
    const pfdBezel = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.33, 0.025), bezelMat);
    pfdBezel.position.set(-0.34, -0.345, -0.79);
    pfdBezel.rotation.x = -0.10;
    this.group.add(pfdBezel);

    const pfdScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.33, 0.30),
      new THREE.MeshBasicMaterial({ map: this.pfdTex })
    );
    pfdScreen.position.set(-0.34, -0.345, -0.774);
    pfdScreen.rotation.x = -0.10;
    this.group.add(pfdScreen);

    // ND Screen (Navigation Display) — center!
    const ndBezel = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.33, 0.025), bezelMat);
    ndBezel.position.set(0.05, -0.345, -0.79);
    ndBezel.rotation.x = -0.10;
    this.group.add(ndBezel);

    const ndScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.33, 0.30),
      new THREE.MeshBasicMaterial({ map: this.ndTex })
    );
    ndScreen.position.set(0.05, -0.345, -0.774);
    ndScreen.rotation.x = -0.10;
    this.group.add(ndScreen);

    // EICAS / Systems Screen — right, completely clear of levers!
    const eicasBezel = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.33, 0.025), bezelMat);
    eicasBezel.position.set(0.39, -0.345, -0.79);
    eicasBezel.rotation.x = -0.10;
    this.group.add(eicasBezel);

    const eicasScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.30),
      new THREE.MeshBasicMaterial({ map: this.eicasTex })
    );
    eicasScreen.position.set(0.39, -0.345, -0.774);
    eicasScreen.rotation.x = -0.10;
    this.group.add(eicasScreen);

    // Glare shield annunciator buttons (FIRE WARN / MASTER CAUTION)
    this.warnLightMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.03, 0.018),
      new THREE.MeshBasicMaterial({ color: 0x5c1a1e })
    );
    this.warnLightMesh.position.set(-0.56, -0.17, -0.70);
    this.masterCautionMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.03, 0.018),
      new THREE.MeshBasicMaterial({ color: 0x5c420e })
    );
    this.masterCautionMesh.position.set(-0.46, -0.17, -0.70);
    this.group.add(this.warnLightMesh, this.masterCautionMesh);
  }

  private buildControls(): void {
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x7a8794, metalness: 0.65, roughness: 0.3 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x262d34, roughness: 0.62 });
    const whiteKnob = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.35 });

    // Animated Yoke / Control Column positioned lower-left so it never covers PFD status text!
    this.yokeColumn = new THREE.Group();
    this.yokeColumn.position.set(-0.52, -0.68, -0.56);
    this.yokeColumn.scale.setScalar(0.84);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.28, 10), metalMat);
    shaft.position.y = 0.14;
    this.yokeColumn.add(shaft);

    this.yokeWheel = new THREE.Group();
    this.yokeWheel.position.set(0, 0.27, 0.02);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.036, 0.03), gripMat);
    const handleL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), gripMat);
    handleL.position.set(-0.13, 0.055, 0);
    handleL.rotation.z = 0.15;
    const handleR = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), gripMat);
    handleR.position.set(0.13, 0.055, 0);
    handleR.rotation.z = -0.15;
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.055, 0.04), metalMat);
    this.yokeWheel.add(bar, handleL, handleR, hub);
    this.yokeColumn.add(this.yokeWheel);
    this.group.add(this.yokeColumn);

    // Dual Throttle Quadrant Levers shifted right of EICAS so all gauges are 100% readable!
    const leverGeo = new THREE.BoxGeometry(0.026, 0.14, 0.028);
    leverGeo.translate(0, 0.07, 0);
    this.throttleLeverL = new THREE.Mesh(leverGeo, whiteKnob);
    this.throttleLeverL.position.set(0.55, -0.49, -0.58);
    this.throttleLeverR = new THREE.Mesh(leverGeo, whiteKnob);
    this.throttleLeverR.position.set(0.61, -0.49, -0.58);
    this.group.add(this.throttleLeverL, this.throttleLeverR);

    // 3D Landing Gear Lever + 3 Green LEDs mounted cleanly beside EICAS
    const gearBarGeo = new THREE.BoxGeometry(0.045, 0.032, 0.10);
    this.gearLever = new THREE.Mesh(gearBarGeo, whiteKnob);
    this.gearLever.position.set(0.62, -0.32, -0.74);
    this.group.add(this.gearLever);

    for (let i = 0; i < 3; i++) {
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.022, 0.012),
        new THREE.MeshBasicMaterial({ color: 0x203428 })
      );
      led.position.set(0.57 + i * 0.044, -0.25, -0.76);
      this.group.add(led);
      this.gearLeds.push(led);
    }

    // Flap Lever (amber knob)
    this.flapLever = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.115, 0.026),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42 })
    );
    this.flapLever.geometry.translate(0, 0.058, 0);
    this.flapLever.position.set(0.69, -0.49, -0.57);
    this.group.add(this.flapLever);
  }

  public update(t: FlightTelemetry, sc: Scenario): void {
    if (!this.group.visible) return;

    // Animate 3D yoke, levers, LEDs every frame
    this.yokeColumn.rotation.x = t.elevatorDeflect * 0.22;
    this.yokeWheel.rotation.z = -t.aileronDeflect * 0.65;

    const thrAngle = -0.52 + t.throttleCmd * 1.05;
    this.throttleLeverL.rotation.x = -thrAngle;
    this.throttleLeverR.rotation.x = -thrAngle;

    this.gearLever.position.y = t.gearTarget === 'down' ? -0.37 : -0.30;
    const ledColor = t.gearLockedDown
      ? 0x22e568
      : t.gearProgress > 0.04
      ? 0xf59e0b
      : 0x263238;
    for (const led of this.gearLeds) {
      (led.material as THREE.MeshBasicMaterial).color.setHex(ledColor);
    }

    this.flapLever.rotation.x = -0.35 + t.flapsDetent * 0.42;

    const warnMat = this.warnLightMesh.material as THREE.MeshBasicMaterial;
    warnMat.color.setHex(t.gearWarning || t.isStalling ? 0xff2b38 : 0x5c1a1e);
    const cautMat = this.masterCautionMesh.material as THREE.MeshBasicMaterial;
    cautMat.color.setHex(t.stallWarning || t.airbrakeActive ? 0xfbbf24 : 0x5c420e);

    // Refresh canvas glass displays at ~30 Hz for razor-sharp smooth instruments
    this.frameCounter++;
    if (this.frameCounter % 2 === 0 || this.frameCounter < 4) {
      this.drawPFD(t);
      this.drawND(t, sc);
      this.drawEICAS(t);
    }
  }

  private drawPFD(t: FlightTelemetry): void {
    const ctx = this.pfdCtx;
    const w = 512;
    const h = 512;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2 - 12;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(108, 72, 296, 316, 22);
    ctx.clip();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t.roll);
    const pitchPx = ((t.pitch * 180) / Math.PI) * 5.8;

    ctx.fillStyle = '#2570b8';
    ctx.fillRect(-400, -400 + pitchPx, 800, 400);
    ctx.fillStyle = '#754e2e';
    ctx.fillRect(-400, pitchPx, 800, 400);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-400, pitchPx);
    ctx.lineTo(400, pitchPx);
    ctx.stroke();

    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    for (let deg = -20; deg <= 20; deg += 5) {
      if (deg === 0) continue;
      const py = pitchPx - deg * 5.8;
      const halfLen = deg % 10 === 0 ? 44 : 22;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-halfLen, py);
      ctx.lineTo(halfLen, py);
      ctx.stroke();
      if (deg % 10 === 0) {
        ctx.fillText(String(Math.abs(deg)), -halfLen - 20, py + 5);
        ctx.fillText(String(Math.abs(deg)), halfLen + 20, py + 5);
      }
    }
    ctx.restore();

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 56, cy);
    ctx.lineTo(cx - 18, cy);
    ctx.lineTo(cx - 18, cy + 12);
    ctx.moveTo(cx + 56, cy);
    ctx.lineTo(cx + 18, cy);
    ctx.lineTo(cx + 18, cy + 12);
    ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(cx - 4, cy - 4, 8, 8);

    // Localizer
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2;
    for (let d = -2; d <= 2; d++) {
      ctx.beginPath();
      ctx.arc(cx + d * 28, 366, d === 0 ? 2 : 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#e879f9';
    ctx.beginPath();
    const locX = cx - t.localizerDevDots * 28;
    ctx.moveTo(locX, 356);
    ctx.lineTo(locX + 9, 366);
    ctx.lineTo(locX, 376);
    ctx.lineTo(locX - 9, 366);
    ctx.closePath();
    ctx.fill();

    // Glideslope
    for (let d = -2; d <= 2; d++) {
      ctx.beginPath();
      ctx.arc(386, cy + d * 32, d === 0 ? 2 : 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    const gsY = cy + t.glideSlopeDevDots * 32;
    ctx.fillStyle = '#e879f9';
    ctx.beginPath();
    ctx.moveTo(376, gsY);
    ctx.lineTo(386, gsY - 9);
    ctx.lineTo(396, gsY);
    ctx.lineTo(386, gsY + 9);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Airspeed Tape
    ctx.fillStyle = 'rgba(18,24,32,0.92)';
    ctx.fillRect(10, 72, 86, 316);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 72, 86, 316);
    ctx.save();
    ctx.beginPath();
    ctx.rect(10, 72, 86, 316);
    ctx.clip();
    const stallKt = FLAPS_SPECS[t.flapsDetent].stallSpeedKt;
    const stallY = cy + (t.iasKt - stallKt) * 3.0;
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(86, stallY, 10, 260);
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'right';
    for (let k = Math.floor((t.iasKt - 60) / 10) * 10; k <= t.iasKt + 60; k += 10) {
      if (k < 0) continue;
      const y = cy + (t.iasKt - k) * 3.0;
      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(78, y);
      ctx.lineTo(96, y);
      ctx.stroke();
      if (k % 20 === 0) ctx.fillText(String(k), 72, y + 6);
    }
    ctx.restore();
    ctx.fillStyle = '#020617';
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.fillRect(8, cy - 22, 88, 44);
    ctx.strokeRect(8, cy - 22, 88, 44);
    ctx.font = 'bold 28px monospace';
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(t.iasKt)), 52, cy + 10);

    // Altitude Tape
    ctx.fillStyle = 'rgba(18,24,32,0.92)';
    ctx.fillRect(416, 72, 86, 316);
    ctx.strokeStyle = '#334155';
    ctx.strokeRect(416, 72, 86, 316);
    ctx.save();
    ctx.beginPath();
    ctx.rect(416, 72, 86, 316);
    ctx.clip();
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    for (let a = Math.floor((t.aglFt - 400) / 100) * 100; a <= t.aglFt + 400; a += 100) {
      if (a < 0) continue;
      const y = cy + (t.aglFt - a) * 0.42;
      ctx.strokeStyle = '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(416, y);
      ctx.lineTo(430, y);
      ctx.stroke();
      ctx.fillText(String(a), 434, y + 6);
    }
    ctx.restore();
    ctx.fillStyle = '#020617';
    ctx.strokeStyle = '#38bdf8';
    ctx.fillRect(414, cy - 22, 90, 44);
    ctx.strokeRect(414, cy - 22, 90, 44);
    ctx.font = 'bold 24px monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.max(0, Math.round(t.aglFt))), 459, cy + 9);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(10, 12, 492, 44);
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#4ade80';
    ctx.fillText(`THR ${Math.round(t.throttleActual * 100)}%`, 24, 41);
    ctx.textAlign = 'center';
    ctx.fillStyle = t.gearLockedDown ? '#4ade80' : t.gearWarning ? '#ef4444' : '#f59e0b';
    ctx.fillText(t.gearLockedDown ? 'GEAR DN' : t.gearProgress > 0.04 ? 'GEAR ...' : 'GEAR UP', 256, 41);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`V/S ${Math.round(t.verticalSpeedFpm)}`, 488, 41);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(10, 408, 492, 86);
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`FLAP ${FLAPS_SPECS[t.flapsDetent].shortLabel}`, 24, 444);
    ctx.fillStyle = t.airbrakeActive ? '#fbbf24' : '#64748b';
    ctx.fillText(`SPDBRK ${t.airbrakeActive ? 'ON' : 'OFF'}`, 24, 476);
    ctx.textAlign = 'right';
    ctx.fillStyle = t.brakesActive ? '#f87171' : '#64748b';
    ctx.fillText(`BRK ${t.brakesActive ? 'MAX' : 'OFF'}`, 488, 444);
    ctx.fillStyle = t.stallWarning ? '#ef4444' : '#e2e8f0';
    ctx.fillText(`AOA ${t.aoaDeg.toFixed(1)}°  G ${t.gForce.toFixed(1)}`, 488, 476);

    this.pfdTex.needsUpdate = true;
  }

  private drawND(t: FlightTelemetry, sc: Scenario): void {
    const ctx = this.ndCtx;
    const w = 512;
    const h = 512;
    ctx.fillStyle = '#060a0f';
    ctx.fillRect(0, 0, w, h);

    const ox = w / 2;
    const oy = h - 76;
    ctx.strokeStyle = 'rgba(148,163,184,0.28)';
    ctx.lineWidth = 2;
    for (const r of [110, 220, 330]) {
      ctx.beginPath();
      ctx.arc(ox, oy, r, Math.PI, Math.PI * 2);
      ctx.stroke();
    }

    const scale = sc.isRoute ? 0.0085 : 0.095;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(t.yaw);

    if (sc.isRoute && sc.waypoints && sc.waypoints.length > 0) {
      // Draw full Nagpur → Mumbai magenta flight-plan route!
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo((0 - t.x) * scale, ((sc.departure?.thresholdZ ?? 46000) - t.z) * scale);
      for (const wp of sc.waypoints) {
        ctx.lineTo((wp.x - t.x) * scale, (wp.z - t.z) * scale);
      }
      ctx.stroke();

      // Waypoint diamonds & codes
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'left';
      for (let i = 0; i < sc.waypoints.length; i++) {
        const wp = sc.waypoints[i];
        const wx = (wp.x - t.x) * scale;
        const wy = (wp.z - t.z) * scale;
        const isActive = i === t.activeWaypointIndex;
        ctx.fillStyle = isActive ? '#38bdf8' : '#e879f9';
        ctx.beginPath();
        ctx.moveTo(wx, wy - 7);
        ctx.lineTo(wx + 7, wy);
        ctx.lineTo(wx, wy + 7);
        ctx.lineTo(wx - 7, wy);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = isActive ? '#ffffff' : '#cbd5e1';
        ctx.fillText(wp.code, wx + 10, wy + 5);
      }
    } else {
      const rx = (0 - t.x) * scale;
      const ry = (0 - t.z) * scale;

      ctx.strokeStyle = '#e879f9';
      ctx.setLineDash([10, 10]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(rx, ry + 180);
      ctx.lineTo(rx, ry - sc.runwayLengthM * scale - 40);
      ctx.stroke();
      ctx.setLineDash([]);

      const rwyLenPx = sc.runwayLengthM * scale;
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(rx - 9, ry - rwyLenPx, 18, rwyLenPx);

      const boxStartPx = sc.targetBoxStartM * scale;
      const boxLenPx = sc.targetBoxLengthM * scale;
      ctx.fillStyle = 'rgba(239,68,68,0.65)';
      ctx.fillRect(rx - 10, ry - boxStartPx - boxLenPx, 20, boxLenPx);
    }
    ctx.restore();

    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ox, oy - 22);
    ctx.lineTo(ox - 18, oy + 14);
    ctx.lineTo(ox, oy + 4);
    ctx.lineTo(ox + 18, oy + 14);
    ctx.closePath();
    ctx.stroke();

    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = '#4ade80';
    ctx.textAlign = 'left';
    ctx.fillText(`RWY ${sc.runwayLabel}`, 20, 36);
    ctx.fillStyle = '#38bdf8';
    ctx.textAlign = 'right';
    const dText =
      t.distanceToThresholdM >= 1000
        ? `${(t.distanceToThresholdM / 1000).toFixed(2)} km`
        : `${Math.round(Math.max(0, t.distanceToThresholdM))} m`;
    ctx.fillText(dText, w - 20, 36);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '18px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`GS ${Math.round(t.groundSpeedKt)} KT · HDG ${Math.round(t.headingDeg)}°`, 20, 66);
    ctx.textAlign = 'right';
    ctx.fillText(sc.isRoute ? `FUEL ${Math.round(t.fuelPct)}% ${t.autopilotActive ? '· AP' : ''}` : `WND ${sc.windSpeedKt} KT`, w - 20, 66);

    this.ndTex.needsUpdate = true;
  }

  private drawEICAS(t: FlightTelemetry): void {
    const ctx = this.eicasCtx;
    const w = 384;
    const h = 512;
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, w, h);

    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.fillText('ENG / SYS', w / 2, 46);

    const drawGauge = (x: number, label: string, val: number) => {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x, 60, 74, 150);
      const fillH = val * 144;
      ctx.fillStyle = val > 0.9 ? '#f59e0b' : '#22c55e';
      ctx.fillRect(x + 6, 207 - fillH, 62, fillH);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, 60, 74, 150);
      ctx.font = 'bold 24px monospace';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`${Math.round(val * 100)}%`, x + 37, 240);
      ctx.font = '16px monospace';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(label, x + 37, 264);
    };
    drawGauge(66, 'ENG 1 N1', t.throttleActual);
    drawGauge(244, 'ENG 2 N1', t.throttleActual);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(24, 290, 336, 78);
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('LANDING GEAR', w / 2, 316);
    const col = t.gearLockedDown ? '#22c55e' : t.gearProgress > 0.04 ? '#f59e0b' : '#ef4444';
    const txt = t.gearLockedDown ? 'DOWN' : t.gearProgress > 0.04 ? 'MOVE' : 'UP';
    for (const gx of [96, 192, 288]) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(gx - 34, 326, 68, 30, 6);
      ctx.fill();
      ctx.fillStyle = '#041008';
      ctx.font = 'bold 16px monospace';
      ctx.fillText(txt, gx, 347);
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(24, 386, 336, 102);
    ctx.textAlign = 'left';
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`FLAPS: ${FLAPS_SPECS[t.flapsDetent].label.toUpperCase()}`, 42, 420);
    ctx.fillStyle = t.airbrakeActive ? '#fbbf24' : '#64748b';
    ctx.fillText(`AIRBRAKE: ${t.airbrakeActive ? 'DEPLOYED' : 'STOWED'}`, 42, 450);
    ctx.fillStyle = t.wheelBrakeIntensity > 0 ? '#ef4444' : t.brakesActive ? '#f97316' : '#64748b';
    ctx.fillText(`WHEEL BRK: ${t.brakesActive ? 'APPLIED' : 'OFF'}`, 42, 480);

    this.eicasTex.needsUpdate = true;
  }
}
