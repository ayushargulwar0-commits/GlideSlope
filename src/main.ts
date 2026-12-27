import './style.css';
import * as THREE from 'three';
import { FlightAudio } from './audio';
import { CameraController } from './camera';
import { GameHUD } from './hud';
import { InputManager } from './inputs';
import { FlightPhysics } from './physics';
import { AircraftModel } from './scene/aircraft';
import { VirtualCockpit } from './scene/cockpit';
import { FlightEffects } from './scene/effects';
import { EnvironmentBuilder } from './scene/environment';
import { SCENARIOS } from './scenarios';
import { calculateLandingScore } from './scoring';
import {
  LeaderboardEntry,
  PilotProfile,
  clearUserLeaderboard,
  loadLeaderboard,
  loadPilotProfile,
  loadPreferences,
  recordFlightResult,
  savePilotProfile,
  savePreferences,
} from './storage';
import {
  ControlSide,
  FlapsDetent,
  FlightTelemetry,
  GamePhase,
  HandlingMode,
  Scenario,
  ScoreBreakdown,
} from './types';

function isTouchDevice(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0
  );
}

class FinalApproachApp {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camCtrl: CameraController;
  private env: EnvironmentBuilder;
  private aircraft: AircraftModel;
  private cockpit: VirtualCockpit;
  private effects: FlightEffects;
  private audio: FlightAudio;
  private inputs: InputManager;
  private physics: FlightPhysics;
  private hud: GameHUD;

  private scenarioIndex = 0;
  private handling: HandlingMode = 'arcade';
  private phase: GamePhase = 'menu';
  private controlSide: ControlSide = 'left';
  private showTouchHud = isTouchDevice();
  private readonly isMobile = isTouchDevice();
  private simSpeed = 1;
  private lastScore: ScoreBreakdown | null = null;
  private pilot: PilotProfile | null = null;
  private leaderboard: LeaderboardEntry[] = [];
  private lastRank = 0;
  private lastIsNewBest = false;
  private telemetry: FlightTelemetry;
  private menuOrbitTime = 0;
  private lastTime = performance.now();

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.camCtrl = new CameraController(this.canvas, window.innerWidth / Math.max(1, window.innerHeight));

    const initialSc = this.getScenario();
    this.env = new EnvironmentBuilder();
    this.env.build(initialSc, this.scene);
    this.scene.add(this.env.group);

    this.aircraft = new AircraftModel(initialSc.timeOfDay === 'night' || initialSc.timeOfDay === 'fog');
    this.scene.add(this.aircraft.root);

    this.cockpit = new VirtualCockpit();
    this.scene.add(this.cockpit.group);

    this.effects = new FlightEffects();
    this.scene.add(this.effects.group);

    // Restore saved pilot profile, preferences & leaderboard from browser localStorage
    const savedPrefs = loadPreferences();
    this.handling = savedPrefs.handling;
    this.controlSide = savedPrefs.controlSide;
    this.showTouchHud =
      savedPrefs.touchHudOverride !== undefined ? savedPrefs.touchHudOverride : isTouchDevice();
    this.pilot = loadPilotProfile();
    this.leaderboard = loadLeaderboard();

    this.audio = new FlightAudio();
    this.audio.setMuted(savedPrefs.muted);
    this.physics = new FlightPhysics(initialSc, this.handling);
    this.telemetry = this.physics.getTelemetry();

    this.inputs = new InputManager({
      onToggleCamera: () => this.toggleCamera(),
      onRestart: () => {
        if (this.phase !== 'menu') this.startFlight();
      },
      onTogglePause: () => {
        if (this.phase === 'flying') this.setPhase('paused');
        else if (this.phase === 'paused') this.setPhase('flying');
      },
      onGearChanged: (target) => {
        this.audio.unlock();
        this.audio.playGearToggle(target === 'down');
      },
      onFlapsChanged: () => {
        this.audio.unlock();
        this.audio.playFlapServo();
      },
      onAirbrakeChanged: () => {
        this.audio.unlock();
      },
      onAutopilotChanged: () => {
        this.audio.unlock();
      },
      onCycleSimSpeed: () => this.cycleSimSpeed(),
    });
    this.inputs.setInvertPitch(savedPrefs.invertPitch);

    const hudRoot = document.getElementById('hud-root') as HTMLElement;
    this.hud = new GameHUD(hudRoot, SCENARIOS, initialSc, {
      onSelectScenario: (id) => this.selectScenario(id),
      onSetHandling: (mode) => {
        this.handling = mode;
        this.physics.setHandling(mode);
        this.persistPrefs();
        this.syncHud();
      },
      onSetControlSide: (side) => {
        this.controlSide = side;
        this.persistPrefs();
        this.syncHud();
      },
      onToggleTouchHud: () => {
        this.showTouchHud = !this.showTouchHud;
        this.persistPrefs(true);
        this.syncHud();
      },
      onToggleInvertPitch: () => {
        this.inputs.setInvertPitch(!this.inputs.getInvertPitch());
        this.persistPrefs();
        this.syncHud();
      },
      onSavePilot: (name, country) => {
        this.pilot = savePilotProfile(name, country);
        this.leaderboard = loadLeaderboard();
        this.syncHud();
      },
      onClearLeaderboard: () => {
        this.leaderboard = clearUserLeaderboard();
        this.syncHud();
      },
      onStartFlight: () => this.startFlight(),
      onRestart: () => this.startFlight(),
      onNextScenario: () => {
        this.scenarioIndex = (this.scenarioIndex + 1) % SCENARIOS.length;
        this.rebuildScenarioWorld();
        this.startFlight();
      },
      onBackToMenu: () => {
        this.setPhase('menu');
        this.camCtrl.setMode('chase');
        this.cockpit.group.visible = false;
        this.aircraft.setExteriorVisible(true);
        this.audio.update(this.telemetry, false);
        this.effects.clearParticles();
      },
      onTogglePause: () => {
        if (this.phase === 'flying') this.setPhase('paused');
        else if (this.phase === 'paused') this.setPhase('flying');
      },
      onToggleCamera: () => this.toggleCamera(),
      onToggleMute: () => {
        this.audio.unlock();
        this.audio.setMuted(!this.audio.isMuted());
        this.persistPrefs();
        this.syncHud();
      },
      onToggleGear: () => this.inputs.toggleGear(),
      onSetFlaps: (detent: FlapsDetent) => this.inputs.setFlaps(detent),
      onToggleAirbrake: () => this.inputs.toggleAirbrake(),
      onSetBrakes: (down) => this.inputs.setTouchBrakes(down),
      onSetThrottle: (val) => this.inputs.setThrottle(val),
      onJoystickMove: (roll, pitch) => this.inputs.setTouchStick(roll, pitch),
      onToggleAutopilot: () => this.inputs.toggleAutopilot(),
      onCycleSimSpeed: () => this.cycleSimSpeed(),
    });

    // Mouse wheel adjusts throttle smoothly during flight
    window.addEventListener(
      'wheel',
      (e) => {
        if (this.phase !== 'flying') return;
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.05 : -0.05;
        this.inputs.adjustThrottle(delta);
      },
      { passive: false }
    );

    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.handleResize(), 120);
      setTimeout(() => this.handleResize(), 320);
    });
    window.visualViewport?.addEventListener('resize', () => this.handleResize());

    // Reliable iOS Safari & mobile Web Audio unlock on first gesture
    const unlockOnce = () => {
      this.audio.unlock();
      window.removeEventListener('touchstart', unlockOnce);
      window.removeEventListener('pointerdown', unlockOnce);
    };
    window.addEventListener('touchstart', unlockOnce, { passive: true });
    window.addEventListener('pointerdown', unlockOnce, { passive: true });

    // Prevent accidental pinch-zoom & pull-to-refresh gestures on canvas
    document.addEventListener('gesturestart', (e) => e.preventDefault());

    this.syncHud();
    requestAnimationFrame((now) => this.loop(now));
  }

  private getScenario(): Scenario {
    return SCENARIOS[this.scenarioIndex];
  }

  private selectScenario(id: string): void {
    const idx = SCENARIOS.findIndex((s) => s.id === id);
    if (idx === -1 || idx === this.scenarioIndex) return;
    this.scenarioIndex = idx;
    this.rebuildScenarioWorld();
    this.syncHud();
  }

  private rebuildScenarioWorld(): void {
    const sc = this.getScenario();
    this.env.build(sc, this.scene);

    // Replace aircraft so night/fog landing light spotlight updates cleanly
    this.scene.remove(this.aircraft.root);
    this.aircraft = new AircraftModel(sc.timeOfDay === 'night' || sc.timeOfDay === 'fog');
    this.scene.add(this.aircraft.root);

    this.effects.clearParticles();
    this.telemetry = this.physics.reset(sc, this.handling);
    this.aircraft.update(this.telemetry, 0.016);
    this.camCtrl.resetView(this.telemetry);
  }

  private startFlight(): void {
    this.audio.unlock();
    this.audio.resetCallouts();
    const sc = this.getScenario();
    this.lastScore = null;
    this.simSpeed = 1;
    this.effects.clearParticles();
    this.telemetry = this.physics.reset(sc, this.handling);
    this.inputs.syncFromState(
      this.telemetry.gearTarget,
      this.telemetry.flapsDetent,
      this.telemetry.throttleCmd
    );
    this.camCtrl.resetView(this.telemetry);
    this.aircraft.setExteriorVisible(this.camCtrl.getMode() === 'chase');
    this.cockpit.group.visible = this.camCtrl.getMode() === 'cockpit';
    this.setPhase('flying');
  }

  private cycleSimSpeed(): void {
    this.simSpeed = this.simSpeed === 1 ? 2 : this.simSpeed === 2 ? 4 : 1;
    this.syncHud();
  }

  private toggleCamera(): void {
    if (this.phase !== 'flying' && this.phase !== 'paused') return;
    const mode = this.camCtrl.toggleMode();
    this.cockpit.group.visible = mode === 'cockpit';
    this.aircraft.setExteriorVisible(mode === 'chase');
    this.syncHud();
  }

  private setPhase(phase: GamePhase): void {
    this.phase = phase;
    this.syncHud();
  }

  private persistPrefs(saveTouchOverride = false): void {
    const prev = loadPreferences();
    savePreferences({
      handling: this.handling,
      controlSide: this.controlSide,
      invertPitch: this.inputs.getInvertPitch(),
      muted: this.audio.isMuted(),
      touchHudOverride: saveTouchOverride ? this.showTouchHud : prev.touchHudOverride,
    });
  }

  private syncHud(): void {
    this.hud.syncOptions({
      phase: this.phase,
      scenario: this.getScenario(),
      handling: this.handling,
      cameraMode: this.camCtrl.getMode(),
      controlSide: this.controlSide,
      showTouchHud: this.showTouchHud,
      invertPitch: this.inputs.getInvertPitch(),
      muted: this.audio.isMuted(),
      simSpeed: this.simSpeed,
      score: this.lastScore,
      lastTelemetry: this.telemetry,
      pilot: this.pilot,
      leaderboard: this.leaderboard,
      lastRank: this.lastRank,
      lastIsNewBest: this.lastIsNewBest,
    });
  }

  private handleResize(): void {
    const w = window.visualViewport?.width ?? window.innerWidth;
    const h = window.visualViewport?.height ?? window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2));
    this.renderer.setSize(w, h);
    this.camCtrl.resize(w, h);
  }

  private loop(now: number): void {
    requestAnimationFrame((n) => this.loop(n));
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    const sc = this.getScenario();

    if (this.phase === 'menu') {
      // Gentle scenic showcase orbit over the live 3D airport approach!
      this.menuOrbitTime += dt;
      this.telemetry.gearProgress = 1;
      this.telemetry.flapsProgress = 1.2;
      this.telemetry.throttleActual = 0.34;
      this.aircraft.update(this.telemetry, dt);
      this.env.update(this.telemetry, dt);
      this.effects.update(this.telemetry, dt);

      const angle = Math.sin(this.menuOrbitTime * 0.16) * 0.32;
      const dist = 48;
      this.camCtrl.camera.position.set(
        this.telemetry.x + Math.sin(angle) * dist,
        this.telemetry.y + 11.5,
        this.telemetry.z + Math.cos(angle) * dist
      );
      this.camCtrl.camera.lookAt(this.telemetry.x, this.telemetry.y - 2.5, this.telemetry.z - 65);
      this.audio.update(this.telemetry, false);
    } else if (this.phase === 'flying') {
      const ctrl = this.inputs.sample(dt);
      const subSteps = this.simSpeed;
      for (let i = 0; i < subSteps; i++) {
        const res = this.physics.step(dt, ctrl);
        this.telemetry = res.telemetry;

        if (res.event === 'gear_locked') {
          this.audio.playGearLocked();
        } else if (res.event === 'touchdown') {
          const fpm = Math.round(res.impactFpm ?? 120);
          this.audio.playTouchdown(fpm);
          this.effects.spawnTouchdownSmoke(this.telemetry.x, this.telemetry.z, Math.min(1.5, fpm / 220));
          this.camCtrl.triggerShake(Math.min(1.8, fpm / 260), 0.35);
          const tag = fpm <= 100 ? 'BUTTER!' : fpm <= 180 ? 'SMOOTH!' : fpm <= 320 ? 'TOUCHDOWN' : 'FIRM!';
          this.hud.showTouchdownToast(`${tag}  -${fpm} fpm`);
        } else if (res.event === 'crash') {
          this.audio.playCrash();
          this.effects.spawnCrashExplosion(this.telemetry.x, this.telemetry.y, this.telemetry.z);
          this.camCtrl.triggerShake(3.0, 0.7);
          this.lastScore = calculateLandingScore(this.telemetry, sc);
          this.lastRank = 0;
          this.lastIsNewBest = false;
          if (this.pilot) {
            const saved = recordFlightResult(this.pilot, sc, this.telemetry, this.lastScore, this.handling, true);
            this.pilot = saved.profile;
          }
          this.setPhase('crashed');
          break;
        } else if (res.event === 'stopped') {
          this.lastScore = calculateLandingScore(this.telemetry, sc);
          if (this.pilot) {
            const saved = recordFlightResult(this.pilot, sc, this.telemetry, this.lastScore, this.handling, false);
            this.pilot = saved.profile;
            this.lastRank = saved.rank;
            this.lastIsNewBest = saved.isNewBest;
            this.leaderboard = loadLeaderboard();
          }
          this.setPhase('landed');
          break;
        }
      }

      this.aircraft.update(this.telemetry, dt);
      this.env.update(this.telemetry, dt);
      this.effects.update(this.telemetry, dt);
      this.camCtrl.update(this.telemetry, dt, this.cockpit.group);
      this.cockpit.update(this.telemetry, sc);
      this.hud.update(this.telemetry, dt);
      this.audio.update(this.telemetry, true);
    } else if (this.phase === 'paused') {
      this.audio.update(this.telemetry, false);
    } else {
      // Landed / Crashed: keep particles, smoke, and scenic camera drifting smoothly
      this.effects.update(this.telemetry, dt);
      this.env.update(this.telemetry, dt);
      this.camCtrl.update(this.telemetry, dt, this.cockpit.group);
      this.audio.update(this.telemetry, false);
    }

    this.renderer.render(this.scene, this.camCtrl.camera);
  }
}

new FinalApproachApp();
