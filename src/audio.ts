import { FlightTelemetry } from './types';

export class FlightAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private brakeGain: GainNode | null = null;
  private gearRumbleGain: GainNode | null = null;
  private muted = false;
  private initialized = false;
  private lastWarnTime = 0;
  private lastStallTime = 0;
  private lastCalloutFt = 9999;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.36;
      this.masterGain.connect(this.ctx.destination);

      // Noise buffer for wind, gear drag, airbrakes & wheel brake rumble
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Twin-jet spool whine + low rumble
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.08;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 950;
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc1.frequency.value = 62;
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'triangle';
      this.engineOsc2.frequency.value = 185;
      this.engineOsc1.connect(engineFilter);
      this.engineOsc2.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Continuous wind / airbrake noise
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = noiseBuffer;
      windSource.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 380;
      this.windFilter.Q.value = 0.8;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.05;
      windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSource.start();

      // Low gear/flap buffeting rumble
      const gearSource = this.ctx.createBufferSource();
      gearSource.buffer = noiseBuffer;
      gearSource.loop = true;
      const gearFilter = this.ctx.createBiquadFilter();
      gearFilter.type = 'lowpass';
      gearFilter.frequency.value = 140;
      this.gearRumbleGain = this.ctx.createGain();
      this.gearRumbleGain.gain.value = 0;
      gearSource.connect(gearFilter);
      gearFilter.connect(this.gearRumbleGain);
      this.gearRumbleGain.connect(this.masterGain);
      gearSource.start();

      // Wheel brake noise
      const brakeSource = this.ctx.createBufferSource();
      brakeSource.buffer = noiseBuffer;
      brakeSource.loop = true;
      const brakeFilter = this.ctx.createBiquadFilter();
      brakeFilter.type = 'bandpass';
      brakeFilter.frequency.value = 210;
      brakeFilter.Q.value = 1.6;
      this.brakeGain = this.ctx.createGain();
      this.brakeGain.gain.value = 0;
      brakeSource.connect(brakeFilter);
      brakeFilter.connect(this.brakeGain);
      this.brakeGain.connect(this.masterGain);
      brakeSource.start();

      this.initialized = true;
    } catch {
      // Ignore environments without Web Audio
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(m ? 0 : 0.36, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public resetCallouts(): void {
    this.lastCalloutFt = 9999;
  }

  public update(t: FlightTelemetry, active: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.12);
      this.windGain?.gain.setTargetAtTime(0, now, 0.12);
      this.gearRumbleGain?.gain.setTargetAtTime(0, now, 0.12);
      this.brakeGain?.gain.setTargetAtTime(0, now, 0.12);
      return;
    }

    const n1 = t.throttleActual;
    this.engineOsc1?.frequency.setTargetAtTime(48 + n1 * 92, now, 0.08);
    this.engineOsc2?.frequency.setTargetAtTime(160 + n1 * 420, now, 0.08);
    this.engineGain?.gain.setTargetAtTime(0.055 + n1 * 0.22, now, 0.08);

    const speedFrac = Math.min(1.2, t.iasKt / 170);
    const windVol = 0.03 + speedFrac * 0.12 + t.airbrakeProgress * 0.22 + t.flapsProgress * 0.03;
    this.windGain?.gain.setTargetAtTime(windVol, now, 0.08);
    this.windFilter?.frequency.setTargetAtTime(280 + speedFrac * 360 + t.airbrakeProgress * 520, now, 0.08);

    const gearRumble = t.onGround ? 0.08 * speedFrac : (t.gearProgress * 0.09 + t.airbrakeProgress * 0.06) * speedFrac;
    this.gearRumbleGain?.gain.setTargetAtTime(gearRumble, now, 0.08);

    this.brakeGain?.gain.setTargetAtTime(t.wheelBrakeIntensity * 0.24, now, 0.06);

    // Gear warning beep when low without gear down
    if (t.gearWarning && now - this.lastWarnTime > 0.85) {
      this.lastWarnTime = now;
      this.playTone(760, 0.14, 0.14, 'square');
      setTimeout(() => this.playTone(580, 0.16, 0.14, 'square'), 160);
    }

    // Stall warning subtle triple pulse
    if (t.stallWarning && now - this.lastStallTime > 0.65) {
      this.lastStallTime = now;
      this.playTone(340, 0.09, 0.12, 'sawtooth');
    }

    // Altitude callout chimes (500, 200, 100, 50, 30, 10)
    if (!t.onGround && !t.hasTouchedDown) {
      const marks = [500, 200, 100, 50, 30, 10];
      for (const m of marks) {
        if (this.lastCalloutFt > m && t.aglFt <= m) {
          this.lastCalloutFt = m;
          this.playTone(m <= 50 ? 660 : 520, 0.09, 0.07, 'sine');
          break;
        }
      }
    }
  }

  public playGearToggle(down: boolean): void {
    this.playTone(down ? 190 : 250, 0.18, 0.12, 'triangle');
    setTimeout(() => this.playTone(down ? 140 : 300, 0.22, 0.08, 'sawtooth'), 130);
  }

  public playGearLocked(): void {
    this.playTone(440, 0.08, 0.1, 'sine');
    setTimeout(() => this.playTone(620, 0.12, 0.1, 'sine'), 85);
  }

  public playFlapServo(): void {
    this.playTone(260, 0.18, 0.05, 'triangle');
  }

  public playTouchdown(fpm: number): void {
    const intensity = Math.min(1, Math.max(0.2, fpm / 380));
    this.playTone(85, 0.24, 0.28 * intensity, 'sine');
    // Subtle tire chirp
    this.playTone(1350, 0.14, 0.06 * intensity, 'sawtooth');
  }

  public playCrash(): void {
    this.playTone(72, 0.55, 0.42, 'sawtooth');
    setTimeout(() => this.playTone(48, 0.7, 0.3, 'square'), 90);
  }

  private playTone(freq: number, dur: number, vol: number, type: OscillatorType): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}
