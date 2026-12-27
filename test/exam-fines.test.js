import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PENALTIES } from '../src/core/exam.js';
import { drive, train } from './drive.js';

const cases = [
  ['ремень не пристёгнут', 1, { belt: false }, ['1.3']],
  ['старт через 22 с', 1, { startDelay: 26 }, ['1.2']],
  ['старт через 35 с', 1, { startDelay: 39 }, ['1.2', '1.1']],
  ['поворотник выключен до линии «Старт»', 1, { signalBeforeLine: false }, ['1.4']],
  ['поворотник не выключен после линии', 1, { signalOff: false }, ['1.5']],
  ['подъём без остановки', 2, { hold: { hill: 0 } }, ['2.1']],
  ['на подъёме 1 секунда', 2, { hold: { hill: 1 } }, ['2.2']],
  ['на подъёме 33 секунды', 2, { hold: { hill: 33 } }, ['2.3']],
  ['откат на подъёме', 2, { roll: 1.4 }, ['2.4']],
  ['переход без остановки', 3, { hold: { zebra: 0 } }, ['3.1']],
  ['перед переходом 33 секунды', 3, { hold: { zebra: 33 } }, ['3.3']],
  ['перекрёсток без поворотника', 7, { signals: false }, ['7.4']],
  ['переезд без остановки', 8, { hold: { rail: 0 } }, ['8.1']],
  ['перед переездом 1 секунда', 8, { hold: { rail: 1 } }, ['8.2']],
  ['аварийный сигнал пропущен', 9, { alarm: false }, ['9.1']],
  ['аварийка не выключена', 9, { hazardOff: false }, ['9.2']],
  ['финиш без поворотника', 10, { signals: false }, ['10.1']],
];

for (const [name, n, habits, codes] of cases) {
  test(name, () => {
    assert.deepEqual(train(n, habits).codes, codes);
  });
}

test('уехал с включённой аварийкой, не дождавшись конца сигнала, — 10 баллов', () => {
  let gone = false;
  const { codes } = train(9, {}, {
    limit: 60,
    each: (w, pilot, input) => {
      gone ||= w.car.hazard;
      if (gone) pilot.update = () => Object.assign(input, { throttle: 0.7, brake: 0, steer: 0 });
    },
  });
  assert.deepEqual(codes, ['9.2']);
});

test('на красный — 100 баллов, экзамен окончен', () => {
  // держим поперечному направлению зелёный
  const { exam, codes } = drive({}, { redLight: true }, { each: (w) => w.exam.current === 3 && !w.exam.st.entered && w.lights.reset('ew', 2) });
  assert.equal(codes.at(-1), '7.1');
  assert.equal(exam.status, 'failed');
});

test('быстрее 20 км/ч — 5 баллов за каждые 5 секунд', () => {
  const { codes } = train(1, { speed: 7 }, { limit: 5 });
  assert.deepEqual(codes, []); // первые секунды баллов ещё нет
  const fast = drive({}, { speed: 9 }, { limit: 22 });
  assert.ok(fast.codes.filter((c) => c === '11.5').length >= 1, fast.codes.join());
});

test('наезд на пешехода — 100 баллов', () => {
  const { exam } = train(3, { hold: { zebra: 0 } }, {
    each: (w) => {
      // пешеход выходит прямо перед машиной
      if (w.exam.st.entered && w.car.nose.x > -14 && w.car.nose.x < -11.5) Object.assign(w.walker, { y: 1.75, walking: true, pace: 0 });
    },
  });
  assert.ok(exam.log.some((e) => e.code === '11.3' && e.text === 'Наезд на пешехода'));
});

test('съехал на газон — 20 баллов за бордюр и 100 за съезд', () => {
  const { exam, codes } = drive({}, {}, {
    limit: 120,
    each: (w, pilot, input) => {
      // после старта на перекрёстке с восточной дорогой уходим прямо по газону
      if (w.car.y < 6 && w.car.y > -30) input.steer = 0.8;
    },
  });
  assert.deepEqual(codes, ['12.1', '12.2']);
  assert.equal(exam.status, 'failed');
});

test('проехал мимо поворота — упражнение пропущено, 100 баллов', () => {
  const { exam, codes } = drive({}, {}, {
    limit: 120,
    each: (w, pilot, input) => {
      // на светофоре вместо поворота налево едем прямо
      if (w.exam.current === 3 && w.exam.st.entered) Object.assign(input, { throttle: 0.2, brake: 0, steer: (Math.PI / 2 - w.car.angle) * 2 - (1.75 - w.car.x) * 0.3 });
    },
  });
  assert.deepEqual(codes, ['11.2']);
  assert.equal(exam.status, 'failed');
});

// Водитель доехал до кармана, но заезжать не стал: остановился и сдал назад к выезду.
const backOut = (n, turnBack) => (w, pilot, input) => {
  if (w.exam.current !== n || !(pilot.back ||= turnBack(w.car))) return;
  pilot.update = () => input; // дальше ведёт тест, а не автопилот
  Object.assign(input, { throttle: 0, brake: 1, steer: 0 });
  if (w.car.gear !== 'R') w.car.shift('R');
  else input.brake = 0;
};

test('в карман не заехали — 20 баллов', () => {
  const { codes } = train(5, {}, { each: backOut(5, (car) => car.nose.y < -17), limit: 60 });
  assert.deepEqual(codes, ['5.1']);
});

test('параллельная парковка пропущена — 20 баллов', () => {
  const { codes } = train(6, {}, {
    each: (w, pilot, input) => {
      // едем прямо по полосе мимо кармана
      Object.assign(input, { throttle: 0.1, brake: 0, steer: -(w.car.angle * 2 + (w.car.y + 1.75) * 0.5) });
      if (w.car.gear !== 'D') w.car.gear = 'D';
    },
    limit: 60,
  });
  assert.deepEqual(codes, ['6.1']);
});

test('колесо на жёлтой линии — 20 баллов', () => {
  const { codes } = train(4, {}, {
    // первый поворот режем по бордюру
    each: (w, pilot, input) => w.car.x < -21.5 && w.car.y < 9 && (input.steer = -1),
    limit: 20,
  });
  assert.equal(codes[0], '4.1');
});

// Держать машину на тормозе, пока выполняется условие.
const freeze = (when) => (w, pilot, input) => {
  if (when(w)) Object.assign(input, { throttle: 0, brake: 1 });
};

test('перед переходом 1 секунда — 25 баллов', () => {
  const { codes } = train(3, { hold: { zebra: 1 } }, {
    // пешеход не мешает: проверяем только время остановки
    each: (w) => Object.assign(w.walker, { walking: false }),
  });
  assert.deepEqual(codes, ['3.2']);
});

for (const [name, n, code] of [['повороты', 4, '4.2'], ['разворот', 5, '5.3'], ['параллельная парковка', 6, '6.3']]) {
  test(`${name} дольше двух минут — 15 баллов`, () => {
    const { codes } = train(n, {}, { each: freeze((w) => w.exam.current === n && w.exam.st.t < 121) });
    assert.deepEqual(codes, [code]);
  });
}

test('перекрёсток дольше 20 секунд — 20 баллов, дольше 30 — ещё 100', () => {
  const stay = (sec) => train(7, {}, {
    each: (w, pilot, input) => {
      const { st } = w.exam;
      if (w.exam.current !== 7 || st.entered || st.gone) return;
      // стоим у линии «Стоп», хотя горит зелёный; потом сразу едем на свежий зелёный
      if (st.green > sec) {
        st.gone = true;
        w.lights.reset('ew', 1);
      } else if (w.car.nose.x > -20) Object.assign(input, { throttle: 0, brake: 1 });
    },
  }).codes;
  assert.deepEqual(stay(16), ['7.3']); // ещё секунд восемь занимает сам поворот
  assert.deepEqual(stay(31), ['7.3', '7.2']);
});

test('вышло общее время — экзамен окончен', () => {
  const { exam, codes } = drive({}, {}, { limit: 800, each: freeze((w) => w.exam.current == null && w.exam.next === 2) });
  assert.deepEqual(codes, ['11.1']);
  assert.equal(exam.status, 'failed');
});

test('в кармане задели линию — 20 баллов', () => {
  for (const [n, code] of [[5, '5.2'], [6, '6.2']]) {
    const { codes } = train(n, {}, {
      limit: 60,
      // задним ходом крутим руль не в ту сторону: машина уходит на линию
      each: (w, pilot, input) => w.exam.current === n && w.car.gear === 'R' && (input.steer *= -1),
    });
    assert.equal(codes[0], code);
  }
});

test('у каждого штрафа есть баллы и текст', () => {
  for (const [code, [points, text]] of Object.entries(PENALTIES)) {
    assert.ok([5, 10, 15, 20, 25, 100].includes(points), code);
    assert.ok(text.length > 5, code);
  }
});
