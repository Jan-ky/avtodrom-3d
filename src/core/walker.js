// Пешеход на переходе у регулируемого перекрёстка (упражнение 3).

import { boxVsCircle } from './geom.js';
import { CROSS } from './track.js';

const PACE = 1.3; // м/с
const SIDE = 4.9; // где он ждёт, от оси дороги

export class Walker {
  constructor() {
    this.x = -(CROSS.zebraFrom + CROSS.zebraTo) / 2;
    this.reset();
  }

  reset() {
    this.y = SIDE;
    this.dir = -1;
    this.walking = false;
    this.pace = 0;
    this.phase = 0;
    this.rest = 0;
    this.r = 0.28;
  }

  /** active — машина подъезжает к переходу и пешеходу пора идти. */
  update(dt, car, active) {
    this.rest = Math.max(0, this.rest - dt);
    if (!this.walking && active && this.rest === 0) {
      this.walking = true;
      this.dir = this.y > 0 ? -1 : 1;
    }
    let want = 0;
    if (this.walking) {
      // не идёт на стоящую у него на пути машину
      const ahead = { x: this.x, y: this.y + this.dir * 0.9, r: 0.45 };
      const blocked = Math.abs(car.v) < 0.3 && boxVsCircle(car.body(), ahead);
      want = blocked ? 0 : PACE;
    }
    this.pace += (want - this.pace) * Math.min(1, dt * 7);
    this.y += this.dir * this.pace * dt;
    this.phase += this.pace * dt;
    if (this.walking && Math.abs(this.y) > SIDE && Math.sign(this.y) === this.dir) {
      this.walking = false;
      this.rest = 6;
    }
  }

  /** Он на проезжей части и ещё не ушёл с полосы, по которой едет машина (y > 0). */
  get inLane() {
    return this.walking && this.y > -0.6 && this.y < 4.2;
  }
}
