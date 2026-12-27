// Небо, горы, деревья, листва, город вдали и буквы на холме.

import * as THREE from 'three';
import { FENCE, onRoad, TREES } from '../core/track.js';
import { at, Builder, crisp, seeded } from './kit.js';
import { flatsTexture, leafTexture, paint, text, toTexture } from './textures.js';
import { terrainHeight } from './ground.js';

/** Направление на солнце: вечер, запад — юго-запад. */
export const SUN = at(-0.86, -0.3, 0.56).normalize();
export const HAZE = new THREE.Color('#c3d3df');

// ---------------------------------------------------------------- небо

export function buildSky(noise) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      noise: { value: noise }, sun: { value: SUN }, time: { value: 0 },
      top: { value: new THREE.Color('#2f6fb4') }, mid: { value: new THREE.Color('#86b4d9') }, low: { value: HAZE },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      varying vec3 vDir;
      uniform sampler2D noise;
      uniform vec3 sun, top, mid, low;
      uniform float time;
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 c = mix(low, mid, smoothstep(0.0, 0.2, h));
        c = mix(c, top, smoothstep(0.12, 0.75, h));
        float s = max(dot(d, sun), 0.0);
        vec3 warm = vec3(1.0, 0.82, 0.55);
        c += warm * (pow(s, 6.0) * 0.22 + pow(s, 60.0) * 0.4 + smoothstep(0.9994, 0.9997, s) * 6.0);
        // облака: плоский слой, у горизонта сжимается
        vec2 uv = d.xz / (h + 0.16) * 0.085 + time * vec2(0.0011, 0.0004);
        float n = texture2D(noise, uv).r * 0.62 + texture2D(noise, uv * 2.9 + 0.37).r * 0.26 + texture2D(noise, uv * 8.3).g * 0.12;
        float cloud = smoothstep(0.53, 0.74, n) * smoothstep(0.03, 0.26, h);
        float thick = smoothstep(0.6, 0.84, n);
        vec3 lit = mix(vec3(1.02, 0.99, 0.95), vec3(0.68, 0.74, 0.83), thick * 0.75) + warm * pow(s, 5.0) * 0.3;
        c = mix(c, lit, cloud * 0.86);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), material);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

/** Окружение для отражений в кузове: то же небо и тёмная земля. */
export function buildReflections(renderer, noise) {
  const scene = new THREE.Scene();
  const sky = buildSky(noise);
  sky.material = sky.material.clone();
  sky.material.uniforms.noise.value = noise;
  scene.add(sky);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4c4a44' }));
  ground.position.y = -0.6;
  scene.add(ground);
  // полоса деревьев и забора на горизонте: без неё борта выглядят пластмассовыми
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 3.4, 48, 1, true), new THREE.MeshBasicMaterial({ color: '#7d6a3c', side: THREE.BackSide }));
  belt.position.y = 0.7;
  scene.add(belt);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const { texture } = pmrem.fromScene(scene, 0.01, 0.1, 100);
  pmrem.dispose();
  return texture;
}

// ---------------------------------------------------------------- горы на юге

/**
 * Хребет считается один раз: высоты на частой сетке, из них — свет, снег и дымка в текстуру,
 * а на экран идёт редкая сетка. Видеокарте это почти ничего не стоит.
 */
export function buildMountains() {
  const rnd = seeded(4095);
  const N = 128;
  const grid = Float32Array.from({ length: N * N }, rnd);
  const value = (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const r0 = (yi & 127) * N;
    const r1 = ((yi + 1) & 127) * N;
    const c0 = xi & 127;
    const c1 = (xi + 1) & 127;
    return (grid[r0 + c0] * (1 - sx) + grid[r0 + c1] * sx) * (1 - sy) + (grid[r1 + c0] * (1 - sx) + grid[r1 + c1] * sx) * sy;
  };
  const ridged = (x, y) => {
    let sum = 0;
    let amp = 0.52;
    let weight = 1;
    for (let o = 0; o < 7; o++) {
      let n = 1 - Math.abs(value(x, y) * 2 - 1);
      n *= n * weight;
      weight = Math.min(1, n * 2.1);
      sum += n * amp;
      amp *= 0.5;
      const t = x * 1.7 + y * 1.13 + 17.1; // поворот слоёв, чтобы не было видно сетки
      y = y * 1.7 - x * 1.13 + 9.7;
      x = t;
    }
    return sum;
  };
  const W = 4096;
  const H = 224;
  const from = Math.PI * 0.93; // от запада через юг на восток
  const to = Math.PI * 2.1;
  const L = (to - from) * 2200;
  const D = 1700;
  const step = THREE.MathUtils.smoothstep;
  const heights = new Float32Array((W + 1) * (H + 1));
  for (let i = 0; i <= W; i++) {
    const u = i / W;
    const s = u * L;
    const ends = step(Math.min(u, 1 - u), 0, 0.16);
    const crest = 0.78 + 0.5 * value(s / 760 + 3, 7.5);
    for (let j = 0; j <= H; j++) {
      const t = j / H;
      const d = t * D;
      const bend = (value(s / 420 + 9, d / 420 + 2) - 0.5) * 240;
      const rise = step(t, 0.02, 0.86) ** 1.25;
      const front = 46 * step(t, 0, 0.16) * value(s / 230, d / 300 + 4);
      heights[j * (W + 1) + i] = (front + (40 + 640 * ridged((s + bend) / 690 + 40, (d - bend * 0.5) / 760 + 40)) * rise * crest) * (0.22 + 0.78 * ends) - 24;
    }
  }

  const data = new Uint8Array(W * H * 4);
  const encode = (v) => {
    const c = Math.min(1, Math.max(0, v));
    return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  };
  const tone = (hex) => new THREE.Color(hex).toArray();
  const [hill, forest, meadow, rock, snow, haze] = ['#a39a72', '#45573f', '#8a8264', '#5f6570', '#f4f7fb', '#c3d3df'].map(tone);
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const n = new THREE.Vector3();
  const ds = L / W;
  const dd = D / H;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const k = j * (W + 1) + i;
      const h = heights[k];
      const gs = (heights[k + 1] - h) / ds; // вдоль хребта
      const gd = (heights[k + W + 1] - h) / dd; // вглубь
      const a = from + (to - from) * (i / W);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // уклон в осях площадки: вдоль — (-sin, cos), вглубь — (cos, sin)
      const gx = -sa * gs + ca * gd;
      const gy = ca * gs + sa * gd;
      n.set(-gx, 1, gy).normalize();
      const grain = value(i / 6, j / 3 + 60) - 0.5 + (value(i / 2.3, j / 1.7 + 20) - 0.5) * 0.7;
      const patch = value(i / 42, j / 11 + 30) - 0.5;
      let c = mix(hill, forest, step(h + patch * 40, 18, 70));
      c = mix(c, meadow, step(h + patch * 60, 105, 165));
      c = mix(c, rock, step(h + patch * 50 - n.y * 60, 90, 150));
      // выше снеговой линии бело, но с крутых склонов снег осыпается и видны скалы
      const cover = step(h + patch * 120 + grain * 90 + (n.y - 0.7) * 420, 215, 300);
      c = mix(c, snow, cover);
      const sun = Math.max(0, n.dot(SUN));
      const light = [0.24 + sun * 0.86, 0.31 + sun * 0.78, 0.45 + sun * 0.62];
      c = [c[0] * light[0], c[1] * light[1], c[2] * light[2]];
      c = mix(c, haze, Math.min(0.92, Math.max(0.14, 0.78 - h / 470)));
      const q = (j * W + i) * 4;
      data[q] = encode(c[0]);
      data[q + 1] = encode(c[1]);
      data[q + 2] = encode(c[2]);
      data[q + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;

  const cols = 512; // делитель W: высоты берём прямо из частой сетки
  const rows = 32;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= rows; j++) {
    const r = 1500 + (D * j) / rows;
    for (let i = 0; i <= cols; i++) {
      const a = from + ((to - from) * i) / cols;
      pos.push(Math.cos(a) * r, heights[((j * H) / rows) * (W + 1) + (i * W) / cols], -Math.sin(a) * r);
      uv.push(i / cols, j / rows);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      idx.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, fog: false, side: THREE.DoubleSide }));
  m.matrixAutoUpdate = false;
  return m;
}

// ---------------------------------------------------------------- деревья

/** Крона из карточек с пучками листьев; нормали смотрят от ствола, поэтому свет ложится мягко. */
function crown({ cards, bottom, top, radius, size, seed }) {
  const rnd = seeded(seed);
  const b = new Builder();
  const n = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const look = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const t = (i + rnd()) / cards;
    const h = bottom + (top - bottom) * t;
    const a = i * 2.39996 + rnd() * 0.6;
    const k = 0.45 + 0.55 * Math.sqrt(rnd());
    const r = radius(t) * k;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const s = size(t) * (0.8 + rnd() * 0.45);
    n.set(Math.cos(a), 0.35 + t * 0.7, Math.sin(a)).normalize();
    look.set(Math.cos(a) + (rnd() - 0.5) * 1.5, (rnd() - 0.35) * 0.9, Math.sin(a) + (rnd() - 0.5) * 1.5).normalize();
    u.set(-look.z, 0, look.x).normalize();
    v.crossVectors(look, u).normalize();
    const shade = 0.5 + 0.5 * k * (0.75 + 0.25 * t);
    const base = b.pos.length / 3;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.vert({ x: x + (u.x * p + v.x * q) * s * 0.5, y: h + (u.y * p + v.y * q) * s * 0.5, z: z + (u.z * p + v.z * q) * s * 0.5 }, n, (p + 1) / 2, (q + 1) / 2, shade);
    }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return b.build();
}

const KINDS = {
  poplar: {
    crown: { cards: 120, bottom: 1.3, top: 12.2, radius: (t) => 1.18 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.09)) ** 0.62, size: (t) => 1.75 - t * 0.85, seed: 77 },
    trunk: [0.17, 0.05, 9],
    colors: ['#f0b323', '#eec23c', '#d99a1f', '#c9b13a', '#a9a53c'],
    leaf: [301, true],
  },
  round: {
    crown: { cards: 120, bottom: 2, top: 6.6, radius: (t) => 2.5 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1)) ** 0.7, size: (t) => 1.9 - t * 0.35, seed: 91 },
    trunk: [0.15, 0.07, 4.2],
    colors: ['#d5792a', '#c25524', '#e0a233', '#b5a03a', '#8f983f', '#a8432a'],
    leaf: [302, false],
  },
};

export function buildTrees(wind) {
  const group = new THREE.Group();
  const rnd = seeded(909);
  // ряды за забором: чтобы степь не обрывалась сразу за площадкой
  const far = [];
  for (let i = 0; i < 46; i++) far.push({ kind: 'poplar', x: -330 + i * 6.2 + rnd() * 2, y: -176 - rnd() * 3 + Math.sin(i / 9) * 5, size: 0.8 + rnd() * 0.5, turn: rnd() * 3 });
  for (let i = 0; i < 40; i++) far.push({ kind: 'poplar', x: 200 + rnd() * 6, y: -190 + i * 6.4, size: 0.8 + rnd() * 0.5, turn: rnd() * 3 });
  for (let i = 0; i < 46; i++) far.push({ kind: 'round', x: -210 - rnd() * 130, y: -120 + rnd() * 260, size: 0.9 + rnd() * 0.9, turn: rnd() * 3 });
  for (let i = 0; i < 26; i++) far.push({ kind: 'round', x: (rnd() < 0.5 ? -1 : 1) * (112 + rnd() * 120), y: 112 + rnd() * 90, size: 0.7 + rnd() * 0.6, turn: rnd() * 3 });
  for (let i = 0; i < 30; i++) far.push({ kind: 'round', x: -120 + rnd() * 330, y: -112 - rnd() * 46, size: 0.7 + rnd() * 0.7, turn: rnd() * 3 });

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  for (const [kind, spec] of Object.entries(KINDS)) {
    const near = TREES.filter((t) => t.kind === kind);
    const leaves = sway(new THREE.MeshLambertMaterial({ map: leafTexture(...spec.leaf), alphaTest: 0.42, vertexColors: true, side: THREE.DoubleSide }), wind);
    const [r0, r1, height] = spec.trunk;
    const trunk = new THREE.CylinderGeometry(r1, r0, height, 7, 1, true).translate(0, height / 2, 0);
    const bark = new THREE.MeshLambertMaterial({ color: kind === 'poplar' ? '#a59a86' : '#5b4a3a' });
    const plant = (list, leafy, ground, shadows) => {
      const crowns = new THREE.InstancedMesh(leafy, leaves, list.length);
      const trunks = new THREE.InstancedMesh(trunk, bark, list.length);
      list.forEach((t, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.turn);
        const s = t.size;
        m.compose(at(t.x, t.y, ground(t)), q, new THREE.Vector3(s, s * (0.92 + ((i * 7) % 5) * 0.045), s));
        crowns.setMatrixAt(i, m);
        trunks.setMatrixAt(i, m);
        c.set(spec.colors[Math.floor(rnd() * spec.colors.length)]).offsetHSL((rnd() - 0.5) * 0.02, 0, (rnd() - 0.5) * 0.06);
        crowns.setColorAt(i, c);
      });
      crowns.castShadow = trunks.castShadow = trunks.receiveShadow = shadows;
      group.add(crowns, trunks);
    };
    // по участкам: чего нет в кадре, то не рисуется ни в картинке, ни в тенях
    const cells = new Map();
    for (const t of near) {
      const key = `${Math.floor((t.x + 105) / 53)} ${Math.floor((t.y + 75) / 50)}`;
      cells.set(key, [...(cells.get(key) ?? []), t]);
    }
    const leafy = crown(spec.crown);
    for (const list of cells.values()) plant(list, leafy, () => 0.1, true);
    // дальним деревьям хватает трети карточек
    const { cards, size } = spec.crown;
    plant(far.filter((t) => t.kind === kind), crown({ ...spec.crown, cards: Math.round(cards / 3), size: (t) => size(t) * 1.6 }), (t) => terrainHeight(t.x, t.y) - 0.1, false);
  }
  return group;
}

/** Лёгкое покачивание листвы. */
function sway(material, wind) {
  material.customProgramCacheKey = () => 'sway';
  return crisp(material, (s) => {
    s.uniforms.wind = wind;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float wind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float gust = sin(wind * 1.3 + instanceMatrix[3].x * 0.3 + transformed.y * 0.5) + 0.5 * sin(wind * 3.1 + instanceMatrix[3].z + transformed.x * 2.0);
          transformed.xz += gust * 0.0042 * transformed.y;
        #endif`);
  });
}

/** Опавшие листья под деревьями и вдоль бордюров. */
export function buildLeaves() {
  const rnd = seeded(1204);
  const count = 5200;
  const leaf = new THREE.BufferGeometry();
  const L = 0.075;
  leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -L, L * 0.62, 0.012, 0, 0, 0, L, -L * 0.62, 0.012, 0], 3));
  leaf.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  leaf.setIndex([0, 2, 1, 0, 3, 2]);
  const m = new THREE.InstancedMesh(leaf, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), count);
  const colors = ['#d9a026', '#c98a22', '#b8661f', '#e2b94a', '#8d6a2a'].map((x) => new THREE.Color(x));
  const M = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const t = TREES[Math.floor(rnd() * TREES.length)];
    const a = rnd() * 6.283;
    const r = Math.sqrt(rnd()) * (t.kind === 'round' ? 6.5 : 5);
    const x = t.x + Math.cos(a) * r + 0.8;
    const y = t.y + Math.sin(a) * r;
    const h = (onRoad({ x, y }) ? 0.02 : 0.125) + rnd() * 0.02;
    e.set((rnd() - 0.5) * 0.5, rnd() * 6.283, (rnd() - 0.5) * 0.5);
    const s = 0.7 + rnd() * 0.9;
    M.compose(at(x, y, h), q.setFromEuler(e), new THREE.Vector3(s, s, s));
    m.setMatrixAt(i, M);
    m.setColorAt(i, colors[Math.floor(rnd() * colors.length)]);
  }
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

// ---------------------------------------------------------------- город и буквы

export function buildCity() {
  const rnd = seeded(555);
  const b = new Builder();
  const tones = ['#e6ddcc', '#d9d6d0', '#e3cfae', '#cfd8dc', '#dcc7b8'];
  const block = (x, y, w, d, floors, angle) => {
    const base = terrainHeight(x, y) - 1.5;
    const h = floors * 2.9 + 1.5;
    b.tint(tones[Math.floor(rnd() * tones.length)]);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const p = (i, j, z) => at(x + (c * i * w - s * j * d) / 2, y + (s * i * w + c * j * d) / 2, base + z);
    const ring = [[1, -1, d], [1, 1, w], [-1, 1, d], [-1, -1, w]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0, len] = ring[k];
      const [i1, j1] = ring[(k + 1) % 4];
      const u = Math.max(1, Math.round(len / 13));
      b.quad(p(i0, j0, 0), p(i1, j1, 0), p(i1, j1, h), p(i0, j0, h), [0, 0, u, 0, u, floors / 3, 0, floors / 3]);
    }
    b.tint('#8f8b84').quad(p(-1, -1, h), p(1, -1, h), p(1, 1, h), p(-1, 1, h), [0.05, 0.02, 0.06, 0.02, 0.06, 0.03, 0.05, 0.03]);
  };
  for (let i = 0; i < 17; i++) {
    const y = -210 + i * 27 + rnd() * 8;
    block(-420 - rnd() * 190, y, rnd() < 0.6 ? 52 : 26, 13, rnd() < 0.55 ? 9 : rnd() < 0.5 ? 5 : 12, Math.PI / 2 + (rnd() - 0.5) * 0.3);
  }
  for (let i = 0; i < 9; i++) block(-560 + i * 38, 300 + rnd() * 120, 40, 13, rnd() < 0.5 ? 9 : 5, rnd() * 0.5);
  for (let i = 0; i < 7; i++) block(330 + rnd() * 200, -170 + i * 52, 44, 13, rnd() < 0.5 ? 9 : 12, Math.PI / 2 + (rnd() - 0.5) * 0.4);
  const m = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ map: flatsTexture(), vertexColors: true }));
  m.matrixAutoUpdate = false;
  return m;
}

/** «АВТОДРОМ» белым камнем на северном склоне. */
export function buildLetters() {
  const rnd = seeded(8080);
  const W = 2048;
  const H = 420;
  const map = toTexture(paint(W, H, (c) => {
    text(c, 'АВТОДРОМ', W / 2, H / 2, 480, { weight: 800, max: W - 30 });
    // побелённые камни разного тона
    c.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 16000; i++) {
      const l = 196 + rnd() * 60;
      c.fillStyle = `rgba(${l},${l - 3},${l - 10},0.7)`;
      c.fillRect(rnd() * W, rnd() * H, 4 + rnd() * 9, 3 + rnd() * 6);
    }
  }), { repeat: false });
  const x0 = -62;
  const x1 = 78;
  const y0 = 146;
  const y1 = 187;
  const nx = 70;
  const ny = 20;
  const pos = [];
  const uv = [];
  const idx = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      const y = y0 + ((y1 - y0) * j) / ny;
      pos.push(x, terrainHeight(x, y) + 0.6, -y);
      uv.push(i / nx, j / ny);
    }
  }
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, crisp(new THREE.MeshLambertMaterial({ map, alphaTest: 0.35, emissive: '#4c4a45', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 })));
  m.matrixAutoUpdate = false;
  return m;
}

export { FENCE };
