import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drive, train } from './drive.js';

for (const seed of [1, 7, 42]) {
  test(`весь экзамен без единого балла, случай ${seed}`, () => {
    const { exam } = drive({ seed });
    assert.deepEqual(exam.log, []);
    assert.equal(exam.status, 'passed');
    assert.deepEqual(Object.keys(exam.results).map(Number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.ok(exam.time < 420, `время ${exam.time.toFixed(0)} с`);
  });
}

for (let n = 1; n <= 10; n++) {
  test(`тренировка: упражнение ${n} чисто`, () => {
    const { exam } = train(n);
    assert.deepEqual(exam.log, []);
    assert.equal(exam.status, 'passed');
  });
}
