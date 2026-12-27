// План площадки: север сверху, дороги, номера упражнений, маршрут и машина.

import { exerciseGate } from '../core/exam.js';
import { BUILDING, EXERCISES, FENCE, GATES, ISLANDS, LEGS, LOT, OUTER } from '../core/track.js';

const PAD = 3;
const WIDTH = FENCE.east - FENCE.west + PAD * 2;
const HEIGHT = FENCE.north - FENCE.south + PAD * 2;

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export class Minimap {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'map';
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'План автодрома');
    this.spots = EXERCISES.map(({ n }) => {
      const gate = GATES[exerciseGate(n) ?? 'startLine'];
      // номер стоит справа от дороги, как щит: встречные упражнения не накрывают друг друга
      return { n, x: gate.x + Math.sin(gate.angle) * 7, y: gate.y - Math.cos(gate.angle) * 7 };
    });
  }

  /** Подогнать под размер на странице и заново нарисовать неподвижную часть. */
  resize() {
    const w = this.canvas.clientWidth;
    if (!w) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.k = (w * ratio) / WIDTH;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round((w * ratio * HEIGHT) / WIDTH);
    this.unit = ratio;
    this.color = Object.fromEntries(['grass', 'road', 'roof', 'route', 'ahead', 'back', 'car', 'spot', 'spot-text', 'now', 'done', 'fault'].map((n) => [n, css(`--map-${n}`)]));
    this.font = css('--sign');
    this.base = document.createElement('canvas');
    this.base.width = this.canvas.width;
    this.base.height = this.canvas.height;
    this.drawBase(this.base.getContext('2d'));
  }

  x(v) {
    return (v - FENCE.west + PAD) * this.k;
  }

  y(v) {
    return (FENCE.north + PAD - v) * this.k;
  }

  trace(c, pts, close) {
    c.beginPath();
    pts.forEach((p, i) => (i ? c.lineTo(this.x(p.x), this.y(p.y)) : c.moveTo(this.x(p.x), this.y(p.y))));
    if (close) c.closePath();
  }

  drawBase(c) {
    const { color } = this;
    c.fillStyle = color.grass;
    c.fillRect(0, 0, c.canvas.width, c.canvas.height);
    c.fillStyle = color.road;
    this.trace(c, OUTER.poly, true);
    c.fill();
    for (const r of [LOT, LOT.entry]) c.fillRect(this.x(r.x0), this.y(r.y1), (r.x1 - r.x0) * this.k, (r.y1 - r.y0) * this.k);
    c.fillStyle = color.grass;
    for (const island of ISLANDS) {
      this.trace(c, island.poly, true);
      c.fill();
    }
    c.fillStyle = color.roof;
    c.fillRect(this.x(BUILDING.x - BUILDING.w / 2), this.y(BUILDING.y + BUILDING.l / 2), BUILDING.w * this.k, BUILDING.l * this.k);
  }

  draw(car, exam, guide) {
    if (!this.base) this.resize();
    if (!this.base) return;
    const c = this.canvas.getContext('2d');
    const { color, unit } = this;
    c.drawImage(this.base, 0, 0);
    if (guide) {
      const leg = LEGS[guide.leg];
      const rest = [];
      for (let s = guide.s; s < leg.path.length; s += 2) rest.push(leg.path.at(s));
      rest.push(leg.path.at(leg.path.length));
      c.lineWidth = 2.5 * unit;
      c.lineCap = c.lineJoin = 'round';
      c.strokeStyle = leg.gear === 'R' ? color.back : color.ahead;
      this.trace(c, rest);
      c.stroke();
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const { n, x, y } of this.spots) {
      if (exam?.only != null && n !== exam.only) continue;
      const now = exam && (exam.current ?? exam.next) === n;
      const result = exam?.results[n];
      const r = (now ? 8 : 6) * unit;
      c.fillStyle = now ? color.now : result ? (result === 'done' && !exam.pointsFor(n) ? color.done : color.fault) : color.spot;
      c.beginPath();
      c.arc(this.x(x), this.y(y), r, 0, 7);
      c.fill();
      c.fillStyle = color['spot-text'];
      c.font = `700 ${r * 1.55}px ${this.font}`;
      c.fillText(n, this.x(x), this.y(y) + r * 0.08);
    }
    const p = car.point(1.3);
    c.save();
    c.translate(this.x(p.x), this.y(p.y));
    c.rotate(-car.angle);
    c.beginPath();
    c.moveTo(9 * unit, 0);
    c.lineTo(-6 * unit, 5.5 * unit);
    c.lineTo(-3 * unit, 0);
    c.lineTo(-6 * unit, -5.5 * unit);
    c.closePath();
    c.fillStyle = color.car;
    c.strokeStyle = color.route;
    c.lineWidth = 1.5 * unit;
    c.stroke();
    c.fill();
    c.restore();
  }
}
