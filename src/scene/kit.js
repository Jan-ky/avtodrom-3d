// Общие помощники сцены. План: x — восток, y — север; в three.js это (x, высота, -y).

import * as THREE from 'three';
import { hillHeight, onHill } from '../core/track.js';

export const at = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

/** Высота дороги: эстакада или ровный асфальт. */
export const roadHeight = (x, y) => (onHill(x, y) ? hillHeight(x) : 0);

/** Повторяемые случайные числа: площадка всегда одна и та же. */
export const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

const tmp = new THREE.Vector3();
const ab = new THREE.Vector3();
const ac = new THREE.Vector3();

/** Копилка треугольников: много деталей — один меш и один вызов отрисовки. */
export class Builder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uvs = [];
    this.idx = [];
    this.c = new THREE.Color(1, 1, 1);
  }

  tint(color) {
    this.c.set(color);
    return this;
  }

  vert(p, n, u = 0, v = 0, k = 1) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(this.c.r * k, this.c.g * k, this.c.b * k);
    this.uvs.push(u, v);
    return this.pos.length / 3 - 1;
  }

  /** Четырёхугольник против часовой стрелки, если смотреть спереди. */
  quad(a, b, c, d, uv = [0, 0, 1, 0, 1, 1, 0, 1]) {
    const n = ac.subVectors(c, a).clone().cross(ab.subVectors(d, b)).normalize();
    const i = this.vert(a, n, uv[0], uv[1]);
    this.vert(b, n, uv[2], uv[3]);
    this.vert(c, n, uv[4], uv[5]);
    this.vert(d, n, uv[6], uv[7]);
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }

  /** Коробка на плане: центр, низ и верх, размеры вдоль своих осей, поворот. */
  box(x, y, h0, h1, lx, ly, angle = 0, { bottom = false } = {}) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const q = (i, j, h) => at(x + (c * i * lx - s * j * ly) / 2, y + (s * i * lx + c * j * ly) / 2, h);
    const ring = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = ring[k];
      const [i1, j1] = ring[(k + 1) % 4];
      this.quad(q(i0, j0, h0), q(i1, j1, h0), q(i1, j1, h1), q(i0, j0, h1));
    }
    this.quad(q(-1, -1, h1), q(1, -1, h1), q(1, 1, h1), q(-1, 1, h1));
    if (bottom) this.quad(q(-1, 1, h0), q(1, 1, h0), q(1, -1, h0), q(-1, -1, h0));
    return this;
  }

  /** Готовая геометрия three.js, перенесённая матрицей. */
  add(geometry, matrix) {
    const g = geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    const base = this.pos.length / 3;
    const { position, normal, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) {
      this.vert(tmp.fromBufferAttribute(position, i), ab.fromBufferAttribute(normal, i), uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < position.count; i++) this.idx.push(base + i);
    return this;
  }

  /** Вертикальная труба или конус. */
  tube(x, y, h0, h1, r0, r1 = r0, seg = 10, open = true) {
    const g = new THREE.CylinderGeometry(r1, r0, h1 - h0, seg, 1, open);
    return this.add(g, new THREE.Matrix4().setPosition(x, (h0 + h1) / 2, -y));
  }

  /** Труба между двумя точками. */
  rod(a, b, r, seg = 8) {
    const d = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
    const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    m.setPosition(a.clone().add(b).multiplyScalar(0.5));
    return this.add(g, m);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** Меш с тенями. */
export function mesh(geometry, material, { cast = false, receive = true } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.matrixAutoUpdate = false;
  return m;
}

/** Край прозрачной картинки: у пустых пикселей холста цвет чёрный, без поправки вокруг листьев и букв видна тёмная кайма. */
export function crisp(material, extra) {
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb /= max(diffuseColor.a, 0.2);');
    extra?.(s);
  };
  return material;
}

/** Сдвиг ломаной вбок на d (плюс — вправо по ходу обхода). Число точек не меняется. */
export function shift(pts, d, closed = true) {
  const n = pts.length;
  return pts.map((q, i) => {
    const a = closed ? pts[(i - 1 + n) % n] : pts[Math.max(i - 1, 0)];
    const b = closed ? pts[(i + 1) % n] : pts[Math.min(i + 1, n - 1)];
    const norm = (p0, p1) => {
      const l = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      return l < 1e-9 ? null : [(p1.y - p0.y) / l, -(p1.x - p0.x) / l];
    };
    const n0 = norm(a, q) ?? norm(q, b);
    const n1 = norm(q, b) ?? n0;
    const mx = n0[0] + n1[0];
    const my = n0[1] + n1[1];
    const k = 2 / Math.max(mx * mx + my * my, 0.2);
    return { x: q.x + mx * k * d, y: q.y + my * k * d };
  });
}

/** Плоская фигура по контуру (и дыркам) на высоте h. */
export function flat(poly, h, holes = []) {
  const v = (q) => new THREE.Vector2(q.x, q.y);
  const shape = new THREE.Shape(poly.map(v));
  for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(v)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, h, 0);
  return g;
}
