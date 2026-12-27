import * as THREE from 'three';
import { CameraMode, FlightTelemetry } from './types';

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'chase';
  private orbitYaw = 0;
  private orbitPitch = 0.08;
  private isDragging = false;
  private activePointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private aspect = 1.6;
  private smoothPos = new THREE.Vector3(0, 220, 3050);
  private smoothLook = new THREE.Vector3(0, 210, 2900);
  private shakeTime = 0;
  private shakeMag = 0;
  private initialized = false;

  constructor(canvas: HTMLCanvasElement, aspect: number) {
    this.aspect = Math.max(0.4, aspect);
    this.camera = new THREE.PerspectiveCamera(this.getBaseFov('chase'), this.aspect, 0.25, 16000);
    this.bindPointerOrbit(canvas);
  }

  private getBaseFov(mode: CameraMode): number {
    // Boost vertical FOV on portrait mobile screens so wings, cockpit panels & runway never clip horizontally!
    const portraitBoost = this.aspect < 1.0 ? Math.min(26, (1.0 - this.aspect) * 44) : this.aspect < 1.35 ? 6 : 0;
    return (mode === 'chase' ? 55 : 68) + portraitBoost;
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
    this.orbitYaw = 0;
    this.orbitPitch = mode === 'chase' ? 0.08 : -0.14;
    this.camera.fov = this.getBaseFov(mode);
    this.camera.updateProjectionMatrix();
  }

  public toggleMode(): CameraMode {
    const next: CameraMode = this.mode === 'chase' ? 'cockpit' : 'chase';
    this.setMode(next);
    return next;
  }

  public triggerShake(mag: number, duration = 0.35): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  public resetView(t: FlightTelemetry): void {
    this.orbitYaw = 0;
    this.orbitPitch = this.mode === 'chase' ? 0.08 : 0;
    this.initialized = false;
    this.update(t, 0.016);
  }

  public resize(width: number, height: number): void {
    this.aspect = Math.max(0.4, width / Math.max(1, height));
    this.camera.aspect = this.aspect;
    this.camera.fov = this.getBaseFov(this.mode);
    this.camera.updateProjectionMatrix();
  }

  private bindPointerOrbit(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (e) => {
      if (this.activePointerId !== null) return;
      this.activePointerId = e.pointerId;
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging || e.pointerId !== this.activePointerId) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.orbitYaw -= dx * 0.0055;
      this.orbitPitch = Math.max(-0.35, Math.min(0.65, this.orbitPitch + dy * 0.0045));
    });
    const endDrag = (e: PointerEvent) => {
      if (e.pointerId === this.activePointerId) {
        this.activePointerId = null;
        this.isDragging = false;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('dblclick', () => {
      this.orbitYaw = 0;
      this.orbitPitch = this.mode === 'chase' ? 0.08 : -0.14;
    });
  }

  public update(t: FlightTelemetry, dt: number, cockpitGroup?: THREE.Group): void {
    // Camera shake decay
    let sx = 0;
    let sy = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay = this.shakeTime / 0.35;
      sx = (Math.random() - 0.5) * this.shakeMag * decay;
      sy = (Math.random() - 0.5) * this.shakeMag * decay;
    }

    // Subtle stall buffet vibration
    if (t.stallWarning) {
      sx += (Math.random() - 0.5) * 0.14;
      sy += (Math.random() - 0.5) * 0.14;
    }

    const planeEuler = new THREE.Euler(t.pitch, t.yaw, -t.roll, 'YXZ');
    const planePos = new THREE.Vector3(t.x, t.y, t.z);

    if (this.mode === 'cockpit') {
      // Position inside 1st-person virtual cockpit with clear sightline to runway & glass instruments!
      const eyeLocal = new THREE.Vector3(0, 0.78, -9.8);
      const eyeWorld = eyeLocal.clone().applyEuler(planeEuler).add(planePos);

      this.camera.position.copy(eyeWorld);
      this.camera.position.x += sx * 0.35;
      this.camera.position.y += sy * 0.35;

      // Apply pilot head look-around offset cleanly on top of aircraft attitude
      const headEuler = new THREE.Euler(
        this.orbitPitch * 0.85,
        this.orbitYaw * 0.95,
        0,
        'YXZ'
      );
      const qPlane = new THREE.Quaternion().setFromEuler(planeEuler);
      const qHead = new THREE.Quaternion().setFromEuler(headEuler);
      this.camera.quaternion.copy(qPlane).multiply(qHead);

      // Keep 3D cockpit locked precisely around the pilot eye!
      if (cockpitGroup) {
        cockpitGroup.position.copy(eyeWorld);
        cockpitGroup.quaternion.copy(qPlane);
      }
      return;
    }

    // Smooth 3rd-Person Chase Camera
    // Gently auto-recenter orbit yaw slightly when not dragging
    if (!this.isDragging) {
      this.orbitYaw *= Math.pow(0.88, dt);
    }

    const dist = 42;
    const heightOffset = 10.5;
    const yawTotal = t.yaw + this.orbitYaw;
    const horizDist = dist * Math.cos(this.orbitPitch);
    const vertDist = heightOffset + dist * Math.sin(this.orbitPitch);

    const desiredPos = new THREE.Vector3(
      t.x + Math.sin(yawTotal) * horizDist,
      Math.max(2.6, t.y + vertDist),
      t.z + Math.cos(yawTotal) * horizDist
    );

    const fwdDir = new THREE.Vector3(0, 0, -1).applyEuler(planeEuler);
    const desiredLook = planePos.clone().addScaledVector(fwdDir, 38);
    desiredLook.y += 1.6;

    if (!this.initialized) {
      this.smoothPos.copy(desiredPos);
      this.smoothLook.copy(desiredLook);
      this.initialized = true;
    } else {
      const followPos = 1 - Math.exp(-7.5 * dt);
      const followLook = 1 - Math.exp(-10.5 * dt);
      this.smoothPos.lerp(desiredPos, followPos);
      this.smoothLook.lerp(desiredLook, followLook);
    }

    // Dynamic subtle speed-reactive FOV (keeps portrait boost intact!)
    const targetFov = this.getBaseFov(this.mode) + Math.min(8, Math.max(0, (t.iasKt - 110) * 0.08));
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, 4 * dt);
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(
      this.smoothPos.x + sx,
      Math.max(2.2, this.smoothPos.y + sy),
      this.smoothPos.z
    );
    this.camera.lookAt(this.smoothLook);
  }
}
