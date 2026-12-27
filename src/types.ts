export type HandlingMode = 'arcade' | 'realistic';
export type CameraMode = 'chase' | 'cockpit';
export type GamePhase = 'menu' | 'flying' | 'paused' | 'landed' | 'crashed';
export type FlapsDetent = 0 | 1 | 2; // 0: Retracted (0°), 1: Takeoff (15°), 2: Landing (35°)
export type GearTarget = 'up' | 'down';
export type ControlSide = 'left' | 'right';
export type TimeOfDay = 'sunset' | 'night' | 'fog' | 'dawn';
export type FlightPhaseLabel = 'TAKEOFF' | 'CLIMB' | 'CRUISE' | 'DESCENT' | 'APPROACH' | 'ROLLOUT';

export interface RouteWaypoint {
  code: string;
  name: string;
  x: number;
  z: number;
  targetAltFt: number;
}

export interface DepartureAirport {
  code: string;
  name: string;
  runwayLabel: string;
  runwayLengthM: number;
  runwayWidthM: number;
  thresholdZ: number; // Aircraft spawns near thresholdZ facing -Z toward Mumbai (z=0)
}

export interface FlapsSpec {
  detent: FlapsDetent;
  label: string;
  shortLabel: string;
  angleDeg: number;
  clBoost: number;
  cdAdd: number;
  pitchMoment: number;
  stallSpeedKt: number;
}

export const FLAPS_SPECS: Record<FlapsDetent, FlapsSpec> = {
  0: {
    detent: 0,
    label: 'Retracted',
    shortLabel: 'UP 0°',
    angleDeg: 0,
    clBoost: 0,
    cdAdd: 0,
    pitchMoment: 0,
    stallSpeedKt: 146,
  },
  1: {
    detent: 1,
    label: 'Takeoff',
    shortLabel: 'T/O 15°',
    angleDeg: 15,
    clBoost: 0.42,
    cdAdd: 0.028,
    pitchMoment: -0.02,
    stallSpeedKt: 124,
  },
  2: {
    detent: 2,
    label: 'Landing',
    shortLabel: 'LDG 35°',
    angleDeg: 35,
    clBoost: 0.86,
    cdAdd: 0.072,
    pitchMoment: -0.045,
    stallSpeedKt: 105,
  },
};

export interface Scenario {
  id: string;
  code: string;
  runwayLabel: string;
  name: string;
  subtitle: string;
  timeOfDay: TimeOfDay;
  weatherLabel: string;
  challengeTitle: string;
  challengeDescription: string;
  windDirDeg: number; // Direction wind comes FROM relative to runway heading (0 = pure headwind, 90 = from right)
  windDisplayDeg: number; // Compass direction shown in HUD
  windSpeedKt: number;
  gustKt: number;
  windshear: boolean;
  fogDensity: number;
  runwayLengthM: number;
  runwayWidthM: number;
  targetBoxStartM: number; // Distance from runway threshold to start of target stop box
  targetBoxLengthM: number;
  aimPointM: number; // Touchdown aiming zone from threshold
  startDistanceM: number; // Spawn distance before threshold
  startAltitudeFt: number;
  startOffsetM: number; // Initial lateral offset (+ = right of centerline)
  startSpeedKt: number;
  startGearDown: boolean;
  startFlaps: FlapsDetent;
  maxButterFpm: number;
  maxCenterlineM: number;
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  fogColor: number;
  sunColor: number;
  sunIntensity: number;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  ambientColor: number;
  ambientIntensity: number;
  // Optional full cross-country takeoff-to-landing route
  isRoute?: boolean;
  estimatedTimeSec?: number;
  displayTotalKm?: number;
  departure?: DepartureAirport;
  waypoints?: RouteWaypoint[];
}

export interface ControlInputs {
  pitch: number; // -1 (nose down) to +1 (nose up)
  roll: number; // -1 (left bank) to +1 (right bank)
  yaw: number; // -1 (left rudder) to +1 (right rudder)
  throttle: number; // 0 to 1
  brakes: boolean; // wheel brakes held
  airbrake: boolean; // speedbrakes/spoilers toggled or active
  gearTarget: GearTarget;
  flapsDetent: FlapsDetent;
  trimPitch: number; // -0.5 to +0.5
  autopilot: boolean;
}

export interface FlightTelemetry {
  // Position in world meters: runway threshold center is (0, 0, 0), approach from +Z flying toward -Z
  x: number; // + = right of centerline
  y: number; // CG altitude above ground (meters)
  z: number; // + = before threshold, - = down runway
  aglM: number; // height of lowest point / wheel tips above ground
  aglFt: number;
  distanceToThresholdM: number;
  distanceAlongRunwayM: number; // 0 at threshold, positive down runway

  // Orientation (radians, YXZ aerospace-friendly)
  yaw: number; // heading offset from -Z (positive = nose left)
  pitch: number; // positive = nose up
  roll: number; // positive = right wing down

  // Velocities
  vx: number;
  vy: number;
  vz: number;
  iasKt: number; // Indicated airspeed
  groundSpeedKt: number;
  verticalSpeedFpm: number;
  aoaDeg: number;
  sideslipDeg: number;
  gForce: number;
  mach: number;

  // Engine & systems state (animated actuals 0..1)
  throttleCmd: number;
  throttleActual: number; // N1 spool 0..1
  gearTarget: GearTarget;
  gearProgress: number; // 0 = retracted, 1 = fully down & locked
  gearLockedDown: boolean;
  gearWarning: boolean;
  flapsDetent: FlapsDetent;
  flapsProgress: number; // 0..2 continuous
  airbrakeActive: boolean;
  airbrakeProgress: number; // 0..1
  brakesActive: boolean;
  wheelBrakeIntensity: number; // 0..1 (only > 0 when on ground with gear down)

  // Aero forces breakdown (for realism HUD / telemetry)
  liftRatio: number; // L / weight
  dragN: number;
  thrustN: number;
  stallWarning: boolean;
  isStalling: boolean;
  inGroundEffect: boolean;

  // Ground contact & suspension
  onGround: boolean;
  mainGearOnGround: boolean;
  noseGearOnGround: boolean;
  oleoCompressionMain: number; // 0..1
  oleoCompressionNose: number; // 0..1
  onRunway: boolean;
  onTargetBox: boolean;

  // Guidance
  glideSlopeAngleDeg: number; // angle from aim point to plane
  glideSlopeDevDots: number; // -2 to +2 (positive = too high)
  localizerDevDots: number; // -2 to +2 (positive = right of centerline)
  windCrossKt: number; // + = wind blowing toward +X (from left)
  windHeadKt: number; // + = headwind (slows ground speed)

  // Touchdown & rollout capture
  hasTouchedDown: boolean;
  touchdownFpm: number;
  touchdownSpeedKt: number;
  touchdownCenterlineM: number;
  touchdownDistFromThresholdM: number;
  touchdownG: number;
  touchdownGearDown: boolean;
  touchdownFlaps: FlapsDetent;
  touchdownRollDeg: number;
  touchdownPitchDeg: number;
  touchdownCount: number;
  bounced: boolean;
  usedAirbrake: boolean;
  usedWheelBrake: boolean;
  maxBankDegOnFinal: number;
  stopTimer: number;
  crashReason: string;
  flightTimeSec: number;

  // Active control surface deflections for 3D visual animation (-1..+1)
  aileronDeflect: number;
  elevatorDeflect: number;
  rudderDeflect: number;
  wheelSpinAngle: number;

  // Route, Takeoff, Autopilot & Fuel telemetry
  flightPhase: FlightPhaseLabel;
  hasDeparted: boolean;
  fuelPct: number; // 0..100
  autopilotActive: boolean;
  routeProgress: number; // 0..1
  etaSec: number;
  activeWaypointIndex: number;
  activeWaypointCode: string;
  activeWaypointName: string;
  activeWaypointDistM: number;
  activeWaypointAltFt: number;
  headingDeg: number;
  routeToast: string;
  onDepartureRunway: boolean;
  noseSteerDeg: number;
}

export interface ScoreBreakdown {
  total: number;
  grade: string;
  touchdownScore: number; // max 280
  stoppingScore: number; // max 240
  challengeScore: number; // max 200
  centerlineScore: number; // max 160
  zoneScore: number; // max 120
  challengePassed: boolean;
  touchdownLabel: string;
  stopDistanceFromBoxM: number;
  summaryNote: string;
}

export interface InputBindingsInfo {
  platform: 'pc' | 'touch' | 'gamepad';
  invertPitch: boolean;
  controlSide: ControlSide;
  handlingMode: HandlingMode;
}
