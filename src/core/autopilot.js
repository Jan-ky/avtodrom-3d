// Автопилот: проезжает маршрут так, как требуют Правила.
// Нужен дважды: в игре показывает «как надо», в тестах проверяет, что экзамен можно сдать без ошибок.

import { BRAKE_MAX, CREEP_V, creepForce, F_MAX, MASS } from './car.js';
import { CAR, NOSE } from './config.js';
import { clamp, wrapAngle } from './geom.js';
import { CROSS, LEGS, onHill } from './track.js';

const CRUISE = 4.9; // м/с, ≈ 17,6 км/ч
const REVERSE = 1.05;
const SIDE_G = 1.45; // боковое ускорение в поворотах, м/с²
const SLOW = 0.85; // замедление перед поворотом или остановкой, м/с²

/** Где задняя ось у линии «Стоп» перед светофором. */
const LIGHT_STOPS = {
  toCross: { dir: 'ns', at: { x: 1.75, y: -CROSS.stopTo - 0.7 - NOSE } },
  parkOut: { dir: 'ew', at: { x: -CROSS.stopTo - 0.7 - NOSE, y: -1.75 } },
};

// предел скорости вдоль каждого участка: в поворотах медленнее, перед ними — плавное торможение
const PROFILE = new Map();
function profile(leg) {
  if (PROFILE.has(leg)) return PROFILE.get(leg);
  const ds = 0.25;
  const n = Math.ceil(leg.path.length / ds) + 1;
  const top = leg.gear === 'R' ? REVERSE : CRUISE;
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = Math.abs(leg.path.curvature(i * ds, 1));
    v[i] = Math.min(top, Math.sqrt(SIDE_G / Math.max(k, 1e-4)));
  }
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * SLOW * ds));
  const at = (s) => v[clamp(Math.round(s / ds), 0, n - 1)];
  PROFILE.set(leg, at);
  return at;
}

/** Привычки водителя. Тесты портят их по одной и смотрят, какой штраф получится. */
const HABITS = {
  belt: true,
  signals: true, // включает поворотники
  signalOff: true, // выключает левый после линии «Старт»
  signalBeforeLine: true,
  startDelay: 0, // сколько стоит после сигнала «Старт»
  hold: { hill: 3.7, zebra: 3.7, rail: 3.7 }, // 0 — проезжает без остановки
  roll: 0, // сколько секунд катится назад, трогаясь в горку
  redLight: false, // едет на красный
  alarm: true, // слушается аварийного сигнала
  hazardOff: true,
  speed: CRUISE,
};

export class Autopilot {
  constructor(world, habits = {}) {
    this.habits = { ...HABITS, ...habits, hold: { ...HABITS.hold, ...habits.hold } };
    this.world = world;
    const { leg, s } = world.spawn;
    this.leg = leg;
    this.s = s;
    this.wait = 0;
    this.pause = 0.4;
    this.prep = 0;
    this.input = { throttle: 0, brake: 1, steer: 0, handbrake: false };
  }

  get done() {
    return this.leg >= LEGS.length || (this.world.exam && this.world.exam.status !== 'running');
  }

  update(dt) {
    const { car, exam } = this.world;
    const input = this.input;
    input.handbrake = false;
    if (this.done) return Object.assign(input, { throttle: 0, brake: 1 });
    this.pause -= dt;

    if (exam?.current === 1 && !exam.startSignal) {
      // подготовка: ремень, двигатель, поворотник, передача
      Object.assign(input, { throttle: 0, brake: 1, steer: 0 });
      if (this.pause > 0) return input;
      this.pause = 0.7;
      const act = [() => (car.belt = this.habits.belt), () => (car.engine = true), () => car.signal !== -1 && car.toggleSignal(-1), () => car.shift('D')][this.prep++];
      act?.();
      return input;
    }

    if (exam?.current === 1 && (this.waited = (this.waited || 0) + dt) < this.habits.startDelay) {
      return Object.assign(input, { throttle: 0, brake: 1, steer: 0 });
    }

    const leg = LEGS[this.leg];
    if (car.gear !== leg.gear) {
      Object.assign(input, { throttle: 0, brake: 1 });
      if (Math.abs(car.v) < 0.05) car.shift(leg.gear);
      this.pause = 0.5;
      return input;
    }
    const near = leg.path.project(car, Math.max(0, this.s - 0.5), this.s + 3);
    this.s = Math.max(this.s, near.s);
    this.signals(leg);

    // сколько осталось до обязательной остановки
    let stopIn = leg.path.length - this.s;
    let hold = leg.hold;
    if (this.habits.hold[hold] === 0) {
      if (stopIn < 0.3) {
        this.leg++;
        this.s = 0;
        this.passedLight = null;
        return input;
      }
      stopIn = Infinity;
    }
    const lamp = LIGHT_STOPS[leg.id];
    if (lamp && !this.passedLight && !this.habits.redLight) {
      this.lightAt ??= {};
      const sLine = (this.lightAt[leg.id] ??= leg.path.project(lamp.at).s);
      const d = sLine - this.s;
      if (d < -0.6) this.passedLight = leg.id;
      else {
        const time = d / Math.max(Math.abs(car.v), 2);
        const go = this.world.lights.isGreen(lamp.dir) && this.world.lights.greenLeft(lamp.dir) > time + 1.5;
        if (!go || (d < 0.4 && this.world.lights.greenLeft(lamp.dir) < 4)) {
          stopIn = Math.min(stopIn, Math.max(0, d));
          hold = 'light';
        }
      }
    }

    // аварийный сигнал: тормоз, аварийка, ждать, пока погаснет
    if (exam?.alarm && this.habits.alarm) {
      Object.assign(input, { throttle: 0, brake: 1 });
      if (Math.abs(car.v) < 0.02 && !car.hazard && (this.wait += dt) > 0.6) car.hazard = true;
      return input;
    }
    if (car.hazard && this.habits.hazardOff) {
      Object.assign(input, { throttle: 0, brake: 1 });
      if ((this.wait += dt) > 1.6) {
        car.hazard = false;
        this.pause = 0.6;
        this.wait = 0;
      }
      return input;
    }

    this.steer(leg, input);

    if (stopIn < 0.06 || (stopIn < 0.35 && Math.abs(car.v) < 0.02)) {
      Object.assign(input, { throttle: 0, brake: 1 });
      if (hold === 'light') return input;
      if (Math.abs(car.v) > 0.02) return input;
      this.wait += dt;
      const need = { cusp: 0.7, finish: Infinity, ...this.habits.hold }[hold];
      if (this.wait > need && !(hold === 'zebra' && this.world.walker.inLane)) {
        this.leg++;
        this.s = 0;
        this.wait = 0;
        this.pause = 0.2;
        this.passedLight = null;
        this.rolling = hold === 'hill' ? this.habits.roll : 0;
      }
      return input;
    }
    if (this.pause > 0) return Object.assign(input, { throttle: 0, brake: 1 });
    if (this.rolling > 0) {
      this.rolling -= dt;
      return Object.assign(input, { throttle: 0, brake: 0 });
    }

    const want = Math.min(profile(leg)(this.s) * (this.habits.speed / CRUISE), Math.sqrt(2 * SLOW * Math.max(stopIn - 0.02, 0)) + 0.05);
    this.pedals(leg, input, want);
    return input;
  }

  pedals(leg, input, want) {
    const { car } = this.world;
    const dir = leg.gear === 'R' ? -1 : 1;
    const along = car.v * dir;
    const accel = clamp((want - along) * 2.4, -4, 1.5);
    const grade = onHill(car.x, car.y) ? MASS * 9.81 * Math.sin(car.slope) * dir : 0;
    const force = MASS * accel + 0.013 * MASS * 9.81 + 0.45 * along * along + grade;
    const idle = creepForce(along);
    if (force > idle) {
      input.throttle = clamp(force / F_MAX, 0, 1);
      input.brake = 0;
    } else {
      input.throttle = 0;
      // с отпущенным газом машина тормозит двигателем сама
      const free = along > CREEP_V ? -520 * clamp(along - CREEP_V, 0, 1) : idle;
      input.brake = clamp((free - force) / BRAKE_MAX, 0, 1);
    }
  }

  /** Руль: кривизна пути впереди плюс поправка на отклонение. */
  steer(leg, input) {
    const { car } = this.world;
    const dir = leg.gear === 'R' ? -1 : 1;
    const speed = Math.abs(car.v);
    const path = leg.path;
    const q = path.at(this.s);
    const heading = wrapAngle(car.angle - q.angle + (dir < 0 ? Math.PI : 0));
    // отклонение влево от пути по ходу движения
    const e = -Math.sin(q.angle) * (car.x - q.x) + Math.cos(q.angle) * (car.y - q.y);
    // рулим заранее: колёса поворачиваются не мгновенно
    const preview = clamp(speed * 0.42, 0.3, 2.2);
    const kPath = path.curvature(clamp(this.s + preview, 0.5, path.length - 0.5), 0.5);
    const kMove = kPath - 0.42 * e - 1.25 * heading; // кривизна по ходу движения
    input.steer = clamp(Math.atan(kMove * dir * CAR.wheelbase) / CAR.maxSteer, -1, 1);
  }

  signals(leg) {
    const { car, exam } = this.world;
    if (leg.gear === 'R' || car.hazard) return;
    if (leg.id === 'start' && exam?.current === 1) {
      const past = exam.st.line != null && car.travel - exam.st.line > 2;
      const early = !this.habits.signalBeforeLine && car.travel > 0.8;
      if (((past && this.habits.signalOff) || early) && car.signal === -1) car.toggleSignal(-1);
      return;
    }
    if (!this.habits.signals) return;
    if (leg.id === 'toFinish' && (exam?.current === 10 || car.y < 46)) {
      if (car.signal !== 1) car.toggleSignal(1);
      return;
    }
    if (car.signal) return;
    for (let d = 0; d < 17; d += 1) {
      const s = this.s + d;
      if (s > leg.path.length - 0.5) return;
      const k = leg.path.curvature(s, 0.8);
      if (Math.abs(k) > 0.07) {
        const side = k > 0 ? -1 : 1;
        // в уже начатом повороте сигнал снова не включаем
        if (d > 2.5) car.toggleSignal(side);
        return;
      }
    }
  }
}
