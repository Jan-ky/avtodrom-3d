// Подсказка маршрута: на каком участке машина и куда рисовать стрелки.

import { dist } from './geom.js';
import { LEGS } from './track.js';

export class Guide {
  constructor() {
    this.reset(0);
  }

  reset(leg = 0, s = 0) {
    this.leg = leg;
    this.s = s;
  }

  get current() {
    return LEGS[this.leg];
  }

  update(car, exam) {
    this.catchUp(exam);
    const leg = LEGS[this.leg];
    const next = LEGS[this.leg + 1];
    // ищем рядом с прошлым местом; далеко уехали — по всему участку
    let near = leg.path.project(car, this.s - 6, this.s + 15);
    if (near.d > 6) near = leg.path.project(car);
    this.s = near.s;
    if (!next) return;
    const left = leg.path.length - this.s;
    const turned = next.gear !== leg.gear;
    if (!turned) {
      if (left < 0.4) this.go();
      return;
    }
    if (next.gear === 'R') {
      // дальше задним ходом: ждём, пока водитель включит его в нужном месте
      if (car.gear === 'R' && left < 6 && dist(car, leg.path.at(leg.path.length)) < 7) this.go();
    } else {
      if (car.gear === 'D' && (exam?.st.parked || left < 0.8)) this.go();
    }
  }

  /** Упражнение с карманом закончено, а задним ходом водитель не заезжал: ведём его дальше, а не обратно. */
  catchUp(exam) {
    while (this.leg < LEGS.length - 1) {
      const back = [LEGS[this.leg], LEGS[this.leg + 1]].find((l) => l.gear === 'R');
      if (!back || !exam?.results[back.ex]) return;
      this.go();
    }
  }

  go() {
    this.leg = Math.min(this.leg + 1, LEGS.length - 1);
    this.s = 0;
  }

  /** Точки для стрелок перед машиной: [{x, y, angle, back}] */
  marks(car, count = 14, gap = 2.1) {
    const leg = this.current;
    const back = leg.gear === 'R';
    const out = [];
    // от переднего бампера, а задним ходом — от заднего
    const from = this.s + (back ? 1.5 : 4.4);
    for (let k = 0; k < count; k++) {
      const s = (Math.floor(from / gap) + 1 + k) * gap;
      if (s > leg.path.length + (back ? 0 : 3)) break;
      const q = leg.path.at(Math.min(s, leg.path.length));
      const extra = Math.max(0, s - leg.path.length);
      out.push({ x: q.x + Math.cos(q.angle) * extra, y: q.y + Math.sin(q.angle) * extra, angle: q.angle, back, k });
    }
    return out;
  }
}
