import {
  CameraMode,
  ControlSide,
  FLAPS_SPECS,
  FlapsDetent,
  FlightTelemetry,
  GamePhase,
  GearTarget,
  HandlingMode,
  Scenario,
  ScoreBreakdown,
} from './types';

export interface HudCallbacks {
  onSelectScenario: (id: string) => void;
  onSetHandling: (mode: HandlingMode) => void;
  onSetControlSide: (side: ControlSide) => void;
  onToggleTouchHud: () => void;
  onToggleInvertPitch: () => void;
  onStartFlight: () => void;
  onRestart: () => void;
  onNextScenario: () => void;
  onBackToMenu: () => void;
  onTogglePause: () => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onToggleGear: () => void;
  onSetFlaps: (detent: FlapsDetent) => void;
  onToggleAirbrake: () => void;
  onSetBrakes: (down: boolean) => void;
  onSetThrottle: (val: number) => void;
  onJoystickMove: (roll: number, pitch: number) => void;
  onToggleAutopilot: () => void;
  onCycleSimSpeed: () => void;
}

export class GameHUD {
  private root: HTMLElement;
  private cb: HudCallbacks;
  private scenarios: Scenario[];

  private phase: GamePhase = 'menu';
  private activeScenario: Scenario;
  private handling: HandlingMode = 'arcade';
  private cameraMode: CameraMode = 'chase';
  private controlSide: ControlSide = 'left';
  private showTouchHud = false;
  private invertPitch = false;
  private muted = false;
  private simSpeed = 1;
  private lastScore: ScoreBreakdown | null = null;
  private lastTouchdownBanner = '';
  private touchdownBannerTimer = 0;
  private introBannerShownForRun = false;

  // Cached DOM nodes updated every frame (no innerHTML thrashing during flight!)
  private elSpeed?: HTMLElement;
  private elHeight?: HTMLElement;
  private elFpm?: HTMLElement;
  private elDist?: HTMLElement;
  private elDistLabel?: HTMLElement;
  private elWind?: HTMLElement;
  private elWindArrow?: HTMLElement;
  private elAoa?: HTMLElement;
  private elPapiLights: HTMLElement[] = [];
  private elGearText?: HTMLElement;
  private elGearLeds: HTMLElement[] = [];
  private elFlapBtns: HTMLElement[] = [];
  private elAirbrakeBtn?: HTMLElement;
  private elBrakeDockBtn?: HTMLElement;
  private elBrakeCornerBtn?: HTMLElement;
  private elThrottleFill?: HTMLElement;
  private elThrottleActual?: HTMLElement;
  private elThrottlePct?: HTMLElement;
  private elAlertArea?: HTMLElement;
  private elViewBtn?: HTMLElement;
  private elMuteBtn?: HTMLElement;
  private elChallengeTitle?: HTMLElement;
  private elRoutePhase?: HTMLElement;
  private elRouteWp?: HTMLElement;
  private elRouteEta?: HTMLElement;
  private elRouteFuel?: HTMLElement;
  private elRouteFill?: HTMLElement;
  private elRouteToast?: HTMLElement;
  private elApBtn?: HTMLElement;
  private elSpeedBtn?: HTMLElement;

  constructor(root: HTMLElement, scenarios: Scenario[], initialScenario: Scenario, cb: HudCallbacks) {
    this.root = root;
    this.scenarios = scenarios;
    this.activeScenario = initialScenario;
    this.cb = cb;
    this.showTouchHud =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;
    this.renderOverlay();
  }

  public syncOptions(opts: {
    phase: GamePhase;
    scenario: Scenario;
    handling: HandlingMode;
    cameraMode: CameraMode;
    controlSide: ControlSide;
    showTouchHud: boolean;
    invertPitch: boolean;
    muted: boolean;
    simSpeed?: number;
    score?: ScoreBreakdown | null;
    lastTelemetry?: FlightTelemetry;
  }): void {
    const phaseChanged = opts.phase !== this.phase;
    const scenarioChanged = opts.scenario.id !== this.activeScenario.id;
    const optsChanged =
      opts.handling !== this.handling ||
      opts.cameraMode !== this.cameraMode ||
      opts.controlSide !== this.controlSide ||
      opts.showTouchHud !== this.showTouchHud ||
      opts.invertPitch !== this.invertPitch;

    this.phase = opts.phase;
    this.activeScenario = opts.scenario;
    this.handling = opts.handling;
    this.cameraMode = opts.cameraMode;
    this.controlSide = opts.controlSide;
    this.showTouchHud = opts.showTouchHud;
    this.invertPitch = opts.invertPitch;
    this.muted = opts.muted;
    if (opts.simSpeed !== undefined) this.simSpeed = opts.simSpeed;
    if (opts.score !== undefined) this.lastScore = opts.score;

    if (phaseChanged || scenarioChanged || optsChanged) {
      if (opts.phase === 'flying' && phaseChanged && this.phase !== 'paused') {
        this.introBannerShownForRun = false;
      }
      this.renderOverlay(opts.lastTelemetry);
    } else {
      if (this.elMuteBtn) this.elMuteBtn.textContent = this.muted ? '🔇' : '🔊';
      if (this.elSpeedBtn) this.elSpeedBtn.textContent = `${this.simSpeed}×`;
    }
  }

  public showTouchdownToast(text: string): void {
    this.lastTouchdownBanner = text;
    this.touchdownBannerTimer = 2.8;
  }

  private renderOverlay(lastTelemetry?: FlightTelemetry): void {
    this.elPapiLights = [];
    this.elGearLeds = [];
    this.elFlapBtns = [];

    if (this.phase === 'menu') {
      this.renderMenu();
    } else if (this.phase === 'flying') {
      this.renderInFlight();
    } else if (this.phase === 'paused') {
      this.renderInFlight();
      this.appendPauseModal();
    } else if (this.phase === 'landed' || this.phase === 'crashed') {
      this.renderResultModal(lastTelemetry);
    }
  }

  private renderMenu(): void {
    const sc = this.activeScenario;
    const canFullscreen = Boolean(document.documentElement.requestFullscreen);
    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="menu-card">
          <div class="brand-row">
            <div>
              <h1 class="brand-title">GlideSlope</h1>
              <div class="brand-sub">3D Landing Simulator · Gear · Flaps · Airbrakes · Cockpit</div>
            </div>
            <div class="rwy-badge glass-pill">${sc.runwayLabel}</div>
          </div>

          <div class="section-label">Choose Approach & Weather</div>
          <div class="scenario-grid">
            ${this.scenarios
              .map(
                (s) => `
              <button class="scenario-card ${s.isRoute ? 'featured' : ''} ${s.id === sc.id ? 'active' : ''}" data-sc="${s.id}">
                <div class="sc-head">
                  <span>${s.isRoute ? '✈ ' : ''}${s.name}</span>
                  <span class="sc-tag">${s.runwayLabel}</span>
                </div>
                <div class="sc-meta">${s.weatherLabel} · Wind ${s.windSpeedKt} kt · ${s.challengeTitle}${s.isRoute ? ' · 6:00 Flight' : ''}</div>
              </button>
            `
              )
              .join('')}
          </div>

          <div class="section-label">Handling & Controls</div>
          <div class="option-row">
            <button class="toggle-pill ${this.handling === 'arcade' ? 'active' : ''}" id="opt-arcade">Arcade Assist</button>
            <button class="toggle-pill sim ${this.handling === 'realistic' ? 'active' : ''}" id="opt-sim">Realistic Sim</button>
            <button class="toggle-pill ${this.showTouchHud ? 'active' : ''}" id="opt-touch">Touch UI: ${this.showTouchHud ? 'ON' : 'OFF'}</button>
            <button class="toggle-pill ${this.controlSide === 'right' ? 'active' : ''}" id="opt-side">Stick: ${this.controlSide === 'left' ? 'Left' : 'Right'}</button>
            <button class="toggle-pill ${this.invertPitch ? 'active' : ''}" id="opt-invert">Pitch: ${this.invertPitch ? 'Inverted' : 'Standard'}</button>
            ${canFullscreen ? `<button class="toggle-pill" id="opt-fs">Fullscreen</button>` : ''}
          </div>

          <div class="section-label controls-desktop-only">Controls Mapping (PC Keyboard · Mouse · Gamepad)</div>
          <div class="controls-grid controls-desktop-only">
            <div><b>W/S</b> or <b>↑/↓</b> Pitch</div>
            <div><b>A/D</b> or <b>←/→</b> Roll</div>
            <div><b>Q/E</b> Rudder Yaw</div>
            <div><b>Shift/Ctrl</b> Throttle</div>
            <div><b>G</b> Landing Gear</div>
            <div><b>F / V</b> Flaps ±</div>
            <div><b>B</b> Airbrake</div>
            <div><b>Space</b> Wheel Brake</div>
            <div><b>C</b> Chase / Cockpit</div>
          </div>

          <div class="touch-guide-note">
            Touch: Drag virtual joystick to pitch & bank · Slide throttle (0–100%) · Tap Gear / Flaps / Airbrake · Hold Brake · Drag sky to look around.
          </div>

          <button class="primary-cta" id="btn-fly">Fly ${sc.runwayLabel} — ${sc.challengeTitle}</button>
        </div>
      </div>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('[data-sc]').forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onSelectScenario(btn.dataset.sc!));
    });
    this.root.querySelector('#opt-arcade')?.addEventListener('click', () => this.cb.onSetHandling('arcade'));
    this.root.querySelector('#opt-sim')?.addEventListener('click', () => this.cb.onSetHandling('realistic'));
    this.root.querySelector('#opt-touch')?.addEventListener('click', () => this.cb.onToggleTouchHud());
    this.root.querySelector('#opt-side')?.addEventListener('click', () =>
      this.cb.onSetControlSide(this.controlSide === 'left' ? 'right' : 'left')
    );
    this.root.querySelector('#opt-invert')?.addEventListener('click', () => this.cb.onToggleInvertPitch());
    this.root.querySelector('#opt-fs')?.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        void document.exitFullscreen?.().catch(() => {});
      }
    });
    this.root.querySelector('#btn-fly')?.addEventListener('click', () => this.cb.onStartFlight());
  }

  private renderInFlight(): void {
    const sc = this.activeScenario;
    const isLeftThrottle = this.controlSide === 'right';

    this.root.innerHTML = `
      <div class="flight-hud ${this.showTouchHud ? 'touch-mode' : ''}">
      <div class="top-bar">
        <div class="top-left interactive">
          <div class="rwy-badge glass-pill">
            <span>${sc.runwayLabel}</span>
            <span class="mode-chip ${this.handling === 'realistic' ? 'sim' : ''}">${this.handling === 'realistic' ? 'SIM' : 'ARCADE'}</span>
          </div>
          <button class="hud-btn" id="btn-menu">Menu</button>
        </div>

        <div class="papi-bar" title="PAPI Glide Slope (2 White + 2 Red = On 3.0° Slope)">
          <div class="papi-light" id="papi-0"></div>
          <div class="papi-light" id="papi-1"></div>
          <div class="papi-light" id="papi-2"></div>
          <div class="papi-light" id="papi-3"></div>
        </div>

        <div class="top-right interactive">
          <button class="hud-btn ${this.cameraMode === 'cockpit' ? 'active' : ''}" id="btn-view">
            ${this.cameraMode === 'cockpit' ? 'Cockpit' : 'Chase'} <span class="kbd-hint">C</span>
          </button>
          <button class="hud-btn icon-only" id="btn-mute" aria-label="Toggle audio">${this.muted ? '🔇' : '🔊'}</button>
          <button class="hud-btn" id="btn-restart">↻<span class="hide-xs"> Restart</span></button>
          <button class="hud-btn" id="btn-pause">II<span class="hide-xs"> Pause</span></button>
        </div>
      </div>

      <div class="telemetry-row">
        <div class="stat-card glass-pill">
          <div class="stat-label">Speed</div>
          <div class="stat-val" id="val-spd">--<span class="stat-unit">kt</span></div>
        </div>
        <div class="stat-card glass-pill">
          <div class="stat-label">Height</div>
          <div class="stat-val" id="val-alt">--<span class="stat-unit">ft</span></div>
        </div>
        <div class="stat-card glass-pill">
          <div class="stat-label">FPM</div>
          <div class="stat-val" id="val-fpm">--</div>
        </div>
        <div class="stat-card glass-pill">
          <div class="stat-label" id="lbl-dist">Runway</div>
          <div class="stat-val" id="val-dist">--</div>
        </div>
        <div class="stat-card glass-pill">
          <div class="stat-label">Wind</div>
          <div class="stat-val"><span id="wind-arrow" style="display:inline-block;margin-right:3px;">↓</span><span id="val-wind">${sc.windSpeedKt}</span><span class="stat-unit">kt</span></div>
        </div>
        <div class="stat-card glass-pill hide-compact">
          <div class="stat-label">AoA / G</div>
          <div class="stat-val" id="val-aoa" style="font-size:15px;padding-top:4px;">0.0° · 1.0G</div>
        </div>
      </div>

      <div class="challenge-strip">${sc.challengeDescription}</div>

      ${
        sc.isRoute
          ? `
        <div class="route-bar glass-pill interactive">
          <div class="route-top">
            <span class="route-phase" id="route-phase">TAKEOFF</span>
            <span class="route-wp" id="route-wp">WP WRD · 3200 ft</span>
            <span class="route-eta" id="route-eta">ETA 6:00</span>
            <span class="route-fuel" id="route-fuel">FUEL 100%</span>
            <button class="route-mini-btn" id="btn-ap" title="Autopilot LNAV/ALT Hold (X)">AP</button>
            <button class="route-mini-btn" id="btn-simspeed" title="Time Speed (T)">${this.simSpeed}×</button>
          </div>
          <div class="route-track-row">
            <span class="route-code">NAG</span>
            <div class="route-track"><div class="route-fill" id="route-fill" style="width:0%"></div></div>
            <span class="route-code">BOM</span>
          </div>
          <div class="route-toast" id="route-toast">Full throttle — Rotate at 130 kt!</div>
        </div>
      `
          : ''
      }

      <div class="banner-center">
        ${!this.introBannerShownForRun ? `<div class="challenge-big" id="challenge-big">${sc.challengeTitle}</div>` : ''}
        <div id="alert-area"></div>
      </div>

      <!-- Systems Control Strip: Gear / Flaps / Airbrake / Wheel Brake -->
      <div class="systems-dock glass-pill interactive ${this.showTouchHud ? 'touch' : ''}">
        <div class="sys-group">
          <div class="sys-label">Landing Gear <span class="kbd-hint">G</span></div>
          <button class="gear-btn" id="btn-gear">
            <span class="gear-leds">
              <span class="gear-led" id="gled-0"></span>
              <span class="gear-led" id="gled-1"></span>
              <span class="gear-led" id="gled-2"></span>
            </span>
            <span id="gear-text">UP</span>
          </button>
        </div>

        <div class="sys-group">
          <div class="sys-label">Flaps <span class="kbd-hint">F / V</span></div>
          <div class="flap-btns">
            <button class="seg-btn" data-flap="0">UP 0°</button>
            <button class="seg-btn" data-flap="1">T/O 15°</button>
            <button class="seg-btn" data-flap="2">LDG 35°</button>
          </div>
        </div>

        <div class="sys-group">
          <div class="sys-label">Speedbrake <span class="kbd-hint">B</span></div>
          <button class="seg-btn amber" id="btn-airbrake">AIRBRAKE</button>
        </div>

        <div class="sys-group hide-touch-brake">
          <div class="sys-label">Runway <span class="kbd-hint">Space</span></div>
          <button class="seg-btn brake" id="btn-dock-brake">BRAKE</button>
        </div>
      </div>

      <!-- Vertical Throttle Slider (0%–100%) -->
      <div class="throttle-dock glass-pill interactive ${isLeftThrottle ? 'left' : ''}">
        <div class="throttle-title">THR</div>
        <div class="throttle-track" id="throttle-track">
          <div class="throttle-fill" id="throttle-fill" style="height:34%"></div>
          <div class="throttle-actual-line" id="throttle-actual" style="bottom:34%"></div>
        </div>
        <div class="throttle-pct" id="throttle-pct">34%</div>
      </div>

      ${
        this.showTouchHud
          ? `<button class="brake-corner-btn interactive ${isLeftThrottle ? 'left' : ''}" id="btn-corner-brake">Brake</button>
             <div class="joystick-zone interactive ${isLeftThrottle ? 'right' : ''}" id="joystick-zone">
               <div class="joystick-knob" id="joystick-knob"></div>
             </div>`
          : `<div class="mini-keys-hint">
               <b>W/S</b> Pitch · <b>A/D</b> Roll · <b>Q/E</b> Yaw<br/>
               <b>Shift/Ctrl</b> or <b>Wheel</b> Throttle · <b>Drag</b> Orbit
             </div>`
      }
      </div>
    `;

    // Bind cached element references
    this.elSpeed = this.root.querySelector('#val-spd') as HTMLElement;
    this.elHeight = this.root.querySelector('#val-alt') as HTMLElement;
    this.elFpm = this.root.querySelector('#val-fpm') as HTMLElement;
    this.elDist = this.root.querySelector('#val-dist') as HTMLElement;
    this.elDistLabel = this.root.querySelector('#lbl-dist') as HTMLElement;
    this.elWind = this.root.querySelector('#val-wind') as HTMLElement;
    this.elWindArrow = this.root.querySelector('#wind-arrow') as HTMLElement;
    this.elAoa = this.root.querySelector('#val-aoa') as HTMLElement;
    this.elGearText = this.root.querySelector('#gear-text') as HTMLElement;
    this.elAirbrakeBtn = this.root.querySelector('#btn-airbrake') as HTMLElement;
    this.elBrakeDockBtn = this.root.querySelector('#btn-dock-brake') as HTMLElement;
    this.elBrakeCornerBtn = this.root.querySelector('#btn-corner-brake') as HTMLElement;
    this.elThrottleFill = this.root.querySelector('#throttle-fill') as HTMLElement;
    this.elThrottleActual = this.root.querySelector('#throttle-actual') as HTMLElement;
    this.elThrottlePct = this.root.querySelector('#throttle-pct') as HTMLElement;
    this.elAlertArea = this.root.querySelector('#alert-area') as HTMLElement;
    this.elViewBtn = this.root.querySelector('#btn-view') as HTMLElement;
    this.elMuteBtn = this.root.querySelector('#btn-mute') as HTMLElement;
    this.elChallengeTitle = this.root.querySelector('#challenge-big') as HTMLElement;
    this.elRoutePhase = this.root.querySelector('#route-phase') as HTMLElement;
    this.elRouteWp = this.root.querySelector('#route-wp') as HTMLElement;
    this.elRouteEta = this.root.querySelector('#route-eta') as HTMLElement;
    this.elRouteFuel = this.root.querySelector('#route-fuel') as HTMLElement;
    this.elRouteFill = this.root.querySelector('#route-fill') as HTMLElement;
    this.elRouteToast = this.root.querySelector('#route-toast') as HTMLElement;
    this.elApBtn = this.root.querySelector('#btn-ap') as HTMLElement;
    this.elSpeedBtn = this.root.querySelector('#btn-simspeed') as HTMLElement;
    this.introBannerShownForRun = true;

    for (let i = 0; i < 4; i++) {
      this.elPapiLights.push(this.root.querySelector(`#papi-${i}`) as HTMLElement);
    }
    for (let i = 0; i < 3; i++) {
      this.elGearLeds.push(this.root.querySelector(`#gled-${i}`) as HTMLElement);
    }
    this.root.querySelectorAll<HTMLElement>('[data-flap]').forEach((btn) => {
      this.elFlapBtns.push(btn);
      btn.addEventListener('click', () => {
        this.cb.onSetFlaps(Number(btn.dataset.flap) as FlapsDetent);
      });
    });

    // Wind arrow rotation (shows direction wind blows toward)
    if (this.elWindArrow) {
      this.elWindArrow.style.transform = `rotate(${sc.windDirDeg}deg)`;
    }

    // Buttons
    this.root.querySelector('#btn-menu')?.addEventListener('click', () => this.cb.onBackToMenu());
    this.root.querySelector('#btn-view')?.addEventListener('click', () => this.cb.onToggleCamera());
    this.root.querySelector('#btn-mute')?.addEventListener('click', () => this.cb.onToggleMute());
    this.root.querySelector('#btn-restart')?.addEventListener('click', () => this.cb.onRestart());
    this.root.querySelector('#btn-pause')?.addEventListener('click', () => this.cb.onTogglePause());
    this.root.querySelector('#btn-gear')?.addEventListener('click', () => this.cb.onToggleGear());
    this.root.querySelector('#btn-airbrake')?.addEventListener('click', () => this.cb.onToggleAirbrake());
    this.root.querySelector('#btn-ap')?.addEventListener('click', () => this.cb.onToggleAutopilot());
    this.root.querySelector('#btn-simspeed')?.addEventListener('click', () => this.cb.onCycleSimSpeed());

    // Multi-touch safe holdable Brake Buttons (tracks exact pointerId so other thumbs never release brakes!)
    const activeBrakePointers = new Set<number>();
    const bindBrakeHold = (el: HTMLElement | undefined) => {
      if (!el) return;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        activeBrakePointers.add(e.pointerId);
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unavailable
        }
        this.cb.onSetBrakes(true);
      });
      const release = (e: PointerEvent) => {
        if (activeBrakePointers.delete(e.pointerId) && activeBrakePointers.size === 0) {
          this.cb.onSetBrakes(false);
        }
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
    };
    bindBrakeHold(this.elBrakeDockBtn);
    bindBrakeHold(this.elBrakeCornerBtn);

    // Multi-touch safe draggable vertical Throttle slider
    const track = this.root.querySelector('#throttle-track') as HTMLElement | null;
    if (track) {
      let activeId: number | null = null;
      const updateFromY = (clientY: number) => {
        const rect = track.getBoundingClientRect();
        const frac = 1 - (clientY - rect.top) / rect.height;
        this.cb.onSetThrottle(Math.max(0, Math.min(1, frac)));
      };
      track.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        activeId = e.pointerId;
        try {
          track.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        updateFromY(e.clientY);
      });
      track.addEventListener('pointermove', (e) => {
        if (activeId === e.pointerId) updateFromY(e.clientY);
      });
      const endThr = (e: PointerEvent) => {
        if (activeId === e.pointerId) activeId = null;
      };
      track.addEventListener('pointerup', endThr);
      track.addEventListener('pointercancel', endThr);
    }

    // Multi-touch safe Virtual Joystick
    const joyZone = this.root.querySelector('#joystick-zone') as HTMLElement | null;
    const joyKnob = this.root.querySelector('#joystick-knob') as HTMLElement | null;
    if (joyZone && joyKnob) {
      let activeId: number | null = null;
      const getMaxR = () => Math.max(30, joyZone.clientWidth * 0.34);
      const handleMove = (clientX: number, clientY: number) => {
        const rect = joyZone.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const maxR = getMaxR();
        let dx = clientX - cx;
        let dy = clientY - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        const pitchVal = this.invertPitch ? -(dy / maxR) : dy / maxR;
        this.cb.onJoystickMove(dx / maxR, pitchVal);
      };
      joyZone.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        activeId = e.pointerId;
        try {
          joyZone.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        handleMove(e.clientX, e.clientY);
      });
      joyZone.addEventListener('pointermove', (e) => {
        if (activeId === e.pointerId) handleMove(e.clientX, e.clientY);
      });
      const resetJoy = (e: PointerEvent) => {
        if (activeId !== e.pointerId) return;
        activeId = null;
        joyKnob.style.transform = 'translate(0px, 0px)';
        this.cb.onJoystickMove(0, 0);
      };
      joyZone.addEventListener('pointerup', resetJoy);
      joyZone.addEventListener('pointercancel', resetJoy);
    }
  }

  private appendPauseModal(): void {
    const div = document.createElement('div');
    div.className = 'modal-backdrop';
    div.innerHTML = `
      <div class="menu-card" style="max-width:440px;">
        <h2 style="margin:0 0 8px;">Flight Paused</h2>
        <div class="section-label">Handling Mode</div>
        <div class="option-row">
          <button class="toggle-pill ${this.handling === 'arcade' ? 'active' : ''}" id="p-arcade">Arcade Assist</button>
          <button class="toggle-pill sim ${this.handling === 'realistic' ? 'active' : ''}" id="p-sim">Realistic Sim</button>
        </div>
        <div class="section-label">Interface Options</div>
        <div class="option-row">
          <button class="toggle-pill ${this.showTouchHud ? 'active' : ''}" id="p-touch">Touch UI: ${this.showTouchHud ? 'ON' : 'OFF'}</button>
          <button class="toggle-pill ${this.controlSide === 'right' ? 'active' : ''}" id="p-side">Throttle: ${this.controlSide === 'right' ? 'Left' : 'Right'}</button>
          <button class="toggle-pill ${this.invertPitch ? 'active' : ''}" id="p-inv">Invert Pitch</button>
        </div>
        <button class="primary-cta" id="p-resume">Resume Flight</button>
        <div class="secondary-row">
          <button class="secondary-btn" id="p-restart">Restart</button>
          <button class="secondary-btn" id="p-menu">Main Menu</button>
        </div>
      </div>
    `;
    this.root.appendChild(div);
    div.querySelector('#p-arcade')?.addEventListener('click', () => this.cb.onSetHandling('arcade'));
    div.querySelector('#p-sim')?.addEventListener('click', () => this.cb.onSetHandling('realistic'));
    div.querySelector('#p-touch')?.addEventListener('click', () => this.cb.onToggleTouchHud());
    div.querySelector('#p-side')?.addEventListener('click', () =>
      this.cb.onSetControlSide(this.controlSide === 'left' ? 'right' : 'left')
    );
    div.querySelector('#p-inv')?.addEventListener('click', () => this.cb.onToggleInvertPitch());
    div.querySelector('#p-resume')?.addEventListener('click', () => this.cb.onTogglePause());
    div.querySelector('#p-restart')?.addEventListener('click', () => this.cb.onRestart());
    div.querySelector('#p-menu')?.addEventListener('click', () => this.cb.onBackToMenu());
  }

  private renderResultModal(t?: FlightTelemetry): void {
    const score = this.lastScore;
    const crashed = this.phase === 'crashed';
    const sc = this.activeScenario;

    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="menu-card" style="max-width:540px;">
          <div class="brand-row" style="margin-bottom:6px;">
            <div>
              <h2 style="margin:0;font-size:26px;">${crashed ? 'Approach Crashed' : 'Touchdown Complete'}</h2>
              <div style="font-size:13px;color:var(--text-muted);margin-top:3px;">${sc.name} (${sc.runwayLabel}) · ${this.handling === 'realistic' ? 'Realistic Sim' : 'Arcade'}</div>
            </div>
            <div class="grade-badge ${crashed ? 'crash' : ''}">${score?.grade ?? (crashed ? 'X' : 'A')}</div>
          </div>

          <div class="score-hero">
            <div>
              <div class="stat-label">${crashed ? 'Cause' : 'Final Score'}</div>
              <div class="score-number ${crashed ? 'crash' : ''}">${crashed ? '0' : score?.total ?? 0}<span style="font-size:18px;color:var(--text-muted);"> / 1000</span></div>
            </div>
            <div style="text-align:right;max-width:250px;font-size:12.5px;color:#e2e8f0;">
              ${score?.summaryNote ?? t?.crashReason ?? ''}
            </div>
          </div>

          ${
            !crashed && score
              ? `
            <div class="breakdown-list">
              ${this.barRow('Touchdown smoothness', score.touchdownScore, 280)}
              ${this.barRow('Stopping accuracy', score.stoppingScore, 240)}
              ${this.barRow(`Challenge: ${sc.challengeTitle}`, score.challengeScore, 200)}
              ${this.barRow('Centreline alignment', score.centerlineScore, 160)}
              ${this.barRow('Landing zone', score.zoneScore, 120)}
            </div>
          `
              : ''
          }

          ${
            t
              ? `
            <div class="stats-chips">
              <div class="chip-box">Touchdown<b>${t.hasTouchedDown ? `-${t.touchdownFpm} fpm` : '—'}</b></div>
              <div class="chip-box">TD Speed<b>${t.hasTouchedDown ? `${t.touchdownSpeedKt} kt` : '—'}</b></div>
              <div class="chip-box">Centreline<b>${t.hasTouchedDown ? `${Math.abs(t.touchdownCenterlineM).toFixed(1)} m` : '—'}</b></div>
              <div class="chip-box">Gear / Flaps<b>${t.touchdownGearDown ? 'DN' : 'UP'} · ${FLAPS_SPECS[t.touchdownFlaps].shortLabel}</b></div>
            </div>
          `
              : ''
          }

          <button class="primary-cta" id="res-retry">Try Again (R)</button>
          <div class="secondary-row">
            <button class="secondary-btn" id="res-next">Next Airport</button>
            <button class="secondary-btn" id="res-menu">Menu</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#res-retry')?.addEventListener('click', () => this.cb.onRestart());
    this.root.querySelector('#res-next')?.addEventListener('click', () => this.cb.onNextScenario());
    this.root.querySelector('#res-menu')?.addEventListener('click', () => this.cb.onBackToMenu());
  }

  private barRow(label: string, val: number, max: number): string {
    const pct = Math.max(0, Math.min(100, (val / max) * 100));
    return `
      <div class="bd-row">
        <div class="bd-name">${label}</div>
        <div class="bd-track"><div class="bd-fill" style="width:${pct}%"></div></div>
        <div class="bd-pts">${val}/${max}</div>
      </div>
    `;
  }

  public update(t: FlightTelemetry, dt: number): void {
    if (this.phase !== 'flying') return;

    if (this.elSpeed) {
      const stallKt = FLAPS_SPECS[t.flapsDetent].stallSpeedKt;
      this.elSpeed.innerHTML = `${Math.round(t.iasKt)}<span class="stat-unit">kt</span>`;
      this.elSpeed.className =
        'stat-val' + (t.iasKt < stallKt + 8 && !t.onGround ? ' bad' : t.iasKt < 155 ? ' good' : t.iasKt > 195 ? ' warn' : '');
    }

    if (this.elHeight) {
      this.elHeight.innerHTML = `${Math.max(0, Math.round(t.aglFt))}<span class="stat-unit">ft</span>`;
    }

    if (this.elFpm) {
      const fpm = Math.round(t.verticalSpeedFpm);
      this.elFpm.textContent = t.onGround ? '0' : String(fpm);
      const absF = Math.abs(fpm);
      this.elFpm.className =
        'stat-val' +
        (t.onGround ? '' : fpm > -180 ? ' good' : absF < 780 ? '' : absF < 1050 ? ' warn' : ' bad');
    }

    if (this.elDist && this.elDistLabel) {
      if (t.distanceToThresholdM > 2) {
        this.elDistLabel.textContent = 'Runway';
        this.elDist.innerHTML =
          t.distanceToThresholdM >= 1000
            ? `${(t.distanceToThresholdM / 1000).toFixed(1)}<span class="stat-unit">km</span>`
            : `${Math.round(t.distanceToThresholdM)}<span class="stat-unit">m</span>`;
      } else {
        const boxCenter = this.activeScenario.targetBoxStartM + this.activeScenario.targetBoxLengthM * 0.5;
        const toBox = Math.round(boxCenter - t.distanceAlongRunwayM);
        this.elDistLabel.textContent = t.onTargetBox ? 'IN BOX!' : 'Red Box';
        this.elDist.innerHTML = t.onTargetBox
          ? `<span style="color:#34d399;">HOLD</span>`
          : `${toBox}<span class="stat-unit">m</span>`;
      }
    }

    if (this.elAoa) {
      this.elAoa.textContent = `${t.aoaDeg.toFixed(1)}° · ${t.gForce.toFixed(1)}G`;
      this.elAoa.className = 'stat-val' + (t.stallWarning ? ' bad' : '');
    }

    // Update Nagpur→Mumbai Route HUD bar
    if (this.activeScenario.isRoute) {
      if (this.elRoutePhase) this.elRoutePhase.textContent = t.flightPhase;
      if (this.elRouteWp) {
        const dKm = (t.activeWaypointDistM / 1000).toFixed(1);
        this.elRouteWp.textContent = `${t.activeWaypointCode} · ${dKm}km · ${t.activeWaypointAltFt}ft`;
      }
      if (this.elRouteEta) {
        const m = Math.floor(t.etaSec / 60);
        const s = String(t.etaSec % 60).padStart(2, '0');
        this.elRouteEta.textContent = `ETA ${m}:${s}`;
      }
      if (this.elRouteFuel) {
        this.elRouteFuel.textContent = `FUEL ${Math.round(t.fuelPct)}%`;
        this.elRouteFuel.className = 'route-fuel' + (t.fuelPct < 20 ? ' low' : '');
      }
      if (this.elRouteFill) {
        this.elRouteFill.style.width = `${Math.round(t.routeProgress * 100)}%`;
      }
      if (this.elRouteToast) {
        this.elRouteToast.textContent = t.routeToast || '';
      }
      if (this.elApBtn) {
        this.elApBtn.classList.toggle('active', t.autopilotActive);
        this.elApBtn.textContent = t.autopilotActive ? 'AP ON' : 'AP';
      }
      if (this.elSpeedBtn) {
        this.elSpeedBtn.textContent = `${this.simSpeed}×`;
      }
    }

    // PAPI 4-light HUD mirror
    const gs = t.glideSlopeAngleDeg;
    const whiteCount = gs >= 3.5 ? 4 : gs >= 3.17 ? 3 : gs >= 2.83 ? 2 : gs >= 2.5 ? 1 : 0;
    for (let i = 0; i < this.elPapiLights.length; i++) {
      this.elPapiLights[i].classList.toggle('red', i >= whiteCount);
    }

    // Landing Gear switch & 3-green LEDs
    if (this.elGearText) {
      if (t.gearLockedDown) this.elGearText.textContent = 'DOWN (3G)';
      else if (t.gearProgress > 0.03)
        this.elGearText.textContent = `${Math.round(t.gearProgress * 100)}%`;
      else this.elGearText.textContent = 'UP';
    }
    const ledClass = t.gearLockedDown ? 'green' : t.gearProgress > 0.03 ? 'amber' : '';
    for (const led of this.elGearLeds) {
      led.className = `gear-led ${ledClass}`;
    }

    // Flaps detent buttons
    for (let i = 0; i < this.elFlapBtns.length; i++) {
      this.elFlapBtns[i].classList.toggle('active', i === t.flapsDetent);
    }

    // Airbrake & Brake state highlights
    this.elAirbrakeBtn?.classList.toggle('active', t.airbrakeActive);
    this.elBrakeDockBtn?.classList.toggle('active', t.brakesActive);
    this.elBrakeCornerBtn?.classList.toggle('active', t.brakesActive);

    // Throttle fill (commanded) + amber spool line (actual N1)
    if (this.elThrottleFill) this.elThrottleFill.style.height = `${Math.round(t.throttleCmd * 100)}%`;
    if (this.elThrottleActual) this.elThrottleActual.style.bottom = `${Math.round(t.throttleActual * 100)}%`;
    if (this.elThrottlePct) this.elThrottlePct.textContent = `${Math.round(t.throttleCmd * 100)}%`;

    // Warnings / Alerts / Touchdown toast
    if (this.touchdownBannerTimer > 0) {
      this.touchdownBannerTimer = Math.max(0, this.touchdownBannerTimer - dt);
    }
    if (this.elAlertArea) {
      const pills: string[] = [];
      if (this.touchdownBannerTimer > 0) {
        pills.push(`<div class="alert-pill info">${this.lastTouchdownBanner}</div>`);
      }
      if (t.gearWarning) {
        pills.push(
          `<div class="alert-pill danger">${this.showTouchHud ? '⚠ Gear Up — Tap Gear' : '⚠ Gear Up — Press G'}</div>`
        );
      }
      if (t.isStalling) {
        pills.push(`<div class="alert-pill danger">⚠ Stall — Lower Nose</div>`);
      } else if (t.stallWarning) {
        pills.push(
          `<div class="alert-pill amber">${this.showTouchHud ? 'Low Speed · Tap Flaps' : 'Low Speed · Set Flaps (F)'}</div>`
        );
      }
      if (t.hasTouchedDown && t.onGround && t.groundSpeedKt > 25 && !t.brakesActive) {
        pills.push(
          `<div class="alert-pill amber">${this.showTouchHud ? 'Hold Brake Button' : 'Hold Space to Brake'}</div>`
        );
      }
      this.elAlertArea.innerHTML = pills.join('<br/>');
    }

    void this.elViewBtn;
    void this.elChallengeTitle;
  }
}
