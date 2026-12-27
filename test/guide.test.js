// Стрелки-подсказки: ведут по всему маршруту и не отстают от машины.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guide } from '../src/core/guide.js';
import { LEGS, SPAWNS, onRoad } from '../src/core/track.js';
import { DT, drive } from './drive.js';

test('подсказка проходит все участки вместе с автопилотом', () => {
  const guide = new Guide();
  const seen = [0];
  let behind = 0;
  let worst = 0;
  drive({}, {}, {
    each: (w, pilot) => {
      guide.update(w.car, w.exam);
      if (guide.leg !== seen.at(-1)) seen.push(guide.leg);
      behind = guide.leg === pilot.leg ? 0 : behind + DT;
      worst = Math.max(worst, behind);
    },
  });
  assert.deepEqual(seen, LEGS.map((_, i) => i));
  assert.ok(worst < 5, `отставание ${worst.toFixed(1)} с`);
});

test('стрелки лежат впереди машины и на дороге', () => {
  const guide = new Guide();
  let checked = 0;
  let tick = 0;
  drive({}, {}, {
    each: (w) => {
      guide.update(w.car, w.exam);
      if (++tick % 30) return;
      const marks = guide.marks(w.car);
      for (const m of marks) assert.ok(onRoad(m), `стрелка вне дороги: ${m.x.toFixed(1)}, ${m.y.toFixed(1)}`);
      // первая стрелка — по ту сторону машины, куда ехать
      const [m] = marks;
      if (!m || guide.current.gear !== w.car.gear) return;
      const ahead = (m.x - w.car.x) * Math.cos(w.car.angle) + (m.y - w.car.y) * Math.sin(w.car.angle);
      assert.ok(m.back ? ahead < 0 : ahead > 0, `участок ${guide.current.id}`);
      checked++;
    },
  });
  assert.ok(checked > 200, String(checked));
});

test('в тренировке подсказка начинается с места упражнения', () => {
  for (const [n, spawn] of Object.entries(SPAWNS)) {
    const guide = new Guide();
    guide.reset(spawn.leg, spawn.s);
    guide.update({ ...spawn, gear: 'D' }, null);
    assert.equal(guide.leg, spawn.leg, `упражнение ${n}`);
    assert.ok(Math.abs(guide.s - spawn.s) < 0.5, `упражнение ${n}: ${guide.s} и ${spawn.s}`);
  }
});
