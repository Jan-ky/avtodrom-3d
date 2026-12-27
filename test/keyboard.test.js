// Экзамен можно сдать с клавиатуры: четыре кнопки и человеческая задержка.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Driver } from '../src/app/driver.js';
import { Autopilot } from '../src/core/autopilot.js';
import { World } from '../src/core/world.js';
import { DT, seeded } from './drive.js';

/** Водитель знает, как надо, но видит дорогу с опозданием и жмёт только W, A, S, D. */
function typing(reaction) {
  const world = new World();
  world.start({ mode: 'exam', random: seeded(7) });
  const pilot = new Autopilot(world);
  const driver = new Driver();
  const seen = [];
  while (world.exam.status === 'running' && world.time < 600) {
    seen.push({ ...pilot.update(DT) });
    const want = seen.length > reaction / DT ? seen.shift() : seen[0];
    const { input } = driver;
    driver.key('KeyA', want.steer > input.steer + 0.07);
    driver.key('KeyD', want.steer < input.steer - 0.07);
    driver.key('KeyW', want.throttle > input.throttle + 0.04);
    driver.key('KeyS', want.brake > input.brake + 0.08 || want.brake > 0.8);
    world.step(DT, driver.update(DT, world.car));
  }
  return world.exam;
}

test('с клавиатуры экзамен сдаётся', () => {
  assert.equal(typing(0.08).total, 0);
  const slow = typing(0.15);
  assert.equal(slow.status, 'passed', slow.log.map((e) => e.code).join());
});

test('педаль уходит в пол не сразу, отпущенный руль возвращается', () => {
  const driver = new Driver();
  const car = { v: 3 };
  driver.key('KeyW', true);
  driver.key('KeyA', true);
  driver.update(0.2, car);
  assert.ok(driver.input.throttle > 0.05 && driver.input.throttle < 0.5);
  const turned = driver.input.steer;
  assert.ok(turned > 0);
  driver.key('KeyA', false);
  driver.update(0.05, car);
  assert.ok(driver.input.steer < turned);
  for (let i = 0; i < 60; i++) driver.update(DT, car);
  assert.equal(driver.input.steer, 0);
});

test('пока педали не тронуты, машина стоит на тормозе', () => {
  const driver = new Driver();
  assert.equal(driver.update(DT, { v: 0 }).brake, 1);
  driver.key('KeyW', true);
  for (let i = 0; i < 30; i++) driver.update(DT, { v: 0 });
  assert.equal(driver.input.brake, 0);
});
