// Экран во время езды: щит упражнения, баллы, план, приборы и сообщения.

import { RULES } from '../core/config.js';
import { EXERCISES } from '../core/track.js';
import { clock, h, icon, lazy, points } from './dom.js';
import { Minimap } from './minimap.js';
import { KEY } from './texts.js';
import { Touch } from './touch.js';

const title = (n) => EXERCISES[n - 1].title;

export class Hud {
  /** act(name) — действие водителя: ремень, передача, поворотник и так далее. */
  constructor({ act, driver, pause }) {
    this.act = act;
    this.map = new Minimap();
    this.touch = new Touch(driver);

    this.number = h('b');
    this.title = h('span');
    this.steps = h('ol.steps');
    this.board = h('section.board', { 'aria-label': 'Упражнение' }, h('h2', this.number, this.title), this.steps);

    this.route = h('ol.route', { 'aria-label': 'Ход экзамена' }, EXERCISES.map(({ n, title: t }) => h('li', { title: `${n}. ${t}` }, String(n))));

    this.total = h('b', '0');
    this.totalWord = h('span');
    this.bar = h('i');
    this.score = h('div.points', this.total, this.totalWord, h('div.bar', this.bar));
    this.clock = h('div.clock');
    this.demo = h('div.demo', 'Едет автопилот');
    this.top = h('div.top', this.demo, this.score, this.clock, h('button.pause', { type: 'button', 'aria-label': 'Пауза', onclick: pause }, icon('pause')));

    this.toasts = h('div.toasts', { role: 'status' });
    this.alarm = h('div.alarm', { role: 'alert', hidden: true }, h('b', 'Аварийная остановка'), h('span', 'Тормоз, потом аварийка'));
    this.mirror = h('div.mirror', { 'aria-hidden': 'true' });
    this.buildDash();

    this.root = h('div.hud', { hidden: true }, this.board, this.route, this.top, this.mirror, this.toasts, this.alarm, this.map.canvas, this.dash, this.touch.root);
    window.addEventListener('resize', () => this.resize());
    this.bind();
  }

  buildDash() {
    const tell = (name, label, key) =>
      h(`button.tell.${name}`, { type: 'button', tabindex: -1, 'aria-label': label, title: label, onclick: (e) => this.press(e, name) }, icon(name), key && h('kbd', key));
    const gear = (g, action, label, key) =>
      h('button', { type: 'button', tabindex: -1, 'aria-label': label, title: label, onclick: (e) => this.press(e, action) }, g, h('kbd', key ?? ''));
    this.tells = {
      left: tell('left', 'Левый поворотник', KEY.left),
      right: tell('right', 'Правый поворотник', KEY.right),
      hazard: tell('hazard', 'Аварийка', KEY.hazard),
      belt: tell('belt', 'Ремень', KEY.belt),
      engine: tell('engine', 'Двигатель', KEY.engine),
      handbrake: tell('handbrake', 'Ручник', KEY.handbrake),
      camera: tell('camera', 'Сменить вид', KEY.camera),
    };
    this.gears = {
      P: gear('P', 'park', 'Парковка'),
      R: gear('R', 'reverse', 'Задний ход', KEY.reverse),
      N: gear('N', 'neutral', 'Нейтраль'),
      D: gear('D', 'forward', 'Вперёд', KEY.forward),
    };
    this.kmh = h('b', '0');
    this.speed = h('div.speed', this.kmh, h('span', 'км/ч'));
    this.limit = h('i.limit', { 'aria-label': 'Не больше 20 км/ч' }, String(RULES.speedLimit));
    const { left, right, belt, engine, hazard, handbrake, camera } = this.tells;
    this.dash = h('div.dash', h('div.signals', left, h('div.gauge', this.speed, this.limit), right), h('div.gears', { role: 'group', 'aria-label': 'Коробка передач' }, Object.values(this.gears)), h('div.tells', belt, engine, hazard, handbrake, camera));
  }

  press(event, name) {
    event.currentTarget.blur(); // иначе пробел потом нажмёт эту кнопку ещё раз
    this.act(name);
  }

  /** Страница меняется, только когда изменилось значение. */
  bind() {
    const flag = (el, name) => lazy((on) => el.classList.toggle(name, on));
    const word = (el) => lazy((text) => (el.textContent = text));
    const { tells, gears } = this;
    this.set = {
      number: word(this.number),
      title: word(this.title),
      total: word(this.total),
      totalWord: word(this.totalWord),
      clock: word(this.clock),
      late: flag(this.clock, 'late'),
      bar: lazy((share) => (this.bar.style.transform = `scaleX(${share})`)),
      scoreLevel: lazy((level) => (this.score.dataset.level = level)),
      kmh: word(this.kmh),
      fast: flag(this.dash, 'fast'),
      left: flag(tells.left, 'on'),
      right: flag(tells.right, 'on'),
      hazard: flag(tells.hazard, 'on'),
      belt: flag(tells.belt, 'warn'),
      engine: flag(tells.engine, 'warn'),
      handbrake: flag(tells.handbrake, 'on'),
      gear: lazy((g) => Object.entries(gears).forEach(([name, el]) => el.classList.toggle('on', name === g))),
      alarm: lazy((on) => (this.alarm.hidden = !on)),
      steps: lazy((json) => this.drawSteps(JSON.parse(json))),
      route: lazy((states) => states.split(' ').forEach((s, i) => (this.route.children[i].className = s))),
    };
  }

  open({ mode, demo }) {
    this.root.hidden = false;
    this.root.dataset.mode = mode;
    this.root.classList.toggle('showing', !!demo);
    this.toasts.replaceChildren();
    this.resize();
  }

  close() {
    this.root.hidden = true;
  }

  resize() {
    if (this.root.hidden) return;
    this.map.resize();
  }

  /** Где на экране место для правого зеркала. */
  mirrorRect() {
    const r = this.mirror.getBoundingClientRect();
    return r.width ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  }

  drawSteps(steps) {
    const now = steps.findIndex((s) => !s.done && !s.note && !s.bad);
    this.steps.replaceChildren(...steps.map((s, i) => {
      const state = s.done ? 'done' : s.bad ? 'bad' : s.note ? 'note' : i === now ? 'now' : '';
      return h(`li${state && `.${state}`}`,
        h('i.mark', s.done ? icon('check') : s.bad ? icon('cross') : null),
        h('span', s.text),
        s.key && i === now && h('kbd', KEY[s.key]),
        s.progress != null && h('div.hold', { style: `--done:${s.progress}` }));
    }));
  }

  update(world, { blink, guide, steer }) {
    const { car, exam } = world;
    const { set } = this;

    if (exam) {
      const n = exam.current ?? Math.min(exam.next, EXERCISES.length);
      const way = guide ? 'Поезжайте по стрелкам к началу упражнения' : 'Поезжайте к началу упражнения, оно отмечено на плане';
      const steps = exam.current ? exam.steps() : [{ text: way }];
      // после финиша на щите остаются последние выполненные шаги
      if (exam.status === 'running') {
        set.number(String(n));
        set.title(title(n));
        // десятых долей секунды для полоски ожидания достаточно
        set.steps(JSON.stringify(steps.map((s) => (s.progress == null ? s : { ...s, progress: Math.round(s.progress * 30) / 30 }))));
      }
      set.total(String(exam.total));
      set.totalWord(`${points(exam.total).split(' ')[1]} из ${RULES.failAt}`);
      set.bar(Math.min(1, exam.total / RULES.failAt));
      set.scoreLevel(exam.total === 0 ? 'clean' : exam.total < 60 ? 'some' : 'many');
      set.alarm(exam.alarm);
      if (exam.mode === 'exam') {
        const left = Math.max(0, RULES.totalTime - exam.time);
        set.clock(clock(left));
        set.late(left < 60);
        set.route(EXERCISES.map((e) => {
          if (e.n === (exam.current ?? exam.next)) return 'now';
          if (exam.results[e.n] === 'skipped') return 'fault';
          if (exam.results[e.n]) return exam.pointsFor(e.n) ? 'fined' : 'clean';
          return 'ahead';
        }).join(' '));
      }
    } else set.alarm(false);

    set.kmh(String(Math.round(car.kmh)));
    set.fast(car.kmh > RULES.speedLimit + 0.5);
    set.left(blink && (car.signal === -1 || car.hazard));
    set.right(blink && (car.signal === 1 || car.hazard));
    set.hazard(car.hazard);
    set.belt(!car.belt);
    set.engine(!car.engine);
    set.handbrake(car.handbrake);
    set.gear(car.gear);
    this.map.draw(car, exam, guide);
    this.touch.update(steer);
  }

  /** kind: fine — штраф, good — похвала, note — подсказка */
  toast(kind, text, { value, key } = {}) {
    // одинаковую подсказку не повторяем, пока висит прежняя
    if (kind === 'note' && [...this.toasts.children].some((t) => t.dataset.text === text)) return;
    const el = h(`div.toast.${kind}`, { 'data-text': text }, value != null && h('b', value), h('span', text), key && h('kbd', key));
    this.toasts.prepend(el);
    while (this.toasts.children.length > 3) this.toasts.lastChild.remove();
    setTimeout(() => {
      el.classList.add('gone');
      setTimeout(() => el.remove(), 250);
    }, kind === 'fine' ? 5200 : 3200);
  }
}
