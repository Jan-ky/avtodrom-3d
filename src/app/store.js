// Настройки и лучшие результаты: хранятся в браузере, никуда не отправляются.

const KEY = 'avtodrom-3d';
const DEFAULTS = { sound: true, voice: true, guide: true, camera: 'chase', best: {}, exam: null };

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? {};
  } catch {
    return {}; // хранилище закрыто или испорчено — начинаем с настроек по умолчанию
  }
}

export const store = { ...DEFAULTS, ...read() };

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // без хранилища игра работает так же, просто не помнит результаты
  }
}

/** Запомнить результат, если он лучше прежнего. */
export function remember(exam) {
  if (exam.mode === 'exam') {
    const better = !store.exam || (exam.status === 'passed' && (!store.exam.passed || exam.total < store.exam.points));
    if (better) store.exam = { passed: exam.status === 'passed', points: exam.total };
  } else if (exam.results[exam.only] === 'done') {
    const old = store.best[exam.only];
    if (old == null || exam.total < old) store.best = { ...store.best, [exam.only]: exam.total };
  }
  save();
}
