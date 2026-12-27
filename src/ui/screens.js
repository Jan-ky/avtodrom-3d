// Экраны поверх площадки: меню, тренировка, управление, пауза, результат.

import { RULES } from '../core/config.js';
import { EXERCISES } from '../core/track.js';
import { clock, h, icon, points } from './dom.js';
import { ABOUT, CONTROLS, TOUCH_CONTROLS } from './texts.js';

const button = (cls, text, onclick, props) => h(`button.${cls}`, { type: 'button', onclick, ...props }, text);
const exercise = (n) => EXERCISES[n - 1];

/** Переключатель: звук, голос, стрелки. */
function toggle(app, name, label) {
  const el = h('button.toggle', { type: 'button', 'aria-pressed': String(app.store[name]) }, icon(name), label);
  el.addEventListener('click', () => {
    app.toggle(name);
    el.setAttribute('aria-pressed', String(app.store[name]));
  });
  return el;
}

const toggles = (app, withGuide) => [
  toggle(app, 'sound', 'Звук'),
  app.voiceReady() && toggle(app, 'voice', 'Инструктор'),
  withGuide && toggle(app, 'guide', 'Стрелки'),
];

function menu(app) {
  const plate = (color, name, about, onclick) => h(`button.plate.${color}`, { type: 'button', onclick }, h('b', name), h('span', about));
  const best = app.store.exam;
  const exam = !best ? '10 упражнений подряд, 12 минут' : best.passed ? `Лучший результат: сдан, ${points(best.points)}` : 'Пока не сдан. Можно попробовать ещё раз';
  return h('main.menu', { 'aria-label': 'Меню' },
    h('h1', 'Автодром 3D'),
    h('p.lead', 'Экзамен на права категории B'),
    h('div.signpost',
      plate('green', 'Экзамен', exam, app.exam),
      plate('blue', 'Тренировка', 'Любое упражнение отдельно', () => app.list()),
      plate('white', 'Свободная езда', 'Без заданий и штрафов', app.free),
      h('div.tools', button('toggle', 'Управление', () => app.controls('menu')), toggles(app))));
}

/** Список упражнений: выбранное показывает камера. */
function list(app, chosen) {
  const { best } = app.store;
  const name = h('h2');
  const about = h('p');
  const result = h('p.best');
  const rows = EXERCISES.map(({ n, title }) =>
    h('button.row', { type: 'button', onclick: () => choose(n), onfocus: () => choose(n), 'aria-label': `${n}. ${title}` },
      h('b', String(n)), h('span', title), best[n] != null && h('em', best[n] ? String(best[n]) : icon('check'))));
  let now = 0;
  const choose = (n) => {
    if (n === now) return;
    now = n;
    rows.forEach((r, i) => r.setAttribute('aria-current', String(i + 1 === n)));
    name.textContent = `${n}. ${exercise(n).title}`;
    about.textContent = ABOUT[n];
    result.textContent = best[n] == null ? '' : best[n] ? `Лучший результат: ${points(best[n])}` : 'Уже получалось без ошибок';
    app.preview(n);
  };
  const el = h('main.training', { 'aria-label': 'Тренировка' },
    h('nav.list', h('h1', 'Тренировка'), h('div.rows', rows), h('div.foot', button('quiet', 'Назад', app.menu), button('quiet', 'Показать весь экзамен', app.showExam))),
    h('section.about', name, about, result,
      h('div.actions', button('main', 'Начать', () => app.train(now)), button('second', 'Показать, как надо', () => app.train(now, true)))));
  choose(chosen);
  el.focusOn = rows[chosen - 1];
  return el;
}

function controls(app, back) {
  const touch = document.body.classList.contains('touching');
  return h('div.cover', h('section.sheet.keys', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Управление' },
    h('h1', 'Управление'),
    touch
      ? h('ul.gestures', TOUCH_CONTROLS.map(([what, how]) => h('li', h('b', what), h('span', how))))
      : [h('dl', CONTROLS.map(([what, keys]) => h('div', h('dt', what), h('dd', keys.map((k) => h('kbd', k)))))),
        h('p', 'Камеру можно крутить мышью и приближать колёсиком. На телефоне руль и педали появятся на экране.')],
    h('div.actions', button('main', 'Понятно', () => app.back(back)))));
}

function pause(app, session) {
  return h('div.cover', h('section.sheet.pause-box', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Пауза' },
    h('h1', 'Пауза'),
    h('div.stack',
      button('main', 'Продолжить', app.resume),
      session.mode !== 'free' && button('second', session.mode === 'exam' ? 'Начать экзамен заново' : 'Начать упражнение заново', app.again),
      button('second', 'Управление', () => app.controls('pause')),
      button('second', session.mode === 'training' ? 'К списку упражнений' : 'Выйти в меню', app.leave)),
    h('div.toggles', toggles(app, session.mode !== 'free'))));
}

/** Экзаменационный лист: ошибки по упражнениям, сумма и печать. */
function result(app, exam) {
  const passed = exam.status === 'passed';
  const worst = EXERCISES.map(({ n }) => ({ n, sum: exam.pointsFor(n) })).sort((a, b) => b.sum - a.sum)[0];
  const rows = EXERCISES.map(({ n, title }) => {
    const errors = exam.log.filter((e) => e.ex === n);
    const reached = exam.results[n] || errors.length || n <= (exam.current ?? 0);
    return h(`tr${reached ? '' : '.missed'}`,
      h('th', { scope: 'row' }, String(n)),
      h('td', title, errors.length > 0 && h('ul', errors.map((e) => h('li', h('b', String(e.points)), h('span', e.text))))),
      h('td.sum', reached ? String(exam.pointsFor(n)) : '–'));
  });
  return h('div.cover', h('section.sheet.result', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Результат экзамена' },
    h('header',
      h('h1', passed ? 'Экзамен сдан' : 'Экзамен не сдан'),
      h('p', `Штраф: ${points(exam.total)}, допустимо до ${RULES.failAt - 1}. Время ${clock(exam.time)}.`),
      h(`div.stamp.${passed ? 'yes' : 'no'}`, { 'aria-hidden': 'true' }, passed ? 'Сдан' : 'Не сдан')),
    h('table', h('thead', h('tr', h('th', { scope: 'col' }, '№'), h('th', { scope: 'col' }, 'Упражнение'), h('th.sum', { scope: 'col' }, 'Баллы'))), h('tbody', rows)),
    h('div.actions',
      worst.sum > 0 && button('main', `Отработать «${exercise(worst.n).title}»`, () => app.train(worst.n)),
      button(worst.sum > 0 ? 'second' : 'main', 'Сдать ещё раз', app.exam),
      button('quiet', 'В меню', app.menu))));
}

/** Итог одного упражнения. */
function lesson(app, exam) {
  const n = exam.only;
  const next = EXERCISES[n];
  const clean = exam.total === 0;
  return h('div.cover', h('section.sheet.lesson', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Результат упражнения' },
    h('header',
      h('h1', `${n}. ${exercise(n).title}`),
      h('p', clean ? 'Все требования выполнены.' : `На экзамене это стоило бы ${points(exam.total)} из ${RULES.failAt - 1} допустимых.`),
      clean && h('div.stamp.yes', { 'aria-hidden': 'true' }, 'Без ошибок')),
    !clean && h('ul.errors', exam.log.map((e) => h('li', h('b', String(e.points)), h('span', e.text)))),
    h('div.actions',
      clean && next && button('main', `Дальше: ${next.title}`, () => app.train(next.n)),
      button(clean && next ? 'second' : 'main', 'Ещё раз', () => app.train(n)),
      !clean && button('second', 'Показать, как надо', () => app.train(n, true)),
      button('quiet', 'К списку', () => app.list(n)))));
}

/** Показ закончился — теперь очередь ученика. */
function turn(app, { mode, only }) {
  const exam = mode === 'exam';
  return h('div.cover', h('section.sheet.lesson', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Теперь вы' },
    h('h1', 'Теперь вы'),
    h('p', exam ? 'Так выглядит экзамен без единого штрафного балла.' : ABOUT[only]),
    h('div.actions',
      button('main', 'Попробовать', exam ? app.exam : () => app.train(only)),
      button('second', 'Показать ещё раз', exam ? app.showExam : () => app.train(only, true)),
      button('quiet', 'К списку', () => app.list(only ?? 1)))));
}

const BUILD = { menu, list, controls, pause, result, lesson, turn };

export class Screens {
  constructor(app) {
    this.app = app;
    this.root = h('div.screens');
    this.name = null;
    this.pressed = new Set(); // клавиши, нажатые уже на этом экране
  }

  open(name, data) {
    const el = BUILD[name](this.app, data);
    this.root.replaceChildren(el);
    this.root.dataset.name = this.name = name;
    this.data = data;
    this.pressed.clear();
    // в меню рамку выбора не показываем, пока игрок сам не взялся за клавиатуру
    if (name !== 'menu') (el.focusOn ?? el.querySelector('button'))?.focus({ preventScroll: true });
  }

  close() {
    this.root.replaceChildren();
    this.name = null;
  }

  /** Перерисовать экран, если он открыт: появилась новая настройка. */
  refresh(...names) {
    if (names.includes(this.name)) this.open(this.name, this.data);
  }

  /**
   * Клавишу держали ещё за рулём, когда экран открылся: ручник (пробел) не должен нажать здесь кнопку,
   * а стрелка — увести выбор. Такая клавиша заработает, когда её отпустят и нажмут снова.
   */
  stale(event) {
    if (event.type === 'keydown' && !event.repeat) this.pressed.add(event.code);
    return !this.pressed.has(event.code);
  }

  /** Стрелки переходят по кнопкам, как в обычных играх. */
  key(event) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.code];
    if (!step) return;
    const all = [...this.root.querySelectorAll('button')].filter((b) => b.offsetParent);
    const next = all[all.indexOf(document.activeElement) + step] ?? all[step > 0 ? 0 : all.length - 1];
    event.preventDefault();
    next?.focus();
  }
}

/** Заставка: белая прерывистая линия «наносится», пока грузится площадка. */
export class Loading {
  constructor() {
    this.dashes = Array.from({ length: 12 }, () => h('i'));
    this.note = h('p', 'Готовим площадку');
    this.root = h('div.loading', h('b', 'Автодром 3D'), h('div.dashes', { 'aria-hidden': 'true' }, this.dashes), this.note);
  }

  progress(share) {
    this.dashes.forEach((d, i) => d.classList.toggle('on', i < share * this.dashes.length));
  }

  /** offline — видеокарта в порядке, но не скачались файлы площадки. */
  fail(offline) {
    this.root.classList.add('failed');
    this.note.textContent = offline
      ? 'Не получилось скачать площадку. Проверьте интернет и обновите страницу.'
      : 'Не получилось запустить 3D. Включите в браузере аппаратное ускорение и обновите страницу или откройте автодром в Chrome, Edge или Firefox.';
  }

  finish() {
    this.root.classList.add('gone');
    setTimeout(() => this.root.remove(), 500);
  }
}
