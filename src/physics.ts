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
    const isRoute = Boolean(sc.isRoute && sc.departure);
    const startGear = sc.startGearDown;
    const startFlaps = sc.startFlaps;
    const startAltM = isRoute ? GEAR_BOTTOM_OFFSET_M : sc.startAltitudeFt / M_TO_FT;
    const speedMps = sc.startSpeedKt * KT_TO_MPS;
    const glideAngle = isRoute ? 0 : -3.0 * DEG;

    const windRad = sc.windDirDeg * DEG;
    const windHeadMps = Math.cos(windRad) * sc.windSpeedKt * KT_TO_MPS;
    const windCrossMps = -Math.sin(windRad) * sc.windSpeedKt * KT_TO_MPS;

    const initPitch = isRoute
      ? 0
      : startFlaps === 2
      ? 2.5 * DEG
      : startFlaps === 1
      ? 1.8 * DEG
      : 1.0 * DEG;
    const initThrottle = isRoute ? 0.0 : handling === 'arcade' ? 0.34 : 0.30;
    const initCrab = isRoute ? 0 : Math.atan2(-windCrossMps, Math.max(speedMps, 40));

    const firstWp = sc.waypoints?.[0];

    return {
      x: sc.startOffsetM,
      y: startAltM,
      z: sc.startDistanceM,
      aglM: isRoute ? 0 : startAltM - (startGear ? GEAR_BOTTOM_OFFSET_M : BELLY_OFFSET_M),
      aglFt: isRoute ? 0 : (startAltM - (startGear ? GEAR_BOTTOM_OFFSET_M : BELLY_OFFSET_M)) * M_TO_FT,
      distanceToThresholdM: sc.startDistanceM,
      distanceAlongRunwayM: -sc.startDistanceM,

      yaw: initCrab * 0.5,
      pitch: initPitch,
      roll: 0,

      vx: isRoute ? 0 : -Math.sin(initCrab * 0.5) * speedMps * 0.5,
      vy: isRoute ? 0 : Math.sin(glideAngle) * speedMps,
      vz: isRoute ? 0 : -Math.cos(glideAngle) * speedMps + windHeadMps * 0.3,
      iasKt: isRoute ? 0 : sc.startSpeedKt,
      groundSpeedKt: isRoute ? 0 : Math.max(10, sc.startSpeedKt - sc.windSpeedKt * Math.cos(windRad)),
      verticalSpeedFpm: isRoute ? 0 : Math.sin(glideAngle) * speedMps * MPS_TO_FPM,
      aoaDeg: isRoute ? 0 : (initPitch - glideAngle) * RAD_TO_DEG,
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

      liftRatio: isRoute ? 0 : 1,
      dragN: isRoute ? 0 : 36000,
      thrustN: initThrottle * MAX_THRUST_N,
      stallWarning: false,
      isStalling: false,
      inGroundEffect: false,

      onGround: isRoute,
      mainGearOnGround: isRoute,
      noseGearOnGround: isRoute,
      oleoCompressionMain: isRoute ? 0.2 : 0,
      oleoCompressionNose: isRoute ? 0.2 : 0,
      onRunway: isRoute,
      onTargetBox: false,

      glideSlopeAngleDeg: isRoute ? 0 : 3.0,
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

      flightPhase: isRoute ? 'TAKEOFF' : 'APPROACH',
      hasDeparted: !isRoute,
      fuelPct: 100,
      autopilotActive: false,
      routeProgress: 0,
      etaSec: sc.estimatedTimeSec ?? 60,
      activeWaypointIndex: 0,
      activeWaypointCode: firstWp?.code ?? sc.code,
      activeWaypointName: firstWp?.name ?? sc.name,
      activeWaypointDistM: firstWp ? Math.hypot(firstWp.x - sc.startOffsetM, firstWp.z - sc.startDistanceM) : sc.startDistanceM,
      activeWaypointAltFt: firstWp?.targetAltFt ?? 0,
      headingDeg: 270,
      routeToast: isRoute ? 'Full throttle — Rotate at 180 kt!' : '',
      onDepartureRunway: isRoute,
      noseSteerDeg: 0,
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

    // 5. Control Surface Deflections, Autopilot & Rotational Dynamics
    let pitchIn = clamp(inputs.pitch, -1, 1);
    let rollIn = clamp(inputs.roll, -1, 1);
    let yawIn = clamp(inputs.yaw, -1, 1);

    // Optional LNAV / ALT-Hold Autopilot for cruise!
    const manualOverride = Math.abs(pitchIn) > 0.28 || Math.abs(rollIn) > 0.28;
    const canAutopilot =
      inputs.autopilot &&
      !s.onGround &&
      !manualOverride &&
      s.distanceToThresholdM > 1900;
    s.autopilotActive = canAutopilot;

    if (canAutopilot) {
      const wp = sc.waypoints?.[s.activeWaypointIndex];
      const tx = wp?.x ?? 0;
      const tz = wp?.z ?? 0;
      const targetAltFt = wp?.targetAltFt ?? 900;

      // Heading steering toward active waypoint
      const desiredYaw = Math.atan2(-(tx - s.x), -(tz - s.z));
      let yawErr = desiredYaw - s.yaw;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;
      const desiredRoll = clamp(-yawErr * 1.9, -24 * DEG, 24 * DEG);
      rollIn = clamp((desiredRoll - s.roll) * 2.4, -0.8, 0.8);

      // Smooth climb/descent toward target waypoint altitude
      const altErrFt = targetAltFt - s.aglFt;
      const desiredFpm = clamp(altErrFt * 1.35, -1400, 1800);
      const desiredPitch = clamp((desiredFpm / 1400) * 8 * DEG + 1.5 * DEG, -7 * DEG, 11 * DEG);
      pitchIn = clamp((desiredPitch - s.pitch) * 3.8, -0.65, 0.65);
    }

    const speedAuthority = clamp(airSpeedMps / 46, 0.28, 1.2);

    this.prevPitchInput = pitchIn;
    this.prevRollInput = rollIn;
    this.prevYawInput = yawIn;

    s.aileronDeflect = moveToward(s.aileronDeflect, rollIn, 5.5 * dt);
    s.elevatorDeflect = moveToward(s.elevatorDeflect, pitchIn, 5.5 * dt);
    s.rudderDeflect = moveToward(s.rudderDeflect, yawIn, 5.5 * dt);

    if (!s.onGround) {
      s.noseSteerDeg = moveToward(s.noseSteerDeg, 0, 60 * dt);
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
      if (isArcade && Math.abs(pitchIn) < 0.04 && !canAutopilot) {
        const neutralPitch =
          (s.flightPhase === 'CRUISE' ? 1.2 : s.flapsDetent === 2 ? 2.4 : s.flapsDetent === 1 ? 1.5 : 0.8) * DEG + trimOffset;
        this.pitchRate += ((neutralPitch - s.pitch) * 1.0 - this.pitchRate) * Math.min(1, 2.2 * dt);
      }

      // Stall nose-drop tendency
      if (s.isStalling && !isArcade) {
        this.pitchRate -= 14 * DEG * dt;
        this.rollRate += Math.sin(t * 9.5) * 12 * DEG * dt;
      }

      s.pitch = clamp(s.pitch + this.pitchRate * dt, -26 * DEG, 28 * DEG);

      // Yaw dynamics: banked turn coordination + manual rudder
      const bankTurnRate = -(G * Math.tan(clamp(s.roll, -48 * DEG, 48 * DEG))) / Math.max(airSpeedMps, 32);
      const rudderRate = -yawIn * (isArcade ? 12 : 17) * DEG * speedAuthority;
      const adverseYaw = isArcade ? 0 : rollIn * 3.0 * DEG;
      const weathercock = (isArcade ? 0.15 : 0.35) * sideslipRad;

      const targetYawRate = bankTurnRate * (isArcade ? 1.0 : 0.88) + rudderRate + adverseYaw - weathercock;
      this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, 4.0 * dt);
      s.yaw += this.yawRate * dt;
      if (s.yaw > Math.PI) s.yaw -= Math.PI * 2;
      if (s.yaw < -Math.PI) s.yaw += Math.PI * 2;
    } else {
      // ON GROUND: Crisp nose-wheel steering from BOTH Joystick (rollIn / A-D / ←-→) AND Rudder (Q/E)!
      this.rollRate = 0;
      s.roll = moveToward(s.roll, 0, 22 * DEG * dt);

      // Takeoff Rotation / Nose drop (smooth Vr rotation leading to 180 kt liftoff)
      const canRotate = s.iasKt >= 165 && pitchIn > 0.12;
      const elevatorLift = canRotate
        ? pitchIn * 12.5 * DEG * clamp((s.iasKt - 160) / 25, 0.25, 1)
        : 0;

      if (canRotate) {
        s.pitch = clamp(moveToward(s.pitch, elevatorLift, 11 * DEG * dt), -0.5 * DEG, 12.5 * DEG);
      } else if (s.pitch > 0.25 * DEG) {
        const dropRate = (s.pitch > 5 * DEG ? 6.5 : 4.2) * DEG;
        s.pitch = moveToward(s.pitch, 0, dropRate * dt);
      } else {
        s.pitch = moveToward(s.pitch, 0, 6 * DEG * dt);
      }
      this.pitchRate = 0;

      // Ground steering: ALWAYS allow Joystick left/right (rollIn) + Rudder (yawIn) so mobile & PC can steer cleanly after landing!
      const steerInput = clamp(yawIn + rollIn, -1, 1);
      s.noseSteerDeg = moveToward(s.noseSteerDeg, -steerInput * 32, 160 * dt);

      const curGroundSpdKt = Math.hypot(s.vx, s.vz) * MPS_TO_KT;
      if (s.gearLockedDown && curGroundSpdKt > 0.4) {
        // Strong agile steering at taxi speed (5-45 kt), smooth high-speed rollout stability (>90 kt)
        const lowSpdRamp = clamp(curGroundSpdKt / 6, 0.15, 1.0);
        const highSpdDamp = clamp(1.25 - curGroundSpdKt / 185, 0.42, 1.0);
        const maxSteerDegPerSec = curGroundSpdKt < 50 ? 28 : 19;
        const targetGroundYawRate = -steerInput * maxSteerDegPerSec * DEG * lowSpdRamp * highSpdDamp;
        this.yawRate += (targetGroundYawRate - this.yawRate) * Math.min(1, 9.0 * dt);
      } else {
        this.yawRate = moveToward(this.yawRate, 0, 4.0 * dt);
      }

      const dYaw = this.yawRate * dt;
      s.yaw += dYaw;
      if (s.yaw > Math.PI) s.yaw -= Math.PI * 2;
      if (s.yaw < -Math.PI) s.yaw += Math.PI * 2;

      // True nosewheel rolling constraint: rotate horizontal ground velocity vector cleanly with yaw!
      if (s.gearLockedDown && Math.abs(dYaw) > 0.00001) {
        const gSpd = Math.hypot(s.vx, s.vz);
        if (gSpd > 0.25) {
          const sinY = Math.sin(s.yaw);
          const cosY = Math.cos(s.yaw);
          // Smoothly align velocity along aircraft forward direction (-sinY, -cosY) so turning feels instant & natural!
          const targetVx = -sinY * gSpd;
          const targetVz = -cosY * gSpd;
          const alignAlpha = Math.min(1, (s.onRunway ? 10.5 : 6.0) * dt);
          s.vx += (targetVx - s.vx) * alignAlpha;
          s.vz += (targetVz - s.vz) * alignAlpha;
        }
      }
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

    // Fuel burn (~48-55% across a 6-minute Nagpur→Mumbai cruise, dead-stick glide if somehow empty!)
    if (sc.isRoute) {
      const burnPerSec = 0.04 + s.throttleActual * 0.16; // ~0.16%/s at 75% cruise -> ~58% over 360s
      s.fuelPct = Math.max(0, s.fuelPct - burnPerSec * dt);
    }

    // Thrust (zero if out of fuel)
    const effectiveThrottle = s.fuelPct > 0 ? s.throttleActual : 0;
    const thrustN = effectiveThrottle * MAX_THRUST_N;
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

      // Keep wheels planted on the runway until reaching 180 kt takeoff speed (prevents premature float)
      if (s.gearLockedDown && (fy < 0 || s.iasKt < 180)) {
        fy = 0;
        s.vy = 0;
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

    // Check for clean liftoff from ground on Takeoff or Go-Around at >= 180 kt!
    if (s.onGround && s.iasKt >= 180 && (liftN > WEIGHT_N * 0.95 || s.pitch >= 4.0 * DEG) && s.pitch >= 2.5 * DEG) {
      s.onGround = false;
      s.vy = Math.max(s.vy, 2.2);
      if (sc.isRoute && !s.hasDeparted) {
        s.routeToast = 'Positive climb — Retract gear (G)!';
      }
    }

    // Runway bounds check (Destination Mumbai/Airport OR Departure Nagpur!)
    const distDownRunway = -s.z;
    const halfWidth = sc.runwayWidthM / 2 + 2.0;
    s.distanceToThresholdM = Math.max(0, s.z);
    s.distanceAlongRunwayM = distDownRunway;

    const onDestRunway =
      distDownRunway >= -15 &&
      distDownRunway <= sc.runwayLengthM + 25 &&
      Math.abs(s.x) <= halfWidth;

    const dep = sc.departure;
    const onDepRunway = dep
      ? s.z <= dep.thresholdZ + 25 &&
        s.z >= dep.thresholdZ - dep.runwayLengthM - 25 &&
        Math.abs(s.x) <= dep.runwayWidthM / 2 + 2.5
      : false;
    s.onDepartureRunway = onDepRunway;
    s.onRunway = onDestRunway || onDepRunway;

    s.onTargetBox =
      distDownRunway >= sc.targetBoxStartM &&
      distDownRunway <= sc.targetBoxStartM + sc.targetBoxLengthM &&
      Math.abs(s.x) <= sc.runwayWidthM / 2;

    // Mark departure complete once airborne past Nagpur airport
    if (sc.isRoute && !s.hasDeparted && (s.aglFt > 95 || s.z < (dep?.thresholdZ ?? 46000) - 3200)) {
      s.hasDeparted = true;
    }

    // Active Waypoint tracking, Flight Phase, Route Progress & ETA
    if (sc.isRoute && sc.waypoints && sc.waypoints.length > 0) {
      const startZ = sc.startDistanceM;
      s.routeProgress = clamp((startZ - s.z) / startZ, 0, 1);
      const speedRefMps = s.groundSpeedKt < 45 ? 127 : Math.max(70, s.groundSpeedKt * KT_TO_MPS);
      s.etaSec = s.onGround && s.hasDeparted && s.groundSpeedKt < 5
        ? 0
        : Math.max(0, Math.round(s.distanceToThresholdM / speedRefMps));

      // Advance active waypoint when passing within 1.4 km or behind it
      let wpIdx = s.activeWaypointIndex;
      while (wpIdx < sc.waypoints.length - 1) {
        const w = sc.waypoints[wpIdx];
        const wDist = Math.hypot(w.x - s.x, w.z - s.z);
        if (wDist < 1400 || s.z < w.z - 250) {
          wpIdx++;
          s.activeWaypointIndex = wpIdx;
          const next = sc.waypoints[wpIdx];
          s.routeToast =
            next.code === 'GHT'
              ? 'Approaching Western Ghats Ridge'
              : next.code === 'PNV'
              ? 'Top of Descent — Descend to 1,100 ft'
              : next.code === 'BOM'
              ? 'Mumbai Final — Gear Down & Flaps LDG!'
              : `Waypoint ${w.code} cleared → ${next.code}`;
        } else {
          break;
        }
      }
      const curWp = sc.waypoints[s.activeWaypointIndex];
      s.activeWaypointCode = curWp.code;
      s.activeWaypointName = curWp.name;
      s.activeWaypointDistM = Math.hypot(curWp.x - s.x, curWp.z - s.z);
      s.activeWaypointAltFt = curWp.targetAltFt;

      // Update phase label
      if (!s.hasDeparted) {
        s.flightPhase = 'TAKEOFF';
        if (s.iasKt >= 170 && s.onGround) s.routeToast = '180 kt — Rotate! Pull back smoothly';
      } else if (s.hasTouchedDown) {
        s.flightPhase = 'ROLLOUT';
      } else if (s.distanceToThresholdM < 5500) {
        s.flightPhase = 'APPROACH';
      } else if (s.z < 12000) {
        s.flightPhase = 'DESCENT';
      } else if (s.aglFt < 2400) {
        s.flightPhase = 'CLIMB';
        if (!s.gearLockedDown && s.flapsDetent > 0 && s.iasKt > 155) {
          s.routeToast = s.autopilotActive
            ? 'Flaps UP (V) for fast cruise!'
            : 'Flaps UP (V) for fast cruise — try AP (X)!';
        }
      } else {
        s.flightPhase = 'CRUISE';
      }
    } else {
      s.flightPhase = s.hasTouchedDown ? 'ROLLOUT' : 'APPROACH';
    }

    // Compass heading readout (runway oriented toward West 270°)
    s.headingDeg = ((270 - s.yaw * RAD_TO_DEG) % 360 + 360) % 360;

    // Gear Warning horn ONLY on destination approach (never during Nagpur takeoff!)
    s.gearWarning =
      s.hasDeparted &&
      !s.onGround &&
      !s.gearLockedDown &&
      s.aglFt < 420 &&
      s.distanceToThresholdM < 2300;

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
        // Ignore rolling/settling on Nagpur departure runway before departing!
        if (sc.isRoute && !s.hasDeparted && onDepRunway) {
          s.vy = 0;
          s.onGround = true;
          s.y = GEAR_BOTTOM_OFFSET_M - 0.12;
          return { telemetry: this.getTelemetry() };
        }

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
        if (!sc.isRoute && Math.abs(s.x) > sc.runwayWidthM / 2 + 22) {
          this.triggerCrash('Landed off the runway in rough terrain!');
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (sc.isRoute && !onDestRunway && Math.abs(s.x) > sc.runwayWidthM / 2 + 30) {
          this.triggerCrash('Landed off the runway in rough terrain!');
          return { telemetry: this.getTelemetry(), event: 'crash', impactFpm: impactRateFpm };
        }
        if (distDownRunway < -35 && (!sc.isRoute || s.distanceToThresholdM < 1200)) {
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

      // Check runway overrun / veer-off crash during destination rollout
      if (s.onGround && s.hasDeparted && distDownRunway > sc.runwayLengthM + 95 && s.groundSpeedKt > 22) {
        this.triggerCrash('Overran the end of the runway!');
        return { telemetry: this.getTelemetry(), event: 'crash' };
      }
      if (s.onGround && s.hasDeparted && s.hasTouchedDown && Math.abs(s.x) > sc.runwayWidthM / 2 + 28 && s.groundSpeedKt > 35) {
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

    // 12. Stop Detection (Full stop on destination runway after touchdown)
    if (s.hasDeparted && s.hasTouchedDown && s.onGround && s.groundSpeedKt < 2.2) {
      s.stopTimer += dt;
      if (s.stopTimer >= 1.8) {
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
