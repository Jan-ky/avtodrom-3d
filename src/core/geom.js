// Геометрия на плоскости. Оси плана: x — на восток, y — на север, углы — против часовой стрелки.

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const approach = (v, target, step) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  return (a < 0 ? a + TAU : a) - Math.PI;
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

export function distToPolyline(p, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
  return best;
}

export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Пересекла ли точка отрезок «ворот», двигаясь из p0 в p1.
 * Возвращает 1, если слева направо относительно направления a→b, -1 — если обратно, 0 — если не пересекла.
 */
export function crossed(p0, p1, a, b) {
  const gx = b.x - a.x;
  const gy = b.y - a.y;
  const s0 = gx * (p0.y - a.y) - gy * (p0.x - a.x);
  const s1 = gx * (p1.y - a.y) - gy * (p1.x - a.x);
  if (s0 > 0 === s1 > 0) return 0;
  const t = s0 / (s0 - s1);
  const x = p0.x + (p1.x - p0.x) * t;
  const y = p0.y + (p1.y - p0.y) * t;
  const u = ((x - a.x) * gx + (y - a.y) * gy) / (gx * gx + gy * gy);
  if (u < 0 || u > 1) return 0;
  return s0 > 0 ? 1 : -1;
}

/** Прямоугольник с поворотом: центр, половины сторон, угол. */
export function box(x, y, hx, hy, angle = 0) {
  return { kind: 'box', x, y, hx, hy, angle, c: Math.cos(angle), s: Math.sin(angle), r: Math.hypot(hx, hy) };
}

export function boxCorners(b) {
  const out = [];
  for (const [i, j] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
    out.push({ x: b.x + b.c * b.hx * i - b.s * b.hy * j, y: b.y + b.s * b.hx * i + b.c * b.hy * j });
  }
  return out;
}

/** Насколько и куда вытолкнуть прямоугольник a из прямоугольника b. null — не касаются. */
export function boxVsBox(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (dx * dx + dy * dy > (a.r + b.r) ** 2) return null;
  let depth = Infinity;
  let nx = 0;
  let ny = 0;
  for (const [ax, ay] of [[a.c, a.s], [-a.s, a.c], [b.c, b.s], [-b.s, b.c]]) {
    const ra = a.hx * Math.abs(a.c * ax + a.s * ay) + a.hy * Math.abs(-a.s * ax + a.c * ay);
    const rb = b.hx * Math.abs(b.c * ax + b.s * ay) + b.hy * Math.abs(-b.s * ax + b.c * ay);
    const d = dx * ax + dy * ay;
    const overlap = ra + rb - Math.abs(d);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      const sign = d < 0 ? -1 : 1;
      nx = ax * sign;
      ny = ay * sign;
    }
  }
  return { nx, ny, depth };
}

/** То же для круга: насколько вытолкнуть прямоугольник a из круга. */
export function boxVsCircle(a, circle) {
  const dx = circle.x - a.x;
  const dy = circle.y - a.y;
  if (dx * dx + dy * dy > (a.r + circle.r) ** 2) return null;
  const lx = a.c * dx + a.s * dy;
  const ly = -a.s * dx + a.c * dy;
  const px = clamp(lx, -a.hx, a.hx);
  const py = clamp(ly, -a.hy, a.hy);
  let ox = lx - px;
  let oy = ly - py;
  const d = Math.hypot(ox, oy);
  if (d >= circle.r) return null;
  let depth;
  if (d > 1e-6) {
    ox /= d;
    oy /= d;
    depth = circle.r - d;
  } else {
    // центр круга внутри машины — выходим через ближайшую сторону
    const ex = a.hx - Math.abs(lx);
    const ey = a.hy - Math.abs(ly);
    ox = ex < ey ? Math.sign(lx) || 1 : 0;
    oy = ex < ey ? 0 : Math.sign(ly) || 1;
    depth = Math.min(ex, ey) + circle.r;
  }
  return { nx: -(a.c * ox - a.s * oy), ny: -(a.s * ox + a.c * oy), depth };
}

/**
 * Ломаная со скруглёнными углами. pts: [{x, y, r?}], r — радиус скругления угла.
 * step — шаг точек на прямых (0 — только концы), arcStep — шаг на дугах в радианах.
 */
export function fillet(pts, { closed = false, step = 0, arcStep = 9 * DEG } = {}) {
  const n = pts.length;
  const out = [];
  const push = (x, y) => {
    const last = out[out.length - 1];
    if (last && Math.hypot(last.x - x, last.y - y) < 1e-4) return;
    if (last && step) {
      const d = Math.hypot(last.x - x, last.y - y);
      const k = Math.floor(d / step);
      for (let i = 1; i <= k; i++) {
        const t = (i * step) / d;
        if (t < 1 - 1e-3) out.push({ x: last.x + (x - last.x) * t, y: last.y + (y - last.y) * t });
      }
    }
    out.push({ x, y });
  };
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!p.r || (!closed && (i === 0 || i === n - 1))) {
      push(p.x, p.y);
      continue;
    }
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const la = dist(a, p);
    const lb = dist(b, p);
    const ux = (a.x - p.x) / la;
    const uy = (a.y - p.y) / la;
    const vx = (b.x - p.x) / lb;
    const vy = (b.y - p.y) / lb;
    const half = Math.acos(clamp(ux * vx + uy * vy, -1, 1)) / 2;
    const cut = p.r / Math.tan(half);
    const mx = ux + vx;
    const my = uy + vy;
    const ml = Math.hypot(mx, my);
    const cd = p.r / Math.sin(half);
    const cx = p.x + (mx / ml) * cd;
    const cy = p.y + (my / ml) * cd;
    const a0 = Math.atan2(p.y + uy * cut - cy, p.x + ux * cut - cx);
    const a1 = Math.atan2(p.y + vy * cut - cy, p.x + vx * cut - cx);
    const sweep = wrapAngle(a1 - a0);
    const k = Math.max(2, Math.ceil(Math.abs(sweep) / arcStep));
    push(cx + Math.cos(a0) * p.r, cy + Math.sin(a0) * p.r);
    for (let j = 1; j <= k; j++) {
      const ang = a0 + (sweep * j) / k;
      out.push({ x: cx + Math.cos(ang) * p.r, y: cy + Math.sin(ang) * p.r });
    }
  }
  if (closed && step) push(out[0].x, out[0].y);
  if (closed && out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-3) out.pop();
  return out;
}

/** Путь из прямых и дуг, который начинается в заданной точке и направлении. */
export function pathFrom(x, y, angle, moves, step = 0.25) {
  const pts = [{ x, y }];
  for (const m of moves) {
    if (m.line) {
      const k = Math.max(1, Math.round(m.line / step));
      for (let i = 1; i <= k; i++) pts.push({ x: x + (Math.cos(angle) * m.line * i) / k, y: y + (Math.sin(angle) * m.line * i) / k });
    } else {
      const dir = Math.sign(m.turn);
      const cx = x - Math.sin(angle) * m.r * dir;
      const cy = y + Math.cos(angle) * m.r * dir;
      const k = Math.max(2, Math.round((Math.abs(m.turn) * m.r) / step));
      for (let i = 1; i <= k; i++) {
        const a = angle + (m.turn * i) / k;
        pts.push({ x: cx + Math.sin(a) * m.r * dir, y: cy - Math.cos(a) * m.r * dir });
      }
      angle += m.turn;
    }
    ({ x, y } = pts[pts.length - 1]);
  }
  return pts;
}

/** Путь с быстрым доступом по расстоянию от начала. */
export class Path {
  constructor(pts) {
    this.pts = pts;
    this.s = [0];
    for (let i = 1; i < pts.length; i++) this.s.push(this.s[i - 1] + dist(pts[i - 1], pts[i]));
    this.length = this.s[this.s.length - 1];
  }

  index(s) {
    let lo = 0;
    let hi = this.s.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.s[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  at(s) {
    const i = this.index(clamp(s, 0, this.length));
    const a = this.pts[i];
    const b = this.pts[i + 1];
    const len = this.s[i + 1] - this.s[i];
    const t = (s - this.s[i]) / len; // за концами пути продолжаем прямую
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  /** Кривизна (1/радиус) на отрезке ±w. Плюс — поворот налево. */
  curvature(s, w = 0.8) {
    const a = this.at(clamp(s - w, 0, this.length)).angle;
    const b = this.at(clamp(s + w, 0, this.length - 1e-3)).angle;
    return wrapAngle(b - a) / (2 * w);
  }

  /** Ближайшая к точке координата пути в окне [from, to]. */
  project(p, from = 0, to = this.length) {
    let best = { s: from, d: Infinity };
    const i0 = this.index(clamp(from, 0, this.length));
    for (let i = i0; i < this.pts.length - 1 && this.s[i] <= to; i++) {
      const a = this.pts[i];
      const b = this.pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
      const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
      if (d < best.d) best = { s: this.s[i] + Math.sqrt(len2) * t, d };
    }
    return best;
  }
}
