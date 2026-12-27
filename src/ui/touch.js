// Руль и педали для сенсорного экрана.

import { clamp, wrapAngle } from '../core/geom.js';
import { h } from './dom.js';

const TURN = 2.4; // на сколько поворачивается экранный руль, рад

const WHEEL = `<svg viewBox="-60 -60 120 120" aria-hidden="true">
  <circle r="50" fill="none" stroke="currentColor" stroke-width="13"/>
  <path d="M-46-6Q0-20 46-6L40 14Q18 6 14 24L9 47H-9L-14 24Q-18 6-40 14Z" fill="currentColor"/>
  <path d="M0-57V-43" stroke="var(--yellow)" stroke-width="5"/>
</svg>`;

export class Touch {
  constructor(driver) {
    this.driver = driver;
    this.wheel = h('div.wheel', { html: WHEEL, role: 'img', 'aria-label': 'Руль: вращайте пальцем' });
    this.root = h('div.touch', this.wheel, h('div.pedals', this.pedal('brake', 'Тормоз'), this.pedal('gas', 'Газ')));
    this.bindWheel();
  }

  bindWheel() {
    const { wheel, driver } = this;
    let finger = null; // руль крутит тот палец, который взялся за него первым
    let last = 0;
    let turn = 0;
    const angle = (e) => {
      const r = wheel.getBoundingClientRect();
      return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
    };
    const take = (e) => {
      finger = e.pointerId;
      last = angle(e);
      turn = -driver.input.steer * TURN;
      driver.touch.steer = driver.input.steer;
    };
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      wheel.setPointerCapture(e.pointerId);
      if (finger == null) take(e);
    });
    wheel.addEventListener('pointermove', (e) => {
      if (finger == null && e.buttons && wheel.hasPointerCapture(e.pointerId)) take(e); // первый палец убрали, второй остался
      if (e.pointerId !== finger) return;
      const a = angle(e);
      turn = clamp(turn + wrapAngle(a - last), -TURN, TURN);
      last = a;
      driver.touch.steer = -turn / TURN;
    });
    const drop = (e) => {
      if (e.pointerId !== finger) return;
      finger = null;
      driver.touch.steer = null;
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) wheel.addEventListener(type, drop);
  }

  /** Чем выше палец на педали, тем сильнее она нажата. */
  pedal(name, label) {
    const { driver } = this;
    const el = h(`div.pedal.${name}`, { role: 'img', 'aria-label': label }, h('span', label));
    const fingers = new Set(); // педаль нажата, пока на ней хоть один палец
    const press = (e) => {
      const r = el.getBoundingClientRect();
      driver.touch[name] = clamp(1.05 - (e.clientY - r.top) / r.height, 0.2, 1);
      el.style.setProperty('--push', driver.touch[name]);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      fingers.add(e.pointerId);
      el.setPointerCapture(e.pointerId);
      press(e);
    });
    el.addEventListener('pointermove', (e) => fingers.has(e.pointerId) && press(e));
    const drop = (e) => {
      if (!fingers.delete(e.pointerId) || fingers.size) return;
      driver.touch[name] = 0;
      el.style.setProperty('--push', 0);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(type, drop);
    return el;
  }

  update(steer) {
    this.wheel.style.transform = `rotate(${(-steer * TURN).toFixed(3)}rad)`;
  }
}
