import * as THREE from 'three';
import {
  ControlInputs,
  FLAPS_SPECS,
  FlightTelemetry,
  HandlingMode,
  Scenario,
} from './types';

const G = 9.81;
const RHO = 1.225;
const MPS_TO_KT = 1.943844;
const KT_TO_MPS = 1 / MPS_TO_KT;
const M_TO_FT = 3.28084;
const MPS_TO_FPM = 196.8504;
const DEG = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

// Narrow-body twin-jet specs (tuned for realistic feel + fun approach pacing)
const MASS_KG = 54000;
const WEIGHT_N = MASS_KG * G;
const WING_AREA_M2 = 115;
const ASPECT_RATIO = 9.5;
const OSWALD_E = 0.82;
const MAX_THRUST_N = 198000; // 2x 99 kN
const GEAR_BOTTOM_OFFSET_M = 3.25; // CG to wheel bottom when extended & unloaded
const BELLY_OFFSET_M = 1.65; // CG to fuselage underside
const WHEEL_RADIUS_M = 0.52;
const MAIN_GEAR_Z_OFFSET = 0.8; // meters aft of CG
const NOSE_GEAR_Z_OFFSET = -9.6; // meters forward of CG

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _velAir = new THREE.Vector3();
const _velLocal = new THREE.Vector3();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function moveToward(cur: number, target: number, maxDelta: number): number {
  if (Math.abs(target - cur) <= maxDelta) return target;
  return cur + Math.sign(target - cur) * maxDelta;
}

export interface PhysicsStepResult {
  telemetry: FlightTelemetry;
  event?: 'touchdown' | 'crash' | 'stopped' | 'gear_locked' | 'gear_up' | 'flap_move';
  impactFpm?: number;
}

export class FlightPhysics {
  private s: FlightTelemetry;
  private scenario: Scenario;
  private handling: HandlingMode;
  private prevPitchInput = 0;
  private prevRollInput = 0;
  private prevYawInput = 0;
  private prevGearLocked = false;
  private prevGearProgress = 0;
  private prevFlapsDetent = 0;
  private crashTriggered = false;
  private stoppedTriggered = false;

  // Angular rates for smooth inertia-damped response
  private pitchRate = 0;
  private rollRate = 0;
  private yawRate = 0;

  constructor(scenario: Scenario, handling: HandlingMode) {
    this.scenario = scenario;
    this.handling = handling;
    this.s = this.createInitialState(scenario, handling);
  }

  public setHandling(mode: HandlingMode): void {
    this.handling = mode;
  }

  public reset(scenario: Scenario, handling: HandlingMode): FlightTelemetry {
    this.scenario = scenario;
    this.handling = handling;
    this.s = this.createInitialState(scenario, handling);
    this.pitchRate = 0;
    this.rollRate = 0;
    this.yawRate = 0;
    this.prevGearLocked = this.s.gearLockedDown;
    this.prevGearProgress = this.s.gearProgress;
    this.prevFlapsDetent = this.s.flapsDetent;
    this.crashTriggered = false;
    this.stoppedTriggered = false;
    return this.getTelemetry();
  }

  private createInitialState(sc: Scenario, handling: HandlingMode): FlightTelemetry {
    const startAltM = sc.startAltitudeFt / M_TO_FT;
    const speedMps = sc.startSpeedKt * KT_TO_MPS;
    const glideAngle = -3.0 * DEG;
    const startGear = sc.startGearDown;
    const startFlaps = sc.startFlaps;

    const windRad = sc.windDirDeg * DEG;
    const windHeadMps = Math.cos(windRad) * sc.windSpeedKt * KT_TO_MPS;
    const windCrossMps = -Math.sin(windRad) * sc.windSpeedKt * KT_TO_MPS;

    // Give a gentle initial pitch toward a steady approach glide
    const initPitch = startFlaps === 2 ? 2.5 * DEG : startFlaps === 1 ? 1.8 * DEG : 1.0 * DEG;
    const initThrottle = handling === 'arcade' ? 0.34 : 0.30;

    // Small initial heading crab into crosswind
    const initCrab = Math.atan2(-windCrossMps, Math.max(speedMps, 40));

    return {
      x: sc.startOffsetM,
      y: startAltM,
      z: sc.startDistanceM,
      aglM: startAltM - (startGear ? GEAR_BOTTOM_OFFSET_M : BELLY_OFFSET_M),
      aglFt: (startAltM - (startGear ? GEAR_BOTTOM_OFFSET_M : BELLY_OFFSET_M)) * M_TO_FT,
      distanceToThresholdM: sc.startDistanceM,
      distanceAlongRunwayM: -sc.startDistanceM,

      yaw: initCrab * 0.5,
      pitch: initPitch,
      roll: 0,

      vx: -Math.sin(initCrab * 0.5) * speedMps * 0.5,
      vy: Math.sin(glideAngle) * speedMps,
      vz: -Math.cos(glideAngle) * speedMps + windHeadMps * 0.3,
      iasKt: sc.startSpeedKt,
      groundSpeedKt: Math.max(10, sc.startSpeedKt - sc.windSpeedKt * Math.cos(windRad)),
      verticalSpeedFpm: Math.sin(glideAngle) * speedMps * MPS_TO_FPM,
      aoaDeg: (initPitch - glideAngle) * RAD_TO_DEG,
      sideslipDeg: 0,
      gForce: 1.0,
      mach: speedMps / 340.3,

      throttleCmd: initThrottle,
      throttleActual: initThrottle,
      gearTarget: startGear ? 'down' : 'up',
      gearProgress: startGear ? 1 : 0,
      gearLockedDown: startGear,
      gearWarning: false,
      flapsDetent: startFlaps,
      flapsProgress: startFlaps,
      airbrakeActive: false,
      airbrakeProgress: 0,
      brakesActive: false,
      wheelBrakeIntensity: 0,

      liftRatio: 1,
      dragN: 36000,
      thrustN: initThrottle * MAX_THRUST_N,
      stallWarning: false,
      isStalling: false,
      inGroundEffect: false,

      onGround: false,
      mainGearOnGround: false,
      noseGearOnGround: false,
      oleoCompressionMain: 0,
      oleoCompressionNose: 0,
      onRunway: false,
      onTargetBox: false,

      glideSlopeAngleDeg: 3.0,
      glideSlopeDevDots: 0,
      localizerDevDots: 0,
      windCrossKt: windCrossMps * MPS_TO_KT,
      windHeadKt: windHeadMps * MPS_TO_KT,

      hasTouchedDown: false,
      touchdownFpm: 0,
      touchdownSpeedKt: 0,
      touchdownCenterlineM: 0,
      touchdownDistFromThresholdM: 0,
      touchdownG: 1,
      touchdownGearDown: startGear,
      touchdownFlaps: startFlaps,
      touchdownRollDeg: 0,
      touchdownPitchDeg: 0,
      touchdownCount: 0,
      bounced: false,
      usedAirbrake: false,
      usedWheelBrake: false,
      maxBankDegOnFinal: 0,
      stopTimer: 0,
      crashReason: '',
      flightTimeSec: 0,

      aileronDeflect: 0,
      elevatorDeflect: 0,
      rudderDeflect: 0,
      wheelSpinAngle: 0,
    };
  }

  public getTelemetry(): FlightTelemetry {
    return { ...this.s };
  }

  public step(rawDt: number, inputs: ControlInputs): PhysicsStepResult {
    const dt = clamp(rawDt, 0.001, 0.05);
    const sc = this.scenario;
    const isArcade = this.handling === 'arcade';
    const s = this.s;

    if (this.crashTriggered || this.stoppedTriggered) {
      return { telemetry: this.getTelemetry() };
    }

    s.flightTimeSec += dt;
    let event: PhysicsStepResult['event'];
    let impactFpm: number | undefined;

    // 1. Systems animation: Engine spool, Gear, Flaps, Airbrakes
    s.throttleCmd = clamp(inputs.throttle, 0, 1);
    const spoolRate = isArcade ? 1.45 : 0.48; // realistic jet spool lag ~2s
    s.throttleActual = moveToward(s.throttleActual, s.throttleCmd, spoolRate * dt);

    // Landing Gear animation (~3.2 seconds transit)
    s.gearTarget = inputs.gearTarget;
    const gearTargetNum = s.gearTarget === 'down' ? 1 : 0;
    const gearSpeed = 1 / 3.1;
    s.gearProgress = moveToward(s.gearProgress, gearTargetNum, gearSpeed * dt);
    s.gearLockedDown = s.gearProgress >= 0.995;

    if (s.gearLockedDown && !this.prevGearLocked) {
      event = 'gear_locked';
    } else if (s.gearProgress <= 0.02 && this.prevGearProgress > 0.02) {
      event = 'gear_up';
    }
    this.prevGearLocked = s.gearLockedDown;
    this.prevGearProgress = s.gearProgress;

    // Flaps servo transition (~2.4 seconds per detent)
    if (inputs.flapsDetent !== this.prevFlapsDetent) {
      event = event ?? 'flap_move';
      this.prevFlapsDetent = inputs.flapsDetent;
    }
    s.flapsDetent = inputs.flapsDetent;
    s.flapsProgress = moveToward(s.flapsProgress, s.flapsDetent, 0.52 * dt);

    // Airbrake / Spoilers deployment (~0.65 seconds)
    s.airbrakeActive = inputs.airbrake;
    s.airbrakeProgress = moveToward(s.airbrakeProgress, s.airbrakeActive ? 1 : 0, 1.8 * dt);
    if (s.airbrakeProgress > 0.25 && s.flightTimeSec > 1) {
      s.usedAirbrake = true;
    }

    s.brakesActive = inputs.brakes;

    // 2. Wind & Turbulence / Windshear model
    const t = s.flightTimeSec;
    const windBaseRad = sc.windDirDeg * DEG;
    const gustWave =
      sc.gustKt > 0
        ? (Math.sin(t * 0.72) * 0.6 + Math.sin(t * 1.9 + 1.1) * 0.4) * sc.gustKt
        : 0;
    // Slight windshear below 250 ft on windshear scenarios
    const shearFactor =
      sc.windshear && s.aglFt < 260 && s.aglFt > 30
        ? 0.35 * Math.sin((s.aglFt / 260) * Math.PI) * Math.sin(t * 1.4)
        : 0;
    const curWindKt = Math.max(0, sc.windSpeedKt + gustWave);
    const windHeadMps = Math.cos(windBaseRad) * curWindKt * KT_TO_MPS * (1 - shearFactor * 0.6);
    const windCrossMps =
      -Math.sin(windBaseRad) * curWindKt * KT_TO_MPS + shearFactor * 4.2;

    // Wind vector in world frame: headwind blows toward +Z (against plane going -Z)
    const windVx = windCrossMps;
    const windVz = windHeadMps;
    const windVy = sc.windshear && s.aglFt < 220 && s.aglFt > 25 ? -shearFactor * 1.8 : 0;

    s.windCrossKt = windCrossMps * MPS_TO_KT;
    s.windHeadKt = windHeadMps * MPS_TO_KT;

    // 3. Basis vectors matching Three.js Euler('YXZ') with roll sign inverted
    _euler.set(s.pitch, s.yaw, -s.roll, 'YXZ');
    _fwd.set(0, 0, -1).applyEuler(_euler).normalize();
    _right.set(1, 0, 0).applyEuler(_euler).normalize();
    _up.set(0, 1, 0).applyEuler(_euler).normalize();

    // 4. Relative Air Velocity
    _velAir.set(s.vx - windVx, s.vy - windVy, s.vz - windVz);
    const airSpeedMps = Math.max(_velAir.length(), 1.0);
    s.iasKt = airSpeedMps * MPS_TO_KT;
    s.mach = airSpeedMps / 340.3;
    s.groundSpeedKt = Math.hypot(s.vx, s.vz) * MPS_TO_KT;

    // Transform air velocity into aircraft local frame
    _velLocal.set(
      _velAir.dot(_right),
      _velAir.dot(_up),
      _velAir.dot(_fwd) // positive = air moving along nose direction (aircraft moving forward)
    );

    const forwardAirspeed = Math.max(0.5, _velLocal.z);
    const aoaRad = Math.atan2(-_velLocal.y, forwardAirspeed);
    const sideslipRad = Math.atan2(_velLocal.x, forwardAirspeed);
    s.aoaDeg = clamp(aoaRad * RAD_TO_DEG, -25, 35);
    s.sideslipDeg = clamp(sideslipRad * RAD_TO_DEG, -30, 30);

    // 5. Control Surface Deflections & Rotational Dynamics
    const pitchIn = clamp(inputs.pitch, -1, 1);
    const rollIn = clamp(inputs.roll, -1, 1);
    const yawIn = clamp(inputs.yaw, -1, 1);
    const speedAuthority = clamp(airSpeedMps / 52, 0.25, 1.15);

    this.prevPitchInput = pitchIn;
    this.prevRollInput = rollIn;
    this.prevYawInput = yawIn;

    s.aileronDeflect = moveToward(s.aileronDeflect, rollIn, 5.5 * dt);
    s.elevatorDeflect = moveToward(s.elevatorDeflect, pitchIn, 5.5 * dt);
    s.rudderDeflect = moveToward(s.rudderDeflect, yawIn, 5.5 * dt);

    if (!s.onGround) {
      // Bank / Roll dynamics
      const maxRollRate = (isArcade ? 32 : 26) * DEG * speedAuthority;
      const targetRollRate = rollIn * maxRollRate;
      const rollDamp = isArcade ? 4.8 : 3.2;
      this.rollRate += (targetRollRate - this.rollRate) * Math.min(1, rollDamp * dt);

      // Gentle auto-leveling in Arcade mode when no roll input
      if (isArcade && Math.abs(rollIn) < 0.04) {
        this.rollRate += (-s.roll * 1.35 - this.rollRate) * Math.min(1, 3.0 * dt);
      }
      s.roll = clamp(s.roll + this.rollRate * dt, -58 * DEG, 58 * DEG);

      // Pitch dynamics
      const maxPitchRate = (isArcade ? 18 : 16) * DEG * speedAuthority;
      const trimOffset = inputs.trimPitch * 12 * DEG;
      let targetPitchRate = pitchIn * maxPitchRate;

      // Subtle flap balloon pitch moment in realistic sim
      if (!isArcade) {
        const fSpec = FLAPS_SPECS[s.flapsDetent];
        targetPitchRate += fSpec.pitchMoment * 0.14;
      }

      const pitchDamp = isArcade ? 4.6 : 2.9;
      this.pitchRate += (targetPitchRate - this.pitchRate) * Math.min(1, pitchDamp * dt);

      // Arcade gentle pitch hold around gentle glide / nose-level trim when stick centered
      if (isArcade && Math.abs(pitchIn) < 0.04) {
        const neutralPitch = (s.flapsDetent === 2 ? 2.4 : s.flapsDetent === 1 ? 1.5 : 0.8) * DEG + trimOffset;
        this.pitchRate += ((neutralPitch - s.pitch) * 1.0 - this.pitchRate) * Math.min(1, 2.2 * dt);
      }

      // Stall nose-drop tendency
      if (s.isStalling && !isArcade) {
        this.pitchRate -= 14 * DEG * dt;
        // Slight wing drop in deep stall
        this.rollRate += Math.sin(t * 9.5) * 12 * DEG * dt;
      }

      s.pitch = clamp(s.pitch + this.pitchRate * dt, -26 * DEG, 28 * DEG);

      // Yaw dynamics: banked turn coordination + manual rudder
      const bankTurnRate = -(G * Math.tan(clamp(s.roll, -48 * DEG, 48 * DEG))) / Math.max(airSpeedMps, 32);
      const rudderRate = -yawIn * (isArcade ? 12 : 17) * DEG * speedAuthority;
      // Adverse yaw in realistic sim
      const adverseYaw = isArcade ? 0 : rollIn * 3.0 * DEG;
      // Weathercock stability in crosswind
      const weathercock = (isArcade ? 0.15 : 0.35) * sideslipRad;

      const targetYawRate = bankTurnRate * (isArcade ? 1.0 : 0.88) + rudderRate + adverseYaw - weathercock;
      this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, 4.0 * dt);
      s.yaw += this.yawRate * dt;
      if (s.yaw > Math.PI) s.yaw -= Math.PI * 2;
      if (s.yaw < -Math.PI) s.yaw += Math.PI * 2;
    } else {
      // On Ground: Nose-wheel steering + rudder steering, roll leveled by main gear
      this.rollRate = 0;
      s.roll = moveToward(s.roll, 0, 18 * DEG * dt);

      // Smoothly bring nose wheel down after touchdown (unless pitching up strongly above Vr)
      const elevatorLift = pitchIn * 9 * DEG * clamp((s.iasKt - 60) / 70, 0, 1);
      if (s.pitch > 0.3 * DEG && elevatorLift < 0.04) {
        const dropRate = s.hasTouchedDown ? (s.pitch > 5 * DEG ? 6.5 : 4.2) * DEG : 5 * DEG;
        s.pitch = moveToward(s.pitch, 0, dropRate * dt);
      } else {
        const maxGroundPitch = s.iasKt > 95 ? 11 * DEG : 1.5 * DEG;
        s.pitch = clamp(moveToward(s.pitch, Math.max(0, elevatorLift), 10 * DEG * dt), -0.5 * DEG, maxGroundPitch);
      }
      this.pitchRate = 0;

      // Ground steering: Q/E rudder + roll/aileron assisted in Arcade
      const steerInput = isArcade ? clamp(yawIn + rollIn * 0.65, -1, 1) : yawIn;
      const steerSpeedFactor = clamp(s.groundSpeedKt / 18, 0, 1) * clamp(1.3 - s.groundSpeedKt / 190, 0.35, 1.0);
      const targetGroundYawRate = -steerInput * 20 * DEG * steerSpeedFactor;
      this.yawRate += (targetGroundYawRate - this.yawRate) * Math.min(1, 6.0 * dt);
      s.yaw += this.yawRate * dt;
    }

    // Track max bank on final approach
    if (!s.onGround && s.distanceToThresholdM < 1800) {
      s.maxBankDegOnFinal = Math.max(s.maxBankDegOnFinal, Math.abs(s.roll * RAD_TO_DEG));
    }

    // 6. Aerodynamics: Lift, Drag, Ground Effect, Flaps, Gear, Airbrake
    const fFrac = s.flapsProgress; // 0..2
    const clBoost = fFrac <= 1
      ? FLAPS_SPECS[1].clBoost * fFrac
      : FLAPS_SPECS[1].clBoost + (FLAPS_SPECS[2].clBoost - FLAPS_SPECS[1].clBoost) * (fFrac - 1);
    const cdFlaps = fFrac <= 1
      ? FLAPS_SPECS[1].cdAdd * fFrac
      : FLAPS_SPECS[1].cdAdd + (FLAPS_SPECS[2].cdAdd - FLAPS_SPECS[1].cdAdd) * (fFrac - 1);

    const critAoaDeg = 14.8 + fFrac * 1.1; // slightly higher stall AoA with flaps
    const clBase = 0.28 + clBoost;
    const clSlope = 0.088; // per degree

    let cl = clBase + s.aoaDeg * clSlope;
    // Soft stall curve past critical AoA
    s.stallWarning = s.aoaDeg > critAoaDeg - 2.8 && !s.onGround && s.iasKt > 30;
    s.isStalling = s.aoaDeg > critAoaDeg && !s.onGround && s.iasKt > 30;

    if (s.aoaDeg > critAoaDeg) {
      const excess = s.aoaDeg - critAoaDeg;
      const clPeak = clBase + critAoaDeg * clSlope;
      cl = Math.max(0.35, clPeak - excess * (isArcade ? 0.055 : 0.095));
    } else if (s.aoaDeg < -12) {
      cl = Math.max(-0.9, cl);
    }

    // Airbrake/spoiler slight lift dump when deployed (helps settle on runway!)
    const spoilerLiftDump = 1 - s.airbrakeProgress * (s.onGround ? 0.48 : 0.16);
    cl *= spoilerLiftDump;

    // Ground Effect (cushion within ~1.2 wingspans -> 42 m, strong below 15 m)
    const groundHeightM = Math.max(0, s.aglM);
    const geFactor = groundHeightM < 22 ? Math.pow(1 - groundHeightM / 22, 1.8) : 0;
    s.inGroundEffect = geFactor > 0.08 && !s.onGround;
    const geLiftMult = 1 + geFactor * 0.16;
    const geDragMult = 1 - geFactor * 0.22;

    const q = 0.5 * RHO * airSpeedMps * airSpeedMps;
    const liftN = Math.max(0, q * WING_AREA_M2 * cl * geLiftMult);
    s.liftRatio = liftN / WEIGHT_N;

    // Drag components
    const cd0 = 0.022;
    const cdGear = s.gearProgress * 0.025; // Extending landing gear adds drag!
    const cdAirbrake = s.airbrakeProgress * 0.092; // Speedbrakes add heavy drag!
    const cdStall = s.isStalling ? (s.aoaDeg - critAoaDeg) * 0.025 : 0;
    const cdInduced = ((cl * cl) / (Math.PI * ASPECT_RATIO * OSWALD_E)) * geDragMult;
    const cdTotal = cd0 + cdFlaps + cdGear + cdAirbrake + cdStall + cdInduced;
    const dragN = q * WING_AREA_M2 * cdTotal;
    s.dragN = dragN;

    // Thrust
    const thrustN = s.throttleActual * MAX_THRUST_N;
    s.thrustN = thrustN;

    // 7. Sum Forces in World Space
    // Lift acts perpendicular to air velocity, tilted by aircraft's local up projected orthogonal to velAir
    const dragDirX = -_velAir.x / airSpeedMps;
    const dragDirY = -_velAir.y / airSpeedMps;
    const dragDirZ = -_velAir.z / airSpeedMps;

    const upDotV = _up.dot(_velAir) / airSpeedMps;
    let liftDirX = _up.x - dragDirX * -upDotV;
    let liftDirY = _up.y - dragDirY * -upDotV;
    let liftDirZ = _up.z - dragDirZ * -upDotV;
    const liftDirLen = Math.hypot(liftDirX, liftDirY, liftDirZ);
    if (liftDirLen > 0.001) {
      liftDirX /= liftDirLen;
      liftDirY /= liftDirLen;
      liftDirZ /= liftDirLen;
    } else {
      liftDirX = 0;
      liftDirY = 1;
      liftDirZ = 0;
    }

    let fx = _fwd.x * thrustN + dragDirX * dragN + liftDirX * liftN;
    let fy = _fwd.y * thrustN + dragDirY * dragN + liftDirY * liftN - WEIGHT_N;
    let fz = _fwd.z * thrustN + dragDirZ * dragN + liftDirZ * liftN;

    // Subtle Arcade lift assist at normal approach speeds so gentle flights feel super smooth
    if (isArcade && !s.onGround) {
      const targetGlideAssist = clamp((WEIGHT_N - liftN) * 0.08, -18000, 18000);
      fy += targetGlideAssist * (1 - clamp(Math.abs(pitchIn), 0, 1) * 0.6);
    }

    // G-force readout
    const instantG = clamp((liftN / WEIGHT_N) / Math.max(0.35, Math.cos(s.roll)), 0.1, 4.5);
    s.gForce += (s.onGround ? 1.0 - s.gForce : instantG - s.gForce) * Math.min(1, 8 * dt);

    // 8. Ground Friction & Wheel Brakes (ONLY when gear is down & locked and wheels touch!)
    s.wheelBrakeIntensity = 0;
    if (s.onGround) {
      // Runway surface check
      const onRunwaySurface = s.onRunway;
      const rollingMu = onRunwaySurface ? 0.022 : 0.11; // heavy drag off-runway on grass/dirt
      const normalLoad = Math.max(0, WEIGHT_N - liftN * 0.9);
      const groundSpeed = Math.hypot(s.vx, s.vz);

      if (s.gearLockedDown && groundSpeed > 0.1) {
        const gDirX = s.vx / groundSpeed;
        const gDirZ = s.vz / groundSpeed;

        // Lateral tire grip eliminates sideways drift on wheels
        const velLat = s.vx * _right.x + s.vz * _right.z;
        const latGripForce = -velLat * MASS_KG * (onRunwaySurface ? 4.8 : 2.2);
        fx += _right.x * latGripForce;
        fz += _right.z * latGripForce;

        // Rolling resistance
        let decelForce = rollingMu * normalLoad;

        // Wheel brakes (effective only with gear down on ground!)
        if (s.brakesActive) {
          s.usedWheelBrake = true;
          const brakeMu = onRunwaySurface ? 0.44 : 0.25;
          // Auto-help brake efficiency with spoilers deployed (more weight on wheels)
          const spoilerGripBonus = 1 + s.airbrakeProgress * 0.18;
          decelForce += brakeMu * (WEIGHT_N * 0.72 + normalLoad * 0.28) * spoilerGripBonus;
          s.wheelBrakeIntensity = clamp(groundSpeed / 25, 0.25, 1.0);
        }

        // Prevent brake force from reversing velocity
        const maxStopForce = (groundSpeed * MASS_KG) / dt;
        decelForce = Math.min(decelForce, maxStopForce);

        fx -= gDirX * decelForce;
        fz -= gDirZ * decelForce;
      }

      // On ground vertical clamp handled after velocity integration
      if (fy < 0 && s.gearLockedDown) {
        fy = 0;
      }
    }

    // 9. Integrate Velocity & Position
    s.vx += (fx / MASS_KG) * dt;
    s.vy += (fy / MASS_KG) * dt;
    s.vz += (fz / MASS_KG) * dt;

    // Prevent tiny creep backwards from wheel brakes
    if (s.onGround && s.brakesActive && Math.hypot(s.vx, s.vz) < 0.35 && s.throttleActual < 0.08) {
      s.vx = 0;
      s.vz = 0;
    }

    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;

    // Spin wheels proportionally to ground speed when rolling
    if (s.onGround && s.gearLockedDown) {
      const gSpeed = Math.hypot(s.vx, s.vz);
      s.wheelSpinAngle += (gSpeed / WHEEL_RADIUS_M) * dt;
    }

    // 10. Ground Contact, Gear Collider Check & Touchdown / Crash Detection
    const gearEffectiveOffset =
      BELLY_OFFSET_M + (GEAR_BOTTOM_OFFSET_M - BELLY_OFFSET_M) * s.gearProgress;
    // Account slightly for pitch raising nose gear vs main gear
    const mainGearY = s.y - gearEffectiveOffset - Math.sin(s.pitch) * MAIN_GEAR_Z_OFFSET;
    const noseGearY = s.y - gearEffectiveOffset - Math.sin(s.pitch) * NOSE_GEAR_Z_OFFSET;
    const lowestWheelY = Math.min(mainGearY, noseGearY, s.y - gearEffectiveOffset);

    s.aglM = Math.max(0, lowestWheelY);
    s.aglFt = s.aglM * M_TO_FT;
    s.verticalSpeedFpm = s.vy * MPS_TO_FPM;

    // Runway bounds check
    const distDownRunway = -s.z;
    const halfWidth = sc.runwayWidthM / 2 + 2.0; // slight shoulder margin
    s.distanceToThresholdM = Math.max(0, s.z);
    s.distanceAlongRunwayM = distDownRunway;
    s.onRunway =
      distDownRunway >= -15 &&
      distDownRunway <= sc.runwayLengthM + 25 &&
      Math.abs(s.x) <= halfWidth;
    s.onTargetBox =
      distDownRunway >= sc.targetBoxStartM &&
      distDownRunway <= sc.targetBoxStartM + sc.targetBoxLengthM &&
      Math.abs(s.x) <= sc.runwayWidthM / 2;

    // Gear Warning horn when low & gear not down/locked
    s.gearWarning = !s.onGround && !s.gearLockedDown && s.aglFt < 420 && s.distanceToThresholdM < 2100;

    // Smooth oleo compression recovery
    s.oleoCompressionMain = moveToward(s.oleoCompressionMain, s.mainGearOnGround ? 0.32 : 0, 2.5 * dt);
    s.oleoCompressionNose = moveToward(s.oleoCompressionNose, s.noseGearOnGround ? 0.28 : 0, 2.5 * dt);

    // Ground collision check
    if (lowestWheelY <= 0) {
      const impactRateMps = Math.max(0, -s.vy);
      const impactRateFpm = impactRateMps * MPS_TO_FPM;
      const rollDeg = Math.abs(s.roll * RAD_TO_DEG);
      const pitchDeg = s.pitch * RAD_TO_DEG;
      const wasAirborne = !s.onGround;

      if (wasAirborne) {
        // Check fatal crash conditions
        const maxSafeFpm = isArcade ? 820 : 620;
        const maxSafeBank = isArcade ? 26 : 16;

        if (!s.gearLockedDown && s.gearProgress < 0.88) {
          this.triggerCrash('Belly landing — landing gear was not extended!');
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (rollDeg > maxSafeBank) {
          this.triggerCrash(`Wing strike on touchdown (${rollDeg.toFixed(0)}° bank)!`);
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (pitchDeg < -4.5) {
          this.triggerCrash(`Nose-first impact (${pitchDeg.toFixed(1)}° pitch)!`);
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (impactRateFpm > maxSafeFpm) {
          this.triggerCrash(`Hard landing gear collapse (${Math.round(impactRateFpm)} fpm)!`);
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (Math.abs(s.x) > sc.runwayWidthM / 2 + 22) {
          this.triggerCrash('Landed off the runway in rough terrain!');
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (distDownRunway < -35) {
          this.triggerCrash('Touched down short of the runway threshold!');
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }

        // Valid touchdown!
        impactFpm = impactRateFpm;
        event = 'touchdown';
        s.touchdownCount++;
        s.oleoCompressionMain = clamp(impactRateFpm / 450, 0.3, 1.0);

        if (!s.hasTouchedDown) {
          s.hasTouchedDown = true;
          s.touchdownFpm = Math.round(impactRateFpm);
          s.touchdownSpeedKt = Math.round(s.iasKt);
          s.touchdownCenterlineM = s.x;
          s.touchdownDistFromThresholdM = distDownRunway;
          s.touchdownG = Number((1 + impactRateMps / 2.2).toFixed(2));
          s.touchdownGearDown = s.gearLockedDown;
          s.touchdownFlaps = s.flapsDetent;
          s.touchdownRollDeg = s.roll * RAD_TO_DEG;
          s.touchdownPitchDeg = s.pitch * RAD_TO_DEG;
        }

        // Realistic bounce on very hard touchdown without spoilers
        const bounceThresholdFpm = isArcade ? 460 : 340;
        if (impactRateFpm > bounceThresholdFpm && !s.airbrakeActive) {
          s.vy = impactRateMps * 0.28;
          s.onGround = false;
          s.bounced = true;
        } else {
          s.vy = 0;
          s.onGround = true;
        }
      } else {
        // Already rolling on ground
        s.vy = Math.max(0, s.vy);
        if (s.vy > 1.2 && s.pitch > 5 * DEG && s.iasKt > 110) {
          // Allow deliberate takeoff / go-around if pitching up fast!
          s.onGround = false;
        }
      }

      // Snap aircraft Y cleanly so wheels rest on runway surface (not sinking)
      const restOffset = GEAR_BOTTOM_OFFSET_M - s.oleoCompressionMain * 0.32;
      if (s.y < restOffset) {
        s.y = restOffset;
      }
      s.aglM = 0;
      s.aglFt = 0;
      s.mainGearOnGround = s.onGround && mainGearY <= 0.3;
      s.noseGearOnGround = s.onGround && noseGearY <= 0.35 && s.pitch < 2.5 * DEG;
      if (s.noseGearOnGround) {
        s.oleoCompressionNose = clamp(s.wheelBrakeIntensity * 0.55 + 0.22, 0.2, 0.9);
      }

      // Check runway overrun / veer-off crash during rollout
      if (s.onGround && distDownRunway > sc.runwayLengthM + 95 && s.groundSpeedKt > 22) {
        this.triggerCrash('Overran the end of the runway!');
        return { telemetry: this.getTelemetry(), event: 'crash' };
      }
      if (s.onGround && Math.abs(s.x) > sc.runwayWidthM / 2 + 28 && s.groundSpeedKt > 35) {
        this.triggerCrash('Veered off the runway into terrain!');
        return { telemetry: this.getTelemetry(), event: 'crash' };
      }
    } else {
      s.onGround = false;
      s.mainGearOnGround = false;
      s.noseGearOnGround = false;
    }

    // 11. Runway Guidance (PAPI / Glideslope / Localizer)
    const distToAimM = Math.max(10, s.z + sc.aimPointM);
    const gsAngleDeg = Math.atan2(s.y, distToAimM) * RAD_TO_DEG;
    s.glideSlopeAngleDeg = gsAngleDeg;
    s.glideSlopeDevDots = clamp((gsAngleDeg - 3.0) / 0.35, -2, 2);
    const locAngleDeg = Math.atan2(s.x, Math.max(80, s.z + sc.runwayLengthM * 0.5)) * RAD_TO_DEG;
    s.localizerDevDots = clamp(locAngleDeg / 1.25, -2, 2);

    // 12. Stop Detection (Full stop on runway after touchdown)
    if (s.hasTouchedDown && s.onGround && s.groundSpeedKt < 3.5) {
      s.stopTimer += dt;
      if (s.stopTimer >= 1.05) {
        this.stoppedTriggered = true;
        event = 'stopped';
      }
    } else {
      s.stopTimer = 0;
    }

    return { telemetry: this.getTelemetry(), event, impactFpm };
  }

  private triggerCrash(reason: string): void {
    this.crashTriggered = true;
    this.s.crashReason = reason;
    this.s.vx *= 0.25;
    this.s.vy = 0;
    this.s.vz *= 0.25;
  }
}
