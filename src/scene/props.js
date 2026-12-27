// Предметы площадки: знаки, светофоры, фонари, забор, здание, вагон, конусы, машины на стоянке.

import * as THREE from 'three';
import {
  BUILDING, CONES, CURB, FENCE, LAMPS, LIGHT_POSTS, LOT, RAIL, SIGNS, START_LIGHT, WAGON,
  groundHeight,
} from '../core/track.js';
import { railTop } from './ground.js';
import { at, Builder, crisp, mesh } from './kit.js';
import { COLORS, fenceTexture, paint, plate, signAtlas, SIGN_SIZE, text, toTexture } from './textures.js';

const lambert = (o = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });

/** Точка возле предмета: side — вправо по ходу машины, back — назад, навстречу ей. */
const local = (o) => {
  const c = Math.cos(o.angle);
  const s = Math.sin(o.angle);
  return (side, back, h) => at(o.x + s * side - c * back, o.y - c * side - s * back, h);
};

// ---------------------------------------------------------------- знаки

export function buildSigns() {
  const group = new THREE.Group();
  const { texture, cell } = signAtlas();
  const faces = new Builder();
  const backs = new Builder();
  const poles = new Builder().tint('#b9bdc0');
  for (const sign of SIGNS) {
    const size = SIGN_SIZE[sign.type];
    const lift = sign.lift ?? 0;
    const bottom = (sign.type === 'board' ? 1.55 : 2) + lift;
    const top = bottom + size;
    const p = local(sign);
    const [u0, v0, u1, v1] = cell(sign);
    const h = size / 2;
    faces.quad(p(-h, 0.045, bottom), p(h, 0.045, bottom), p(h, 0.045, top), p(-h, 0.045, top), [u0, v0, u1, v0, u1, v1, u0, v1]);
    backs.quad(p(h, 0.038, bottom), p(-h, 0.038, bottom), p(-h, 0.038, top), p(h, 0.038, top), [u1, v0, u0, v0, u0, v1, u1, v1]);
    if (sign.type === 'board') for (const s of [-0.36, 0.36]) poles.rod(p(s, 0, 0), p(s, 0, top - 0.06), 0.032);
    else poles.rod(p(0, 0, 0), p(0, 0, top - 0.05), 0.036);
  }
  const front = mesh(faces.build(), crisp(new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5, emissive: '#ffffff', emissiveMap: texture, emissiveIntensity: 0.16 })), { cast: true });
  const back = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5 });
  // изнанка — серый металл той же формы
  back.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = vec3(0.34, 0.355, 0.37);');
  };
  group.add(front, mesh(backs.build(), back), mesh(poles.build(), lambert(), { cast: true }));
  return group;
}

// ---------------------------------------------------------------- светофоры

const LENS = { red: ['#ff2f1f', '#2b0b09'], yellow: ['#ffb81a', '#2c2007'], green: ['#1dffa0', '#06251a'] };
const LIT = { green: ['green'], blink: ['green'], yellow: ['yellow'], red: ['red'], ready: ['red', 'yellow'] };

function glowTexture() {
  return toTexture(paint(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }), { repeat: false });
}

/** Светофоры на перекрёстке и стартовый. set(dir, lamps) зажигает нужные линзы. */
export function buildLights() {
  const group = new THREE.Group();
  const body = new Builder();
  const lenses = {};
  const glow = glowTexture();
  const disc = new THREE.CircleGeometry(0.105, 24);
  const halo = new THREE.PlaneGeometry(0.95, 0.95);

  const facing = (post) => new THREE.Matrix4().makeBasis(
    at(Math.sin(post.angle), -Math.cos(post.angle)), new THREE.Vector3(0, 1, 0), at(-Math.cos(post.angle), -Math.sin(post.angle)),
  );
  const head = (post, dir, names, base) => {
    const p = local(post);
    const n = names.length;
    const h = 0.31 * n + 0.06;
    body.tint('#8f9498').rod(p(0, 0, 0), p(0, 0, base + h), 0.055, 10);
    // корпус и чёрный экран с белой каймой
    body.tint('#e9ebea').box(post.x - Math.cos(post.angle) * 0.13, post.y - Math.sin(post.angle) * 0.13, base - 0.1, base + h + 0.1, 0.015, 0.62, post.angle);
    body.tint('#141618').box(post.x - Math.cos(post.angle) * 0.145, post.y - Math.sin(post.angle) * 0.145, base - 0.06, base + h + 0.06, 0.02, 0.54, post.angle);
    body.tint('#1b1d1f').box(post.x - Math.cos(post.angle) * 0.22, post.y - Math.sin(post.angle) * 0.22, base, base + h, 0.16, 0.3, post.angle);
    names.forEach((name, i) => {
      const y = base + h - 0.185 - i * 0.31;
      const key = `${dir}-${name}`;
      const [on, off] = LENS[name];
      lenses[key] ??= {
        geo: new Builder(), halo: new Builder(),
        material: new THREE.MeshBasicMaterial({ color: off }), on: new THREE.Color(on).multiplyScalar(1.5), off: new THREE.Color(off),
        glow: new THREE.MeshBasicMaterial({ map: glow, color: on, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      };
      const m = facing(post);
      lenses[key].geo.add(disc, m.clone().setPosition(p(0, 0.303, y)));
      lenses[key].halo.add(halo, m.clone().setPosition(p(0, 0.34, y)));
      // козырёк
      body.tint('#141618');
      const steps = 8;
      for (let k = 0; k < steps; k++) {
        const a0 = Math.PI * (k / steps);
        const a1 = Math.PI * ((k + 1) / steps);
        const q = (a, b) => p(-Math.cos(a) * 0.125, b, y + Math.sin(a) * 0.125);
        body.quad(q(a0, 0.3), q(a0, 0.48), q(a1, 0.48), q(a1, 0.3));
        body.quad(q(a0, 0.48), q(a0, 0.3), q(a1, 0.3), q(a1, 0.48));
      }
    });
  };
  for (const post of LIGHT_POSTS) head(post, post.dir, ['red', 'yellow', 'green'], 2.35);
  head(START_LIGHT, 'start', ['red', 'green'], 2.1);

  group.add(mesh(body.build(), lambert(), { cast: true }));
  for (const l of Object.values(lenses)) {
    group.add(mesh(l.geo.build(), l.material, { receive: false }));
    l.haloMesh = mesh(l.halo.build(), l.glow, { receive: false });
    l.haloMesh.visible = false;
    group.add(l.haloMesh);
  }
  const set = (dir, lit) => {
    for (const name of ['red', 'yellow', 'green']) {
      const l = lenses[`${dir}-${name}`];
      if (!l) continue;
      const on = lit.includes(name);
      if (l.lit === on) continue;
      l.lit = on;
      l.material.color.copy(on ? l.on : l.off);
      l.haloMesh.visible = on;
    }
  };
  return {
    group,
    update(lights, startSignal, time) {
      for (const dir of ['ns', 'ew']) {
        const state = lights.state(dir);
        set(dir, state === 'blink' && time % 1 > 0.5 ? [] : LIT[state]);
      }
      set('start', [startSignal ? 'green' : 'red']);
    },
  };
}

// ---------------------------------------------------------------- фонари, забор

export function buildLamps() {
  const b = new Builder().tint('#9aa0a4');
  b.tube(0, 0, 0, 0.5, 0.13, 0.12, 10).tube(0, 0, 0.5, 7.4, 0.085, 0.05, 10);
  b.rod(at(0, 0, 7.35), at(1.5, 0, 7.75), 0.035);
  b.tint('#5d6367').box(1.75, 0, 7.72, 7.8, 0.72, 0.26, 0, { bottom: true });
  b.tint('#f3f0e4').box(1.78, 0, 7.7, 7.72, 0.55, 0.2, 0, { bottom: true });
  const m = new THREE.InstancedMesh(b.build(), lambert(), LAMPS.length);
  const M = new THREE.Matrix4();
  LAMPS.forEach((l, i) => m.setMatrixAt(i, M.makeRotationY(l.angle).setPosition(l.x, CURB, -l.y)));
  m.castShadow = true;
  m.frustumCulled = false;
  return m;
}

export function buildFence() {
  const group = new THREE.Group();
  const { west: W, east: E, south: S, north: N } = FENCE;
  const panels = new Builder();
  const posts = new Builder();
  const H = 2.5;
  const side = (x0, y0, x1, y1) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = len / 4;
    panels.tint('#ffffff').quad(at(x0, y0, 0.05), at(x1, y1, 0.05), at(x1, y1, H), at(x0, y0, H), [0, 0, n, 0, n, 1, 0, 1]);
    const a = Math.atan2(y1 - y0, x1 - x0);
    posts.tint('#c9c6bd').box((x0 + x1) / 2, (y0 + y1) / 2, H, H + 0.07, len, 0.2, a);
    for (let k = 0; k <= Math.floor(n); k++) posts.tint('#b9b6ad').box(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, 0, H + 0.14, 0.2, 0.26, a);
  };
  // через железную дорогу — ворота
  const gate = 2.6;
  side(E, N, RAIL.x + gate, N);
  side(RAIL.x - gate, N, W, N);
  side(W, N, W, S);
  side(W, S, E, S);
  side(E, S, E, N);
  posts.tint('#2f5f8f');
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) posts.box(RAIL.x + s * (0.2 + i * 0.28), N, 0.35, 2.35, 0.05, 0.05);
    for (const h of [0.4, 1.3, 2.3]) posts.box(RAIL.x + s * 1.3, N, h, h + 0.07, 2.5, 0.06);
  }
  group.add(mesh(panels.build(), new THREE.MeshLambertMaterial({ map: fenceTexture(), side: THREE.DoubleSide }), { cast: true }));
  group.add(mesh(posts.build(), lambert(), { cast: true }));
  return group;
}

// ---------------------------------------------------------------- здание экзаменационного центра

function facade(len, floors, { entrance = false, title = false } = {}) {
  const k = 60; // пикселей на метр
  const H = 7.6;
  return toTexture(paint(Math.round(len * k), Math.round(H * k), (c, w, h) => {
    c.fillStyle = '#e8eaeb';
    c.fillRect(0, 0, w, h);
    // швы панелей
    c.strokeStyle = 'rgba(96,104,112,0.35)';
    c.lineWidth = 2;
    for (let x = 0; x <= len; x += 2.125) {
      c.beginPath();
      c.moveTo(x * k, 0);
      c.lineTo(x * k, h);
      c.stroke();
    }
    c.fillStyle = '#6f757a';
    c.fillRect(0, h - 0.5 * k, w, 0.5 * k);
    const glass = (x, y, gw, gh, mullions) => {
      const g = c.createLinearGradient(0, y, 0, y + gh);
      g.addColorStop(0, '#5f86a6');
      g.addColorStop(0.45, '#2c4458');
      g.addColorStop(1, '#1d2d3a');
      c.fillStyle = '#4b5257';
      c.fillRect(x - 5, y - 5, gw + 10, gh + 10);
      c.fillStyle = g;
      c.fillRect(x, y, gw, gh);
      // отражение горизонта
      c.fillStyle = 'rgba(214,180,110,0.28)';
      c.beginPath();
      c.moveTo(x, y + gh * 0.6);
      for (let i = 0; i <= 24; i++) c.lineTo(x + (gw * i) / 24, y + gh * (0.5 + 0.09 * Math.sin(i * 1.7) + 0.05 * Math.sin(i * 4.1)));
      c.lineTo(x + gw, y + gh);
      c.lineTo(x, y + gh);
      c.fill();
      c.fillStyle = '#eef0f1';
      for (let i = 1; i < mullions; i++) c.fillRect(x + (gw * i) / mullions - 2.5, y, 5, gh);
      c.fillRect(x, y + gh * 0.3, gw, 4);
    };
    for (let f = 0; f < floors; f++) {
      const y = h - (f * 3.5 + 2.75) * k;
      const mid = entrance && f === 0;
      const list = mid ? [[1.2, len / 2 - 4.4], [len / 2 + 4.4, len - 1.2]] : [[1.2, len - 1.2]];
      for (const [a, b] of list) glass(a * k, y, (b - a) * k, 1.75 * k, Math.round((b - a) / 1.35));
    }
    if (entrance) glass((len / 2 - 3.2) * k, h - 3 * k, 6.4 * k, 2.85 * k, 6);
    // синий пояс с вывеской
    c.fillStyle = COLORS.blue;
    c.fillRect(0, h - 4.05 * k, w, 0.62 * k);
    if (title) {
      const tw = 15;
      c.save();
      c.translate((len / 2 - tw / 2) * k, 0.02 * k);
      plate(c, tw * k, 1.08 * k, COLORS.blue, 0.12);
      text(c, 'Экзаменационный центр', (tw * k) / 2, 0.54 * k, 0.86 * k, { weight: 750, max: (tw - 1) * k });
      c.restore();
    }
  }), { repeat: false });
}

export function buildBuilding() {
  const group = new THREE.Group();
  const { x, y, w, l } = BUILDING;
  const H = 7.6;
  const base = CURB;
  const wall = (a, b, map) => {
    const g = new Builder().quad(at(...a, base), at(...b, base), at(...b, base + H), at(...a, base + H)).build();
    group.add(mesh(g, new THREE.MeshLambertMaterial({ map }), { cast: true }));
  };
  const x0 = x - w / 2;
  const x1 = x + w / 2;
  const y0 = y - l / 2;
  const y1 = y + l / 2;
  const long = facade(l, 2);
  const short = facade(w, 2);
  wall([x0, y1], [x0, y0], facade(l, 2, { entrance: true, title: true }));
  wall([x1, y0], [x1, y1], long);
  wall([x0, y0], [x1, y0], short);
  wall([x1, y1], [x0, y1], short);

  const b = new Builder();
  const top = base + H;
  b.tint('#8b8f92').quad(at(x0, y0, top), at(x1, y0, top), at(x1, y1, top), at(x0, y1, top));
  // парапет
  b.tint('#d6d9da');
  for (const [px, py, lx, ly] of [[x0, y, 0.3, l + 0.3], [x1, y, 0.3, l + 0.3], [x, y0, w + 0.3, 0.3], [x, y1, w + 0.3, 0.3]]) b.box(px, py, top - 0.05, top + 0.5, lx, ly);
  // козырёк входа с колоннами и ступени
  b.tint(COLORS.blue).box(x0 - 1.7, y, base + 3.02, base + 3.36, 3.4, 8.2, 0, { bottom: true });
  b.tint('#e4e6e7').tube(x0 - 3, y - 3.6, base, base + 3.05, 0.13, 0.13, 14).tube(x0 - 3, y + 3.6, base, base + 3.05, 0.13, 0.13, 14);
  b.tint('#b9b6ae').box(x0 - 1.2, y, base, base + 0.16, 2.4, 7.4).box(x0 - 0.8, y, base + 0.16, base + 0.3, 1.6, 7);
  // диспетчерская на крыше: оттуда видно всю площадку
  b.tint('#e8eaeb').box(x0 + 3.4, y + 6, top, top + 0.9, 5.4, 7);
  b.tint('#26394a').box(x0 + 3.4, y + 6, top + 0.9, top + 2.3, 5.2, 6.8);
  b.tint('#eef0f1');
  for (const sx of [-1, 1]) for (const k of [-1, -0.33, 0.33, 1]) b.box(x0 + 3.4 + sx * 2.62, y + 6 + k * 3.4, top + 0.9, top + 2.3, 0.1, 0.1);
  for (const sy of [-1, 1]) for (const k of [-0.33, 0.33]) b.box(x0 + 3.4 + k * 2.6, y + 6 + sy * 3.42, top + 0.9, top + 2.3, 0.1, 0.1);
  b.tint('#d6d9da').box(x0 + 3.4, y + 6, top + 2.3, top + 2.55, 6.2, 7.8, 0, { bottom: true });
  b.tint('#9aa0a4').tube(x0 + 4.6, y + 8, top + 2.5, top + 6.8, 0.05, 0.03, 8);
  for (const h of [4.2, 5, 5.8]) b.box(x0 + 4.6, y + 8, top + h, top + h + 0.04, 0.9 - (h - 4.2) * 0.28, 0.04);
  // кондиционеры
  b.tint('#c3c7c9').box(x + 2, y - 8, top, top + 1.1, 2.4, 1.6).box(x + 2, y - 4.6, top, top + 1.1, 2.4, 1.6);
  b.tint('#55595c').box(x + 2, y - 8, top + 1.1, top + 1.14, 1.9, 1.2).box(x + 2, y - 4.6, top + 1.1, top + 1.14, 1.9, 1.2);
  // скамейки и вазоны на плитке
  for (const s of [-1, 1]) {
    for (const d of [8, 12.5]) {
      b.tint('#7a5534').box(x0 - 1.4, y + s * d, base + 0.42, base + 0.48, 0.5, 1.9);
      b.tint('#5a5f63').box(x0 - 1.4, y + s * d - 0.7, base, base + 0.42, 0.42, 0.08).box(x0 - 1.4, y + s * d + 0.7, base, base + 0.42, 0.42, 0.08);
    }
    b.tint('#bdb9b0').tube(x0 - 1.4, y + s * 10.2, base, base + 0.62, 0.42, 0.55, 14);
    b.tint('#8d6b2e').tube(x0 - 1.4, y + s * 10.2, base + 0.62, base + 0.95, 0.46, 0.2, 10, false);
  }
  group.add(mesh(b.build(), lambert(), { cast: true }));
  return group;
}

// ---------------------------------------------------------------- вагон

function wagonTexture() {
  return toTexture(paint(1024, 256, (c, w, h) => {
    c.fillStyle = '#7b3a26';
    c.fillRect(0, 0, w, h);
    // гофр стенок
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(255,220,190,0.13)';
      c.fillRect(x, 0, 7, h);
      c.fillStyle = 'rgba(20,6,2,0.32)';
      c.fillRect(x + 21, 0, 8, h);
    }
    // дверь
    c.fillStyle = '#6c3120';
    c.fillRect(400, 14, 224, h - 28);
    c.strokeStyle = 'rgba(18,7,3,0.75)';
    c.lineWidth = 5;
    c.strokeRect(400, 14, 224, h - 28);
    c.beginPath();
    c.moveTo(512, 14);
    c.lineTo(512, h - 14);
    c.stroke();
    c.fillStyle = '#4b2216';
    c.fillRect(380, 6, 264, 9);
    c.fillRect(500, 118, 24, 34);
    text(c, '24718306', 190, 70, 58, { color: '#e8ddd0', weight: 600 });
    text(c, '68 т  120 м³', 190, 128, 36, { color: '#e8ddd0', weight: 550 });
    text(c, 'Учебный', 826, 82, 60, { color: '#e8ddd0', weight: 600 });
    for (let i = 0; i < 70; i++) {
      const x = Math.random() * w;
      const g = c.createLinearGradient(0, h * Math.random() * 0.6, 0, h);
      g.addColorStop(0, 'rgba(44,20,10,0)');
      g.addColorStop(1, 'rgba(44,20,10,0.34)');
      c.fillStyle = g;
      c.fillRect(x, 0, 3 + Math.random() * 16, h);
    }
  }), { repeat: false });
}

export function buildWagon() {
  const group = new THREE.Group();
  const { x, y, l } = WAGON;
  const w = 2.9;
  const h0 = railTop(y);
  const floor = h0 + 1.18;
  const roof = floor + 2.65;
  const side = new Builder();
  side.quad(at(x - w / 2, y + l / 2, floor), at(x - w / 2, y - l / 2, floor), at(x - w / 2, y - l / 2, roof), at(x - w / 2, y + l / 2, roof));
  side.quad(at(x + w / 2, y - l / 2, floor), at(x + w / 2, y + l / 2, floor), at(x + w / 2, y + l / 2, roof), at(x + w / 2, y - l / 2, roof));
  const end = [0, 0, 0.21, 0, 0.21, 1, 0, 1];
  side.quad(at(x - w / 2, y - l / 2, floor), at(x + w / 2, y - l / 2, floor), at(x + w / 2, y - l / 2, roof), at(x - w / 2, y - l / 2, roof), end);
  side.quad(at(x + w / 2, y + l / 2, floor), at(x - w / 2, y + l / 2, floor), at(x - w / 2, y + l / 2, roof), at(x + w / 2, y + l / 2, roof), end);
  group.add(mesh(side.build(), new THREE.MeshLambertMaterial({ map: wagonTexture() }), { cast: true }));

  const b = new Builder();
  // скруглённая крыша
  b.tint('#8c8a84');
  const n = 10;
  for (let i = 0; i < n; i++) {
    const p = (k) => {
      const a = Math.PI * (k / n);
      return [x + Math.cos(a) * (w / 2 + 0.06), roof + Math.sin(a) * 0.62];
    };
    const [xa, ha] = p(i);
    const [xb, hb] = p(i + 1);
    b.quad(at(xa, y - l / 2 - 0.05, ha), at(xa, y + l / 2 + 0.05, ha), at(xb, y + l / 2 + 0.05, hb), at(xb, y - l / 2 - 0.05, hb));
    b.quad(at(xb, y - l / 2, hb), at(x, y - l / 2, roof), at(x, y - l / 2, roof), at(xa, y - l / 2, ha));
    b.quad(at(xa, y + l / 2, ha), at(x, y + l / 2, roof), at(x, y + l / 2, roof), at(xb, y + l / 2, hb));
  }
  // рама, тележки, колёса, сцепки
  b.tint('#2c2826').box(x, y, floor - 0.3, floor, 2.5, l + 0.1, 0, { bottom: true });
  const wheel = new THREE.CylinderGeometry(0.475, 0.475, 0.13, 26).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.22, 14).rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    const cy = y + s * (l / 2 - 2.5);
    for (const k of [-0.92, 0.92]) {
      for (const e of [-0.76, 0.76]) {
        b.tint('#4b4038').add(wheel, new THREE.Matrix4().setPosition(x + e, h0 + 0.475, -(cy + k)));
        b.tint('#2a2523').add(hub, new THREE.Matrix4().setPosition(x + e * 1.22, h0 + 0.475, -(cy + k)));
      }
    }
    b.tint('#332c28');
    for (const e of [-1, 1]) b.box(x + e * 1.02, cy, h0 + 0.38, h0 + 0.74, 0.16, 2.5);
    b.box(x, y + s * (l / 2 + 0.35), h0 + 0.88, h0 + 1.16, 0.3, 0.75, 0, { bottom: true });
    b.tint('#d8b23a');
    for (const e of [-0.95, 0.95]) for (let r = 0; r < 6; r++) b.box(x + e, y + s * (l / 2 + 0.05), floor + 0.2 + r * 0.4, floor + 0.23 + r * 0.4, 0.4, 0.03);
  }
  group.add(mesh(b.build(), lambert(), { cast: true }));
  return group;
}

// ---------------------------------------------------------------- конусы, стоянка

export function buildCones() {
  const points = [[0.055, 0.5], [0.075, 0.42], [0.105, 0.28], [0.16, 0.035], [0.165, 0.03]];
  const g = new Builder();
  const orange = '#e2521b';
  g.tint(orange).box(0, 0, 0, 0.035, 0.36, 0.36);
  for (let i = 0; i < points.length - 1; i++) {
    const [r1, h1] = points[i];
    const [r0, h0] = points[i + 1];
    g.tint(i === 1 ? '#f4f4f0' : orange).tube(0, 0, h0, h1, r0, r1, 18);
  }
  g.tint('#7a2c10').tube(0, 0, 0.485, 0.5, 0.055, 0.03, 12, false);
  const m = new THREE.InstancedMesh(g.build(), lambert(), CONES.length);
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const axis = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  return {
    mesh: m,
    update(cones) {
      cones.forEach((c, i) => {
        const a = c.heading ?? 0;
        // падает по ходу толчка
        axis.set(-Math.sin(a), 0, -Math.cos(a));
        q.setFromAxisAngle(axis, c.down * 1.38);
        m.setMatrixAt(i, M.compose(at(c.x, c.y, groundHeight(c.x, c.y) + 0.005 + c.down * 0.1), q, one));
      });
      m.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Вся модель одним мешем: цвета материалов уходят в вершины. */
export function bake(source, paintColor) {
  const b = new Builder();
  source.updateMatrixWorld(true);
  source.traverse((o) => {
    if (o.isMesh) b.tint(o.material.name === 'paint' ? paintColor : o.material.color).add(o.geometry, o.matrixWorld);
  });
  return b.build();
}

/** Машины на стоянке: лёгкая копия модели, краска у каждой своя. */
export function buildParked(source) {
  const group = new THREE.Group();
  const material = lambert();
  for (const car of LOT.cars) {
    const m = new THREE.Mesh(bake(source, car.color), material);
    m.position.copy(at(car.x, car.y, CURB + 0.01));
    m.rotation.y = car.angle;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  }
  return group;
}
