// Звук: всё синтезируется на месте, файлов нет.

import { clamp } from '../core/geom.js';

export class Sound {
  constructor(on) {
    this.on = on;
    this.ctx = null;
    this.siren = 0;
  }

  /** Браузер разрешает звук только после нажатия, поэтому включаемся с первой кнопки. */
  unlock() {
    if (this.ctx) {
      this.wake();
      return;
    }
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    const ctx = (this.ctx = new Context());
    this.master = ctx.createGain();
    this.master.gain.value = this.on ? 0.8 : 0;
    const press = ctx.createDynamicsCompressor();
    this.master.connect(press).connect(ctx.destination);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // двигатель: две чуть расстроенные «рабочие» частоты и половинная — от неё характерный рокот
    // верхние гармоники нужны маленьким динамикам: сам тон холостого хода (27 Гц) ноутбук не воспроизводит
    const harmonics = Float32Array.from({ length: 28 }, (_, n) => (n ? (1 + 0.35 * Math.sin(n * 2.3)) / n ** 0.75 : 0));
    const wave = ctx.createPeriodicWave(new Float32Array(28), harmonics);
    this.engine = ctx.createGain();
    this.engine.gain.value = 0;
    this.muffler = ctx.createBiquadFilter();
    this.muffler.type = 'lowpass';
    this.muffler.Q.value = 0.6;
    this.engine.connect(this.muffler).connect(this.master);
    this.cylinders = [[1, 0.5], [1.006, 0.4], [0.5, 0.55]].map(([ratio, level]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.setPeriodicWave(wave);
      gain.gain.value = level;
      osc.connect(gain).connect(this.engine);
      osc.start();
      return { osc, ratio };
    });

    this.tyres = this.loop('bandpass', 520, 0.5);
    this.gravel = this.loop('lowpass', 170, 0.7);
  }

  /** Вкладку спрятали: кадров больше нет, и без этого двигатель гудел бы дальше. */
  sleep() {
    this.ctx?.suspend();
  }

  wake() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
  }

  loop(type, frequency, q) {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    return { gain, filter };
  }

  set(on) {
    this.on = on;
    this.unlock();
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.03);
  }

  /** Каждый кадр: обороты, шум шин, сирена аварийной остановки. */
  update(dt, car, { driving, inside, alarm }) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const to = (param, value, time = 0.06) => param.setTargetAtTime(value, now, time);
    const { rpm } = car;
    const speed = Math.abs(car.v);
    const alive = driving && rpm > 0;
    for (const c of this.cylinders) to(c.osc.frequency, (Math.max(rpm, 500) / 30) * c.ratio, 0.09);
    to(this.engine.gain, alive ? 0.075 + car.throttle * 0.07 : 0, alive ? 0.08 : 0.18);
    to(this.muffler.frequency, (inside ? 240 : 420) + rpm * 0.12 + car.throttle * 420);
    to(this.tyres.gain.gain, driving ? clamp(speed / 14, 0, 0.3) * (inside ? 0.12 : 0.2) : 0);
    to(this.tyres.filter.frequency, 380 + speed * 45);
    to(this.gravel.gain.gain, driving && car.offroad ? clamp(speed / 4, 0, 1) * 0.5 : 0);
    if (driving && alarm) {
      this.siren -= dt;
      if (this.siren <= 0) {
        this.siren = 0.5;
        this.tone(980, 0, 0.2, 'square', 0.1);
        this.tone(740, 0.22, 0.2, 'square', 0.1);
      }
    } else this.siren = 0;
  }

  tone(frequency, delay = 0, length = 0.15, type = 'triangle', level = 0.2, glide = 1) {
    const { ctx } = this;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    if (glide !== 1) osc.frequency.exponentialRampToValueAtTime(frequency * glide, start + length);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  burst(frequency, delay, length, level, type = 'bandpass', q = 1.2) {
    const { ctx } = this;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start, Math.random());
    source.stop(start + length + 0.02);
  }

  play(name, power = 1) {
    if (!this.ctx || !this.on) return;
    const sounds = {
      tick: () => this.burst(2600, 0, 0.03, 0.22, 'bandpass', 3),
      tock: () => this.burst(1700, 0, 0.035, 0.18, 'bandpass', 3),
      click: () => this.burst(1900, 0, 0.04, 0.3),
      belt: () => {
        this.burst(3200, 0, 0.03, 0.28);
        this.burst(1500, 0.07, 0.06, 0.42);
      },
      shift: () => this.burst(260, 0, 0.09, 0.6, 'lowpass'),
      starter: () => {
        for (let i = 0; i < 5; i++) this.burst(420, i * 0.1, 0.09, 0.42, 'bandpass', 2);
        this.tone(58, 0, 0.55, 'sawtooth', 0.09, 1.25);
      },
      go: () => this.tone(880, 0, 0.45, 'triangle', 0.22),
      done: () => {
        this.tone(587, 0, 0.14, 'triangle', 0.18);
        this.tone(880, 0.12, 0.26, 'triangle', 0.18);
      },
      fine: () => {
        this.tone(311, 0, 0.17, 'square', 0.14);
        this.tone(233, 0.17, 0.3, 'square', 0.14);
      },
      thud: () => this.burst(170, 0, 0.26, clamp(0.35 + power * 0.25, 0.35, 1.3), 'lowpass'),
      stamp: () => {
        this.burst(150, 0, 0.16, 1.2, 'lowpass');
        this.burst(900, 0, 0.05, 0.25);
      },
      passed: () => [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.11, 0.32, 'triangle', 0.17)),
      failed: () => [392, 330, 262].forEach((f, i) => this.tone(f, i * 0.17, 0.34, 'triangle', 0.17)),
    };
    sounds[name]?.();
  }
}
