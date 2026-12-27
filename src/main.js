// Сборка: мир, сцена, экраны, звук и главный цикл.

import '@fontsource-variable/sofia-sans-condensed';
import '@fontsource-variable/sofia-sans';
import './ui/styles.css';
import { Driver } from './app/driver.js';
import { Sound } from './app/sound.js';
import { remember, save, store } from './app/store.js';
import { Voice } from './app/voice.js';
import { Autopilot } from './core/autopilot.js';
import { Guide } from './core/guide.js';
import { EXERCISES } from './core/track.js';
import { STEP, World } from './core/world.js';
import { Stage } from './scene/stage.js';
import { h, points } from './ui/dom.js';
import { Hud } from './ui/hud.js';
import { Loading, Screens } from './ui/screens.js';
import { KEY } from './ui/texts.js';

const canvas = document.getElementById('view');
const ui = document.getElementById('ui');
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const wide = window.matchMedia('(min-width: 900px) and (min-aspect-ratio: 1/1)');
if (window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touching');

const world = new World();
const driver = new Driver();
const guide = new Guide();
const sound = new Sound(store.sound);
const voice = new Voice(store.voice);
const view = { mode: 'menu', preview: 0, back: false, blink: false, marks: [] };
const CAMERAS = ['chase', 'cabin', 'top'];

let stage;
let session = null; // { mode, only, demo } — что сейчас проезжаем
let pilot = null; // автопилот в показе
let ending = 0; // сколько секунд осталось до экрана с результатом
let blinking = 0;

// ---------------------------------------------------------------- действия водителя

const signalAct = (side) => () => {
  world.car.toggleSignal(side);
  sound.play('click');
};

const shiftAct = (gear) => () => {
  const { car } = world;
  if (car.gear === gear) return;
  if (!car.shift(gear)) return hud.toast('note', 'Сначала остановитесь', { key: KEY.brake });
  sound.play('shift');
};

const DRIVE = {
  left: signalAct(-1),
  right: signalAct(1),
  hazard() {
    world.car.hazard = !world.car.hazard;
    sound.play('click');
  },
  belt() {
    world.car.belt = !world.car.belt;
    sound.play('belt');
  },
  engine() {
    const { car } = world;
    if (car.engine && Math.abs(car.v) > 0.3) return hud.toast('note', 'Сначала остановитесь', { key: KEY.brake });
    car.engine = !car.engine;
    sound.play(car.engine ? 'starter' : 'shift');
  },
  handbrake() {
    driver.touch.handbrake = !driver.touch.handbrake;
  },
  park: shiftAct('P'),
  reverse: shiftAct('R'),
  neutral: shiftAct('N'),
  forward: shiftAct('D'),
};

const COMMON = {
  camera() {
    view.mode = store.camera = CAMERAS[(CAMERAS.indexOf(view.mode) + 1) % CAMERAS.length];
    save();
    stage.cut();
  },
  guide() {
    if (!world.exam) return hud.toast('note', 'В свободной езде стрелок нет');
    app.toggle('guide');
    hud.toast('note', store.guide ? 'Стрелки маршрута включены' : 'Стрелки маршрута выключены');
  },
  sound: () => app.toggle('sound'),
  again() {
    if (session.mode === 'training') app.again();
    else if (session.mode === 'exam') hud.toast('note', 'Начать экзамен заново можно в паузе', { key: 'Esc' });
  },
};

function act(name) {
  if (COMMON[name]) COMMON[name]();
  else if (!pilot && !ending) DRIVE[name]?.();
}

const ACTIONS = {
  KeyQ: 'left', KeyE: 'right', KeyH: 'hazard', KeyB: 'belt', KeyI: 'engine', KeyR: 'reverse', KeyF: 'forward',
  KeyC: 'camera', KeyG: 'guide', KeyM: 'sound', KeyT: 'again',
};

// ---------------------------------------------------------------- переходы между экранами

const shade = h('div.shade');

let latest = 0; // нажали две кнопки подряд — выполняем последнюю

/** Сменить место действия сразу. */
function now(change) {
  latest++;
  shade.classList.remove('on');
  change();
}

/** Сменить место действия под короткой шторкой, чтобы картинка не прыгала. */
function behind(change) {
  if (calm.matches) return now(change);
  const mine = ++latest;
  shade.classList.add('on');
  setTimeout(() => {
    if (mine !== latest) return;
    change();
    requestAnimationFrame(() => requestAnimationFrame(() => mine === latest && shade.classList.remove('on')));
  }, 170);
}

function begin(next) {
  const flies = view.mode === 'menu' && !view.preview && (next.only ?? 1) === 1 && store.camera !== 'cabin' && !calm.matches;
  const go = () => {
    session = next;
    ending = 0;
    voice.stop();
    screens.close();
    hud.open(session);
    world.start({ mode: session.mode, only: session.only });
    pilot = session.demo ? new Autopilot(world) : null;
    driver.reset();
    guide.reset(world.spawn.leg, world.spawn.s);
    view.mode = store.camera;
    view.preview = 0;
    aim();
    stage.cut();
    if (flies) stage.fly(1.6);
  };
  sound.unlock();
  if (flies) now(go);
  else behind(go);
}

/** Панели закрывают часть экрана, поэтому середину кадра сдвигаем в свободное место. */
function aim() {
  const { innerWidth: w, innerHeight: h } = window;
  const pan = { x: 0, y: 0 };
  stage.room = 0;
  if (!session && view.preview) {
    const card = document.querySelector('.about');
    if (wide.matches || !card) Object.assign(pan, { x: 200, y: -30 });
    else Object.assign(pan, { x: w < h ? 0 : card.offsetLeft / 2, y: (card.offsetTop - h) / 2 });
  } else if (!session) {
    if (w < h) {
      Object.assign(pan, { x: -w * 0.02, y: -h * 0.17 });
      stage.room = document.querySelector('.menu')?.offsetTop ?? 0;
    } else if (h <= 560) pan.x = -w * 0.21;
    else if (h <= 720) pan.x = -w * 0.12; // щиты меню не должны закрывать надпись на холме
  } else if (document.body.classList.contains('touching')) {
    // приборы и педали занимают низ: поднимаем машину над ними
    pan.y = -h * (w < h ? 0.07 : 0.1);
  }
  stage.panTo = pan;
}

/** Вернуться к началу: машина у линии «Старт», на экране меню или список. */
function idle(preview) {
  session = pilot = null;
  ending = 0;
  voice.stop();
  hud.close();
  world.start({ mode: 'free', only: preview || null });
  view.mode = 'menu';
  view.preview = preview;
  view.marks = [];
}

const app = {
  store,
  voiceReady: () => voice.ready,
  exam: () => begin({ mode: 'exam', only: null }),
  showExam: () => begin({ mode: 'exam', only: null, demo: true }),
  train: (n, demo = false) => begin({ mode: 'training', only: n, demo }),
  free: () => begin({ mode: 'free', only: null }),
  again: () => begin(session),
  menu() {
    const change = () => {
      idle(0);
      screens.open('menu');
      aim();
      if (stage.car) stage.cut();
    };
    if (view.mode === 'menu') now(change);
    else behind(change);
  },
  list(n = 1) {
    const change = () => {
      const far = view.mode !== 'menu';
      idle(n);
      screens.open('list', n);
      aim();
      if (far) stage.cut();
    };
    if (view.mode === 'menu') now(change);
    else behind(change);
  },
  preview(n) {
    world.start({ mode: 'free', only: n });
    stage.car.reset();
    view.preview = n;
    aim();
  },
  controls: (from) => screens.open('controls', from),
  back: (to) => (to === 'pause' ? screens.open('pause', session) : app.menu()),
  resume() {
    screens.close();
    driver.release(world.car);
  },
  leave: () => (session.mode === 'training' ? app.list(session.only) : app.menu()),
  toggle(name) {
    store[name] = !store[name];
    save();
    if (name === 'sound') sound.set(store.sound);
    if (name === 'voice') voice.set(store.voice);
  },
};

function pause() {
  if (!session || screens.name || ending) return;
  driver.release(world.car);
  voice.stop();
  screens.open('pause', session);
}

const screens = new Screens(app);
const hud = new Hud({ act, driver, pause });

// ---------------------------------------------------------------- события экзамена

const EVENTS = {
  begin({ n }) {
    voice.say(`Упражнение ${n}. ${EXERCISES[n - 1].title}.`);
  },
  start() {
    sound.play('go');
    voice.say('Начинайте движение.', true);
  },
  fine({ points: value, text }) {
    sound.play('fine');
    hud.toast('fine', text, { value: `+${value}` });
    voice.say(`${text}. Штраф ${points(value)}.`);
  },
  done({ n, points: sum }) {
    if (sum) return;
    sound.play('done');
    hud.toast('good', `${EXERCISES[n - 1].title}: без ошибок`);
  },
  alarm() {
    voice.say('Аварийная остановка!', true);
  },
  hit({ power }) {
    sound.play('thud', power);
  },
  end({ status }) {
    ending = 1.7;
    if (session.demo) return;
    remember(world.exam);
    if (session.mode === 'exam') voice.say(status === 'passed' ? 'Экзамен сдан.' : 'Экзамен не сдан.');
  },
};
world.on((type, data) => session && EVENTS[type]?.(data));

function showResult() {
  const { exam } = world;
  if (session.demo) return screens.open('turn', session);
  screens.open(session.mode === 'exam' ? 'result' : 'lesson', exam);
  const good = session.mode === 'exam' ? exam.status === 'passed' : exam.total === 0;
  // лист могли закрыть раньше, чем до него дошёл звук
  const later = (name, ms) => setTimeout(() => ['result', 'lesson'].includes(screens.name) && sound.play(name), ms);
  if (session.mode === 'exam' || good) later('stamp', calm.matches ? 0 : 260);
  later(good ? 'passed' : 'failed', 420);
}

// ---------------------------------------------------------------- клавиатура и мышь

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Escape') {
    if (screens.name === 'pause') app.resume();
    else if (screens.name === 'controls') app.back(session ? 'pause' : 'menu');
    else if (screens.name === 'list' || screens.name === 'result') app.menu();
    else if (screens.name === 'lesson' || screens.name === 'turn') app.list(session.only ?? 1);
    else pause();
    return;
  }
  if (screens.name) return screens.stale(e) ? e.preventDefault() : screens.key(e);
  if (!session) return;
  if (driver.key(e.code, true)) e.preventDefault();
  else if (ACTIONS[e.code] && !e.repeat) {
    e.preventDefault();
    act(ACTIONS[e.code]);
  }
});
window.addEventListener('keyup', (e) => {
  driver.key(e.code, false);
  if (screens.name && screens.stale(e)) e.preventDefault();
  // пока зажат Cmd, macOS не сообщает, что другие клавиши отпустили
  if (e.key === 'Meta') driver.release();
});
window.addEventListener('blur', () => {
  driver.release();
  if (!session?.demo) pause(); // показ можно смотреть и из соседнего окна
});
window.addEventListener('resize', aim);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return sound.wake();
  pause();
  voice.stop();
  sound.sleep();
});
document.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (e.pointerType !== 'touch' || document.body.classList.contains('touching')) return;
  document.body.classList.add('touching');
  hud.resize();
  aim();
});

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (!session || screens.name) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return;
  stage.drag(e.clientX - drag.x, e.clientY - drag.y);
  drag.x = e.clientX;
  drag.y = e.clientY;
});
const release = () => (drag = null);
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (session) stage.zoom(e.deltaY);
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- кадр

/** Водитель забыл что-то включить — подсказываем, а не оставляем гадать. */
function assist() {
  const { car } = world;
  if (!driver.gas) return;
  if (!car.engine) hud.toast('note', 'Сначала заведите двигатель', { key: KEY.engine });
  else if ((car.gear === 'P' || car.gear === 'N') && car.shift('D')) sound.play('shift');
}

function drive(dt) {
  if (!pilot && !ending) assist();
  const input = pilot ? null : driver.update(dt, world.car);
  if (ending) Object.assign(driver.input, { throttle: 0, brake: 1 });
  const steps = Math.max(1, Math.round(dt / STEP));
  for (let i = 0; i < steps; i++) world.step(dt / steps, pilot ? pilot.update(dt / steps) : input);
  if (world.exam) guide.update(world.car, world.exam);
  if (ending) {
    ending = Math.max(0, ending - dt);
    if (!ending) showResult();
  }
}

/** Мигание поворотников: полтора раза в секунду, всегда начинается со «включено». */
function blink(dt) {
  const { car } = world;
  const active = car.signal !== 0 || car.hazard;
  blinking = active ? blinking + dt : 0;
  const on = active && blinking % 0.68 < 0.36;
  if (on !== view.blink && active) sound.play(on ? 'tick' : 'tock');
  view.blink = on;
}

function advance(dt) {
  const driving = !!session && !screens.name;
  if (driving) drive(dt);
  else if (!session) world.lights.update(dt, null);
  if (driving || !session) blink(dt);
  view.back = driving && driver.is('back');
  const guided = driving && store.guide && world.exam && !ending;
  view.marks = guided ? guide.marks(world.car) : [];
  if (session) {
    if (view.mode === 'cabin') stage.insetRect = hud.mirrorRect();
    hud.update(world, { blink: view.blink, guide: store.guide && world.exam ? guide : null, steer: world.car.steer / 0.61 });
  }
  hud.root.dataset.view = view.mode;
  sound.update(dt, world.car, { driving: driving && !ending, inside: view.mode === 'cabin', alarm: world.exam?.alarm });
  stage.render(driving || !session ? dt : 0, world, view);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const real = (now - last) / 1000;
  if (!(real > 0)) return; // первый кадр бывает «раньше» запуска, а два подряд — с одним временем
  last = now;
  // Разрешение меняем до отрисовки: смена размера стирает холст, и иначе мелькнул бы пустой кадр.
  // Длинная пауза значит, что вкладку прятали, а не что компьютер не справляется.
  if (real < 0.4) stage.adapt(real);
  advance(Math.min(0.05, real));
}

// ---------------------------------------------------------------- запуск

const loading = new Loading();
ui.append(hud.root, screens.root, shade, loading.root);
voice.onReady = () => screens.refresh('menu', 'pause');
try {
  stage = new Stage(canvas);
  // без своего шрифта надписи будут системным, это не повод останавливаться
  await Promise.allSettled([
    document.fonts.load('700 40px "Sofia Sans Condensed Variable"', 'СТАРТ 12 KZ'),
    document.fonts.load('400 16px "Sofia Sans Variable"', 'Упражнение 1'),
  ]);
  await stage.load((share) => loading.progress(share));
  app.menu();
  stage.snap = true;
  requestAnimationFrame(frame);
  loading.finish();
} catch (error) {
  console.error(error);
  loading.fail(!!stage);
}

if (import.meta.env.DEV) window.__t = { app, act, advance, drive, driver, guide, hud, screens, sound, stage, store, view, world, voice, session: () => session };
