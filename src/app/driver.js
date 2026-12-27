// Руки и ноги водителя: клавиатура и сенсорный экран превращаются в плавные газ, тормоз и руль.

import { approach, clamp } from '../core/geom.js';

const HOLD = {
  KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'handbrake', KeyX: 'back',
};

export class Driver {
  constructor() {
    this.held = new Set();
    this.touch = { steer: null, gas: 0, brake: 0, handbrake: false };
    this.reset();
  }

  reset() {
    this.input = { throttle: 0, brake: 1, steer: 0, handbrake: false };
    this.parked = true; // стоим на тормозе, пока водитель не тронул педали
    this.touch.handbrake = false;
    this.release();
  }

  /** Отпустить всё, что нажато. Ручник остаётся как был, стоящая машина — на тормозе: после паузы она не покатится. */
  release(car) {
    this.held.clear();
    Object.assign(this.touch, { steer: null, gas: 0, brake: 0 });
    if (car && Math.abs(car.v) < 0.1) this.parked = true;
  }

  /** Возвращает true, если клавиша относится к вождению. */
  key(code, down) {
    if (!(code in HOLD)) return false;
    if (down) this.held.add(code);
    else this.held.delete(code);
    return true;
  }

  is(action) {
    for (const code of this.held) if (HOLD[code] === action) return true;
    return false;
  }

  get gas() {
    return this.is('gas') || this.touch.gas > 0;
  }

  update(dt, car) {
    const { input, touch } = this;
    const speed = Math.abs(car.v);

    const gas = this.is('gas') ? 1 : touch.gas;
    const brake = this.is('brake') ? 1 : touch.brake;
    if (gas || brake) this.parked = false;
    // педаль уходит в пол не сразу: лёгкое касание — лёгкий газ
    input.throttle = approach(input.throttle, gas, dt * (gas > input.throttle ? 0.95 : 5));
    input.brake = this.parked ? 1 : approach(input.brake, brake, dt * (brake > input.brake ? 2.4 : 6));
    if (brake) input.throttle = 0;
    input.handbrake = this.is('handbrake') || touch.handbrake;

    // на скорости руль поворачивается меньше, иначе машину бросает в сторону
    const limit = clamp(1.16 - speed * 0.135, 0.36, 1);
    if (touch.steer != null) {
      input.steer = approach(input.steer, clamp(touch.steer, -limit, limit), dt * 4);
    } else {
      const want = ((this.is('left') ? 1 : 0) - (this.is('right') ? 1 : 0)) * limit;
      const returning = want === 0 || Math.sign(want) !== Math.sign(input.steer);
      // отпущенный руль возвращается сам: на ходу быстро, на месте почти нет
      const rate = want === 0 ? 0.3 + Math.min(speed, 3) * 0.62 : returning ? 2.4 : 1.25;
      input.steer = approach(input.steer, want, dt * rate);
    }
    return input;
  }
}
