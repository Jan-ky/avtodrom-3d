// Модель учебной машины: загрузка, материалы, свет, колёса, руль, приборы и зеркала.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CAR } from '../core/config.js';
import { at } from './kit.js';
import { COLORS, HEAD, paint, plateTexture, text, toTexture } from './textures.js';

const url = (name) => `${import.meta.env.BASE_URL}models/${name}`;

export async function loadModels() {
  const loader = new GLTFLoader();
  // связь на телефоне бывает рваной: один обрыв — не повод сдаваться
  const load = (name) => loader.loadAsync(url(name)).catch(() => loader.loadAsync(url(name)));
  const [car, dummy] = await Promise.all(['car.glb', 'dummy.glb'].map(load));
  return { car: car.scene, dummy: dummy.scene };
}

/** Слой машины: салонное зеркало её не рисует. */
export const CAR_LAYER = 2;

const standard = (o) => new THREE.MeshStandardMaterial(o);
const lambert = (o) => new THREE.MeshLambertMaterial(o);

function makeMaterials() {
  const lamp = (color, emissive) => standard({ color, emissive, emissiveIntensity: 0, roughness: 0.2 });
  return {
    paint: standard({ color: '#e6e9eb', roughness: 0.24, envMapIntensity: 0.85 }),
    glass: standard({ color: '#0c1214', roughness: 0.04, transparent: true, opacity: 0.55, envMapIntensity: 1.3 }),
    trim: standard({ color: '#151617', roughness: 0.5 }),
    plastic: lambert({ color: '#1e2022' }),
    chrome: standard({ color: '#cfd3d6', roughness: 0.16, metalness: 1 }),
    head: standard({ color: '#dfe6ec', emissive: '#fff6e0', emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.35 }),
    headDark: standard({ color: '#1a1c1f', roughness: 0.18 }),
    drl: standard({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1.6 }),
    tail: lamp('#7d0b10', '#ff1a10'),
    brakeTop: lamp('#5c090d', '#ff1a10'),
    turnFL: lamp('#c9741a', '#ff8a00'),
    turnFR: lamp('#c9741a', '#ff8a00'),
    turnRL: lamp('#b9661a', '#ff8a00'),
    turnRR: lamp('#b9661a', '#ff8a00'),
    reverse: lamp('#d8dadc', '#ffffff'),
    sign: lambert({ color: '#f2f3f3', emissive: '#ffffff', emissiveIntensity: 0.12 }),
    tire: lambert({ color: '#1b1b1c' }),
    rim: standard({ color: '#b6babd', roughness: 0.3, metalness: 0.85 }),
    rimDark: lambert({ color: '#2b2c2e' }),
    // салон освещён небом сквозь стёкла, поэтому серый берём тёплый: иначе он синеет
    cabin: lambert({ color: '#42403d', emissive: '#0b0b0c' }),
    cabinSoft: lambert({ color: '#605d59', emissive: '#101010' }),
    seat: lambert({ color: '#7a736b', emissive: '#121212' }),
    liner: lambert({ color: '#c4c0b8', emissive: '#4d4c49' }),
    cluster: lambert({ color: '#0a0b0c' }),
  };
}

const glb = (texture) => {
  texture.flipY = false; // развёртка из glTF считает v сверху
  return texture;
};

const plateMap = () => glb(plateTexture(512, 110, (c, w, h) => {
  c.fillStyle = '#f5f5f2';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#111';
  c.lineWidth = 5;
  c.beginPath();
  c.roundRect(4, 4, w - 8, h - 8, 10);
  c.stroke();
  c.fillStyle = '#00afca';
  c.fillRect(18, 20, 40, 26);
  c.fillStyle = '#fec50c';
  c.beginPath();
  c.arc(38, 33, 7, 0, 7);
  c.fill();
  text(c, 'KZ', 38, 76, 34, { color: '#111', weight: 700 });
  text(c, '000 AVT', 236, h / 2, 104, { color: '#111', weight: 650 });
  c.fillRect(404, 8, 4, h - 16);
  c.fillStyle = '#111';
  c.fillRect(404, 6, 4, h - 12);
  text(c, '02', 456, h / 2, 92, { color: '#111', weight: 650 });
}));

const roofMap = () => glb(plateTexture(512, 142, (c, w, h) => {
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, w, h);
  c.lineJoin = 'round';
  c.strokeStyle = COLORS.red;
  c.lineWidth = 14;
  c.fillStyle = '#fff';
  c.beginPath();
  c.moveTo(84, 22);
  c.lineTo(148, 124);
  c.lineTo(20, 124);
  c.closePath();
  c.fill();
  c.stroke();
  text(c, 'У', 84, 90, 74, { color: '#111', weight: 800 });
  text(c, 'Экзамен', 332, h / 2, 104, { color: COLORS.blue, weight: 800, max: 330 });
}));

const decalMap = () => glb(plateTexture(1024, 82, (c, w, h) => {
  c.fillStyle = COLORS.blue;
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#fff';
  c.fillRect(0, 5, w, 3);
  c.fillRect(0, h - 8, w, 3);
  text(c, 'Автодром 3D', 270, h / 2, 60, { weight: 780 });
  text(c, 'учебный автомобиль', 730, h / 2, 46, { weight: 560 });
}));

/** Щиток приборов: спидометр, передача, контрольные лампы. */
class Cluster {
  constructor() {
    this.canvas = paint(512, 156, () => {});
    this.texture = glb(toTexture(this.canvas, { repeat: false }));
    this.key = '';
  }

  draw(car, blink) {
    const kmh = Math.round(car.kmh * 2) / 2;
    const key = [kmh, Math.round(car.rpm / 100), car.gear, car.signal, car.hazard, blink, car.belt, car.handbrake].join();
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d');
    c.fillStyle = '#050607';
    c.fillRect(0, 0, 512, 156);
    const gauge = (x, value, max, step, unit) => {
      c.lineCap = 'butt';
      for (let v = 0; v <= max; v += step) {
        const a = Math.PI * (0.78 + (1.44 * v) / max);
        c.strokeStyle = '#dfe6ea';
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(x + Math.cos(a) * 52, 86 + Math.sin(a) * 52);
        c.lineTo(x + Math.cos(a) * 62, 86 + Math.sin(a) * 62);
        c.stroke();
        text(c, String(v), x + Math.cos(a) * 39, 86 + Math.sin(a) * 39, 17, { color: '#dfe6ea', weight: 500 });
      }
      const a = Math.PI * (0.78 + (1.44 * Math.min(value, max)) / max);
      c.strokeStyle = '#ff3b22';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(x, 86);
      c.lineTo(x + Math.cos(a) * 56, 86 + Math.sin(a) * 56);
      c.stroke();
      text(c, unit, x, 122, 15, { color: '#8fa0ab', weight: 500 });
    };
    gauge(105, Math.round(car.rpm / 100) / 10, 6, 1, 'об/мин');
    gauge(407, kmh, 60, 10, 'км/ч');
    text(c, String(Math.round(kmh)), 256, 62, 62, { color: '#ffffff', weight: 650 });
    text(c, car.gear, 256, 118, 40, { color: '#8fd0ff', weight: 700 });
    const arrow = (x, dir, on) => {
      c.fillStyle = on ? '#2dff8a' : '#12301f';
      c.beginPath();
      c.moveTo(x + dir * 15, 24);
      c.lineTo(x - dir * 5, 11);
      c.lineTo(x - dir * 5, 37);
      c.fill();
    };
    arrow(196, -1, blink && (car.signal === -1 || car.hazard));
    arrow(316, 1, blink && (car.signal === 1 || car.hazard));
    if (!car.belt) text(c, 'ремень', 176, 140, 18, { color: '#ff4a3a', weight: 600 });
    if (car.handbrake || car.gear === 'P') text(c, 'P', 336, 138, 22, { color: '#ff4a3a', weight: 800 });
    this.texture.needsUpdate = true;
  }
}

/** Глаза водителя и зеркала — в осях машины: вперёд, влево, вверх. */
export const EYE = { x: 0.74, y: 0.36, z: 1.19 };
/** Взгляд назад: между сиденьями, через заднее стекло. */
export const EYE_BACK = { x: 0.3, y: 0.02, z: 1.2 };
const MIRRORS = [
  { name: 'mirrorL', x: 1.64, y: 0.965, z: 1.035, yaw: 7, pitch: -5, fov: 25, w: 384, h: 236, body: true },
  { name: 'mirrorR', x: 1.64, y: -0.965, z: 1.035, yaw: -8, pitch: -5, fov: 25, w: 384, h: 236, body: true },
  { name: 'mirrorC', x: 1.21, y: 0, z: 1.318, yaw: 0, pitch: -3, fov: 11.5, w: 512, h: 134, body: false },
];

export class CarModel {
  constructor(source, env, light) {
    this.root = new THREE.Group();
    this.root.rotation.order = 'YZX';
    this.body = new THREE.Group();
    this.body.position.y = 0.35;
    this.root.add(this.body);
    this.mat = makeMaterials();
    for (const m of Object.values(this.mat)) if (m.isMeshStandardMaterial) m.envMap = env;
    this.cluster = new Cluster();

    const inner = new THREE.Group();
    inner.position.y = -0.35;
    this.body.add(inner);
    const get = (name) => source.getObjectByName(name);
    const special = {
      plateF: lambert({ map: plateMap() }), roofSign: lambert({ map: roofMap(), emissive: '#ffffff', emissiveIntensity: 0.12 }),
      decalL: standard({ map: decalMap(), roughness: 0.35, envMap: env, envMapIntensity: 0.6 }),
      cluster: new THREE.MeshBasicMaterial({ map: this.cluster.texture }),
    };
    special.plateR = special.plateF;
    special.decalR = special.decalL;
    this.mirrors = MIRRORS.map((spec) => this.makeMirror(spec, special));
    const wheel = get('wheel');
    for (const child of [...source.children]) {
      if (child.name === 'wheel' || child.name === 'parked') continue;
      inner.add(child);
    }
    inner.traverse((o) => {
      if (!o.isMesh) return;
      o.material = special[o.name] ?? this.mat[o.material.name] ?? o.material;
      o.castShadow = !o.name.startsWith('mirror') && o.material !== this.mat.glass;
      o.receiveShadow = true;
      if (o.material === this.mat.glass) o.renderOrder = 5;
    });
    this.steering = inner.getObjectByName('steering').children[0];

    // колёса: поворотный узел, для правых — разворот, внутри — вращение
    this.wheels = [[CAR.wheelbase, 1], [CAR.wheelbase, -1], [0, 1], [0, -1]].map(([x, side]) => {
      const hub = new THREE.Group();
      hub.position.copy(at(x, (side * CAR.track) / 2, CAR.wheelRadius));
      const flip = new THREE.Group();
      flip.rotation.y = side < 0 ? Math.PI : 0;
      const spin = wheel.clone(true);
      spin.position.set(0, 0, 0);
      spin.traverse((o) => {
        if (!o.isMesh) return;
        o.material = this.mat[o.material.name] ?? o.material;
        o.castShadow = o.receiveShadow = true;
      });
      flip.add(spin);
      hub.add(flip);
      this.root.add(hub);
      return { hub, spin, side, front: x > 0 };
    });
    // снаружи тень отбрасывает лёгкая копия машины, из салона — настоящая: сквозь стёкла светит солнце
    this.real = [];
    this.root.traverse((o) => o.castShadow && this.real.push(o));
    this.proxy = new THREE.Mesh(light, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    this.proxy.position.x = 1.28;
    this.root.add(this.proxy);
    this.root.traverse((o) => o.layers.enable(CAR_LAYER));
    this.root.traverse((o) => o.layers.disable(0));
    for (const m of this.mirrors) {
      m.camera.layers.enable(0);
      if (!m.body) m.camera.layers.disable(CAR_LAYER);
    }

    this.pitch = 0;
    this.roll = 0;
    this.z = null;
    this.slope = 0;
    this.rolled = 0;
    this.travel = 0;
  }

  makeMirror(spec, special) {
    const target = new THREE.WebGLRenderTarget(spec.w, spec.h, { samples: 0 });
    target.texture.repeat.y = -1;
    target.texture.offset.y = 1;
    const camera = new THREE.PerspectiveCamera(spec.fov, spec.w / spec.h, 0.12, 900);
    camera.position.copy(at(spec.x, spec.y, spec.z - 0.35));
    // камера смотрит назад: из зеркала
    camera.rotation.order = 'YXZ';
    camera.rotation.y = Math.PI / 2 - (spec.yaw * Math.PI) / 180;
    camera.rotation.x = (spec.pitch * Math.PI) / 180;
    this.body.add(camera);
    special[spec.name] = new THREE.MeshBasicMaterial({ map: target.texture });
    return { ...spec, target, camera };
  }

  /** В салоне стёкла почти прозрачные, снаружи — тёмные. */
  setInside(inside) {
    this.mat.glass.opacity = inside ? 0.05 : 0.55;
    this.mat.glass.envMapIntensity = inside ? 0.12 : 1.3;
    for (const o of this.real) o.castShadow = inside;
    this.proxy.visible = this.proxy.castShadow = !inside;
  }

  reset() {
    this.z = null;
    this.pitch = this.roll = 0;
  }

  update(dt, car, blink) {
    const soft = (rate) => 1 - Math.exp(-dt * rate);
    if (this.z == null) {
      this.z = car.z;
      this.slope = car.slope;
      this.travel = car.travel;
    }
    this.z += (car.z - this.z) * soft(18);
    this.slope += (car.slope - this.slope) * soft(16);
    this.root.position.copy(at(car.x, car.y, this.z));
    this.root.rotation.set(0, car.angle, this.slope);

    this.pitch += (THREE.MathUtils.clamp(-car.ax * 0.0068, -0.035, 0.035) - this.pitch) * soft(7);
    this.roll += (THREE.MathUtils.clamp(car.ay * 0.012, -0.05, 0.05) - this.roll) * soft(6);
    this.body.rotation.set(this.roll, 0, -this.pitch);

    this.rolled += (car.travel - this.travel) / CAR.wheelRadius;
    this.travel = car.travel;
    for (const w of this.wheels) {
      if (w.front) w.hub.rotation.y = car.steer;
      w.spin.rotation.z = -w.side * this.rolled;
    }
    this.steering.rotation.x = -car.steer * CAR.steeringRatio;

    const { mat } = this;
    const brake = car.brake > 0.05;
    mat.tail.emissiveIntensity = (car.engine ? 0.16 : 0) + (brake ? 0.95 : 0);
    mat.brakeTop.emissiveIntensity = brake ? 1.1 : 0;
    mat.reverse.emissiveIntensity = car.gear === 'R' && car.engine ? 1.2 : 0;
    const left = blink && (car.signal === -1 || car.hazard) ? 1.5 : 0;
    const right = blink && (car.signal === 1 || car.hazard) ? 1.5 : 0;
    mat.turnFL.emissiveIntensity = mat.turnRL.emissiveIntensity = left;
    mat.turnFR.emissiveIntensity = mat.turnRR.emissiveIntensity = right;
    mat.drl.emissiveIntensity = car.engine ? 1.6 : 0;
    this.cluster.draw(car, blink);
  }
}

/** Манекен пешехода на тележке. */
export class DummyModel {
  constructor(source) {
    this.root = source;
    source.traverse((o) => {
      if (!o.isMesh) return;
      o.material = lambert({ color: o.material.color });
      o.castShadow = o.receiveShadow = true;
    });
  }

  update(walker) {
    this.root.position.copy(at(walker.x, walker.y, Math.abs(walker.y) > 3.6 ? 0.13 : 0.01));
    this.root.position.y += Math.abs(Math.sin(walker.phase * 9)) * 0.004;
    this.root.rotation.y = (walker.dir * Math.PI) / 2;
  }
}

export { HEAD };
