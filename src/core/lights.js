// Светофор перекрёстка. Если машина ждёт на красном, поперечный зелёный заканчивается раньше —
// как на перекрёстках с датчиком в асфальте, чтобы не стоять полный цикл.

const GREEN = 14;
const BLINK = 3; // последние секунды зелёного мигают
const YELLOW = 3;
const CLEAR = 2; // всем красный
const READY = 1.2; // красный с жёлтым перед зелёным

export class TrafficLight {
  constructor() {
    this.reset();
  }

  reset(dir = 'ew', t = 4) {
    this.dir = dir; // кому сейчас горит зелёный
    this.t = t;
  }

  update(dt, waiting) {
    const other = this.dir === 'ns' ? 'ew' : 'ns';
    // торопим поперечное направление, но зелёный горит не меньше 6 с
    if (waiting === other && this.t > 6 && this.t < GREEN - BLINK - 1) this.t = GREEN - BLINK - 1;
    this.t += dt;
    if (this.t >= GREEN + YELLOW + CLEAR) {
      this.t = 0;
      this.dir = other;
    }
  }

  /** Сигнал для направления: 'green' | 'blink' | 'yellow' | 'red' | 'ready' */
  state(dir) {
    if (dir === this.dir) {
      if (this.t < GREEN - BLINK) return 'green';
      if (this.t < GREEN) return 'blink';
      if (this.t < GREEN + YELLOW) return 'yellow';
      return 'red';
    }
    return this.t > GREEN + YELLOW + CLEAR - READY ? 'ready' : 'red';
  }

  isGreen(dir) {
    const s = this.state(dir);
    return s === 'green' || s === 'blink';
  }

  /** Сколько ещё гореть зелёному (0, если не зелёный). */
  greenLeft(dir) {
    return this.isGreen(dir) ? GREEN - this.t : 0;
  }
}
