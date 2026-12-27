import { ControlInputs, FlapsDetent, GearTarget } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface InputCallbacks {
  onToggleCamera: () => void;
  onRestart: () => void;
  onTogglePause: () => void;
  onGearChanged: (target: GearTarget) => void;
  onFlapsChanged: (detent: FlapsDetent) => void;
  onAirbrakeChanged: (active: boolean) => void;
  onAutopilotChanged?: (active: boolean) => void;
  onCycleSimSpeed?: () => void;
}

export class InputManager {
  private keys = new Set<string>();
  private invertPitch = false;
  private throttle = 0.34;
  private trimPitch = 0;
  private gearTarget: GearTarget = 'up';
  private flapsDetent: FlapsDetent = 0;
  private airbrake = false;
  private autopilot = false;
  private touchBrakes = false;
  private touchPitch = 0;
  private touchRoll = 0;
  private gamepadActive = false;
  private lastGamepadButtons: boolean[] = [];
  private callbacks: InputCallbacks;

  constructor(callbacks: InputCallbacks) {
    this.callbacks = callbacks;
    this.bindKeyboard();
  }

  public syncFromState(gearTarget: GearTarget, flapsDetent: FlapsDetent, throttle: number): void {
    this.gearTarget = gearTarget;
    this.flapsDetent = flapsDetent;
    this.throttle = throttle;
    this.airbrake = false;
    this.autopilot = false;
    this.touchBrakes = false;
    this.trimPitch = 0;
  }

  public setInvertPitch(v: boolean): void {
    this.invertPitch = v;
  }

  public getInvertPitch(): boolean {
    return this.invertPitch;
  }

  public isGamepadConnected(): boolean {
    return this.gamepadActive;
  }

  public setThrottle(val: number): void {
    this.throttle = clamp(val, 0, 1);
  }

  public adjustThrottle(delta: number): void {
    this.throttle = clamp(this.throttle + delta, 0, 1);
  }

  public setTouchStick(roll: number, pitch: number): void {
    this.touchRoll = clamp(roll, -1, 1);
    this.touchPitch = clamp(pitch, -1, 1);
  }

  public setTouchBrakes(down: boolean): void {
    this.touchBrakes = down;
  }

  public toggleGear(): void {
    this.gearTarget = this.gearTarget === 'down' ? 'up' : 'down';
    this.callbacks.onGearChanged(this.gearTarget);
  }

  public setGear(target: GearTarget): void {
    if (this.gearTarget !== target) {
      this.gearTarget = target;
      this.callbacks.onGearChanged(target);
    }
  }

  public cycleFlaps(dir: 1 | -1): void {
    const next = clamp(this.flapsDetent + dir, 0, 2) as FlapsDetent;
    if (next !== this.flapsDetent) {
      this.flapsDetent = next;
      this.callbacks.onFlapsChanged(next);
    }
  }

  public setFlaps(detent: FlapsDetent): void {
    if (this.flapsDetent !== detent) {
      this.flapsDetent = detent;
      this.callbacks.onFlapsChanged(detent);
    }
  }

  public toggleAirbrake(): void {
    this.airbrake = !this.airbrake;
    this.callbacks.onAirbrakeChanged(this.airbrake);
  }

  public setAirbrake(active: boolean): void {
    if (this.airbrake !== active) {
      this.airbrake = active;
      this.callbacks.onAirbrakeChanged(active);
    }
  }

  public toggleAutopilot(): void {
    this.autopilot = !this.autopilot;
    this.callbacks.onAutopilotChanged?.(this.autopilot);
  }

  public setAutopilot(active: boolean): void {
    if (this.autopilot !== active) {
      this.autopilot = active;
      this.callbacks.onAutopilotChanged?.(active);
    }
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) {
        this.keys.add(e.code);
        return;
      }
      this.keys.add(e.code);

      if (e.code === 'KeyG') this.toggleGear();
      else if (e.code === 'KeyF') {
        if (e.shiftKey) this.cycleFlaps(-1);
        else this.cycleFlaps(1);
      } else if (e.code === 'KeyV') this.cycleFlaps(-1);
      else if (e.code === 'KeyB') this.toggleAirbrake();
      else if (e.code === 'KeyX') this.toggleAutopilot();
      else if (e.code === 'KeyT') this.callbacks.onCycleSimSpeed?.();
      else if (e.code === 'KeyC') this.callbacks.onToggleCamera();
      else if (e.code === 'KeyR') this.callbacks.onRestart();
      else if (e.code === 'KeyP' || e.code === 'Escape') this.callbacks.onTogglePause();
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  public sample(dt: number): ControlInputs {
    let pitch = this.touchPitch;
    let roll = this.touchRoll;
    let yaw = 0;

    // Standard flight sim PC keys: S / Down pulls stick BACK (nose UP), W / Up pushes nose DOWN
    const pitchUp = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const pitchDown = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    if (pitchUp) pitch += this.invertPitch ? -1 : 1;
    if (pitchDown) pitch += this.invertPitch ? 1 : -1;

    const rollLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const rollRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    if (rollLeft) roll -= 1;
    if (rollRight) roll += 1;

    const yawLeft = this.keys.has('KeyQ');
    const yawRight = this.keys.has('KeyE');
    if (yawLeft) yaw -= 1;
    if (yawRight) yaw += 1;

    // Throttle adjustments: Shift / = (up), Ctrl / - (down)
    const thUp = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('Equal');
    const thDown = this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('Minus');
    if (thUp) this.throttle = clamp(this.throttle + 0.55 * dt, 0, 1);
    if (thDown) this.throttle = clamp(this.throttle - 0.55 * dt, 0, 1);

    // Trim pitch: BracketLeft / BracketRight
    if (this.keys.has('BracketRight')) this.trimPitch = clamp(this.trimPitch + 0.35 * dt, -0.5, 0.5);
    if (this.keys.has('BracketLeft')) this.trimPitch = clamp(this.trimPitch - 0.35 * dt, -0.5, 0.5);

    let brakes = this.touchBrakes || this.keys.has('Space');

    // Optional Gamepad API mapping
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads.find((p) => p && p.connected);
    if (pad) {
      this.gamepadActive = true;
      const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : (v - Math.sign(v) * 0.12) / 0.88);
      const lx = dz(pad.axes[0] ?? 0);
      const ly = dz(pad.axes[1] ?? 0);
      if (Math.abs(lx) > 0) roll += lx;
      if (Math.abs(ly) > 0) pitch += this.invertPitch ? -ly : ly; // pulling down (+ly) pulls nose UP

      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.08) this.throttle = clamp(this.throttle + rt * 0.6 * dt, 0, 1);
      if (lt > 0.08) this.throttle = clamp(this.throttle - lt * 0.6 * dt, 0, 1);

      if (pad.buttons[0]?.pressed) brakes = true; // A / Cross

      // D-pad left/right yaw
      if (pad.buttons[14]?.pressed) yaw -= 1;
      if (pad.buttons[15]?.pressed) yaw += 1;

      const pressed = (idx: number) => {
        const cur = Boolean(pad.buttons[idx]?.pressed);
        const prev = this.lastGamepadButtons[idx] ?? false;
        this.lastGamepadButtons[idx] = cur;
        return cur && !prev;
      };
      if (pressed(1)) this.toggleGear(); // B / Circle
      if (pressed(2)) this.toggleAirbrake(); // X / Square
      if (pressed(3)) this.callbacks.onToggleCamera(); // Y / Triangle
      if (pressed(4)) this.cycleFlaps(-1); // LB
      if (pressed(5)) this.cycleFlaps(1); // RB
      if (pressed(9)) this.callbacks.onRestart(); // Start / Options
    } else {
      this.gamepadActive = false;
    }

    return {
      pitch: clamp(pitch, -1, 1),
      roll: clamp(roll, -1, 1),
      yaw: clamp(yaw, -1, 1),
      throttle: this.throttle,
      brakes,
      airbrake: this.airbrake,
      gearTarget: this.gearTarget,
      flapsDetent: this.flapsDetent,
      trimPitch: this.trimPitch,
      autopilot: this.autopilot,
    };
  }
}
