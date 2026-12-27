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
    let last = null;
    let turn = 0;
    const angle = (e) => {
      const r = wheel.getBoundingClientRect();
      return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
    };
    wheel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      wheel.setPointerCapture(e.pointerId);
      last = angle(e);
      turn = -driver.input.steer * TURN;
      driver.touch.steer = driver.input.steer;
    });
    wheel.addEventListener('pointermove', (e) => {
      if (last == null) return;
      const a = angle(e);
      turn = clamp(turn + wrapAngle(a - last), -TURN, TURN);
      last = a;
      driver.touch.steer = -turn / TURN;
    });
    const drop = () => {
      last = null;
      driver.touch.steer = null;
    };
    wheel.addEventListener('pointerup', drop);
    wheel.addEventListener('pointercancel', drop);
  }

  /** Чем выше палец на педали, тем сильнее она нажата. */
  pedal(name, label) {
    const { driver } = this;
    const el = h(`div.pedal.${name}`, { role: 'img', 'aria-label': label }, h('span', label));
    let active = false;
    const press = (e) => {
      const r = el.getBoundingClientRect();
      driver.touch[name] = clamp(1.05 - (e.clientY - r.top) / r.height, 0.2, 1);
      el.style.setProperty('--push', driver.touch[name]);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      active = true;
      press(e);
    });
    el.addEventListener('pointermove', (e) => active && press(e));
    const drop = () => {
      active = false;
      driver.touch[name] = 0;
      el.style.setProperty('--push', 0);
    };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    return el;
  }

  update(steer) {
    this.wheel.style.transform = `rotate(${(-steer * TURN).toFixed(3)}rad)`;
  }
}
