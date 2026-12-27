import * as THREE from 'three';
import { createShadowBlobTexture } from '../textures';
import { FlightTelemetry } from '../types';

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scaleGrow: number;
}

export class FlightEffects {
  public readonly group = new THREE.Group();
  private shadowMesh: THREE.Mesh;
  private particles: Particle[] = [];
  private smokeGeo = new THREE.SphereGeometry(0.65, 8, 8);
  private fireGeo = new THREE.DodecahedronGeometry(0.75, 0);
  private smokeMat = new THREE.MeshBasicMaterial({
    color: 0xe6ebef,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  private fireMat = new THREE.MeshBasicMaterial({
    color: 0xff6b1a,
    transparent: true,
    opacity: 0.85,
  });
  private darkSmokeMat = new THREE.MeshBasicMaterial({
    color: 0x222528,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
  });

  constructor() {
    const tex = createShadowBlobTexture();
    this.shadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.y = 0.08;
    this.group.add(this.shadowMesh);
  }

  public clearParticles(): void {
    for (const p of this.particles) {
      this.group.remove(p.mesh);
    }
    this.particles = [];
  }

  public spawnTouchdownSmoke(x: number, z: number, intensity = 1): void {
    const count = Math.round(10 + intensity * 12);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -3.1 : 3.1;
      const mat = this.smokeMat.clone();
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.position.set(x + side + (Math.random() - 0.5) * 1.4, 0.55, z + 0.8 + (Math.random() - 0.5) * 2.5);
      mesh.scale.setScalar(0.6 + Math.random() * 0.8);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 6,
        vy: 1.5 + Math.random() * 3.5,
        vz: 4 + Math.random() * 10,
        life: 0,
        maxLife: 1.2 + Math.random() * 1.1,
        scaleGrow: 3.2,
      });
    }
  }

  public spawnBrakeSmoke(x: number, z: number): void {
    for (const side of [-3.1, 3.1]) {
      const mat = this.smokeMat.clone();
      mat.opacity = 0.32;
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.position.set(x + side, 0.45, z + 1.0);
      mesh.scale.setScalar(0.5);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 2,
        vy: 0.8 + Math.random() * 1.4,
        vz: 3 + Math.random() * 5,
        life: 0,
        maxLife: 0.65,
        scaleGrow: 2.0,
      });
    }
  }

  public spawnCrashExplosion(x: number, y: number, z: number): void {
    for (let i = 0; i < 36; i++) {
      const isFire = i < 18;
      const mat = isFire ? this.fireMat.clone() : this.darkSmokeMat.clone();
      const mesh = new THREE.Mesh(isFire ? this.fireGeo : this.smokeGeo, mat);
      mesh.position.set(x + (Math.random() - 0.5) * 6, Math.max(1, y) + Math.random() * 2, z + (Math.random() - 0.5) * 6);
      mesh.scale.setScalar(1.2 + Math.random() * 2.2);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * 26,
        vy: 4 + Math.random() * 16,
        vz: (Math.random() - 0.5) * 26,
        life: 0,
        maxLife: isFire ? 1.1 + Math.random() * 0.9 : 2.8 + Math.random() * 1.6,
        scaleGrow: isFire ? 2.4 : 4.2,
      });
    }
  }

  public update(t: FlightTelemetry, dt: number): void {
    // Dynamic soft contact shadow directly under the jet (huge aid for flare height perception!)
    this.shadowMesh.position.set(t.x, 0.09, t.z);
    this.shadowMesh.rotation.z = t.yaw;
    const altScale = 1 + Math.min(2.6, t.aglM / 45);
    this.shadowMesh.scale.set(altScale, altScale, 1);
    const shMat = this.shadowMesh.material as THREE.MeshBasicMaterial;
    shMat.opacity = Math.max(0.06, 0.78 - t.aglM / 135);

    // Subtle tire smoke puff while hard braking at speed
    if (t.onGround && t.wheelBrakeIntensity > 0.4 && t.groundSpeedKt > 65 && Math.random() < 0.25) {
      this.spawnBrakeSmoke(t.x, t.z);
    }

    // Update active particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const frac = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy *= 0.97;
      const s = p.mesh.scale.x + p.scaleGrow * dt;
      p.mesh.scale.setScalar(s);
      const m = p.mesh.material as THREE.MeshBasicMaterial;
      m.opacity = (1 - frac) * 0.55;
    }
  }
}
