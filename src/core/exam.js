// Экзамен: десять упражнений категории B и баллы из контрольных таблиц
// (приказ МВД РК № 862, приложение 5). «Сдал» — не больше 99 баллов.

import { CAR, NOSE, RULES } from './config.js';
import { crossed, distToPolyline } from './geom.js';
import {
  ALARM, APPROACHES, CONTROL, CONTROL_TOUCH, CROSS, EXERCISES, FINISH, GATES, HILL, LEGS, PARK, RAIL, TURN, onRoad,
} from './track.js';

/** Код: [баллы, текст]. Первая цифра кода — номер контрольной таблицы. */
export const PENALTIES = {
  '1.1': [100, 'Не начали движение за 30 секунд'],
  '1.2': [25, 'Не начали движение за 20 секунд'],
  '1.3': [5, 'Не пристегнут ремень'],
  '1.4': [5, 'Линия «Старт» пересечена без левого поворотника'],
  '1.5': [5, 'Поворотник не выключен за 10 м после линии «Старт»'],
  '2.1': [25, 'Нет остановки между линией фиксации и линией «Стоп»'],
  '2.2': [25, 'На подъёме стояли меньше 3 секунд'],
  '2.3': [25, 'На подъёме стояли дольше 30 секунд'],
  '2.4': [20, 'Машина откатилась больше чем на 20 см'],
  '3.1': [25, 'Нет остановки перед пешеходным переходом'],
  '3.2': [25, 'Перед переходом стояли меньше 3 секунд'],
  '3.3': [25, 'Перед переходом стояли дольше 30 секунд'],
  '4.1': [20, 'Колесо на контрольной линии'],
  '4.2': [15, 'Повороты заняли больше 2 минут'],
  '5.1': [20, 'Задние колёса не дошли до линии фиксации'],
  '5.2': [20, 'Колесо на контрольной линии'],
  '5.3': [15, 'Разворот занял больше 2 минут'],
  '6.1': [20, 'Правые колёса не встали на линию фиксации'],
  '6.2': [20, 'Колесо на контрольной линии'],
  '6.3': [15, 'Парковка заняла больше 2 минут'],
  '7.1': [100, 'Проезд на красный'],
  '7.2': [100, 'Проезжали перекрёсток дольше 30 секунд'],
  '7.3': [20, 'Проезжали перекрёсток дольше 20 секунд'],
  '7.4': [5, 'Не включён поворотник'],
  '8.1': [25, 'Нет остановки перед линией «Стоп» у переезда'],
  '8.2': [25, 'Перед переездом стояли меньше 3 секунд'],
  '9.1': [20, 'Не остановились за 2 секунды или не включили аварийку за 3 секунды'],
  '9.2': [10, 'Начали движение с включённой аварийкой'],
  '10.1': [5, 'Перед линией «Финиш» не включён правый поворотник'],
  '11.1': [100, 'Вышло общее время'],
  '11.2': [100, 'Пропущено упражнение'],
  '11.3': [100, 'Столкновение'],
  '11.5': [5, 'Скорость выше 20 км/ч дольше 5 секунд'],
  // этих двух строк в таблицах нет, их добавил тренажёр
  '12.1': [20, 'Колесо заехало на бордюр'],
  '12.2': [100, 'Машина съехала с дороги'],
};

const step = (text, done, extra) => ({ text, done: !!done, ...extra });
const holdStep = (text, { stop, go, early, missed }) => {
  const done = go || stop?.t >= RULES.hold;
  return step(text, done, { bad: early || missed, progress: stop && !done ? stop.t / RULES.hold : undefined });
};

/**
 * Общая часть упражнений «остановиться и постоять 3 секунды»: zone — машина там, где надо стоять,
 * line — ворота, за которыми останавливаться поздно. Остановился рано и подъехал ближе — не ошибка,
 * отсчёт просто начинается заново.
 */
function holding(x, dt, zone, line, codes) {
  const { st, car } = x;
  if (st.go || st.missed || st.early) return;
  if (st.stop) {
    st.stop.t += dt;
    if (codes.late && st.stop.t > RULES.holdMax && !st.late) {
      st.late = true;
      x.fine(codes.late);
    }
    if (Math.abs(car.travel - st.stop.at) > 0.15) {
      if (st.stop.t >= RULES.hold) st.go = true;
      else st.stop = null;
      st.short = !st.go;
    }
  } else if (x.still && zone) st.stop = { t: 0, at: car.travel };
  if (st.go || !x.pass(line)) return;
  if (st.stop?.t >= RULES.hold) st.go = true;
  else if (st.stop || st.short) {
    st.early = true;
    x.fine(codes.early);
  } else {
    st.missed = true;
    x.fine(codes.none);
  }
}

/** Общая часть упражнений с контрольными линиями и двумя минутами. */
function manoeuvre(x, dt, lineCode, timeCode) {
  const { st } = x;
  st.t = (st.t || 0) + dt;
  if (st.t > RULES.manoeuvreTime && !st.slow) {
    st.slow = true;
    x.fine(timeCode);
  }
  const lines = CONTROL[x.current];
  const touching = x.wheels.some((w) => !onRoad(w) || lines.some((l) => distToPolyline(w, l) < CONTROL_TOUCH));
  if (touching) {
    if (!st.touching) x.fine(lineCode);
    st.touching = true;
    st.clear = 0;
  } else if (st.touching) {
    st.clear += dt;
    if (st.clear > 0.6) st.touching = false;
  }
}

const EX = {
  1: {
    gate: null,
    begin(x) {
      x.startSignal = false;
      x.st = { ready: 0, t: 0 };
    },
    update(x, dt) {
      const { st, car } = x;
      if (!x.startSignal) {
        st.ready = car.engine && car.signal === -1 ? st.ready + dt : 0;
        if (st.ready > 1.4 || Math.abs(car.travel) > 0.4) {
          x.startSignal = true;
          x.emit('start');
        }
        return;
      }
      if (!st.moved) {
        st.t += dt;
        if (Math.abs(car.v) > 0.3) {
          st.moved = true;
          if (!car.belt) x.fine('1.3');
        } else if (st.t > RULES.startFail && !st.over) {
          st.over = true;
          x.fine('1.1');
        } else if (st.t > RULES.startWarn && !st.warned) {
          st.warned = true;
          x.fine('1.2');
        }
      }
      if (st.line == null && x.pass('startLine')) {
        st.line = car.travel;
        st.signal = car.signal === -1;
        if (!st.signal) x.fine('1.4');
      }
      if (st.line != null) {
        if (car.signal !== -1) st.off = true;
        if (car.travel - st.line >= RULES.signalOffWithin) {
          if (st.signal && !st.off) x.fine('1.5');
          x.finish();
        }
      }
    },
    steps: ({ st, car, startSignal }) => [
      step('Пристегните ремень', car.belt, { key: 'belt' }),
      step('Заведите двигатель', car.engine, { key: 'engine' }),
      step('Включите левый поворотник', startSignal, { key: 'left' }),
      step('По зелёному сигналу начните движение', st.moved, { key: 'gas' }),
      step('Выключите поворотник сразу за линией «Старт»', st.line != null && st.off, { key: 'left' }),
    ],
  },

  2: {
    gate: 'hillIn',
    update(x, dt) {
      const { st, car } = x;
      holding(x, dt, x.nose.x >= HILL.stopFrom && x.tail.x <= HILL.fixFrom, 'hillStop', { none: '2.1', early: '2.2', late: '2.3' });
      if (st.stop) st.far ??= st.stop.at;
      if (st.far != null && !st.rolled && x.tail.x > HILL.top) {
        st.far = Math.max(st.far, car.travel);
        if (st.far - car.travel > RULES.rollback) {
          st.rolled = true;
          x.fine('2.4');
        }
      }
      if (x.leave('hillOut')) x.finish();
    },
    steps: ({ st }) => [
      step('Остановитесь на подъёме перед линией «Стоп»', st.stop || st.go || st.early, { bad: st.missed }),
      holdStep('Стойте 3 секунды', st),
      step('Троньтесь без отката и спуститесь', st.go && !st.rolled, { bad: st.rolled }),
    ],
  },

  3: {
    gate: 'crossIn3',
    update(x, dt) {
      const { st, nose } = x;
      if (!st.entered) {
        if (x.pass('crossStop3')) st.entered = true;
        return;
      }
      if (nose.y > CROSS.light || nose.x > CROSS.light) return x.skip();
      const near = nose.x >= -CROSS.zebraFrom && nose.x < -CROSS.zebraFrom + 6;
      holding(x, dt, near, 'zebra3', { none: '3.1', early: '3.2', late: '3.3' });
      if (x.pass('crossOut3')) x.finish();
    },
    steps: ({ st }) => [
      step('Дождитесь зелёного и поверните налево', st.entered, { key: 'left' }),
      step('Остановитесь перед «зеброй»', st.stop || st.go || st.early, { bad: st.missed }),
      holdStep('Стойте 3 секунды, пропустите пешехода', st),
    ],
  },

  4: {
    gate: 'turnsIn',
    update(x, dt) {
      const { st, nose } = x;
      manoeuvre(x, dt, '4.1', '4.2');
      if (nose.y > 9) st.one = true;
      if (st.one && nose.x < -40) st.two = true;
      if (st.two && nose.y < 22) st.three = true;
      if (x.leave('turnsOut')) x.finish();
    },
    steps: ({ st }) => [
      step('Поверните направо', st.one, { key: 'right' }),
      step('Поверните налево', st.two, { key: 'left' }),
      step('Ещё раз налево', st.three, { key: 'left' }),
      step('Не наезжайте колёсами на жёлтые линии', false, { note: true }),
    ],
  },

  5: {
    gate: 'bayIn',
    update(x, dt) {
      const { st, car, wheels, nose } = x;
      manoeuvre(x, dt, '5.2', '5.3');
      if (nose.y < -21.5) st.deep = true;
      if (car.gear === 'R' && car.v < -0.1) st.back = true;
      const [, , rl, rr] = wheels;
      const inBay = (w) => w.x >= TURN.fixFrom && w.y < TURN.bayTop && w.y > TURN.bayBottom;
      if (x.still && inBay(rl) && inBay(rr)) st.parked = true;
      if (x.leave('bayOut')) {
        if (!st.parked) x.fine('5.1');
        x.finish();
      }
    },
    steps: ({ st }) => [
      step('Проезжайте вперёд мимо кармана слева', st.deep || st.parked),
      step('Задним ходом заезжайте в карман', st.parked, { key: 'reverse' }),
      step('Остановитесь, когда задние колёса на белой линии', st.parked),
      step('Выезжайте обратно направо', false, { key: 'forward' }),
    ],
  },

  6: {
    gate: 'parkIn',
    update(x, dt) {
      const { st, wheels, nose } = x;
      manoeuvre(x, dt, '6.2', '6.3');
      if (nose.x > PARK.to + 1) st.beside = true;
      const [, fr, , rr] = wheels;
      const onStrip = (w) => w.y > PARK.fixOuter - 0.04 && w.y < PARK.fixInner + 0.04 && w.x > PARK.from && w.x < PARK.to;
      if (x.still && onStrip(fr) && onStrip(rr)) st.parked = true;
      if (x.leave('parkOut')) {
        if (!st.parked) x.fine('6.1');
        x.finish();
      }
    },
    steps: ({ st }) => [
      step('Проезжайте чуть дальше кармана справа', st.beside || st.parked),
      step('Задним ходом заезжайте в карман', st.parked, { key: 'reverse' }),
      step('Остановитесь правыми колёсами на белой полосе', st.parked),
      step('Выезжайте вперёд', false, { key: 'forward' }),
    ],
  },

  7: {
    gate: 'crossIn7',
    begin(x) {
      x.st = { green: 0 };
    },
    update(x, dt) {
      const { st, car, nose } = x;
      if (!st.entered) {
        if (x.lights.isGreen('ew') && -CROSS.stopTo - nose.x < 10) st.green += dt;
        if (x.pass('crossStop7')) {
          st.entered = true;
          if (car.signal !== -1) x.fine('7.4');
        }
      } else {
        st.green += dt;
        if (nose.x > CROSS.light || nose.y < -CROSS.light) return x.skip();
      }
      if (st.green > RULES.crossingFail && !st.over) {
        st.over = true;
        x.fine('7.2');
      } else if (st.green > RULES.crossingWarn && !st.warned) {
        st.warned = true;
        x.fine('7.3');
      }
      if (st.entered && x.leave('crossOut7')) x.finish();
    },
    steps: ({ st, car }) => [
      step('Включите левый поворотник', st.entered || car.signal === -1, { key: 'left' }),
      step('Дождитесь зелёного', st.entered),
      step('Поверните налево за 20 секунд', false),
    ],
  },

  8: {
    gate: 'railIn',
    update(x, dt) {
      const { nose } = x;
      holding(x, dt, nose.x <= RAIL.stop && nose.x > RAIL.stop - 5, 'railStop', { none: '8.1', early: '8.2' });
      if (x.pass('railOut')) x.finish();
    },
    steps: ({ st }) => [
      step('Остановитесь перед линией «Стоп»', st.stop || st.go || st.early, { bad: st.missed }),
      holdStep('Стойте 3 секунды', st),
      step('Переезжайте пути', false),
    ],
  },

  9: {
    gate: 'alarmIn',
    begin(x) {
      x.st = { at: ALARM.from + (ALARM.to - ALARM.from) * x.random(), phase: 0 };
    },
    update(x, dt) {
      const { st, car, nose } = x;
      const speed = Math.abs(car.v);
      const failOnce = () => {
        if (st.failed) return;
        st.failed = true;
        x.fine('9.1');
      };
      if (st.phase === 0) {
        if (nose.x < st.at) return;
        st.phase = 1;
        st.t = 0;
        x.alarm = true;
        x.emit('alarm');
      } else if (st.phase === 1) {
        st.t += dt;
        if (st.stopT == null) {
          if (speed < 0.05) st.stopT = st.t;
          else if (st.t > RULES.emergencyStop) failOnce();
        }
        if (st.stopT != null && st.hazardT == null) {
          if (car.hazard) st.hazardT = st.t;
          else if (st.t - st.stopT > RULES.emergencyHazard) failOnce();
        }
        if (x.pass('alarmOut')) {
          // проехал упражнение, не дождавшись конца сигнала
          if (st.hazardT == null) failOnce();
          if (car.hazard) x.fine('9.2');
          x.alarm = false;
          return x.finish();
        }
        const settled = st.hazardT != null && st.t - Math.max(st.hazardT, st.stopT) > 2.2;
        if (settled || st.t > 9) {
          st.phase = 2;
          st.at = car.travel;
          x.alarm = false;
          x.emit('alarmOff');
        }
      } else if (car.travel - st.at > 0.2 || x.pass('alarmOut')) {
        if (car.hazard) x.fine('9.2');
        x.finish();
      }
    },
    steps: ({ st }) => [
      step('Поезжайте, пока не загорится красный сигнал', st.phase > 0),
      step('Сразу остановитесь', st.stopT != null, { bad: st.failed && st.stopT == null }),
      step('Включите аварийку', st.hazardT != null, { key: 'hazard', bad: st.failed && st.hazardT == null }),
      step('Сигнал погас: выключите аварийку и поезжайте', false, { key: 'hazard' }),
    ],
  },

  10: {
    gate: 'finishIn',
    update(x, dt) {
      const { st, car, nose, tail } = x;
      if (!st.line && x.pass('finishLine')) {
        st.line = true;
        if (car.signal !== 1) x.fine('10.1');
      }
      if (st.line && x.still && tail.y < FINISH.line) {
        st.rest = (st.rest || 0) + dt;
        if (st.rest > 0.7) x.finish();
      } else st.rest = 0;
      if (nose.y < FINISH.tooFar) x.skip();
    },
    steps: ({ st, car }) => [
      step('Включите правый поворотник до линии «Финиш»', st.line || car.signal === 1, { key: 'right' }),
      step('Пересеките линию всей машиной', st.line && st.rest > 0),
      step('Остановитесь на месте стоянки', false),
    ],
  },
};

export class Exam {
  /**
   * mode: 'exam' — весь маршрут, на 100 баллах экзамен заканчивается;
   *       'training' — одно упражнение only, баллы считаются, но не останавливают.
   */
  constructor({ mode = 'exam', only = null, lights, random = Math.random } = {}) {
    this.mode = mode;
    this.only = only;
    this.lights = lights;
    this.random = random;
    this.listeners = [];
    this.log = [];
    this.total = 0;
    this.time = 0;
    this.status = 'running'; // 'passed' | 'failed'
    this.current = null;
    this.next = only ?? 1;
    this.results = {}; // номер → 'done' | 'skipped'
    this.alarm = false;
    this.startSignal = only != null && only !== 1;
    this.over = 0;
    this.stillFor = 0;
    this.lostFor = 0;
    this.clear = 0; // сколько секунд все колёса снова на дороге
    this.st = {};
  }

  on(fn) {
    this.listeners.push(fn);
  }

  emit(type, data) {
    for (const fn of this.listeners) fn(type, data);
  }

  fine(code, note) {
    if (this.status !== 'running') return;
    const [points, text] = PENALTIES[code];
    const entry = { code, points, text: note || text, ex: this.current ?? this.next, time: this.time };
    this.log.push(entry);
    this.total += points;
    this.emit('fine', entry);
    if (this.mode === 'exam' && this.total >= RULES.failAt) this.end('failed');
  }

  end(status) {
    if (this.status !== 'running') return;
    this.status = status;
    this.alarm = false;
    this.emit('end', { status });
  }

  begin(n) {
    this.current = n;
    this.next = n + 1;
    this.st = {};
    EX[n].begin?.(this);
    this.emit('begin', { n });
  }

  /** Упражнение закончено. */
  finish() {
    const n = this.current;
    if (n == null || this.status !== 'running') return;
    this.results[n] = 'done';
    this.current = null;
    this.emit('done', { n, points: this.pointsFor(n) });
    if (this.only != null || n === EXERCISES.length) this.end(this.total < RULES.failAt ? 'passed' : 'failed');
  }

  skip(note) {
    const n = this.current ?? this.next;
    this.results[n] = 'skipped';
    this.alarm = false;
    this.fine('11.2', note);
    this.current = null;
    this.next = n + 1;
    if (this.only != null) this.end('failed');
  }

  pointsFor(n) {
    return this.log.reduce((sum, e) => (e.ex === n ? sum + e.points : sum), 0);
  }

  /** Передний бампер пересёк ворота по ходу движения. */
  pass(name) {
    const g = GATES[name];
    return crossed(this.prevNose, this.nose, g.a, g.b) === 1;
  }

  /** Задний бампер пересёк ворота: машина выехала целиком. */
  leave(name) {
    const g = GATES[name];
    return crossed(this.prevTail, this.tail, g.a, g.b) === 1;
  }

  steps() {
    return this.current ? EX[this.current].steps(this) : [];
  }

  update(dt, car) {
    this.car = car;
    this.prevNose = this.nose ?? car.nose;
    this.prevTail = this.tail ?? car.tail;
    this.nose = car.nose;
    this.tail = car.tail;
    this.wheels = car.wheels();
    this.stillFor = Math.abs(car.v) < 0.02 ? this.stillFor + dt : 0;
    this.still = this.stillFor > 0.12;
    if (this.status !== 'running') return;

    if (this.current == null && this.next === (this.only ?? 1) && Object.keys(this.results).length === 0) {
      // первое упражнение: «Старт» начинается сразу, в тренировке — по въезду в ворота
      if (this.next === 1) this.begin(1);
    }
    this.watchGates();
    if (this.startSignal) this.time += dt;
    if (this.current != null) EX[this.current].update(this, dt);
    if (this.status !== 'running') return;
    this.watchAlways(dt);
  }

  watchGates() {
    for (let n = this.next; n <= EXERCISES.length; n++) {
      if (this.only != null && n !== this.only) continue;
      const g = EX[n].gate;
      if (!g || !this.pass(g)) continue;
      if (this.current != null) this.skip();
      else if (n > this.next) this.skip();
      if (this.status === 'running') this.begin(n);
      return;
    }
  }

  watchAlways(dt) {
    const { car } = this;
    // красный сигнал
    for (const a of APPROACHES) {
      if (crossed(this.prevNose, this.nose, a.line.a, a.line.b) !== 1) continue;
      const s = this.lights.state(a.dir);
      if (s === 'red' || s === 'ready') this.fine('7.1');
    }
    // скорость
    if (car.kmh >= RULES.speedLimit + 0.5) {
      this.over += dt;
      if (this.over >= RULES.overspeedEvery) {
        this.over -= RULES.overspeedEvery;
        this.fine('11.5');
      }
    } else this.over = 0;
    // бордюр и газон; внутри упражнений 4–6 бордюр считается контрольной линией
    const off = this.wheels.filter((w) => !onRoad(w)).length;
    if (off >= 3) {
      if (!this.left) this.fine('12.2');
      this.left = true;
    } else if (off === 0) this.left = false;
    const byLines = this.current >= 4 && this.current <= 6;
    if (off) {
      if (!byLines && !this.curb && !this.left) this.fine('12.1');
      this.curb = true;
      this.clear = 0;
    } else if (this.curb && (this.clear += dt) > 0.6) this.curb = false; // колесо скользит по краю — это один наезд
    // общее время
    if (this.mode === 'exam' && this.time > RULES.totalTime) this.fine('11.1');
    this.watchRoute(dt);
  }

  /** Далеко ли машина от оставшегося маршрута. */
  watchRoute(dt) {
    this.routeCheck = (this.routeCheck || 0) + dt;
    if (this.routeCheck < 0.25) return;
    const from = this.routeCheck;
    this.routeCheck = 0;
    const c = this.car.point(CAR.length / 2 - CAR.rearOverhang);
    let best = Infinity;
    for (const leg of LEGS) best = Math.min(best, leg.path.project(c).d);
    this.lostFor = best > 8.5 ? this.lostFor + from : 0;
    if (this.lostFor > 1.5) {
      this.lostFor = 0;
      this.skip('Машина ушла с маршрута');
    }
  }

  hit(name) {
    const text = {
      walker: 'Наезд на пешехода', cone: 'Сбит конус', barrier: 'Удар о барьер эстакады', sign: 'Сбит дорожный знак',
      light: 'Удар о светофор', lamp: 'Удар о фонарь', tree: 'Удар о дерево', fence: 'Удар о забор', wagon: 'Удар о вагон',
      building: 'Удар о здание', buffer: 'Удар об упор', car: 'Удар о припаркованную машину',
    }[name];
    this.fine('11.3', text);
  }
}

export const exerciseGate = (n) => EX[n].gate;
export { NOSE };
