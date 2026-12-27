// Мир автодрома: машина, светофор, пешеход, конусы и экзамен. Без графики — его же гоняют тесты.

import { boxVsCircle, dist } from './geom.js';
import { Car } from './car.js';
import { Exam } from './exam.js';
import { TrafficLight } from './lights.js';
import { APPROACHES, CONES, CROSS, OBSTACLES, SPAWNS } from './track.js';
import { Walker } from './walker.js';

export const STEP = 1 / 120;
const CONE_R = 0.17;

export class World {
  constructor() {
    this.car = new Car();
    this.lights = new TrafficLight();
    this.walker = new Walker();
    this.listeners = [];
    this.exam = null;
    this.start({ mode: 'free' });
  }

  on(fn) {
    this.listeners.push(fn);
  }

  emit(type, data) {
    for (const fn of this.listeners) fn(type, data);
  }

  /** mode: 'exam' | 'training' (only — номер упражнения) | 'free' */
  start({ mode, only = null, random = Math.random }) {
    this.mode = mode;
    this.only = only;
    this.time = 0;
    this.spawn = SPAWNS[only ?? 1];
    this.car.reset(this.spawn, { ready: mode !== 'exam' && only !== 1 });
    this.lights.reset(random() < 0.5 ? 'ew' : 'ns', 2 + random() * 8);
    this.walker.reset();
    this.cones = CONES.map((c) => ({ x: c.x, y: c.y, vx: 0, vy: 0, down: 0, turn: 0, r: CONE_R }));
    this.touching = new Map();
    this.exam = mode === 'free' ? null : new Exam({ mode, only, lights: this.lights, random });
    this.exam?.on((type, data) => this.emit(type, data));
    // первая проверка запоминает положение бамперов, чтобы ворота не сработали на месте
    this.exam?.update(0, this.car);
  }

  /** Ждёт ли машина на красном: светофор это учитывает. */
  waiting() {
    const { nose, v } = this.car;
    if (Math.abs(v) > 1) return null;
    for (const a of APPROACHES) {
      const dx = a.x - nose.x;
      const dy = a.y - nose.y;
      const ahead = dx * Math.cos(a.angle) + dy * Math.sin(a.angle);
      const aside = Math.abs(-dx * Math.sin(a.angle) + dy * Math.cos(a.angle));
      if (ahead > -0.4 && ahead < 9 && aside < 2) return a.dir;
    }
    return null;
  }

  step(dt, input) {
    const { car, exam } = this;
    this.time += dt;
    this.lights.update(dt, this.waiting());
    car.update(dt, input);
    this.moveWalker(dt);
    this.moveCones(dt);

    car.impact = 0;
    const hits = car.collide(OBSTACLES);
    const person = Math.abs(this.walker.y) < 4.7 && boxVsCircle(car.body(), this.walker);
    if (person) {
      hits.push({ name: 'walker' });
      car.bump(person);
      this.walker.pace = 0;
    }
    for (const o of hits) this.hit(o.name, o);
    for (const [key, t] of this.touching) if (this.time - t > 1.5) this.touching.delete(key);

    exam?.update(dt, car);
  }

  hit(name, key) {
    const fresh = !this.touching.has(key.x == null ? name : key);
    this.touching.set(key.x == null ? name : key, this.time);
    if (!fresh) return;
    this.emit('hit', { name, power: this.car.impact });
    this.exam?.hit(name);
  }

  moveWalker(dt) {
    const { car, walker, exam } = this;
    const nose = car.nose;
    const toZebra = nose.x + CROSS.zebraFrom; // машина едет на запад
    const onArm = nose.y > -14 && nose.y < 4.5;
    const near = onArm && toZebra > 5 && toZebra < 19 && car.v > 0.3;
    walker.update(dt, car, exam ? exam.current === 3 && exam.st.entered && near : near && nose.y > -4);
  }

  moveCones(dt) {
    const { car } = this;
    const body = car.body();
    for (const cone of this.cones) {
      const hit = dist(cone, car) < 6 && boxVsCircle(body, cone);
      if (hit) {
        cone.x -= hit.nx * hit.depth;
        cone.y -= hit.ny * hit.depth;
        const push = Math.max(0.6, Math.abs(car.v) * 1.15);
        cone.vx = -hit.nx * push;
        cone.vy = -hit.ny * push;
        cone.heading = Math.atan2(-hit.ny, -hit.nx);
        if (!cone.hit) {
          cone.hit = true;
          this.emit('hit', { name: 'cone', power: Math.abs(car.v) });
          this.exam?.hit('cone');
        }
      }
      const speed = Math.hypot(cone.vx, cone.vy);
      if (speed > 0) {
        const slow = Math.max(0, speed - 4.5 * dt) / speed;
        cone.x += cone.vx * dt;
        cone.y += cone.vy * dt;
        cone.vx *= slow;
        cone.vy *= slow;
        cone.turn += speed * dt * 2;
      }
      if (cone.hit) cone.down = Math.min(1, cone.down + dt * 4);
    }
  }
}
