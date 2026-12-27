import * as THREE from 'three';
import {
  createFarmlandTexture,
  createRunwayTexture,
  createSkyGradientTexture,
} from '../textures';
import { FlightTelemetry, Scenario } from '../types';

export class EnvironmentBuilder {
  public readonly group = new THREE.Group();
  private papiBulbs: THREE.Mesh[] = [];
  private rabbitLights: THREE.Mesh[] = [];
  private towerBeacon?: THREE.Mesh;
  private windsockSegments: THREE.Mesh[] = [];
  private waypointRings: THREE.Mesh[] = [];
  private skyDome?: THREE.Mesh;
  private sunDisc?: THREE.Mesh;
  private sunLight?: THREE.DirectionalLight;
  private groundMesh?: THREE.Mesh;
  private farmTex?: THREE.CanvasTexture;
  private activeScene?: THREE.Scene;
  private activeScenario?: Scenario;
  private time = 0;

  public build(sc: Scenario, scene: THREE.Scene): void {
    this.clear();
    this.papiBulbs = [];
    this.rabbitLights = [];
    this.windsockSegments = [];
    this.waypointRings = [];
    this.activeScene = scene;
    this.activeScenario = sc;

    // Fog & Sky background
    scene.background = new THREE.Color(sc.fogColor);
    scene.fog = new THREE.FogExp2(sc.fogColor, sc.fogDensity);

    // Sky Dome (follows player horizontally so 46km Nagpur→Mumbai never exits sky!)
    const skyTex = createSkyGradientTexture(sc);
    const skyGeo = new THREE.SphereGeometry(12000, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.group.add(this.skyDome);

    // Sun / Moon Disc
    const elev = (sc.sunElevationDeg * Math.PI) / 180;
    const azim = (sc.sunAzimuthDeg * Math.PI) / 180;
    const sunDist = 8500;
    const sunX = Math.sin(azim) * Math.cos(elev) * sunDist;
    const sunY = Math.sin(elev) * sunDist;
    const sunZ = -Math.cos(azim) * Math.cos(elev) * sunDist;

    const sunColor = sc.timeOfDay === 'night' ? 0xdbeafe : sc.sunColor;
    this.sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(sc.timeOfDay === 'night' ? 140 : 320, 24),
      new THREE.MeshBasicMaterial({ color: sunColor, fog: false })
    );
    this.sunDisc.position.set(sunX, sunY, sunZ);
    this.sunDisc.lookAt(0, 0, 0);
    this.group.add(this.sunDisc);

    // Stars at Night
    if (sc.timeOfDay === 'night') {
      const starPos: number[] = [];
      for (let i = 0; i < 900; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(0.12 + Math.random() * 0.88);
        const r = 6800;
        starPos.push(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi),
          r * Math.sin(phi) * Math.sin(theta)
        );
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
      const stars = new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: 0xffffff, size: 18, sizeAttenuation: true, fog: false })
      );
      this.group.add(stars);
    }

    // Lighting
    const hemi = new THREE.HemisphereLight(sc.ambientColor, sc.timeOfDay === 'night' ? 0x101820 : 0x5c5540, sc.ambientIntensity);
    this.group.add(hemi);

    const sunLight = new THREE.DirectionalLight(sc.sunColor, sc.sunIntensity);
    sunLight.position.set(sunX * 0.08, Math.max(220, sunY * 0.08), sunZ * 0.08);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 1800;
    const d = 160;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    this.sunLight = sunLight;
    this.group.add(sunLight);

    // Ground Farmland Plane (seamless UV-wrapped infinite terrain follows aircraft on route!)
    const farmTex = createFarmlandTexture(sc);
    this.farmTex = farmTex;
    const groundMat = new THREE.MeshStandardMaterial({
      map: farmTex,
      roughness: 0.94,
      metalness: 0.02,
    });
    const groundSize = 22000;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(groundSize, groundSize), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.15;
    ground.receiveShadow = true;
    this.groundMesh = ground;
    this.group.add(ground);

    // Arabian Sea shoreline on Mumbai coastal approach / arrival (NEVER overlaps runway!)
    if (sc.id === 'bom-27' || sc.id === 'nag-bom-route') {
      const seaMat = new THREE.MeshStandardMaterial({
        color: sc.id === 'bom-27' ? 0x0b1f3b : 0x164a70,
        roughness: 0.28,
        metalness: 0.58,
      });
      if (sc.id === 'nag-bom-route') {
        // Place Arabian Sea cleanly BEYOND the far end of Mumbai runway (z <= -2480) & below land embankment!
        const sea = new THREE.Mesh(new THREE.PlaneGeometry(22000, 10000), seaMat);
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(-1800, -0.09, -7480);
        this.group.add(sea);
        // Coastal seawall / sandy embankment strip right past runway overrun
        const beach = new THREE.Mesh(
          new THREE.BoxGeometry(22000, 0.35, 160),
          new THREE.MeshStandardMaterial({ color: 0xb59f76, roughness: 0.95 })
        );
        beach.position.set(-1800, -0.22, -2420);
        this.group.add(beach);
      } else {
        // BOM 27 night approach over Arabian Sea (+Z >= 240, safely clear of runway z <= 0!)
        const sea = new THREE.Mesh(new THREE.PlaneGeometry(16000, 9000), seaMat);
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(0, -0.08, 4740);
        this.group.add(sea);
      }
    }

    this.buildRunway(sc);
    this.buildApproachAndRunwayLights(sc);
    this.buildPAPI(sc);
    this.buildAirportBuildings(sc);
    this.buildWindsock(sc);
    this.buildMountains(sc);
    this.buildTrees(sc);
    if (sc.id === 'bom-27' || sc.id === 'nag-bom-route') {
      this.buildCitySkyline(sc);
    }
    if (sc.isRoute) {
      this.buildDepartureAirport(sc);
      this.buildRouteFeatures(sc);
    }
  }

  private buildDepartureAirport(sc: Scenario): void {
    const dep = sc.departure;
    if (!dep) return;

    const depStartZ = dep.thresholdZ;
    const depCenterZ = depStartZ - dep.runwayLengthM / 2;

    // Graded grass strip
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(dep.runwayWidthM + 96, dep.runwayLengthM + 260),
      new THREE.MeshStandardMaterial({ color: 0x5d7240, roughness: 0.95 })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, -0.05, depCenterZ);
    this.group.add(strip);

    // Asphalt departure runway texture (clean stripes + "14" stencil)
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 2048;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#31373f';
    ctx.fillRect(0, 0, 512, 2048);
    ctx.fillStyle = '#f2f4f8';
    ctx.fillRect(24, 0, 10, 2048);
    ctx.fillRect(478, 0, 10, 2048);
    // Piano keys at departure start (bottom of canvas)
    for (let i = 0; i < 8; i++) {
      if (i === 3 || i === 4) continue;
      ctx.fillRect(58 + i * 50, 1930, 34, 90);
    }
    ctx.font = 'bold 92px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('14', 256, 1840);
    // Dashed centerline
    for (let y = 120; y < 1720; y += 90) {
      ctx.fillRect(251, y, 10, 52);
    }
    const depTex = new THREE.CanvasTexture(c);
    depTex.colorSpace = THREE.SRGBColorSpace;
    const depRwy = new THREE.Mesh(
      new THREE.PlaneGeometry(dep.runwayWidthM, dep.runwayLengthM),
      new THREE.MeshStandardMaterial({ map: depTex, roughness: 0.84 })
    );
    depRwy.rotation.x = -Math.PI / 2;
    depRwy.position.set(0, 0.03, depCenterZ);
    depRwy.receiveShadow = true;
    this.group.add(depRwy);

    // Runway edge lights along Nagpur
    const bulbGeo = new THREE.SphereGeometry(0.65, 6, 6);
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffe9b5 });
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x22e568 });
    for (let z = depStartZ; z >= depStartZ - dep.runwayLengthM; z -= 120) {
      for (const side of [-1, 1] as const) {
        const l = new THREE.Mesh(bulbGeo, whiteMat);
        l.position.set(side * (dep.runwayWidthM / 2 + 2), 0.5, z);
        this.group.add(l);
      }
    }
    for (let x = -dep.runwayWidthM / 2; x <= dep.runwayWidthM / 2; x += 6) {
      const g = new THREE.Mesh(bulbGeo, greenMat);
      g.position.set(x, 0.45, depStartZ + 2);
      this.group.add(g);
    }

    // Nagpur Terminal & Control Tower (right side)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe3e6ea, roughness: 0.78 });
    const winMat = new THREE.MeshBasicMaterial({ color: 0x3b6588 });
    const sideX = dep.runwayWidthM / 2 + 92;
    const term = new THREE.Mesh(new THREE.BoxGeometry(40, 16, 130), wallMat);
    term.position.set(sideX, 8, depCenterZ + 380);
    const termWin = new THREE.Mesh(new THREE.BoxGeometry(41, 6, 118), winMat);
    termWin.position.set(sideX, 9.5, depCenterZ + 380);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 6, 38, 8), wallMat);
    tower.position.set(sideX - 8, 19, depCenterZ + 240);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 6.2, 7.5, 8), winMat);
    cab.position.set(sideX - 8, 40, depCenterZ + 240);
    this.group.add(term, termWin, tower, cab);
  }

  private buildRouteFeatures(sc: Scenario): void {
    // 1. Translucent Glowing Sky Waypoint Rings along the Nagpur→Mumbai flight path!
    if (sc.waypoints) {
      const ringGeo = new THREE.TorusGeometry(110, 5.5, 10, 32);
      for (let i = 0; i < sc.waypoints.length - 1; i++) {
        const wp = sc.waypoints[i];
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.55,
          fog: false,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(wp.x, wp.targetAltFt / 3.28084, wp.z);
        this.group.add(ring);
        this.waypointRings.push(ring);
      }
    }

    // 2. Western Ghats Mountain Range crossing around z = 11,500 .. 16,000!
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4f6349, roughness: 0.94, flatShading: true });
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x625a4d, roughness: 0.95, flatShading: true });
    for (let z = 9500; z <= 18500; z += 1300) {
      for (const side of [-1, 1] as const) {
        const distX = 780 + Math.random() * 1400;
        const h = 420 + Math.random() * 680;
        const r = 680 + Math.random() * 520;
        const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), Math.random() > 0.4 ? rockMat : ridgeMat);
        m.position.set(side * distX, h * 0.44, z + (Math.random() - 0.5) * 600);
        this.group.add(m);
      }
    }
    // Gentle Deccan Plateau hills between Nagpur & Aurangabad
    for (let z = 22000; z <= 40000; z += 2600) {
      for (const side of [-1, 1] as const) {
        const distX = 1100 + Math.random() * 2000;
        const h = 210 + Math.random() * 280;
        const m = new THREE.Mesh(new THREE.ConeGeometry(850, h, 7), ridgeMat);
        m.position.set(side * distX, h * 0.42, z);
        this.group.add(m);
      }
    }

    // 3. Soft Volumetric-Style Floating Clouds across the 46 km cruise route!
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.95,
      transparent: true,
      opacity: 0.78,
    });
    const puffGeo = new THREE.DodecahedronGeometry(95, 1);
    for (let z = 3000; z <= 42000; z += 1800) {
      const cluster = new THREE.Group();
      const cx = (Math.random() - 0.5) * 4200;
      const cy = 620 + Math.random() * 980;
      cluster.position.set(cx, cy, z + (Math.random() - 0.5) * 700);
      for (let p = 0; p < 4; p++) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set((p - 1.5) * 90 + (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 60);
        puff.scale.set(1.2 + Math.random() * 0.6, 0.42 + Math.random() * 0.25, 0.9 + Math.random() * 0.4);
        cluster.add(puff);
      }
      this.group.add(cluster);
    }
  }

  private buildRunway(sc: Scenario): void {
    // Graded green runway safety strip (sits cleanly above groundMesh y=-0.15 & sea y=-0.09)
    const shoulder = new THREE.Mesh(
      new THREE.PlaneGeometry(sc.runwayWidthM + 96, sc.runwayLengthM + 260),
      new THREE.MeshStandardMaterial({
        color: sc.timeOfDay === 'night' ? 0x19231a : 0x5d7240,
        roughness: 0.95,
      })
    );
    shoulder.rotation.x = -Math.PI / 2;
    shoulder.position.set(0, -0.02, -sc.runwayLengthM / 2);
    shoulder.receiveShadow = true;
    this.group.add(shoulder);

    // Main asphalt runway texture from z=0 (threshold) to z=-runwayLengthM
    const rwyTex = createRunwayTexture(sc);
    const rwyGeo = new THREE.PlaneGeometry(sc.runwayWidthM, sc.runwayLengthM);
    const rwyMat = new THREE.MeshStandardMaterial({
      map: rwyTex,
      roughness: 0.82,
      metalness: 0.05,
    });
    const rwy = new THREE.Mesh(rwyGeo, rwyMat);
    rwy.rotation.x = -Math.PI / 2;
    rwy.position.set(0, 0.04, -sc.runwayLengthM / 2);
    rwy.receiveShadow = true;
    this.group.add(rwy);

    // Subtle Red Target Box Glowing Side Border Markers (makes target super legible from afar!)
    const markerGeo = new THREE.BoxGeometry(1.1, 0.8, 1.1);
    const redMarkerMat = new THREE.MeshBasicMaterial({ color: 0xff454b });
    for (const z of [
      -sc.targetBoxStartM,
      -(sc.targetBoxStartM + sc.targetBoxLengthM),
      -(sc.targetBoxStartM + sc.targetBoxLengthM * 0.5),
    ]) {
      for (const side of [-1, 1] as const) {
        const m = new THREE.Mesh(markerGeo, redMarkerMat);
        m.position.set(side * (sc.runwayWidthM / 2 + 2.2), 0.4, z);
        this.group.add(m);
      }
    }

    // Taxiway connector to hangars (left side)
    const taxi = new THREE.Mesh(
      new THREE.PlaneGeometry(24, sc.runwayLengthM * 0.65),
      new THREE.MeshStandardMaterial({ color: sc.timeOfDay === 'night' ? 0x20252c : 0x3a3f46, roughness: 0.88 })
    );
    taxi.rotation.x = -Math.PI / 2;
    taxi.position.set(-sc.runwayWidthM / 2 - 48, 0.02, -sc.runwayLengthM * 0.55);
    this.group.add(taxi);
  }

  private buildApproachAndRunwayLights(sc: Scenario): void {
    const bulbGeo = new THREE.SphereGeometry(sc.timeOfDay === 'night' || sc.timeOfDay === 'fog' ? 0.95 : 0.62, 8, 8);
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const warmMat = new THREE.MeshBasicMaterial({ color: 0xffe9b5 });
    const amberMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x22e568 });
    const redMat = new THREE.MeshBasicMaterial({ color: 0xff3038 });

    // Sequenced Approach Lighting System (ALS) ahead of threshold (+Z)
    for (let d = 60; d <= 900; d += 60) {
      // Crossbar lights
      const width = d === 300 ? 18 : 6;
      for (let x = -width; x <= width; x += 6) {
        const l = new THREE.Mesh(bulbGeo, whiteMat);
        l.position.set(x, 0.6, d);
        this.group.add(l);
      }
      // Center rabbit strobe
      const rabbit = new THREE.Mesh(
        new THREE.SphereGeometry(sc.timeOfDay === 'night' || sc.timeOfDay === 'fog' ? 1.5 : 1.0, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xe0f2fe })
      );
      rabbit.position.set(0, 1.0, d);
      this.group.add(rabbit);
      this.rabbitLights.push(rabbit);
    }

    // Green Threshold Lights
    for (let x = -sc.runwayWidthM / 2; x <= sc.runwayWidthM / 2; x += 4) {
      const g = new THREE.Mesh(bulbGeo, greenMat);
      g.position.set(x, 0.45, 2);
      this.group.add(g);
    }

    // Red End-of-Runway Lights
    for (let x = -sc.runwayWidthM / 2; x <= sc.runwayWidthM / 2; x += 5) {
      const r = new THREE.Mesh(bulbGeo, redMat);
      r.position.set(x, 0.45, -sc.runwayLengthM - 2);
      this.group.add(r);
    }

    // Runway Edge Lights (white -> amber in final 550m)
    const edgeX = sc.runwayWidthM / 2 + 1.8;
    for (let z = 0; z >= -sc.runwayLengthM; z -= 60) {
      const mat = z < -sc.runwayLengthM + 550 ? amberMat : warmMat;
      for (const side of [-1, 1] as const) {
        const edge = new THREE.Mesh(bulbGeo, mat);
        edge.position.set(side * edgeX, 0.5, z);
        this.group.add(edge);
      }
    }

    // Centerline lights (bright at night / fog)
    if (sc.timeOfDay === 'night' || sc.timeOfDay === 'fog') {
      const clGeo = new THREE.SphereGeometry(0.42, 6, 6);
      for (let z = -30; z >= -sc.runwayLengthM + 30; z -= 55) {
        const cl = new THREE.Mesh(clGeo, z < -sc.runwayLengthM + 300 ? redMat : whiteMat);
        cl.position.set(0, 0.14, z);
        this.group.add(cl);
      }
    }
  }

  private buildPAPI(sc: Scenario): void {
    // 4-light PAPI bar on left side of touchdown aiming zone
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1a1f24, roughness: 0.7 });
    const barZ = -sc.aimPointM;
    const startX = -sc.runwayWidthM / 2 - 11;

    for (let i = 0; i < 4; i++) {
      const bx = startX - i * 5.2;
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.1, 1.4), baseMat);
      box.position.set(bx, 0.65, barZ);
      this.group.add(box);

      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 10, 10),
        new THREE.MeshBasicMaterial({ color: i < 2 ? 0xffffff : 0xff2b38 })
      );
      bulb.position.set(bx, 1.05, barZ + 0.85);
      this.group.add(bulb);
      this.papiBulbs.push(bulb);
    }
  }

  private buildAirportBuildings(sc: Scenario): void {
    const wallMat = new THREE.MeshStandardMaterial({ color: sc.timeOfDay === 'night' ? 0x3b424c : 0xd9dde2, roughness: 0.8 });
    const roofMat = new THREE.MeshStandardMaterial({ color: sc.timeOfDay === 'night' ? 0x222830 : 0x5d6770, roughness: 0.65 });
    const winMat = new THREE.MeshBasicMaterial({ color: sc.timeOfDay === 'night' || sc.timeOfDay === 'sunset' ? 0xffdfa0 : 0x2c4a62 });

    const sideX = -sc.runwayWidthM / 2 - 96;
    const baseZ = -sc.runwayLengthM * 0.56;

    // Two curved-roof aircraft hangars
    for (let i = 0; i < 2; i++) {
      const hz = baseZ + i * 86;
      const hangar = new THREE.Mesh(new THREE.BoxGeometry(44, 15, 62), wallMat);
      hangar.position.set(sideX, 7.5, hz);
      hangar.castShadow = true;
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(22.5, 22.5, 62, 16, 1, false, 0, Math.PI), roofMat);
      roof.rotation.z = Math.PI / 2;
      roof.rotation.y = Math.PI / 2;
      roof.position.set(sideX, 15, hz);
      roof.scale.set(1, 0.35, 1);
      this.group.add(hangar, roof);
    }

    // Main Terminal building
    const term = new THREE.Mesh(new THREE.BoxGeometry(36, 14, 110), wallMat);
    term.position.set(sideX - 8, 7, baseZ - 145);
    const termWin = new THREE.Mesh(new THREE.BoxGeometry(36.8, 5, 102), winMat);
    termWin.position.set(sideX - 8, 8.5, baseZ - 145);
    this.group.add(term, termWin);

    // ATC Control Tower
    const towerShaft = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.6, 36, 8), wallMat);
    towerShaft.position.set(sideX + 8, 18, baseZ - 235);
    const towerCab = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 6.2, 7.5, 8), winMat);
    towerCab.position.set(sideX + 8, 38.5, baseZ - 235);
    const towerRoof = new THREE.Mesh(new THREE.CylinderGeometry(9.2, 9.2, 1.8, 8), roofMat);
    towerRoof.position.set(sideX + 8, 43, baseZ - 235);
    this.towerBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0x22e568 })
    );
    this.towerBeacon.position.set(sideX + 8, 45.2, baseZ - 235);
    this.group.add(towerShaft, towerCab, towerRoof, this.towerBeacon);
  }

  private buildWindsock(sc: Scenario): void {
    const wx = sc.runwayWidthM / 2 + 24;
    const wz = -140;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.2, 8.5, 8),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 })
    );
    pole.position.set(wx, 4.25, wz);
    this.group.add(pole);

    const sockRoot = new THREE.Group();
    sockRoot.position.set(wx, 8.2, wz);
    // Point windsock downwind (opposite windDirDeg)
    sockRoot.rotation.y = (sc.windDirDeg * Math.PI) / 180;
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55 - i * 0.08, 0.47 - i * 0.08, 0.9, 10, 1, true),
        new THREE.MeshStandardMaterial({
          color: i % 2 === 0 ? 0xff4d1f : 0xf8fafc,
          side: THREE.DoubleSide,
          roughness: 0.7,
        })
      );
      seg.rotation.x = Math.PI / 2;
      seg.position.set(0, -i * 0.08, i * 0.88 + 0.45);
      sockRoot.add(seg);
      this.windsockSegments.push(seg);
    }
    this.group.add(sockRoot);
  }

  private buildMountains(sc: Scenario): void {
    if (sc.id === 'bom-27' || sc.id === 'atq-34') return; // Coastal / flat plains

    const isPakyong = sc.id === 'pyg-20';
    const rockColor = isPakyong ? 0x6f5a4b : 0x5c6d63;
    const rockMat = new THREE.MeshStandardMaterial({ color: rockColor, roughness: 0.95, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaeef2, roughness: 0.88, flatShading: true });

    const createPeak = (x: number, z: number, radius: number, height: number, snowCap: boolean) => {
      const geo = new THREE.ConeGeometry(radius, height, 7 + Math.floor(Math.random() * 3));
      const mesh = new THREE.Mesh(geo, rockMat);
      mesh.position.set(x, height * 0.46, z);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(mesh);

      if (snowCap && height > 380) {
        const capH = height * 0.34;
        const cap = new THREE.Mesh(
          new THREE.ConeGeometry(radius * 0.36, capH, 7),
          snowMat
        );
        cap.position.set(x, height * 0.79, z);
        cap.rotation.y = mesh.rotation.y;
        this.group.add(cap);
      }
    };

    if (isPakyong) {
      // Wide dramatic Himalayan valley enclosing left, right, and beyond the runway (never blocks approach path!)
      for (let z = 3600; z >= -3600; z -= 480) {
        const leftDist = 1180 + Math.random() * 480;
        const rightDist = 1150 + Math.random() * 460;
        createPeak(-leftDist, z, 520 + Math.random() * 340, 440 + Math.random() * 520, true);
        createPeak(rightDist, z + 150, 520 + Math.random() * 360, 480 + Math.random() * 560, true);
        // Back towering ridge walls
        createPeak(-2150 - Math.random() * 400, z, 780, 760 + Math.random() * 520, true);
        createPeak(2150 + Math.random() * 400, z, 780, 790 + Math.random() * 540, true);
      }
      // Snow-capped skyline backdrop straight ahead past the runway!
      for (let x = -3200; x <= 3200; x += 640) {
        createPeak(x, -4200 - Math.random() * 800, 820 + Math.random() * 380, 720 + Math.random() * 640, true);
      }
    } else {
      // Islamabad Margalla gentle distant foothills
      for (let x = -3400; x <= 3400; x += 600) {
        createPeak(x, -3800 - Math.random() * 600, 820, 260 + Math.random() * 240, false);
      }
      for (let z = 1200; z >= -3000; z -= 700) {
        createPeak(-1800 - Math.random() * 500, z, 650, 210 + Math.random() * 180, false);
        createPeak(1800 + Math.random() * 500, z, 650, 210 + Math.random() * 180, false);
      }
    }
  }

  private buildCitySkyline(sc: Scenario): void {
    const bldgMat = new THREE.MeshStandardMaterial({ color: 0x161f2e, roughness: 0.7 });
    const winLight = new THREE.MeshBasicMaterial({ color: 0xffd580 });
    for (let i = 0; i < 65; i++) {
      const side = Math.random() > 0.5 ? 1 : -1;
      const x = side * (320 + Math.random() * 1400);
      const z = -150 - Math.random() * 2400;
      const h = 28 + Math.random() * 145;
      const w = 18 + Math.random() * 36;
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), bldgMat);
      b.position.set(x, h / 2, z);
      this.group.add(b);
      if (i % 2 === 0) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, 2.5), winLight);
        cap.position.set(x, h + 1.2, z);
        this.group.add(cap);
      }
    }
    void sc;
  }

  private buildTrees(sc: Scenario): void {
    const count = sc.timeOfDay === 'night' ? 120 : 280;
    const crownGeo = new THREE.DodecahedronGeometry(6.2, 0);
    const crownMat = new THREE.MeshStandardMaterial({
      color: sc.timeOfDay === 'night' ? 0x102216 : sc.id === 'pyg-20' ? 0x263f22 : 0x2d4f28,
      roughness: 0.9,
      flatShading: true,
    });
    const inst = new THREE.InstancedMesh(crownGeo, crownMat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      let x = side * (165 + Math.random() * 560);
      let z = 1900 - Math.random() * 4200;
      // Keep clear of buildings area
      if (x < -80 && x > -260 && z < -450 && z > -1350) {
        x -= 220;
      }
      // Keep Mumbai ocean clear
      if (sc.id === 'bom-27' && z > 180) {
        z = -Math.random() * 2200;
      }
      const s = 0.7 + Math.random() * 1.15;
      dummy.position.set(x, 4.8 * s, z);
      dummy.scale.set(s, s * (0.9 + Math.random() * 0.4), s);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  public update(t: FlightTelemetry, dt: number): void {
    this.time += dt;

    // Sequenced Approach Rabbit Lights racing toward the runway threshold!
    const n = this.rabbitLights.length;
    if (n > 0) {
      const phase = ((this.time * 2.2) % 1) * n;
      for (let i = 0; i < n; i++) {
        // March from farthest (index n-1) to threshold (index 0)
        const revIdx = n - 1 - i;
        const active = Math.abs(revIdx - phase) < 1.1;
        this.rabbitLights[i].visible = active;
      }
    }

    // Dynamic 4-Light PAPI colors matching real glideslope angle!
    // Thresholds: >3.5° (4W), 3.17-3.5° (3W 1R), 2.83-3.17° (2W 2R = IDEAL!), 2.5-2.83° (1W 3R), <2.5° (4R)
    const gs = t.glideSlopeAngleDeg;
    const whiteCount = gs >= 3.5 ? 4 : gs >= 3.17 ? 3 : gs >= 2.83 ? 2 : gs >= 2.5 ? 1 : 0;
    for (let i = 0; i < this.papiBulbs.length; i++) {
      const isWhite = i < whiteCount;
      (this.papiBulbs[i].material as THREE.MeshBasicMaterial).color.setHex(
        isWhite ? 0xffffff : 0xff2b38
      );
    }

    // Rotating green/white ATC tower beacon
    if (this.towerBeacon) {
      const isGreen = Math.sin(this.time * 3.0) > 0;
      (this.towerBeacon.material as THREE.MeshBasicMaterial).color.setHex(
        isGreen ? 0x22e568 : 0xffffff
      );
    }

    // Animate fluttering windsock
    for (let i = 0; i < this.windsockSegments.length; i++) {
      this.windsockSegments[i].position.x = Math.sin(this.time * 6.5 + i * 0.9) * (0.04 + i * 0.04);
    }

    // Keep infinite sky dome, ground plane & shadow camera following aircraft smoothly!
    if (this.skyDome) {
      this.skyDome.position.set(t.x, 0, t.z);
    }
    if (this.sunDisc && this.activeScenario) {
      const elev = (this.activeScenario.sunElevationDeg * Math.PI) / 180;
      const azim = (this.activeScenario.sunAzimuthDeg * Math.PI) / 180;
      const sunDist = 8500;
      // Gently lower sun toward golden sunset horizon across the Nagpur→Mumbai flight!
      const prog = this.activeScenario.isRoute ? t.routeProgress : 0;
      const dynamicElev = elev * (1 - prog * 0.62);
      this.sunDisc.position.set(
        t.x + Math.sin(azim) * Math.cos(dynamicElev) * sunDist,
        Math.sin(dynamicElev) * sunDist,
        t.z - Math.cos(azim) * Math.cos(dynamicElev) * sunDist
      );
      this.sunDisc.lookAt(t.x, t.y, t.z);
    }
    if (this.groundMesh && this.farmTex) {
      this.groundMesh.position.x = t.x;
      this.groundMesh.position.z = t.z;
      const uvScale = 16 / 22000;
      this.farmTex.offset.set(t.x * uvScale, -t.z * uvScale);
    }
    if (this.sunLight) {
      this.sunLight.position.set(t.x - 160, 260, t.z - 120);
      this.sunLight.target.position.set(t.x, 0, t.z);
      this.sunLight.target.updateMatrixWorld();
    }

    // Gentle morning -> golden sunset fog color shift on Nagpur→Mumbai route!
    if (this.activeScenario?.isRoute && this.activeScene?.fog instanceof THREE.FogExp2) {
      const cStart = new THREE.Color(0xc8d2da); // crisp Nagpur morning
      const cEnd = new THREE.Color(0xd99e7e); // warm Mumbai sunset coast
      cStart.lerp(cEnd, t.routeProgress);
      this.activeScene.fog.color.copy(cStart);
      if (this.activeScene.background instanceof THREE.Color) {
        this.activeScene.background.copy(cStart);
      }
    }

    // Pulse sky waypoint rings gently & fade active ring
    for (let i = 0; i < this.waypointRings.length; i++) {
      const ring = this.waypointRings[i];
      const mat = ring.material as THREE.MeshBasicMaterial;
      const isActive = i === t.activeWaypointIndex;
      mat.color.setHex(isActive ? 0x34d399 : i < t.activeWaypointIndex ? 0x475569 : 0x38bdf8);
      mat.opacity = isActive ? 0.52 + Math.sin(this.time * 4) * 0.2 : 0.22;
      ring.rotation.z = this.time * (isActive ? 0.35 : 0.08);
    }
  }

  public clear(): void {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
  }
}
