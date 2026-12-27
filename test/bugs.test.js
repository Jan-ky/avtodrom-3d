// Ошибки, которые уже были в игре: каждая проверка здесь когда-то не проходила.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Driver } from '../src/app/driver.js';
import { Car } from '../src/core/car.js';
import { Guide } from '../src/core/guide.js';
import { CROSS, HILL, LEGS, LOT, RAIL } from '../src/core/track.js';
import { World } from '../src/core/world.js';
import { drive, DT, seeded, train } from './drive.js';

const pedals = (o = {}) => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...o });
const put = (world, mode, only, place) => {
  world.start({ mode, only, random: seeded(7) });
  Object.assign(world.car, place);
  world.exam?.update(0, world.car);
  world.exam?.update(0, world.car);
  return world;
};

// ---------------------------------------------------------------- правила

/** Водитель останавливается раньше, чем нужно, на sec секунд, а потом подъезжает к линии. */
const early = (zone, sec) => {
  let t = 0;
  return (w, pilot, input) => {
    if (!zone(w) || t > sec) return;
    Object.assign(input, { throttle: 0, brake: 1 });
    if (w.car.v === 0) t += DT;
  };
};

for (const [name, n, zone] of [
  ['на подъёме', 2, (w) => w.car.nose.x < HILL.stopFrom + 3],
  ['перед «зеброй»', 3, (w) => w.exam.st.entered && w.car.nose.x < -9],
  ['у переезда', 8, (w) => w.car.nose.x > RAIL.stop - 4],
]) {
  test(`${name}: остановился рано и подъехал к линии — не ошибка`, () => {
    assert.deepEqual(train(n, {}, { each: early(zone, 1), limit: 90 }).codes, []);
  });
}

test('не остановился на аварийный сигнал — 20 баллов, а экзамен идёт дальше', () => {
  const { exam, codes } = drive({}, { alarm: false });
  assert.deepEqual(codes, ['9.1']);
  assert.equal(exam.status, 'passed');
  assert.equal(exam.alarm, false);
});

test('красный нельзя объехать по встречной полосе', () => {
  const w = put(new World(), 'exam', null, { x: 1.75 - 3.5, y: -CROSS.stopTo - 4.5, angle: Math.PI / 2, v: 3, gear: 'D', engine: true });
  w.lights.reset('ew', 1);
  for (let i = 0; i < 120; i++) w.step(DT, pedals({ throttle: 0.2 }));
  assert.ok(w.exam.log.some((e) => e.code === '7.1'), w.exam.log.map((e) => e.code).join());
});

test('колесо трётся о край бордюра — это один наезд, а не пять', () => {
  const w = put(new World(), 'training', 1, { x: 67.24, y: -20, angle: -Math.PI / 2 });
  w.exam.only = null;
  w.exam.current = null;
  w.exam.next = 2;
  for (let i = 0; i < 300; i++) {
    // правые колёса то заходят на бордюр на сантиметр, то сходят с него
    w.car.x = 67.25 + (i % 20 < 10 ? -0.01 : 0.01);
    w.car.y = -20 - i * 0.02;
    w.exam.update(DT, w.car);
  }
  assert.deepEqual(w.exam.log.map((e) => e.code), ['12.1']);
});

// ---------------------------------------------------------------- стрелки маршрута

const follow = (w, guide, seconds, input) => {
  for (let t = 0; t < seconds; t += DT) {
    w.step(DT, typeof input === 'function' ? input(w.car) : input);
    guide.update(w.car, w.exam);
  }
};

for (const [n, from, to] of [[5, 'turns', 'bayOut'], [6, 'bayOut', 'parkOut']]) {
  test(`карман упражнения ${n} пропущен — стрелки ведут дальше, а не обратно`, () => {
    const w = put(new World(), 'training', n, {});
    const guide = new Guide();
    guide.reset(LEGS.findIndex((l) => l.id === from), w.spawn.s);
    w.exam.only = null;
    w.exam.results[n] = 'done';
    w.exam.next = n + 1;
    follow(w, guide, 0.5, pedals({ brake: 1 }));
    assert.equal(guide.current.id, to);
  });
}

test('включил «D», чтобы поправиться в кармане, — стрелки не торопятся на выезд', () => {
  const guide = new Guide();
  let checked = false;
  train(5, {}, {
    limit: 60,
    each: (w) => {
      if (guide.leg === 0) guide.reset(w.spawn.leg, w.spawn.s);
      guide.update(w.car, w.exam);
      if (checked || guide.current.id !== 'bayIn' || w.car.travel > 30 || guide.s < 2) return;
      guide.update({ x: w.car.x, y: w.car.y, gear: 'D' }, w.exam);
      assert.equal(guide.current.id, 'bayIn');
      checked = true;
    },
  });
  assert.ok(checked);
});

// ---------------------------------------------------------------- машина

test('два кадра с одинаковым временем машину не ломают', () => {
  const car = new Car();
  car.v = 2;
  car.update(0, pedals());
  assert.ok([car.x, car.v, car.ax].every(Number.isFinite), `ax ${car.ax}`);
});

test('с нейтрали на ходу можно вернуться на «D», но не на «R»', () => {
  const car = new Car();
  car.v = 2;
  assert.ok(car.shift('N'));
  assert.equal(car.shift('R'), false);
  assert.equal(car.shift('P'), false);
  assert.ok(car.shift('D'));
  car.v = -2;
  car.gear = 'N';
  assert.equal(car.shift('D'), false);
  assert.ok(car.shift('R'));
});

test('сквозь пешехода не проехать, а назад от него — сразу', () => {
  const w = put(new World(), 'free', 4, { x: -11.6, y: 1.75, angle: Math.PI, gear: 'D' });
  Object.assign(w.walker, { y: 1.75, walking: true });
  for (let t = 0; t < 20; t += DT) w.step(DT, pedals({ throttle: 1 }));
  assert.ok(w.car.nose.x > w.walker.x, `бампер ${w.car.nose.x.toFixed(2)}, пешеход ${w.walker.x}`);
  const from = w.car.nose.x;
  w.car.shift('R');
  for (let t = 0; t < 2; t += DT) w.step(DT, pedals({ throttle: 0.6 }));
  assert.ok(w.car.nose.x - from > 1, `${(w.car.nose.x - from).toFixed(2)} м`);
});

test('на асфальте стоянки машина едет как по дороге', () => {
  const w = put(new World(), 'free', null, { x: LOT.x0 + 8, y: LOT.y1 - 2.4, angle: 0 });
  w.step(DT, pedals({ brake: 1 }));
  assert.equal(w.car.offroad, false);
});

// ---------------------------------------------------------------- пауза

test('после паузы ручник остаётся, а стоящая машина ждёт на тормозе', () => {
  const driver = new Driver();
  const car = { v: 0 };
  driver.touch.handbrake = true;
  driver.key('KeyS', true);
  for (let i = 0; i < 30; i++) driver.update(DT, car);
  driver.release(car);
  driver.update(DT, car);
  assert.equal(driver.input.handbrake, true);
  assert.equal(driver.input.brake, 1);
  driver.reset();
  assert.equal(driver.touch.handbrake, false);
});
