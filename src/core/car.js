// Физика машины: велосипедная модель, точка отсчёта — середина задней оси.
// Для скоростей автодрома (до 20 км/ч) она точна: колёса катятся без бокового скольжения.
// На больших скоростях радиус поворота ограничен сцеплением, и машину «несёт» наружу.

import { CAR } from './config.js';
import { approach, box, boxVsBox, boxVsCircle, clamp, wrapAngle } from './geom.js';
import { groundHeight, onHill, onPavement } from './track.js';

const G = 9.81;
const P_MAX = 52000; // Вт
const ENGINE_BRAKE = 520;
const HANDBRAKE = 5200;
const GRIP = 0.75;
export const MASS = 1250;
export const F_MAX = 3300; // Н, тяга на колёсах
export const BRAKE_MAX = 9400;
export const CREEP_V = 1.55; // м/с, «ползучий ход» автомата
export const CREEP_F = 900;

/** Тяга холостого хода: автомат без газа сам едет до CREEP_V. */
export const creepForce = (along) => CREEP_F * clamp(1.6 * (1 - along / CREEP_V), 0, 1);

export class Car {
  constructor() {
    this.reset({ x: 0, y: 0, angle: 0 });
  }

  reset({ x, y, angle }, { ready = true } = {}) {
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.v = 0; // м/с, плюс — вперёд
    this.steer = 0; // угол передних колёс, плюс — налево
    this.gear = ready ? 'D' : 'P';
    this.engine = ready;
    this.belt = ready;
    this.signal = 0; // -1 — левый, 1 — правый
    this.hazard = false;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = false;
    this.ax = 0;
    this.ay = 0;
    this.slope = 0;
    this.z = groundHeight(x, y);
    this.travel = 0; // пройденный путь, со знаком
    this.offroad = false;
    this.impact = 0; // сила последнего удара, м/с
    this.signalArmed = false;
    if (ready) this.brake = 1; // стоим на тормозе, пока водитель не тронется
  }

  get kmh() {
    return Math.abs(this.v) * 3.6;
  }

  /** Обороты двигателя: для тахометра и звука. */
  get rpm() {
    return this.engine ? 800 + Math.min(3000, this.kmh * 110) + this.throttle * 1200 : 0;
  }

  /** Точка кузова: along — вперёд от задней оси, side — влево. */
  point(along, side = 0) {
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    return { x: this.x + c * along - s * side, y: this.y + s * along + c * side };
  }

  get nose() {
    return this.point(CAR.wheelbase + CAR.frontOverhang);
  }

  get tail() {
    return this.point(-CAR.rearOverhang);
  }

  /** Центры пятен контакта: переднее левое, переднее правое, заднее левое, заднее правое. */
  wheels() {
    const t = CAR.track / 2;
    return [this.point(CAR.wheelbase, t), this.point(CAR.wheelbase, -t), this.point(0, t), this.point(0, -t)];
  }

  body() {
    const mid = CAR.length / 2 - CAR.rearOverhang;
    const c = this.point(mid);
    return box(c.x, c.y, CAR.length / 2, CAR.width / 2, this.angle);
  }

  shift(gear) {
    if (gear === this.gear) return true;
    // на ходу можно включить нейтраль и вернуться с неё, а против движения и «P» — только стоя
    const against = { P: Math.abs(this.v), R: this.v, N: 0, D: -this.v }[gear];
    if (against > 0.4) return false;
    this.gear = gear;
    return true;
  }

  toggleSignal(side) {
    this.signal = this.signal === side ? 0 : side;
    this.signalArmed = false;
  }

  update(dt, input) {
    if (!(dt > 0)) return; // два кадра с одинаковым временем: делить на ноль нельзя
    // педали и руль доходят до нужного положения не мгновенно
    this.throttle = clamp(input.throttle, 0, 1);
    this.brake = clamp(input.brake, 0, 1);
    this.handbrake = !!input.handbrake;
    this.steer = approach(this.steer, clamp(input.steer, -1, 1) * CAR.maxSteer, CAR.steerRate * dt);

    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const hRear = groundHeight(this.x, this.y);
    const hFront = groundHeight(this.x + c * CAR.wheelbase, this.y + s * CAR.wheelbase);
    this.slope = Math.atan2(hFront - hRear, CAR.wheelbase);
    // бордюр — короткий порог, а не склон: на скорость влияет только эстакада
    const grade = onHill(this.x, this.y) ? this.slope : 0;

    const dir = this.gear === 'D' ? 1 : this.gear === 'R' ? -1 : 0;
    let force = -MASS * G * Math.sin(grade);
    if (this.engine && dir) {
      const along = this.v * dir;
      const pull = this.throttle * Math.min(F_MAX, P_MAX / Math.max(Math.abs(this.v), 1));
      force += dir * Math.max(pull, creepForce(along));
      if (this.throttle < 0.04 && along > CREEP_V) force -= dir * ENGINE_BRAKE * clamp(along - CREEP_V, 0, 1);
    }
    const speed = Math.abs(this.v);
    let resist = 0.013 * MASS * G + 0.45 * speed * speed;
    resist += this.brake * BRAKE_MAX + (this.handbrake ? HANDBRAKE : 0) + (this.gear === 'P' ? 20000 : 0);
    if (this.offroad) resist += 900 + 260 * speed;

    const before = this.v;
    let v = this.v + (force / MASS) * dt;
    const drop = (resist / MASS) * dt;
    v = Math.abs(v) <= drop ? 0 : v - Math.sign(v) * drop;
    this.v = v;
    this.ax += ((v - before) / dt - this.ax) * Math.min(1, dt * 12);

    let bend = Math.tan(this.steer) / CAR.wheelbase;
    const limit = (GRIP * G) / Math.max(v * v, 0.01);
    bend = clamp(bend, -limit, limit);
    this.ay = v * v * bend;

    // движение по дуге: точное интегрирование, чтобы шаг времени не влиял на траекторию
    const ds = v * dt;
    const turn = ds * bend;
    const mid = this.angle + turn / 2;
    this.x += Math.cos(mid) * ds;
    this.y += Math.sin(mid) * ds;
    this.angle = wrapAngle(this.angle + turn);
    this.travel += ds;
    this.bend = bend;

    this.offroad = this.wheels().some((w) => !onPavement(w));
    this.z = groundHeight(this.x, this.y);

    // поворотник сам выключается, когда руль возвращается после поворота
    if (this.signal) {
      const toward = -this.signal * this.steer;
      if (toward > 0.2) this.signalArmed = true;
      else if (this.signalArmed && toward < 0.05 && speed > 0.3) this.signal = 0;
    }
    if (!this.signal) this.signalArmed = false;
  }

  /**
   * Столкновения с неподвижными предметами. Возвращает список задетых.
   * Машину выталкивает наружу, скорость в сторону препятствия гасится.
   */
  collide(obstacles) {
    const hits = [];
    for (let pass = 0; pass < 2; pass++) {
      const me = this.body();
      let moved = false;
      for (const o of obstacles) {
        const hit = o.kind === 'circle' ? boxVsCircle(me, o) : boxVsBox(me, o);
        if (!hit) continue;
        if (!hits.includes(o)) hits.push(o);
        this.bump(hit);
        moved = true;
        break;
      }
      if (!moved) break;
    }
    return hits;
  }

  /** Вытолкнуть машину из препятствия и погасить скорость в его сторону. */
  bump({ nx, ny, depth }) {
    this.x += nx * depth;
    this.y += ny * depth;
    const into = Math.cos(this.angle) * nx + Math.sin(this.angle) * ny;
    if (this.v * into >= 0) return;
    this.impact = Math.abs(this.v * into);
    this.v *= 1 - Math.min(1, Math.abs(into) * 1.4);
  }
}
