import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Car } from '../src/core/car.js';
import { TrafficLight } from '../src/core/lights.js';
import { CONTROL, HILL, onRoad, SIGNS, TREES } from '../src/core/track.js';

const DT = 1 / 120;
const pedals = (o = {}) => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, ...o });
const run = (car, seconds, input) => {
  for (let t = 0; t < seconds; t += DT) car.update(DT, input);
};
const onSlope = () => {
  const car = new Car();
  car.reset({ x: 45, y: HILL.y0 + 5.25, angle: Math.PI });
  return car;
};

test('на автомате без педалей машина ползёт, но не разгоняется', () => {
  const car = new Car();
  car.reset({ x: 68.25, y: 20, angle: -Math.PI / 2 });
  run(car, 6, pedals());
  assert.ok(car.kmh > 3 && car.kmh < 7, `${car.kmh.toFixed(1)} км/ч`);
});

test('на подъёме тормоз и ручник держат, без них машина катится назад', () => {
  const held = onSlope();
  run(held, 5, pedals({ brake: 1 }));
  assert.equal(held.travel, 0);
  const hand = onSlope();
  run(hand, 5, pedals({ handbrake: true }));
  assert.equal(hand.travel, 0);
  const free = onSlope();
  run(free, 1.5, pedals());
  assert.ok(free.travel < -0.2, `${free.travel.toFixed(2)} м`);
});

test('с 20 км/ч машина останавливается быстрее 2 секунд', () => {
  const car = new Car();
  car.reset({ x: 68.25, y: 0, angle: -Math.PI / 2 });
  car.v = 20 / 3.6;
  let t = 0;
  while (car.v > 0) {
    car.update(DT, pedals({ brake: 1 }));
    t += DT;
  }
  assert.ok(t < 1.2, `${t.toFixed(2)} с`);
});

test('радиус поворота по наружному колесу — как у легковой машины', () => {
  const car = new Car();
  car.reset({ x: 0, y: 0, angle: 0 });
  car.steer = 35 * (Math.PI / 180);
  const xs = [];
  for (let t = 0; t < 40; t += DT) {
    car.update(DT, pedals({ steer: 1 }));
    xs.push(car.wheels()[1].x);
  }
  const radius = (Math.max(...xs) - Math.min(...xs)) / 2;
  assert.ok(radius > 4.2 && radius < 5.5, `${radius.toFixed(2)} м`);
});

test('на ходу коробка не переключается на задний ход', () => {
  const car = new Car();
  car.v = 3;
  assert.equal(car.shift('R'), false);
  assert.equal(car.gear, 'D');
});

test('уклон эстакады — в пределах Правил, 8–16 %', () => {
  assert.ok(HILL.slope >= 0.08 && HILL.slope <= 0.16);
});

test('светофор: двум направлениям зелёный не горит одновременно, ожидание не дольше полуминуты', () => {
  const light = new TrafficLight();
  light.reset('ew', 0);
  let red = 0;
  let worst = 0;
  for (let t = 0; t < 120; t += 0.1) {
    light.update(0.1, null);
    assert.ok(!(light.isGreen('ns') && light.isGreen('ew')));
    red = light.isGreen('ns') ? 0 : red + 0.1;
    worst = Math.max(worst, red);
  }
  assert.ok(worst < 30, `${worst.toFixed(1)} с`);
});

test('знаки и деревья не стоят на дороге, контрольные линии лежат на асфальте', () => {
  for (const o of [...SIGNS, ...TREES]) assert.ok(!onRoad(o), JSON.stringify(o));
  for (const lines of Object.values(CONTROL)) for (const pts of lines) for (const q of pts) assert.ok(onRoad(q), JSON.stringify(q));
});
