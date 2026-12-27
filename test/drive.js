// Общие помощники тестов: прогнать автопилот и вернуть итог экзамена.
import { Autopilot } from '../src/core/autopilot.js';
import { World } from '../src/core/world.js';

export const DT = 1 / 60;

/** Повторяемые «случайные» числа. */
export const seeded = (seed) => () => {
  seed = (seed * 16807 + 11) % 2147483647;
  return seed / 2147483647;
};

export function drive(options = {}, habits = {}, { limit = 600, each } = {}) {
  const world = new World();
  world.start({ mode: 'exam', random: seeded(options.seed ?? 7), ...options });
  const pilot = new Autopilot(world, habits);
  while (world.exam.status === 'running' && world.time < limit) {
    const input = pilot.update(DT);
    each?.(world, pilot, input);
    world.step(DT, input);
  }
  return { world, exam: world.exam, codes: world.exam.log.map((e) => e.code) };
}

export const train = (only, habits, extra) => drive({ mode: 'training', only }, habits, extra);
