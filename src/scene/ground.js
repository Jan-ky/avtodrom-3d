// Всё, что лежит на земле: асфальт, газоны, бордюры, эстакада, рельсы, разметка.

import * as THREE from 'three';
import {
  buildMarkings, BUILDING, CURB, HILL, hillHeight, ISLANDS, LEGS, LOT, OUTER, RAIL, ROAD,
} from '../core/track.js';
import { at, Builder, flat, mesh, roadHeight, seeded, shift } from './kit.js';
import {
  asphaltTexture, concreteTexture, curbTexture, grassTexture, paint, pavingTexture, roadTextTexture, toTexture,
} from './textures.js';

const linear = (rgb) => new THREE.Color().setRGB(...rgb);

/** Покрытие с текстурой по координатам площадки и крупными пятнами, чтобы плитка не бросалась в глаза. */
export function surface(noise, { map, scale, a, b = a, patch = 40, contrast = 0.35, ...options }) {
  const m = new THREE.MeshLambertMaterial(options);
  m.color.setRGB(...a);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      gMap: { value: map }, gNoise: { value: noise }, gScale: { value: 1 / scale },
      gOther: { value: linear(b) }, gPatch: { value: 1 / patch }, gContrast: { value: contrast },
    });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlan;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPlan = (modelMatrix * vec4(transformed, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPlan;
        uniform sampler2D gMap;
        uniform sampler2D gNoise;
        uniform float gScale;
        uniform float gPatch;
        uniform float gContrast;
        uniform vec3 gOther;`)
      .replace('#include <map_fragment>', `
        vec4 gBig = texture2D(gNoise, vPlan * gPatch);
        vec3 gNear = texture2D(gMap, vPlan * gScale).rgb;
        vec3 gFar = texture2D(gMap, vec2(vPlan.y, -vPlan.x) * gScale * 0.31).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, gOther, smoothstep(0.34, 0.66, gBig.r))
          * mix(gNear, gFar, 0.4) * (1.0 + gContrast * (gBig.g - 0.5) * 2.0);`);
  };
  m.customProgramCacheKey = () => 'surface';
  return m;
}

/** Краска на асфальте: местами стёрта. */
function roadPaint(noise, options = {}) {
  const m = new THREE.MeshLambertMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, ...options,
  });
  m.onBeforeCompile = (s) => {
    s.uniforms.gNoise = { value: noise };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlan;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPlan = (modelMatrix * vec4(transformed, 1.0)).xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlan;\nuniform sampler2D gNoise;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb /= max(diffuseColor.a, 0.2);')
      .replace('#include <alphatest_fragment>', `
        float gWear = texture2D(gNoise, vPlan * 0.9).g * 0.65 + texture2D(gNoise, vPlan * 0.13).r * 0.35;
        diffuseColor.a *= 0.94 - 0.5 * smoothstep(0.52, 0.72, gWear);
        #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'roadPaint';
  return m;
}

const nearHill = (a, b) =>
  Math.max(a.x, b.x) > HILL.end - 2 && Math.min(a.x, b.x) < HILL.base + 2 && Math.max(a.y, b.y) >= HILL.y0 && Math.min(a.y, b.y) <= HILL.y1;

/** На эстакаде точки ставим чаще, чтобы линия повторяла подъём. */
function follow(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = nearHill(a, b) ? Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5) : 1;
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

/** Кусок ломаной от s0 до s1 по длине. */
function cut(pts, s0, s1) {
  const out = [];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const on = (d) => ({ x: a.x + ((b.x - a.x) * d) / l, y: a.y + ((b.y - a.y) * d) / l });
    if (s + l > s0 && s < s1) {
      if (!out.length) out.push(on(Math.max(0, s0 - s)));
      out.push(on(Math.min(l, s1 - s)));
    }
    s += l;
  }
  return out;
}

const lengthOf = (pts) => pts.reduce((sum, q, i) => (i ? sum + Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y) : 0), 0);
const UP = new THREE.Vector3(0, 1, 0);

/** Лента вдоль ломаной, лежащая на дороге. uv: вдоль — метры, поперёк — 0…1. */
export function ribbon(builder, pts, width, h) {
  const left = shift(pts, -width / 2, false);
  const right = shift(pts, width / 2, false);
  let s = 0;
  let prev = null;
  pts.forEach((q, i) => {
    if (i) s += Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y);
    const z = roadHeight(q.x, q.y) + h;
    const a = builder.vert(at(left[i].x, left[i].y, z), UP, s, 0);
    const b = builder.vert(at(right[i].x, right[i].y, z), UP, s, 1);
    if (prev != null) builder.idx.push(prev, prev + 1, b, prev, b, a);
    prev = a;
  });
}

/** Прямоугольник на дороге, развёрнутый по ходу движения. */
function patch(x, y, angle, w, l) {
  const b = new Builder();
  const n = nearHill({ x: x - 2, y }, { x: x + 2, y }) ? 6 : 1;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const q = (u, v) => {
    const px = x + s * u + c * v;
    const py = y - c * u + s * v;
    return at(px, py, roadHeight(px, py) + 0.014);
  };
  for (let i = 0; i < n; i++) {
    const v0 = i / n;
    const v1 = (i + 1) / n;
    b.quad(q(-w / 2, (v0 - 0.5) * l), q(w / 2, (v0 - 0.5) * l), q(w / 2, (v1 - 0.5) * l), q(-w / 2, (v1 - 0.5) * l), [0, v0, 1, v0, 1, v1, 0, v1]);
  }
  return b.build();
}

export function buildGround(noise) {
  const group = new THREE.Group();
  const put = (m) => group.add(m) && m;

  const asphaltMap = asphaltTexture();
  const grassMap = grassTexture();
  const asphalt = surface(noise, { map: asphaltMap, scale: 3.4, a: [0.54, 0.54, 0.545], b: [0.72, 0.71, 0.69], patch: 34, contrast: 0.3 });
  const lawn = surface(noise, { map: grassMap, scale: 3.1, a: [0.48, 0.61, 0.36], b: [0.84, 0.8, 0.54], patch: 46, contrast: 0.45 });
  const steppe = surface(noise, { map: grassMap, scale: 6.5, a: [1.0, 0.86, 0.66], b: [1.36, 1.1, 0.84], patch: 170, contrast: 0.35 });

  // асфальт
  put(mesh(flat(OUTER.poly, 0), asphalt));

  // газоны внутри и снаружи
  const lawns = new Builder();
  for (const island of ISLANDS) lawns.add(flat(shift(island.poly, -0.16), CURB - 0.012));
  const pad = [{ x: -130, y: -95 }, { x: 130, y: -95 }, { x: 130, y: 95 }, { x: -130, y: 95 }];
  lawns.add(flat(pad, CURB - 0.012, [shift(OUTER.poly, 0.16)]));
  put(mesh(lawns.build(), lawn));
  put(mesh(terrain(), steppe));

  // бордюры
  const curbs = new Builder();
  const curb = (poly, d) => {
    const inner = shift(poly, d);
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const k = (i + 1) % poly.length;
      const a = poly[i];
      const b = poly[k];
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      const face = [s, 0, s + l, 0, s + l, 0.45, s, 0.45];
      const top = [s, 0.45, s + l, 0.45, s + l, 1, s, 1];
      if (d < 0) {
        curbs.quad(at(a.x, a.y, 0), at(b.x, b.y, 0), at(b.x, b.y, CURB), at(a.x, a.y, CURB), face);
        curbs.quad(at(a.x, a.y, CURB), at(b.x, b.y, CURB), at(inner[k].x, inner[k].y, CURB), at(inner[i].x, inner[i].y, CURB), top);
      } else {
        curbs.quad(at(b.x, b.y, 0), at(a.x, a.y, 0), at(a.x, a.y, CURB), at(b.x, b.y, CURB), face);
        curbs.quad(at(b.x, b.y, CURB), at(a.x, a.y, CURB), at(inner[i].x, inner[i].y, CURB), at(inner[k].x, inner[k].y, CURB), top);
      }
      s += l;
    }
  };
  for (const island of ISLANDS) curb(island.poly, -0.16);
  curb(OUTER.poly, 0.16);
  put(mesh(curbs.build(), new THREE.MeshLambertMaterial({ map: curbTexture(), color: '#e4e1d8' })));

  // колея: асфальт темнее там, где ездят
  const wear = new Builder();
  for (const leg of LEGS) if (leg.gear === 'D') ribbon(wear, follow(leg.path.pts), 2.5, 0.004);
  put(mesh(wear.build(), new THREE.MeshLambertMaterial({
    map: wearTexture(), color: '#1c1c1e', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  })));
  put(mesh(repairs(), new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  })));

  hill(put, asphalt);
  rails(put);
  plaza(put, noise, asphalt);
  markings(put, noise);
  return { group, asphalt, steppe };
}

/** Две тёмные полосы под колёсами с мягкими краями. */
function wearTexture() {
  return toTexture(paint(4, 128, (c, w, h) => {
    for (let y = 0; y < h; y++) {
      const m = (y / h - 0.5) * 2.5;
      const track = Math.exp(-(((Math.abs(m) - 0.75) / 0.22) ** 2));
      const oil = 0.45 * Math.exp(-((m / 0.3) ** 2));
      c.fillStyle = `rgba(255,255,255,${0.3 * Math.max(track, oil)})`;
      c.fillRect(0, y, w, 1);
    }
  }));
}

/** Заплаты и залитые битумом швы. */
function repairs() {
  const rnd = seeded(4242);
  const b = new Builder();
  const flatBox = (x, y, lx, ly, a, color) => {
    b.tint(color);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const q = (i, j) => at(x + (c * i * lx - s * j * ly) / 2, y + (s * i * lx + c * j * ly) / 2, 0.003);
    b.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1));
  };
  const spots = [
    [ROAD.east, -30, 0], [ROAD.east, 4, 0], [0, -36, 0], [0, 36, 0], [ROAD.west, -28, 0], [ROAD.west, 6, 0], [ROAD.west, 42, 0],
    [-60, ROAD.south, 1], [-24, ROAD.south, 1], [9, ROAD.south, 1], [-64, ROAD.north, 1], [-18, ROAD.north, 1], [48, ROAD.north, 1],
    [-34, 0, 1], [30, 0, 1], [48, 0, 1], [-78, 0, 1], [-60, ROAD.innerY, 1], [ROAD.innerX, 14, 0],
  ];
  for (const [x, y, along] of spots) {
    const side = (rnd() < 0.5 ? -1 : 1) * 1.6;
    const w = 1.2 + rnd() * 1.3;
    const l = 1.6 + rnd() * 3.4;
    flatBox(x + (along ? 0 : side), y + (along ? side : 0), along ? l : w, along ? w : l, 0, '#202123');
    // поперечный шов
    const d = 6 + rnd() * 6;
    flatBox(x + (along ? d : 0), y + (along ? 0 : d), along ? 0.07 : 6.6, along ? 6.6 : 0.07, (rnd() - 0.5) * 0.06, '#141416');
  }
  return b.build();
}

// ---------------------------------------------------------------- рельеф вокруг площадки

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Высота степи: у площадки ровно, на севере холм, дальше — волны. */
export function terrainHeight(x, y) {
  const away = smooth(0, 150, Math.max(Math.abs(x) - 130, Math.abs(y) - 95));
  const waves = 3.2 * Math.sin(x / 97 + 1.3) * Math.cos(y / 121) + 2.2 * Math.sin(x / 43 - y / 57) + 1.1 * Math.sin(x / 19 + y / 23);
  // «прилавки» — мягкие предгорья: гребни и ложбины спускаются к забору
  const spurs = 1 + 0.16 * Math.sin(x / 21 + 0.9 * Math.sin(y / 34)) * smooth(-10, 60, Math.abs(x - 8) - 62) + 0.05 * Math.sin(x / 11 + y / 29);
  const north = 52 * Math.exp(-(((x - 8) / 150) ** 2)) * smooth(103, 214, y) * (1 - 0.45 * smooth(230, 520, y)) * spurs;
  const ridge = 16 * smooth(240, 620, y) * (0.6 + 0.4 * Math.sin(x / 160));
  return CURB - 0.012 + away * (waves + 4) + north + ridge * away;
}

function terrain() {
  const line = (inner, outer, near) => {
    const out = [];
    for (let v = -inner; v <= inner; v += near) out.push(v);
    let v = inner;
    let step = near;
    while (v < outer) {
      step *= 1.16;
      v += step;
      out.push(v);
      out.unshift(-v);
    }
    return out;
  };
  const xs = line(130, 1700, 5);
  const ys = line(95, 1700, 4.75);
  const pos = [];
  const idx = [];
  for (const y of ys) for (const x of xs) pos.push(x, terrainHeight(x, y), -y);
  const inside = (x0, x1, y0, y1) => x0 >= -130.01 && x1 <= 130.01 && y0 >= -95.01 && y1 <= 95.01;
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      if (inside(xs[i], xs[i + 1], ys[j], ys[j + 1])) continue;
      const a = j * xs.length + i;
      idx.push(a, a + 1, a + xs.length + 1, a, a + xs.length + 1, a + xs.length);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- эстакада

function hill(put, asphalt) {
  const road = new Builder();
  const walls = new Builder();
  const x0 = HILL.end - 2;
  const x1 = HILL.base + 2;
  const n = 64;
  const X = (i) => x0 + ((x1 - x0) * i) / n;
  for (let i = 0; i < n; i++) {
    const a = X(i);
    const b = X(i + 1);
    road.quad(at(a, HILL.y0, hillHeight(a) + 0.002), at(b, HILL.y0, hillHeight(b) + 0.002), at(b, HILL.y1, hillHeight(b) + 0.002), at(a, HILL.y1, hillHeight(a) + 0.002));
  }
  put(mesh(road.build(), asphalt, { cast: true }));

  // барьеры: 0,5 м над дорогой, через метр красный и белый
  const T = HILL.barrier;
  const H = 0.5;
  for (const [inner, outer, side] of [[HILL.y1, HILL.y1 + T, 1], [HILL.y0, HILL.y0 - T, -1]]) {
    for (let x = HILL.end; x < HILL.base - 0.01; x += 1) {
      const h0 = hillHeight(x);
      const h1 = hillHeight(x + 1);
      walls.tint(Math.round(x) % 2 ? '#e9e7e0' : '#c4332c');
      const uv = [x, 0, x + 1, 0, x + 1, 0.4, x, 0.4];
      const p = (X0, y, h) => at(X0, y, h);
      const quad = (a, b, c, d) => (side > 0 ? walls.quad(a, b, c, d, uv) : walls.quad(b, a, d, c, uv));
      quad(p(x, inner, h0 - 0.1), p(x + 1, inner, h1 - 0.1), p(x + 1, inner, h1 + H), p(x, inner, h0 + H));
      quad(p(x, inner, h0 + H), p(x + 1, inner, h1 + H), p(x + 1, outer, h1 + H), p(x, outer, h0 + H));
      walls.tint('#c9c6bd');
      quad(p(x + 1, outer, 0), p(x, outer, 0), p(x, outer, h0 + H), p(x + 1, outer, h1 + H));
    }
    walls.tint('#e9e7e0');
    const mid = (inner + outer) / 2;
    walls.box(HILL.end - 0.02, mid, 0, H, 0.05, T);
    walls.box(HILL.base + 0.02, mid, 0, H, 0.05, T);
  }
  put(mesh(walls.build(), new THREE.MeshLambertMaterial({ map: concreteTexture(), vertexColors: true }), { cast: true }));
}

// ---------------------------------------------------------------- железная дорога

const roadEdge = ROAD.half + 0.2;
/** Головка рельса: на переезде вровень с дорогой, на газоне выше. */
export function railTop(y) {
  const d = Math.abs(y - ROAD.north) - roadEdge;
  return d < 0 ? 0.018 : 0.15 + 0.17 * smooth(0, 5, d);
}

function rails(put) {
  const from = RAIL.from;
  const to = 101; // за воротами путь прячется за холмом
  const bed = new Builder().tint('#8d867b');
  const wood = new Builder();
  const steel = new Builder().tint('#6f655c');
  const ys = [];
  for (let y = from; y <= to; y += 1) ys.push(y);
  // точные границы переезда, чтобы насыпь и рельсы начинались сразу от бордюра
  for (const e of [-roadEdge, roadEdge]) ys.push(ROAD.north + e - 0.001, ROAD.north + e + 0.001);
  ys.sort((p, q) => p - q);
  const outer = (y) => (y > 95 ? terrainHeight(RAIL.x, y) : 0);
  for (let i = 0; i < ys.length - 1; i++) {
    const a = ys[i];
    const b = ys[i + 1];
    const ha = Math.max(CURB + 0.004, railTop(a) - 0.16) + outer(a) * 0.98;
    const hb = Math.max(CURB + 0.004, railTop(b) - 0.16) + outer(b) * 0.98;
    const onCrossing = Math.abs((a + b) / 2 - ROAD.north) < roadEdge;
    if (!onCrossing) {
      const uv = [0, a, 1, a, 1, b, 0, b];
      const L = RAIL.x - 1.65;
      const R = RAIL.x + 1.65;
      bed.quad(at(L, a, ha), at(R, a, ha), at(R, b, hb), at(L, b, hb), uv);
      bed.quad(at(L - 0.7, a, ha - 0.35), at(L, a, ha), at(L, b, hb), at(L - 0.7, b, hb - 0.35), uv);
      bed.quad(at(R, a, ha), at(R + 0.7, a, ha - 0.35), at(R + 0.7, b, hb - 0.35), at(R, b, hb), uv);
      if (b - a > 0.9) for (const k of [0.25, 0.8]) wood.tint(i % 3 ? '#4a3d31' : '#5b4c3d').box(RAIL.x, a + k, ha - 0.05, ha + 0.04, 2.6, 0.24);
    }
    for (const s of [-0.76, 0.76]) {
      const x = RAIL.x + s;
      const ta = railTop(a) + outer(a) * 0.98;
      const tb = railTop(b) + outer(b) * 0.98;
      const drop = onCrossing ? 0.02 : 0.16;
      steel.tint('#b9b4ac').quad(at(x - 0.036, a, ta), at(x + 0.036, a, ta), at(x + 0.036, b, tb), at(x - 0.036, b, tb));
      steel.tint('#5b4638');
      steel.quad(at(x + 0.036, a, ta - drop), at(x + 0.036, b, tb - drop), at(x + 0.036, b, tb), at(x + 0.036, a, ta));
      steel.quad(at(x - 0.036, b, tb - drop), at(x - 0.036, a, ta - drop), at(x - 0.036, a, ta), at(x - 0.036, b, tb));
    }
  }
  // настил переезда
  const deck = new Builder().tint('#85868a');
  for (const [a, b] of [[-1.6, -0.83], [-0.69, 0.69], [0.83, 1.6]]) {
    for (let y = ROAD.north - ROAD.half; y < ROAD.north + ROAD.half - 0.01; y += 1.4) {
      deck.quad(at(RAIL.x + a, y + 0.015, 0.012), at(RAIL.x + b, y + 0.015, 0.012), at(RAIL.x + b, y + 1.385, 0.012), at(RAIL.x + a, y + 1.385, 0.012), [a, y, b, y, b, y + 1.4, a, y + 1.4]);
    }
  }
  // упор в конце пути
  wood.tint('#8f2f28').box(RAIL.x, from - 0.4, 0.3, 1.15, 2.6, 0.35);
  wood.tint('#e4e1d8').box(RAIL.x, from - 0.2, 0.55, 0.9, 2.62, 0.05);
  wood.tint('#4c4d50').box(RAIL.x - 0.8, from - 0.4, 0, 0.6, 0.2, 0.6).box(RAIL.x + 0.8, from - 0.4, 0, 0.6, 0.2, 0.6);

  const rough = new THREE.MeshLambertMaterial({ map: asphaltTexture(), vertexColors: true, color: new THREE.Color(2.3, 2.3, 2.3) });
  put(mesh(bed.build(), rough));
  put(mesh(deck.build(), rough));
  put(mesh(wood.build(), new THREE.MeshLambertMaterial({ vertexColors: true }), { cast: true }));
  put(mesh(steel.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
}

// ---------------------------------------------------------------- у здания

function plaza(put, noise, asphalt) {
  const x0 = ROAD.east + ROAD.half + 0.9;
  const x1 = BUILDING.x - BUILDING.w / 2;
  const y0 = BUILDING.y - BUILDING.l / 2 - 1;
  const y1 = BUILDING.y + BUILDING.l / 2 + 1;
  const rect = (a, b, c, d) => [{ x: a, y: b }, { x: c, y: b }, { x: c, y: d }, { x: a, y: d }];
  const paving = surface(noise, { map: pavingTexture(), scale: 2.4, a: [0.72, 0.7, 0.66], b: [0.86, 0.83, 0.78], patch: 25, contrast: 0.16 });
  put(mesh(flat(rect(x0, y0, x1 + 0.2, y1), CURB + 0.004), paving));
  put(mesh(flat(rect(LOT.x0, LOT.y0, LOT.x1, LOT.y1), CURB + 0.004), asphalt));
  // проезд от дороги к стоянке
  put(mesh(flat(rect(ROAD.east + ROAD.half + 0.16, LOT.y1 - 4.4, LOT.x0 + 0.1, LOT.y1 - 0.2), CURB + 0.004), asphalt));
}

// ---------------------------------------------------------------- разметка

function markings(put, noise) {
  const { lines, bars, texts, arrows } = buildMarkings();
  const color = { white: '#eef0ee', yellow: '#f0ae12' };
  const b = new Builder();
  for (const line of lines) {
    b.tint(color[line.color]);
    const pts = follow(line.pts);
    const h = line.color === 'yellow' ? 0.013 : 0.011;
    if (!line.dash) ribbon(b, pts, line.width, h);
    else {
      const [on, off] = line.dash;
      const length = lengthOf(pts);
      for (let s = 0; s < length - 0.02; s += on + off) ribbon(b, cut(pts, s, Math.min(length, s + on)), line.width, h);
    }
  }
  for (const r of bars) {
    b.tint(color[r.color]);
    const y = (r.y0 + r.y1) / 2;
    ribbon(b, follow([{ x: r.x0, y }, { x: r.x1, y }]), Math.abs(r.y1 - r.y0), 0.012);
  }
  for (const arrow of arrows) {
    const shape = [[0.08, -1.5], [0.08, 0.62], [-0.42, 0.84], [-0.42, 1.14], [-1, 0.64], [-0.42, 0.22], [-0.42, 0.5], [-0.08, 0.36], [-0.08, -1.5]];
    const c = Math.cos(arrow.angle);
    const s = Math.sin(arrow.angle);
    b.tint(color.white).add(flat(shape.map(([u, v]) => ({ x: arrow.x + s * u + c * v, y: arrow.y - c * u + s * v })), 0.012));
  }
  // места на стоянке
  b.tint(color.white);
  for (let x = LOT.x0 + 1.1; x < LOT.x1; x += 3) ribbon(b, [{ x, y: LOT.y0 + 2.6 }, { x, y: LOT.y0 + 8 }], 0.1, CURB + 0.014);
  const paintMaterial = roadPaint(noise, { vertexColors: true });
  put(mesh(b.build(), paintMaterial)).renderOrder = 2;

  for (const t of texts) {
    const single = t.text.length === 1;
    const l = single ? t.size : t.size * 1.22;
    const w = single ? t.size : l * (1024 / 384);
    const m = put(mesh(patch(t.x, t.y, t.angle, w, l), roadPaint(noise, { map: roadTextTexture(t.text, t.circle), color: '#eef0ee' })));
    m.renderOrder = 2;
  }
}
