import * as THREE from 'three';
import { createFuselageTexture } from '../textures';
import { FlightTelemetry } from '../types';

export class AircraftModel {
  public readonly root = new THREE.Group();

  private readonly fuselageGroup = new THREE.Group();
  private readonly fanBlades: THREE.Group[] = [];
  private readonly leftFlapGroup: THREE.Group[] = [];
  private readonly rightFlapGroup: THREE.Group[] = [];
  private readonly leftSpoilers: THREE.Mesh[] = [];
  private readonly rightSpoilers: THREE.Mesh[] = [];
  private leftAileron!: THREE.Mesh;
  private rightAileron!: THREE.Mesh;
  private leftElevator!: THREE.Mesh;
  private rightElevator!: THREE.Mesh;
  private rudder!: THREE.Mesh;

  // Landing gear rigs
  private noseGearPivot!: THREE.Group;
  private noseOleoGroup!: THREE.Group;
  private noseWheelMesh!: THREE.Group;
  private noseDoors: THREE.Mesh[] = [];

  private leftMainPivot!: THREE.Group;
  private leftMainOleo!: THREE.Group;
  private leftMainWheels!: THREE.Group;
  private leftMainDoor!: THREE.Mesh;

  private rightMainPivot!: THREE.Group;
  private rightMainOleo!: THREE.Group;
  private rightMainWheels!: THREE.Group;
  private rightMainDoor!: THREE.Mesh;

  // Lighting
  private strobeLights: THREE.Mesh[] = [];
  private beaconLight!: THREE.Mesh;
  private landingSpot?: THREE.SpotLight;
  private landingGlowMeshes: THREE.Mesh[] = [];
  private gearLandingGlow?: THREE.Mesh;
  private strobeTimer = 0;

  constructor(isNightOrFog: boolean) {
    this.buildFuselage();
    this.buildWingsAndSurfaces();
    this.buildTail();
    this.buildEngines();
    this.buildLandingGear();
    this.buildLights(isNightOrFog);
    this.root.add(this.fuselageGroup);
  }

  private buildFuselage(): void {
    const fuseTex = createFuselageTexture();
    const fuseMat = new THREE.MeshStandardMaterial({
      map: fuseTex,
      roughness: 0.34,
      metalness: 0.12,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f4f7,
      roughness: 0.34,
      metalness: 0.14,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x0f1f2c,
      roughness: 0.12,
      metalness: 0.78,
    });

    // Main cylinder fuselage oriented along Z (nose = -Z, tail = +Z)
    const bodyGeo = new THREE.CylinderGeometry(1.78, 1.78, 17.8, 24);
    bodyGeo.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, fuseMat);
    body.castShadow = true;
    body.receiveShadow = true;
    this.fuselageGroup.add(body);

    // Tapered nose cone (-Z)
    const noseGeo = new THREE.SphereGeometry(1.78, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5);
    noseGeo.scale(1, 0.94, 2.2);
    noseGeo.rotateX(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, whiteMat);
    nose.position.set(0, -0.04, -8.85);
    nose.castShadow = true;
    this.fuselageGroup.add(nose);

    // Dark weather radome tip
    const radomeGeo = new THREE.SphereGeometry(0.55, 16, 12);
    radomeGeo.scale(1, 0.9, 1.35);
    const radome = new THREE.Mesh(
      radomeGeo,
      new THREE.MeshStandardMaterial({ color: 0x262d33, roughness: 0.45 })
    );
    radome.position.set(0, -0.18, -12.25);
    this.fuselageGroup.add(radome);

    // Sleek recessed cockpit windshield band (cleanly wraps nose upper curve without poking out)
    const visorGeo = new THREE.SphereGeometry(1.52, 20, 12, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.28, Math.PI * 0.19);
    visorGeo.rotateX(-Math.PI / 2);
    visorGeo.scale(1.06, 0.92, 1.35);
    const visor = new THREE.Mesh(visorGeo, glassMat);
    visor.position.set(0, 0.22, -9.45);
    this.fuselageGroup.add(visor);

    // Tapered tail cone (+Z): narrow end (0.42) MUST point aft (+Z), wide base (1.78) meets fuselage (-Z)!
    const tailConeGeo = new THREE.CylinderGeometry(0.42, 1.78, 7.8, 24);
    tailConeGeo.rotateX(Math.PI / 2);
    const tailCone = new THREE.Mesh(tailConeGeo, whiteMat);
    tailCone.position.set(0, 0.42, 12.65);
    tailCone.rotation.x = -0.10;
    tailCone.castShadow = true;
    this.fuselageGroup.add(tailCone);

    // Rounded APU tail cap
    const apuCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0x3a434d, roughness: 0.5, metalness: 0.35 })
    );
    apuCap.position.set(0, 0.80, 16.5);
    this.fuselageGroup.add(apuCap);

    // Wing-body belly fairing
    const bellyGeo = new THREE.BoxGeometry(3.9, 0.95, 7.8);
    const belly = new THREE.Mesh(bellyGeo, new THREE.MeshStandardMaterial({ color: 0xd0d7dd, roughness: 0.45 }));
    belly.position.set(0, -1.3, 0.5);
    this.fuselageGroup.add(belly);

    // Dorsal VHF antennas
    const antMat = new THREE.MeshStandardMaterial({ color: 0xe6eaee, roughness: 0.5 });
    const ant1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.55), antMat);
    ant1.position.set(0, 1.92, -3.5);
    const ant2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.45), antMat);
    ant2.position.set(0, 1.88, 3.2);
    this.fuselageGroup.add(ant1, ant2);
  }

  private buildWingsAndSurfaces(): void {
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0xe6ebef,
      roughness: 0.36,
      metalness: 0.16,
    });
    const darkSurfaceMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4ad,
      roughness: 0.45,
      metalness: 0.25,
    });
    const wingletMat = new THREE.MeshStandardMaterial({
      color: 0x0f8a5f,
      roughness: 0.35,
      metalness: 0.2,
    });
    const spoilerMat = new THREE.MeshStandardMaterial({
      color: 0x5c6670,
      roughness: 0.5,
      metalness: 0.35,
    });

    // Helper to build swept symmetric wing half
    const buildHalfWing = (side: 1 | -1) => {
      const wingGroup = new THREE.Group();

      // Main wing box extruded shape
      const shape = new THREE.Shape();
      shape.moveTo(0, -2.5);
      shape.lineTo(14.6, 2.35);
      shape.lineTo(14.6, 3.7);
      shape.lineTo(0, 3.35);
      shape.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.38,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.08,
        bevelSegments: 2,
      });
      extrudeGeo.rotateX(Math.PI / 2); // XY shape -> XZ plane
      if (side === -1) {
        extrudeGeo.scale(-1, 1, 1);
        extrudeGeo.computeVertexNormals();
      }

      const mainWing = new THREE.Mesh(extrudeGeo, wingMat);
      mainWing.castShadow = true;
      mainWing.receiveShadow = true;
      wingGroup.position.set(0, -0.78, 0.2);
      // Slight realistic dihedral angle (4.5 deg)
      wingGroup.rotation.z = side * 0.075;
      wingGroup.add(mainWing);

      // Leading edge metallic slat strip
      const slatGeo = new THREE.BoxGeometry(14.8, 0.16, 0.32);
      const slat = new THREE.Mesh(slatGeo, darkSurfaceMat);
      slat.position.set(side * 7.25, -0.18, -0.05);
      slat.rotation.y = side * -0.32;
      wingGroup.add(slat);

      // Upturned blended Winglet
      const wlShape = new THREE.Shape();
      wlShape.moveTo(0, 0);
      wlShape.lineTo(1.25, 0);
      wlShape.lineTo(0.85, 2.15);
      wlShape.lineTo(0.2, 2.15);
      wlShape.closePath();
      const wlGeo = new THREE.ExtrudeGeometry(wlShape, { depth: 0.12, bevelEnabled: false });
      wlGeo.rotateY(Math.PI / 2);
      const winglet = new THREE.Mesh(wlGeo, wingletMat);
      winglet.position.set(side * 14.52 - (side === 1 ? 0.06 : 0.06), -0.05, 3.65);
      winglet.rotation.z = side * -0.16;
      winglet.castShadow = true;
      wingGroup.add(winglet);

      // Slotted Trailing-Edge Flaps (inboard + outboard segments!)
      const flapSegs = [
        { x: side * 3.85, w: 3.9, z: 3.38 },
        { x: side * 7.9, w: 3.9, z: 3.46 },
      ];
      for (const seg of flapSegs) {
        const pivot = new THREE.Group();
        pivot.position.set(seg.x, -0.25, seg.z);
        pivot.rotation.y = side * -0.025;
        const flapMesh = new THREE.Mesh(new THREE.BoxGeometry(seg.w, 0.14, 1.15), darkSurfaceMat);
        flapMesh.position.set(0, 0, 0.56);
        flapMesh.castShadow = true;
        pivot.add(flapMesh);
        wingGroup.add(pivot);
        if (side === 1) this.rightFlapGroup.push(pivot);
        else this.leftFlapGroup.push(pivot);
      }

      // Top-wing Airbrake / Spoiler Panels (pop up when Airbrake engaged!)
      const spoilerOffsets = [3.6, 5.4, 7.2, 9.0];
      for (const sx of spoilerOffsets) {
        const sMesh = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.07, 0.72), spoilerMat);
        sMesh.geometry.translate(0, 0.035, 0.36); // hinge at leading edge
        sMesh.position.set(side * sx, 0.07, 2.25 + (sx - 3.6) * 0.06);
        sMesh.rotation.y = side * -0.03;
        wingGroup.add(sMesh);
        if (side === 1) this.rightSpoilers.push(sMesh);
        else this.leftSpoilers.push(sMesh);
      }

      // Outboard Aileron
      const ailMesh = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.12, 0.7), whiteMatOr(wingMat));
      ailMesh.geometry.translate(0, 0, 0.35);
      ailMesh.position.set(side * 12.1, -0.18, 3.42);
      ailMesh.rotation.y = side * -0.04;
      wingGroup.add(ailMesh);
      if (side === 1) this.rightAileron = ailMesh;
      else this.leftAileron = ailMesh;

      this.fuselageGroup.add(wingGroup);
    };

    buildHalfWing(1);
    buildHalfWing(-1);
  }

  private buildTail(): void {
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0x0f8a5f,
      roughness: 0.34,
      metalness: 0.16,
    });
    const stabMat = new THREE.MeshStandardMaterial({
      color: 0xe6ebef,
      roughness: 0.36,
      metalness: 0.15,
    });

    // Vertical Stabilizer Fin
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(4.8, 0);
    finShape.lineTo(7.4, 5.4);
    finShape.lineTo(5.2, 5.4);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 });
    finGeo.rotateY(-Math.PI / 2); // sweep goes toward +Z
    const fin = new THREE.Mesh(finGeo, tailMat);
    fin.position.set(0.16, 1.45, 9.6);
    fin.castShadow = true;
    this.fuselageGroup.add(fin);

    // Rudder hinged at trailing edge
    this.rudder = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4.7, 1.15), stabMat);
    this.rudder.geometry.translate(0, 0, 0.57);
    this.rudder.position.set(0, 4.05, 14.95);
    this.rudder.rotation.x = -0.38;
    this.fuselageGroup.add(this.rudder);

    // Horizontal Stabilizers + Elevators
    for (const side of [-1, 1] as const) {
      const hShape = new THREE.Shape();
      hShape.moveTo(0, -1.1);
      hShape.lineTo(5.2, 1.35);
      hShape.lineTo(5.2, 2.25);
      hShape.lineTo(0, 1.45);
      hShape.closePath();
      const hGeo = new THREE.ExtrudeGeometry(hShape, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 });
      hGeo.rotateX(Math.PI / 2);
      if (side === -1) {
        hGeo.scale(-1, 1, 1);
        hGeo.computeVertexNormals();
      }
      const hStab = new THREE.Mesh(hGeo, stabMat);
      hStab.position.set(0, 1.28, 13.5);
      hStab.rotation.z = side * 0.08;
      hStab.castShadow = true;
      this.fuselageGroup.add(hStab);

      const elev = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 0.65), stabMat);
      elev.geometry.translate(0, 0, 0.32);
      elev.position.set(side * 2.55, 1.35, 15.1);
      elev.rotation.y = side * -0.14;
      this.fuselageGroup.add(elev);
      if (side === 1) this.rightElevator = elev;
      else this.leftElevator = elev;
    }
  }

  private buildEngines(): void {
    const cowlingMat = new THREE.MeshStandardMaterial({
      color: 0xeef2f5,
      roughness: 0.32,
      metalness: 0.25,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x20272e,
      roughness: 0.45,
      metalness: 0.65,
    });
    const intakeLipMat = new THREE.MeshStandardMaterial({
      color: 0xc2cbd4,
      roughness: 0.2,
      metalness: 0.85,
    });
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0xd8dfe6, roughness: 0.42 });

    for (const side of [-1, 1] as const) {
      const engGroup = new THREE.Group();
      engGroup.position.set(side * 5.0, -1.65, -0.65);

      // Pylon strut attaching nacelle to wing
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.25, 2.7), pylonMat);
      pylon.position.set(0, 0.9, 0.5);
      engGroup.add(pylon);

      // Outer cowling cylinder
      const cowlGeo = new THREE.CylinderGeometry(0.95, 0.86, 3.35, 24, 1, true);
      cowlGeo.rotateX(Math.PI / 2);
      const cowl = new THREE.Mesh(cowlGeo, cowlingMat);
      cowl.castShadow = true;
      engGroup.add(cowl);

      // Front shiny inlet lip torus
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.93, 0.08, 12, 24), intakeLipMat);
      lip.position.z = -1.67;
      engGroup.add(lip);

      // Inner dark intake core
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.88, 0.72, 2.4, 20),
        darkMat
      );
      core.rotation.x = Math.PI / 2;
      core.position.z = -0.35;
      engGroup.add(core);

      // Rear exhaust cone
      const exhaust = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.65, 18), darkMat);
      exhaust.rotation.x = Math.PI / 2;
      exhaust.position.z = 2.1;
      engGroup.add(exhaust);

      // Spinning Fan Blades group!
      const fanGroup = new THREE.Group();
      fanGroup.position.z = -1.48;
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 12), darkMat);
      spinner.rotation.x = -Math.PI / 2;
      spinner.position.z = -0.15;
      fanGroup.add(spinner);

      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x454f59, metalness: 0.8, roughness: 0.25 });
      for (let b = 0; b < 14; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.76, 0.05), bladeMat);
        const angle = (b / 14) * Math.PI * 2;
        blade.position.set(Math.cos(angle) * 0.48, Math.sin(angle) * 0.48, 0);
        blade.rotation.z = angle - Math.PI / 2;
        blade.rotation.y = 0.4;
        fanGroup.add(blade);
      }
      engGroup.add(fanGroup);
      this.fanBlades.push(fanGroup);

      this.fuselageGroup.add(engGroup);
    }
  }

  private buildLandingGear(): void {
    const strutMat = new THREE.MeshStandardMaterial({ color: 0xc8d0d8, metalness: 0.7, roughness: 0.3 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.88 });
    const hubMat = new THREE.MeshStandardMaterial({ color: 0x8e98a2, metalness: 0.65, roughness: 0.35 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xd0d7dd, roughness: 0.42, side: THREE.DoubleSide });

    const createWheel = (radius: number, width: number) => {
      const wg = new THREE.Group();
      const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 18);
      tireGeo.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const hubGeo = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.04, 12);
      hubGeo.rotateZ(Math.PI / 2);
      const hub = new THREE.Mesh(hubGeo, hubMat);
      wg.add(tire, hub);
      return wg;
    };

    // --- NOSE GEAR ---
    this.noseGearPivot = new THREE.Group();
    this.noseGearPivot.position.set(0, -1.52, -9.6);

    const nUpper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 1.05, 10), strutMat);
    nUpper.position.y = -0.52;
    this.noseGearPivot.add(nUpper);

    this.noseOleoGroup = new THREE.Group();
    const nLower = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.78, 10), strutMat);
    nLower.position.y = -1.1;
    this.noseOleoGroup.add(nLower);

    this.noseWheelMesh = new THREE.Group();
    this.noseWheelMesh.position.set(0, -1.35, 0);
    const nwL = createWheel(0.38, 0.2);
    nwL.position.x = -0.22;
    const nwR = createWheel(0.38, 0.2);
    nwR.position.x = 0.22;
    this.noseWheelMesh.add(nwL, nwR);
    this.noseOleoGroup.add(this.noseWheelMesh);
    this.noseGearPivot.add(this.noseOleoGroup);

    // Nose landing light glow attached to nose strut
    this.gearLandingGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff8dc })
    );
    this.gearLandingGlow.position.set(0, -0.78, -0.18);
    this.noseGearPivot.add(this.gearLandingGlow);

    // Nose Bay Doors
    for (const side of [-1, 1] as const) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 1.65), doorMat);
      door.geometry.translate(side * -0.21, 0, 0);
      door.position.set(side * 0.42, -1.62, -9.3);
      this.fuselageGroup.add(door);
      this.noseDoors.push(door);
    }

    this.fuselageGroup.add(this.noseGearPivot);

    // --- LEFT & RIGHT MAIN GEAR ---
    const buildMainGear = (side: 1 | -1) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 3.1, -1.25, 0.8);

      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.14, 1.15, 12), strutMat);
      upper.position.y = -0.58;
      pivot.add(upper);

      // Diagonal side brace
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.08), strutMat);
      brace.position.set(side * -0.45, -0.42, 0);
      brace.rotation.z = side * -0.68;
      pivot.add(brace);

      const oleo = new THREE.Group();
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 12), strutMat);
      lower.position.y = -1.18;
      oleo.add(lower);

      const bogie = new THREE.Group();
      bogie.position.set(0, -1.48, 0);
      // 4-wheel bogie beam (or heavy dual-tandem main wheels)
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 1.15), strutMat);
      bogie.add(beam);
      const wFL = createWheel(0.52, 0.34);
      wFL.position.set(-0.34, 0, -0.45);
      const wFR = createWheel(0.52, 0.34);
      wFR.position.set(0.34, 0, -0.45);
      const wRL = createWheel(0.52, 0.34);
      wRL.position.set(-0.34, 0, 0.45);
      const wRR = createWheel(0.52, 0.34);
      wRR.position.set(0.34, 0, 0.45);
      bogie.add(wFL, wFR, wRL, wRR);

      oleo.add(bogie);
      pivot.add(oleo);

      const door = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 1.6), doorMat);
      door.geometry.translate(side * 0.88, 0, 0);
      door.position.set(side * 1.4, -1.62, 0.8);
      this.fuselageGroup.add(door);

      this.fuselageGroup.add(pivot);
      return { pivot, oleo, bogie, door };
    };

    const left = buildMainGear(-1);
    this.leftMainPivot = left.pivot;
    this.leftMainOleo = left.oleo;
    this.leftMainWheels = left.bogie;
    this.leftMainDoor = left.door;

    const right = buildMainGear(1);
    this.rightMainPivot = right.pivot;
    this.rightMainOleo = right.oleo;
    this.rightMainWheels = right.bogie;
    this.rightMainDoor = right.door;
  }

  private buildLights(isNightOrFog: boolean): void {
    // Wingtip Navigation Lights (Port = Red, Starboard = Green)
    const portNav = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xff2b2b })
    );
    portNav.position.set(-14.62, 0.35, 3.6);
    const stbdNav = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x1aff64 })
    );
    stbdNav.position.set(14.62, 0.35, 3.6);
    this.fuselageGroup.add(portNav, stbdNav);

    // Wingtip & tail white strobes
    const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sLeft = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), strobeMat);
    sLeft.position.set(-14.7, 0.38, 3.72);
    const sRight = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), strobeMat);
    sRight.position.set(14.7, 0.38, 3.72);
    const sTail = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), strobeMat);
    sTail.position.set(0, 0.85, 16.92);
    this.fuselageGroup.add(sLeft, sRight, sTail);
    this.strobeLights.push(sLeft, sRight, sTail);

    // Red anti-collision beacon on top fuselage
    this.beaconLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2626 })
    );
    this.beaconLight.position.set(0, 1.85, 0.5);
    this.fuselageGroup.add(this.beaconLight);

    // Wing-root landing lights glow
    for (const side of [-1, 1] as const) {
      const glow = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff5d4 })
      );
      glow.position.set(side * 2.1, -0.78, -2.15);
      this.fuselageGroup.add(glow);
      this.landingGlowMeshes.push(glow);
    }

    // Real runway-illuminating SpotLight (night/fog)
    if (isNightOrFog) {
      const spot = new THREE.SpotLight(0xfff4d6, 9, 280, Math.PI * 0.22, 0.65, 1.15);
      spot.position.set(0, -1.2, -10.5);
      spot.target.position.set(0, -14, -120);
      this.fuselageGroup.add(spot, spot.target);
      this.landingSpot = spot;
    }
  }

  public setExteriorVisible(visible: boolean): void {
    this.fuselageGroup.visible = visible;
  }

  public update(t: FlightTelemetry, dt: number): void {
    // Sync root transform (remember roll sign inversion for Three.js YXZ!)
    this.root.position.set(t.x, t.y, t.z);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(t.pitch, t.yaw, -t.roll);

    // Spin jet fan blades proportionally to N1 spool
    const spinSpeed = 8 + t.throttleActual * 42;
    for (const fan of this.fanBlades) {
      fan.rotation.z += spinSpeed * dt;
    }

    // Animate Slotted Trailing-Edge Flaps (0 -> 0°, 1 -> 15°, 2 -> 35°)
    const flapRad =
      t.flapsProgress <= 1
        ? t.flapsProgress * 0.28
        : 0.28 + (t.flapsProgress - 1) * 0.34;
    const flapSlideZ = t.flapsProgress * 0.14;
    const flapSlideY = -t.flapsProgress * 0.08;
    for (const f of [...this.leftFlapGroup, ...this.rightFlapGroup]) {
      f.rotation.x = flapRad;
      f.position.y = -0.25 + flapSlideY;
      f.position.z = 3.38 + flapSlideZ;
    }

    // Animate Airbrake / Speedbrake Spoilers popping UP
    const spAngle = -t.airbrakeProgress * 0.92;
    for (const sp of [...this.leftSpoilers, ...this.rightSpoilers]) {
      sp.rotation.x = spAngle;
    }

    // Animate Ailerons, Elevators, Rudder
    this.leftAileron.rotation.x = t.aileronDeflect * 0.35;
    this.rightAileron.rotation.x = -t.aileronDeflect * 0.35;
    this.leftElevator.rotation.x = -t.elevatorDeflect * 0.35;
    this.rightElevator.rotation.x = -t.elevatorDeflect * 0.35;
    this.rudder.rotation.y = -t.rudderDeflect * 0.36;

    // Animate Landing Gear Retraction / Extension + Bay Doors + Oleo Compression!
    const gp = t.gearProgress; // 0 = retracted, 1 = fully down & locked
    const gearAngle = (1 - gp) * (Math.PI * 0.54);

    // Nose gear swings forward/aft up into belly + visibly steers left/right on ground!
    this.noseGearPivot.rotation.x = -gearAngle;
    this.noseGearPivot.rotation.y = (t.noseSteerDeg * Math.PI) / 180;
    this.noseGearPivot.visible = gp > 0.04;
    this.noseOleoGroup.position.y = t.oleoCompressionNose * 0.34;

    // Main gear pivots inward into belly
    this.leftMainPivot.rotation.z = gearAngle;
    this.rightMainPivot.rotation.z = -gearAngle;
    this.leftMainPivot.visible = gp > 0.04;
    this.rightMainPivot.visible = gp > 0.04;
    this.leftMainOleo.position.y = t.oleoCompressionMain * 0.36;
    this.rightMainOleo.position.y = t.oleoCompressionMain * 0.36;

    // Gear bay doors open first during transit, close when fully retracted
    const doorOpen = gp < 0.03 ? 0 : Math.min(1, gp * 2.4);
    for (let i = 0; i < this.noseDoors.length; i++) {
      const side = i === 0 ? -1 : 1;
      this.noseDoors[i].rotation.z = side * doorOpen * 1.45;
    }
    this.leftMainDoor.rotation.z = doorOpen * 1.38;
    this.rightMainDoor.rotation.z = -doorOpen * 1.38;

    // Spin wheels on ground rollout
    this.noseWheelMesh.rotation.x = -t.wheelSpinAngle;
    this.leftMainWheels.rotation.x = -t.wheelSpinAngle;
    this.rightMainWheels.rotation.x = -t.wheelSpinAngle;

    // Gear landing light visibility
    if (this.gearLandingGlow) this.gearLandingGlow.visible = gp > 0.85;
    if (this.landingSpot) this.landingSpot.intensity = gp > 0.4 ? 10 : 6.5;

    // Flashing strobes & anti-collision beacon
    this.strobeTimer += dt;
    const strobeOn = (this.strobeTimer % 1.1) < 0.08 || ((this.strobeTimer % 1.1) > 0.16 && (this.strobeTimer % 1.1) < 0.23);
    for (const st of this.strobeLights) st.visible = strobeOn;
    this.beaconLight.visible = (this.strobeTimer % 1.35) < 0.14;
    void this.landingGlowMeshes;
  }
}

function whiteMatOr(m: THREE.Material): THREE.Material {
  return m;
}
