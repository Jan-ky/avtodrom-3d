// Все текстуры рисуются при запуске: ни одной картинки скачивать не нужно.

import * as THREE from 'three';
import { EXERCISES } from '../core/track.js';
import { seeded } from './kit.js';

export const COLORS = {
  blue: '#0a56a3', yellow: '#f7b500', red: '#d0161b', white: '#f4f6f5', black: '#16181a',
};
const HEAD = '"Sofia Sans Condensed Variable", "Arial Narrow", sans-serif';

export function paint(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  return canvas;
}

export function toTexture(canvas, { repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- шум

/** Бесшовный шум: R — крупные пятна, G — мелкие, B — зерно. */
export function noiseTexture(size = 256) {
  const rnd = seeded(20261227);
  const layer = (cells) => {
    const g = Float32Array.from({ length: cells * cells }, rnd);
    return (u, v) => {
      const x = u * cells;
      const y = v * cells;
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = x - xi;
      const fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const s = (i, j) => g[((yi + j) % cells) * cells + ((xi + i) % cells)];
      return (s(0, 0) * (1 - sx) + s(1, 0) * sx) * (1 - sy) + (s(0, 1) * (1 - sx) + s(1, 1) * sx) * sy;
    };
  };
  const fbm = (first, octaves) => {
    const layers = Array.from({ length: octaves }, (_, i) => layer(first << i));
    return (u, v) => {
      let sum = 0;
      let amp = 0.5;
      let total = 0;
      for (const l of layers) {
        sum += l(u, v) * amp;
        total += amp;
        amp *= 0.5;
      }
      return sum / total;
    };
  };
  const big = fbm(4, 5);
  const small = fbm(16, 4);
  const data = new Uint16Array(size * size * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = half(big(x / size, y / size));
      data[i + 1] = half(small(x / size, y / size));
      data[i + 2] = half(rnd());
      data[i + 3] = half(1);
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- покрытия

/** Рисует мазок и его копии за краем, чтобы плитка была бесшовной. */
function wrapped(size, x, y, r, draw) {
  for (const dx of x < r ? [0, size] : x > size - r ? [0, -size] : [0]) {
    for (const dy of y < r ? [0, size] : y > size - r ? [0, -size] : [0]) draw(x + dx, y + dy);
  }
}

export function asphaltTexture() {
  const rnd = seeded(11);
  return toTexture(paint(512, 512, (c, s) => {
    c.fillStyle = '#8b8d8f';
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 26000; i++) {
      const l = 88 + rnd() * 108;
      c.fillStyle = `rgba(${l},${l},${l + 3},${0.25 + rnd() * 0.5})`;
      const r = 0.6 + rnd() * 1.5;
      c.fillRect(rnd() * s, rnd() * s, r, r);
    }
    // тонкие трещины
    c.lineWidth = 0.9;
    for (let i = 0; i < 5; i++) {
      let x = rnd() * s;
      let y = rnd() * s;
      let a = rnd() * 6.28;
      c.strokeStyle = 'rgba(38,39,41,0.38)';
      for (let k = 0; k < 22; k++) {
        a += (rnd() - 0.5) * 1.1;
        const nx = x + Math.cos(a) * 9;
        const ny = y + Math.sin(a) * 9;
        wrapped(s, x, y, 12, (px, py) => {
          c.beginPath();
          c.moveTo(px, py);
          c.lineTo(px + nx - x, py + ny - y);
          c.stroke();
        });
        x = (nx + s) % s;
        y = (ny + s) % s;
      }
    }
  }));
}

export function grassTexture() {
  const rnd = seeded(23);
  return toTexture(paint(512, 512, (c, s) => {
    c.fillStyle = '#8c8f74';
    c.fillRect(0, 0, s, s);
    c.lineCap = 'round';
    for (let i = 0; i < 15000; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const a = rnd() * 6.28;
      const l = 5 + rnd() * 9;
      const g = 118 + rnd() * 96;
      const dry = rnd();
      c.strokeStyle = `rgba(${g * (0.86 + dry * 0.26)},${g},${g * (0.64 + rnd() * 0.2)},0.55)`;
      c.lineWidth = 0.8 + rnd() * 1.2;
      wrapped(s, x, y, 14, (px, py) => {
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
        c.stroke();
      });
    }
    // тени между травинками
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(44,46,24,${0.1 + rnd() * 0.22})`;
      c.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 3, 1 + rnd() * 3);
    }
  }));
}

export function concreteTexture() {
  const rnd = seeded(37);
  return toTexture(paint(256, 256, (c, s) => {
    c.fillStyle = '#cfcfca';
    c.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const l = 165 + rnd() * 80;
      c.fillStyle = `rgba(${l},${l},${l - 5},0.4)`;
      c.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    for (let i = 0; i < 26; i++) {
      const x = rnd() * s;
      const g = c.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, `rgba(82,80,72,${0.05 + rnd() * 0.1})`);
      g.addColorStop(0.4 + rnd() * 0.6, 'rgba(82,80,72,0)');
      c.fillStyle = g;
      c.fillRect(x, 0, 2 + rnd() * 9, s);
    }
  }));
}

/** Бордюрный камень: шов через метр. */
export function curbTexture() {
  const rnd = seeded(5);
  return toTexture(paint(256, 64, (c, w, h) => {
    c.fillStyle = '#d9d8d2';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      const l = 160 + rnd() * 90;
      c.fillStyle = `rgba(${l},${l},${l - 6},0.45)`;
      c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    c.fillStyle = 'rgba(40,40,36,0.75)';
    c.fillRect(0, 0, 3, h);
  }));
}

/** Плитка у здания. */
export function pavingTexture() {
  const rnd = seeded(61);
  return toTexture(paint(256, 256, (c, s) => {
    const n = 8;
    const k = s / n;
    c.fillStyle = '#7f7a72';
    c.fillRect(0, 0, s, s);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const l = 176 + rnd() * 34;
        c.fillStyle = `rgb(${l},${l - 5},${l - 13})`;
        c.fillRect(i * k + 1, j * k + 1, k - 2, k - 2);
      }
    }
  }));
}

/** Бетонный забор с ромбами: панель 4 × 2,5 м. */
export function fenceTexture() {
  const rnd = seeded(71);
  return toTexture(paint(512, 320, (c, w, h) => {
    c.fillStyle = '#c9c7bf';
    c.fillRect(0, 0, w, h);
    const nx = 8;
    const ny = 5;
    const m = 16;
    const dx = (w - m * 2) / nx;
    const dy = (h - m * 2 - 14) / ny;
    const tri = (color, ...p) => {
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      c.lineTo(p[2], p[3]);
      c.lineTo(p[4], p[5]);
      c.fill();
    };
    // каждая ячейка — пирамидка: верхние грани светлые, нижние в тени
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const x = m + i * dx;
        const y = m + j * dy;
        const cx = x + dx / 2;
        const cy = y + dy / 2;
        tri('#efede4', x, cy, cx, y, cx, cy);
        tri('#d8d5cb', cx, y, x + dx, cy, cx, cy);
        tri('#8f8d86', x + dx, cy, cx, y + dy, cx, cy);
        tri('#a9a69d', cx, y + dy, x, cy, cx, cy);
      }
    }
    c.strokeStyle = 'rgba(70,68,62,0.45)';
    c.lineWidth = 3;
    c.strokeRect(m / 2, m / 2, w - m, h - m - 14);
    for (let i = 0; i < 34; i++) {
      const x = rnd() * w;
      const g = c.createLinearGradient(0, 0, 0, h * (0.4 + rnd() * 0.6));
      g.addColorStop(0, `rgba(66,62,52,${0.08 + rnd() * 0.16})`);
      g.addColorStop(1, 'rgba(66,62,52,0)');
      c.fillStyle = g;
      c.fillRect(x, 0, 3 + rnd() * 12, h);
    }
    c.fillStyle = 'rgba(98,86,58,0.35)';
    c.fillRect(0, h - 26, w, 26);
  }));
}

/** Пучок листьев для карточек кроны: светлый, цвет дерева умножается на него. */
export function leafTexture(seed, long) {
  const rnd = seeded(seed);
  return toTexture(paint(256, 256, (c, s) => {
    c.clearRect(0, 0, s, s);
    for (let i = 0; i < 210; i++) {
      const a = rnd() * 6.28;
      const d = Math.sqrt(rnd()) * s * 0.42;
      const x = s / 2 + Math.cos(a) * d * (long ? 0.72 : 1);
      const y = s / 2 + Math.sin(a) * d;
      const l = 128 + rnd() * 127 * (1 - (d / s) * 0.6);
      c.fillStyle = `rgb(${Math.min(255, l * 1.04)},${l},${l * 0.8})`;
      c.save();
      c.translate(x, y);
      c.rotate(rnd() * 6.28);
      c.beginPath();
      const r = 8 + rnd() * 9;
      c.moveTo(0, -r);
      c.quadraticCurveTo(r * 0.95, -r * 0.1, 0, r);
      c.quadraticCurveTo(-r * 0.95, -r * 0.1, 0, -r);
      c.fill();
      c.strokeStyle = 'rgba(90,70,30,0.35)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(0, -r);
      c.lineTo(0, r);
      c.stroke();
      c.restore();
    }
  }), { repeat: false, aniso: 2 });
}

/** Фасад девятиэтажки: 4 окна × 3 этажа на плитку. */
export function flatsTexture() {
  const rnd = seeded(97);
  return toTexture(paint(256, 192, (c, w, h) => {
    c.fillStyle = '#d8d2c6';
    c.fillRect(0, 0, w, h);
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 4; i++) {
        const x = i * 64;
        const y = j * 64;
        c.strokeStyle = 'rgba(110,102,90,0.5)';
        c.strokeRect(x, y, 64, 64);
        const l = 60 + rnd() * 50;
        c.fillStyle = `rgb(${l},${l + 14},${l + 28})`;
        c.fillRect(x + 14, y + 16, 36, 32);
        c.fillStyle = '#eceae4';
        c.fillRect(x + 31, y + 16, 2, 32);
        if (i === 1) {
          c.fillStyle = rnd() < 0.5 ? '#b9c4cc' : '#c7b9a2';
          c.fillRect(x + 8, y + 34, 48, 18);
        }
      }
    }
  }));
}

// ---------------------------------------------------------------- надписи

export function text(c, str, x, y, size, { color = '#fff', weight = 700, align = 'center', max } = {}) {
  c.font = `${weight} ${size}px ${HEAD}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(str, x, y + size * 0.045, max);
}

/** Надпись краской на асфальте. */
export function roadTextTexture(str, circle) {
  const square = str.length === 1;
  return toTexture(paint(square ? 256 : 1024, square ? 256 : 384, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    if (circle) {
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(w / 2, h / 2, 122, 0, 7);
      c.fill();
      c.globalCompositeOperation = 'destination-out';
      text(c, str, w / 2, h / 2, 214, { weight: 800 });
      return;
    }
    text(c, str, w / 2, h / 2, square ? 270 : 450, { weight: 800, max: w - 20 });
  }), { repeat: false });
}

const rounded = (c, x, y, w, h, r) => {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
};

/** Синий щит с белой рамкой — общий вид всех указателей. */
function plate(c, w, h, color = COLORS.blue, r = 0.07) {
  const k = Math.min(w, h);
  c.fillStyle = color;
  rounded(c, 0, 0, w, h, k * r);
  c.fill();
  c.strokeStyle = COLORS.white;
  c.lineWidth = k * 0.022;
  rounded(c, k * 0.032, k * 0.032, w - k * 0.064, h - k * 0.064, k * r * 0.72);
  c.stroke();
}

function triangle(c, s, up = true) {
  const p = (r) => {
    const cx = s / 2;
    const cy = up ? s * 0.6 : s * 0.4;
    const dir = up ? -1 : 1;
    c.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = dir * (Math.PI / 2) + (i * Math.PI * 2) / 3;
      c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    c.closePath();
  };
  c.lineJoin = 'round';
  c.fillStyle = c.strokeStyle = COLORS.red;
  c.lineWidth = s * 0.07;
  p(s * 0.52);
  c.fill();
  c.stroke();
  c.fillStyle = c.strokeStyle = COLORS.white;
  c.lineWidth = s * 0.02;
  p(s * 0.375);
  c.fill();
  c.stroke();
}

function person(c, x, y, k) {
  c.strokeStyle = c.fillStyle = COLORS.black;
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  c.arc(x + 2 * k, y - 34 * k, 7 * k, 0, 7);
  c.fill();
  const limb = (width, ...pts) => {
    c.lineWidth = width * k;
    c.beginPath();
    pts.forEach(([px, py], i) => (i ? c.lineTo(x + px * k, y + py * k) : c.moveTo(x + px * k, y + py * k)));
    c.stroke();
  };
  limb(13, [1, -18], [0, 4]);
  limb(7, [0, 4], [9, 20], [14, 38]);
  limb(7, [0, 4], [-5, 22], [-18, 36]);
  limb(5.5, [1, -20], [14, -8], [22, -14]);
  limb(5.5, [1, -20], [-12, -8], [-14, 6]);
}

const DRAW = {
  speed20(c, s) {
    c.fillStyle = COLORS.red;
    c.beginPath();
    c.arc(s / 2, s / 2, s * 0.48, 0, 7);
    c.fill();
    c.fillStyle = COLORS.white;
    c.beginPath();
    c.arc(s / 2, s / 2, s * 0.375, 0, 7);
    c.fill();
    text(c, '20', s / 2, s / 2, s * 0.52, { color: COLORS.black, weight: 800 });
  },
  arrow(c, s, dir) {
    c.fillStyle = COLORS.white;
    c.beginPath();
    c.arc(s / 2, s / 2, s * 0.485, 0, 7);
    c.fill();
    c.fillStyle = COLORS.blue;
    c.beginPath();
    c.arc(s / 2, s / 2, s * 0.462, 0, 7);
    c.fill();
    c.save();
    c.translate(s / 2, s / 2);
    c.scale(dir, 1);
    c.fillStyle = COLORS.white;
    c.fillRect(-s * 0.3, -s * 0.055, s * 0.4, s * 0.11);
    c.beginPath();
    c.moveTo(s * 0.34, 0);
    c.lineTo(s * 0.06, -s * 0.19);
    c.lineTo(s * 0.06, s * 0.19);
    c.fill();
    c.restore();
  },
  left: (c, s) => DRAW.arrow(c, s, -1),
  right: (c, s) => DRAW.arrow(c, s, 1),
  slope(c, s, up) {
    triangle(c, s);
    c.fillStyle = COLORS.black;
    c.beginPath();
    c.moveTo(s * 0.27, s * 0.74);
    c.lineTo(s * 0.73, s * 0.74);
    c.lineTo(up ? s * 0.73 : s * 0.27, s * 0.52);
    c.fill();
    text(c, '12%', s * (up ? 0.44 : 0.56), s * 0.5, s * 0.17, { color: COLORS.black, weight: 800 });
  },
  climb: (c, s) => DRAW.slope(c, s, true),
  descent: (c, s) => DRAW.slope(c, s, false),
  crossing(c, s) {
    plate(c, s, s);
    c.fillStyle = COLORS.white;
    c.beginPath();
    c.moveTo(s * 0.5, s * 0.13);
    c.lineTo(s * 0.88, s * 0.84);
    c.lineTo(s * 0.12, s * 0.84);
    c.fill();
    c.fillStyle = COLORS.black;
    for (let i = 0; i < 4; i++) c.fillRect(s * (0.27 + i * 0.125), s * 0.72, s * 0.08, s * 0.08);
    person(c, s * 0.49, s * 0.545, s / 185);
  },
  yield: (c, s) => triangle(c, s, false),
  parking(c, s) {
    plate(c, s, s);
    text(c, 'P', s / 2, s / 2, s * 0.8, { weight: 800 });
  },
  railAhead(c, s) {
    triangle(c, s);
    c.fillStyle = COLORS.black;
    const r = (x, y, w, h) => c.fillRect(s * x, s * y, s * w, s * h);
    r(0.42, 0.52, 0.29, 0.13);
    r(0.6, 0.44, 0.13, 0.2);
    r(0.45, 0.44, 0.045, 0.1);
    r(0.31, 0.66, 0.43, 0.025);
    for (const x of [0.45, 0.55, 0.66]) {
      c.beginPath();
      c.arc(s * x, s * 0.69, s * 0.036, 0, 7);
      c.fill();
    }
    for (const [x, y, q] of [[0.44, 0.4, 0.028], [0.49, 0.37, 0.034]]) {
      c.beginPath();
      c.arc(s * x, s * y, s * q, 0, 7);
      c.fill();
    }
  },
  stop(c, s) {
    const oct = (r) => {
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = Math.PI / 8 + (i * Math.PI) / 4;
        c.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
      }
      c.closePath();
      c.fill();
    };
    c.fillStyle = COLORS.white;
    oct(s * 0.5);
    c.fillStyle = COLORS.red;
    oct(s * 0.465);
    text(c, 'STOP', s / 2, s / 2, s * 0.35, { weight: 800, max: s * 0.8 });
  },
  railCross(c, s) {
    for (const [color, w, l] of [[COLORS.red, 0.17, 0.97], [COLORS.white, 0.1, 0.9]]) {
      c.fillStyle = color;
      for (const a of [0.62, -0.62]) {
        c.save();
        c.translate(s / 2, s / 2);
        c.rotate(a);
        c.fillRect((-l * s) / 2, (-w * s) / 2, l * s, w * s);
        c.restore();
      }
    }
  },
  board(c, s, n) {
    plate(c, s, s);
    text(c, String(n), s / 2, s * 0.4, s * 0.62, { weight: 800 });
    text(c, EXERCISES[n - 1].short, s / 2, s * 0.8, s * 0.17, { weight: 650, max: s * 0.86 });
  },
};

/** Размер щита на улице, м. */
export const SIGN_SIZE = {
  board: 1.15, speed20: 0.75, left: 0.75, right: 0.75, climb: 0.95, descent: 0.95, crossing: 0.8, yield: 0.95, parking: 0.8, railAhead: 0.95, stop: 0.8, railCross: 1.1,
};

/** Все знаки на одном листе. cell(sign) → [u0, v0, u1, v1]. */
export function signAtlas() {
  const S = 2048;
  const cells = new Map();
  const canvas = paint(S, S, (c) => {
    const put = (key, x, y, size, draw) => {
      c.save();
      c.translate(x + 4, y + 4);
      draw(c, size - 8);
      c.restore();
      cells.set(key, [(x + 4) / S, 1 - (y + size - 4) / S, (x + size - 4) / S, 1 - (y + 4) / S]);
    };
    for (let n = 1; n <= 10; n++) {
      const i = n - 1;
      put(`board${n}`, (i % 4) * 512, Math.floor(i / 4) * 512, 512, (ctx, s) => DRAW.board(ctx, s, n));
    }
    Object.keys(SIGN_SIZE).filter((t) => t !== 'board').forEach((type, i) => {
      put(type, (i % 8) * 256, 1536 + Math.floor(i / 8) * 256, 256, (ctx, s) => DRAW[type](ctx, s));
    });
  });
  const texture = toTexture(canvas, { repeat: false });
  return { texture, cell: (sign) => cells.get(sign.type === 'board' ? `board${sign.n}` : sign.type) };
}

/** Большая табличка: крыша машины, вывеска, номер. */
export function plateTexture(w, h, draw) {
  return toTexture(paint(w, h, draw), { repeat: false });
}
export { plate, HEAD };
