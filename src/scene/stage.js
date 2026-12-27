// Сцена целиком: собирает площадку, водит камеру, рисует кадр.

import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { CAR } from '../core/config.js';
import { clamp, lerp, smoothstep, wrapAngle } from '../core/geom.js';
import { FENCE } from '../core/track.js';
import { CAR_LAYER, CarModel, DummyModel, EYE, EYE_BACK, loadModels } from './car.js';
import { buildGround } from './ground.js';
import { at, roadHeight } from './kit.js';
import { buildCity, buildLeaves, buildLetters, buildMountains, buildReflections, buildSky, buildTrees, HAZE, SUN } from './nature.js';
import {
  bake, buildBuilding, buildCones, buildFence, buildLamps, buildLights, buildParked, buildSigns, buildWagon,
} from './props.js';
import { noiseTexture } from './textures.js';

const FORWARD = new THREE.Color('#2f8fff');
const REVERSE = new THREE.Color('#ffa51f');

/** Откуда показывать упражнение в меню тренировки: куда смотреть, азимут камеры, расстояние, высота. */
const VIEWS = {
  1: [69, 16, 118, 24, 9], 2: [36, -55, 38, 33, 12], 3: [-7, -3, 236, 30, 17], 4: [-50, 16, 250, 52, 34], 5: [-66, -16, 252, 27, 21],
  6: [-50, -2.5, 252, 17, 12], 7: [-3, 3, 214, 32, 17], 8: [25, 55, 222, 24, 9], 9: [43, 55, 318, 23, 8], 10: [69, 33, 104, 24, 9],
};

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(HAZE, 130, 1250);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.3, 4200);
    this.camera.layers.enable(CAR_LAYER);
    this.wind = { value: 0 };
    this.time = 0;
    this.orbit = { yaw: 0, pitch: 0, zoom: 1, idle: 9 };
    this.lift = 0;
    this.snap = true;
    this.eye = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.mirrorTurn = 0;
    this.pan = { x: 0, y: 0 }; // сдвиг центра кадра, когда часть экрана закрыта панелью
    this.panTo = { x: 0, y: 0 };
    this.room = 0; // сколько места над меню, если оно стоит внизу экрана
    this.insetRect = null; // где на экране вставка с правым зеркалом
    this.quality = Math.min(window.devicePixelRatio || 1, 1.5);
    this.frames = { t: 0, list: [], slow: 0, calm: 0, ceiling: Infinity, vain: 0, before: 0, from: this.quality, rest: 0 };
    window.addEventListener('resize', () => this.resize());
  }

  async load(onProgress = () => {}) {
    const { scene, renderer } = this;
    const steps = [];
    const models = loadModels();
    models.catch(() => {}); // ошибку покажем, когда дойдём до машины
    const noise = noiseTexture();
    const pause = () => new Promise((done) => setTimeout(done));
    const add = (o) => scene.add(o) && o;

    steps.push(() => {
      this.sky = add(buildSky(noise));
      this.sun = add(new SunLight('#ffe3bd', 3.7));
      this.sun.position.copy(SUN);
      this.sun.castShadow = true;
      // больше 1024 встроенная графика не тянет: дорога уже сама очистка карты
      this.sun.shadow.mapSize.set(1024, 1024);
      this.sun.shadow.camera.far = 75;
      this.sun.shadow.normalBias = 0.035;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.radius = 2.2;
      add(new THREE.HemisphereLight('#bcd2ea', '#8c8470', 1.75));
    });
    steps.push(() => add(buildGround(noise).group));
    steps.push(() => {
      add(buildMountains());
      add(buildLetters());
      add(buildCity());
    });
    steps.push(() => {
      add(buildTrees(this.wind));
      add(buildLeaves());
    });
    steps.push(() => {
      add(buildSigns());
      add(buildFence());
      add(buildLamps());
      add(buildBuilding());
      add(buildWagon());
      this.lights = buildLights();
      add(this.lights.group);
      this.cones = buildCones();
      add(this.cones.mesh);
    });
    steps.push(async () => {
      const { car, dummy } = await models;
      const env = buildReflections(renderer, noise);
      const parked = car.getObjectByName('parked');
      car.remove(parked);
      add(buildParked(parked));
      this.car = new CarModel(car, env, bake(parked, '#ffffff'));
      add(this.car.root);
      this.dummy = new DummyModel(dummy);
      add(this.dummy.root);
      this.rig = new THREE.Object3D();
      this.rig.rotation.order = 'YXZ';
      this.rig.position.copy(at(EYE.x, EYE.y, EYE.z - 0.35));
      this.car.body.add(this.rig);
      this.inset = this.buildInset();
    });
    steps.push(() => add(this.buildArrows()));
    steps.push(async () => {
      this.resize();
      await renderer.compileAsync(scene, this.camera);
    });
    for (let i = 0; i < steps.length; i++) {
      await steps[i]();
      onProgress((i + 1) / steps.length);
      await pause();
    }
  }

  // ---------------------------------------------------------------- стрелки маршрута

  /** Стрелки вытянуты вдоль дороги, как настоящая разметка: с высоты водителя они выглядят обычными. */
  buildArrows() {
    const shape = new THREE.Shape([[-0.5, -0.8], [0, -0.05], [0.5, -0.8], [0.5, -0.15], [0, 0.6], [-0.5, -0.15]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
    this.arrows = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, fog: false,
    }), 16);
    this.arrows.setColorAt(0, FORWARD);
    this.arrows.count = 0;
    this.arrows.frustumCulled = false;
    this.arrows.renderOrder = 3;
    return this.arrows;
  }

  drawArrows(marks) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, 'YZX');
    marks.forEach((k, i) => {
      const h = roadHeight(k.x, k.y);
      const slope = Math.atan2(roadHeight(k.x + Math.cos(k.angle), k.y + Math.sin(k.angle)) - roadHeight(k.x - Math.cos(k.angle), k.y - Math.sin(k.angle)), 2);
      const pulse = 0.86 + 0.14 * Math.sin(this.time * 5 - k.k * 0.8);
      const s = pulse * clamp((marks.length - i) / 3, 0.25, 1);
      this.arrows.setMatrixAt(i, m.compose(at(k.x, k.y, h + 0.02), q.setFromEuler(e.set(0, k.angle, slope)), new THREE.Vector3(s, 1, s)));
      this.arrows.setColorAt(i, k.back ? REVERSE : FORWARD);
    });
    this.arrows.count = marks.length;
    this.arrows.instanceMatrix.needsUpdate = true;
    if (this.arrows.instanceColor) this.arrows.instanceColor.needsUpdate = true;
  }

  // ---------------------------------------------------------------- камера

  /** Плавно перелететь из нынешнего положения камеры в новое, а не перескочить. */
  fly(time) {
    const { position, quaternion, fov } = this.camera;
    this.flight = { t: 0, time, position: position.clone(), quaternion: quaternion.clone(), fov };
  }

  /** Мышь или палец крутят камеру вокруг машины. */
  drag(dx, dy) {
    this.orbit.yaw -= dx * 0.005;
    this.orbit.pitch = clamp(this.orbit.pitch + dy * 0.004, -0.5, 1);
    this.orbit.idle = 0;
  }

  zoom(delta) {
    this.orbit.zoom = clamp(this.orbit.zoom * Math.exp(delta * 0.001), 0.6, 2.4);
  }

  /** Сразу поставить камеру на место, без пролёта. */
  cut() {
    this.snap = true;
    this.flight = null;
    this.orbit.yaw = this.orbit.pitch = 0;
    this.lift = 0;
    this.frames.slow = 0;
    this.car.reset();
  }

  moveCamera(dt, world, view) {
    const { camera, orbit } = this;
    const { car } = world;
    const soft = (rate) => (this.snap ? 1 : 1 - Math.exp(-dt * rate));
    orbit.idle += dt;
    if (orbit.idle > 1.6 && Math.abs(car.v) > 0.6) {
      orbit.yaw *= 1 - soft(1.8);
      orbit.pitch *= 1 - soft(1.8);
    }
    let near = 0.3;
    let fov = 52;
    // на вертикальном экране обзор шире, иначе не видно полосы
    let portrait = camera.aspect < 1 ? 1 + (1 - camera.aspect) * 0.55 : 1;
    camera.up.set(0, 1, 0);

    if (view.mode === 'menu' || view.preview) {
      const [x, y, azimuth, dist, height] = VIEWS[view.preview] ?? [];
      const eye = new THREE.Vector3();
      const target = new THREE.Vector3();
      if (view.preview) {
        const a = (azimuth * Math.PI) / 180 + Math.sin(this.time * 0.16) * 0.05;
        eye.copy(at(x + Math.cos(a) * dist, y + Math.sin(a) * dist, height));
        target.copy(at(x, y, 0.5));
        fov = 42;
      } else {
        const sway = Math.sin(this.time * 0.13);
        eye.copy(at(72.4 + sway * 0.25, 12.6, 1.35 + Math.sin(this.time * 0.1) * 0.05));
        target.copy(at(41 + sway * 0.6, 90, 8.6));
        // буквы на холме должны помещаться в свободную часть любого экрана
        const free = camera.aspect * (1 - (2 * Math.abs(this.panTo.x)) / this.width);
        let half = 0.47 / free;
        if (this.room) {
          // меню внизу: и вершина холма, и колёса машины должны быть выше него
          half = Math.min(1.035, Math.max(half, (0.21 * this.height) / Math.max(1, this.room - 24)));
          this.panTo.y = Math.min(-this.height * 0.17, this.room - 14 - (this.height / 2) * (1 + 0.24 / half));
        }
        fov = Math.max(38, (Math.atan(half) * 360) / Math.PI);
        portrait = 1;
      }
      const k = soft(view.preview ? 2.6 : 3);
      this.eye.lerp(eye, k);
      this.target.lerp(target, k);
      camera.position.copy(this.eye);
      camera.lookAt(this.target);
      this.yaw = car.angle;
    } else if (view.mode === 'cabin') {
      near = 0.06;
      fov = 64;
      const look = view.back ? Math.PI : car.steer * 0.32;
      this.look = this.snap ? look : lerp(this.look ?? 0, look, soft(7));
      const eye = view.back ? EYE_BACK : EYE;
      this.rig.position.lerp(at(eye.x, eye.y, eye.z - 0.35), soft(9));
      // чуть правее прямой, чтобы в кадр попадало салонное зеркало
      this.rig.rotation.y = -Math.PI / 2 - 0.05 + this.look + clamp(orbit.yaw, -2.6, 2.6);
      this.rig.rotation.x = -0.035 - orbit.pitch * 0.7;
      this.rig.updateWorldMatrix(true, false);
      this.rig.matrixWorld.decompose(camera.position, camera.quaternion, new THREE.Vector3());
    } else if (view.mode === 'top') {
      this.yaw = wrapAngle((this.yaw ?? car.angle) + wrapAngle(car.angle - (this.yaw ?? car.angle)) * soft(3.5));
      const c = car.point(CAR.wheelbase / 2 + (car.gear === 'R' ? -1.2 : 1.6));
      const h = 19 * orbit.zoom;
      this.target.lerp(at(c.x, c.y, 0), soft(9));
      fov = 44;
      camera.up.copy(at(Math.cos(this.yaw), Math.sin(this.yaw)));
      camera.position.copy(this.target).add(new THREE.Vector3(0, h, 0));
      camera.lookAt(this.target);
      this.eye.copy(camera.position);
    } else {
      const reverse = car.gear === 'R' ? 1 : 0;
      this.lift += (reverse - this.lift) * soft(2.4);
      const want = car.angle + (view.back ? Math.PI : 0);
      this.yaw = this.snap ? want : wrapAngle(this.yaw + wrapAngle(want - this.yaw) * soft(3.2));
      const a = this.yaw + orbit.yaw;
      const z = orbit.zoom;
      const dist = lerp(6.3, 5.1, this.lift) * z * Math.cos(orbit.pitch * 0.9);
      const height = lerp(2.55, 6.2, this.lift) * z + Math.sin(orbit.pitch) * 6;
      const c = car.point(CAR.wheelbase / 2);
      const ground = this.car.z ?? 0;
      let x = c.x - Math.cos(a) * dist;
      let y = c.y - Math.sin(a) * dist;
      x = clamp(x, FENCE.west + 0.8, FENCE.east - 0.8);
      y = clamp(y, FENCE.south + 0.8, FENCE.north - 0.8);
      const ahead = lerp(2.6, -0.4, this.lift);
      this.eye.lerp(at(x, y, ground + Math.max(0.5, height)), soft(12));
      this.target.lerp(at(c.x + Math.cos(a) * ahead, c.y + Math.sin(a) * ahead, ground + lerp(1.15, 0.2, this.lift)), soft(14));
      camera.position.copy(this.eye);
      camera.lookAt(this.target);
    }
    fov = Math.min(92, fov * portrait);
    if (this.flight) {
      const f = this.flight;
      f.t += dt;
      const k = smoothstep(0, 1, f.t / f.time);
      const rise = Math.sin(Math.PI * k) * Math.min(1.1, f.position.distanceTo(camera.position) * 0.07);
      camera.position.lerpVectors(f.position, camera.position, k).y += rise;
      camera.quaternion.slerpQuaternions(f.quaternion, camera.quaternion, k);
      fov = lerp(f.fov, fov, k);
      if (f.t >= f.time) this.flight = null;
    }
    const { pan, panTo } = this;
    pan.x += (panTo.x - pan.x) * soft(4);
    pan.y += (panTo.y - pan.y) * soft(4);
    camera.fov = fov;
    camera.near = near;
    if (Math.abs(pan.x) + Math.abs(pan.y) > 0.5) camera.setViewOffset(this.width, this.height, -pan.x, -pan.y, this.width, this.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    this.snap = false;
  }

  // ---------------------------------------------------------------- кадр

  /** view: { mode: 'menu'|'chase'|'cabin'|'top', preview, back, blink, marks } */
  render(dt, world, view) {
    this.time += dt;
    this.wind.value = this.time;
    this.sky.material.uniforms.time.value = this.time;
    this.lights.update(world.lights, world.exam?.startSignal ?? true, this.time);
    this.cones.update(world.cones);
    this.dummy.update(world.walker);
    const inside = view.mode === 'cabin' && !view.preview;
    if (inside !== this.inside) this.car.setInside((this.inside = inside));
    this.car.update(dt, world.car, view.blink);
    this.moveCamera(dt, world, view);
    this.drawArrows(view.marks ?? []);
    this.sky.position.copy(this.camera.position);
    if (inside) this.renderMirror();
    this.renderer.render(this.scene, this.camera);
    if (inside && this.insetRect) this.renderInset(this.insetRect);
  }

  /** Правое зеркало в кадр не помещается, поэтому показываем его вставкой у края экрана. */
  buildInset() {
    const g = new THREE.PlaneGeometry(2, 2);
    const uv = g.attributes.uv;
    // отражение: лево и право меняются местами; по высоте текстура уже перевёрнута под glTF
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i));
    const { target } = this.car.mirrors.find((m) => m.name === 'mirrorR');
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false })));
    return { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1) };
  }

  renderInset({ x, y, w, h }) {
    const { renderer } = this;
    renderer.autoClear = false;
    renderer.setViewport(x, this.height - y - h, w, h);
    renderer.setScissor(x, this.height - y - h, w, h);
    renderer.setScissorTest(true);
    renderer.render(this.inset.scene, this.inset.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.width, this.height);
    renderer.autoClear = true;
  }

  /** За кадр обновляем одно зеркало из трёх: так дешевле, а глаз не замечает. */
  renderMirror() {
    const { renderer } = this;
    const mirror = this.car.mirrors[this.mirrorTurn++ % 3];
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(mirror.target);
    renderer.render(this.scene, mirror.camera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
  }

  /** Держим частоту кадров: если медленно — уменьшаем разрешение, если есть запас — возвращаем. */
  adapt(dt) {
    const f = this.frames;
    f.list.push(dt);
    f.t += dt;
    if (f.t < 1) return;
    // самые долгие кадры не считаем: это разовые заминки (загрузка текстуры, уборка памяти), а не нехватка сил
    const list = f.list.sort((a, b) => a - b).slice(0, -3);
    const fps = list.length / list.reduce((sum, v) => sum + v, 0);
    f.list = [];
    f.t = 0;
    this.fps = fps;
    if (f.rest > 0) return void f.rest--;
    const max = Math.min(window.devicePixelRatio || 1, 1.5);
    let q = this.quality;
    if (fps < 50) {
      f.calm = 0;
      if (++f.slow < 2) return;
      if (fps < f.before * 1.05) f.vain++;
      else Object.assign(f, { vain: 0, from: q });
      f.before = fps;
      if (f.vain >= 3) {
        // меньше точек, а быстрее не стало: частоту держит не видеокарта, а, например, экономия батареи
        Object.assign(f, { vain: 0, slow: 0, before: 0, rest: 60 });
        q = f.from;
      } else {
        // запоминаем, на чём споткнулись, чтобы не прыгать туда-обратно
        f.ceiling = q * 0.95;
        q = Math.max(0.55, q * 0.86);
      }
    } else {
      f.slow = f.before = 0;
      if (fps > 57 && ++f.calm > 5) {
        if (f.calm > 30) f.ceiling = Infinity;
        q = Math.max(q, Math.min(max, f.ceiling, q * 1.06));
      }
    }
    if (Math.abs(q - this.quality) > 0.01) {
      this.quality = q;
      this.resize();
    }
  }

  resize() {
    this.width = this.canvas.clientWidth || window.innerWidth;
    this.height = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(this.quality);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }
}
