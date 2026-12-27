// Мелкие помощники интерфейса: элементы, значки, слова и время.

/** h('button.plate.green', { onclick }, 'Текст', …) — тег и классы одной строкой. */
export function h(spec, props, ...children) {
  if (props instanceof Node || typeof props === 'string' || Array.isArray(props)) {
    children.unshift(props);
    props = null;
  }
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'html') el.innerHTML = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

const ICONS = {
  left: '<path d="M11 4v5h10v6H11v5L2 12z" fill="currentColor"/>',
  right: '<path d="M13 4v5H3v6h10v5l9-8z" fill="currentColor"/>',
  hazard: '<path d="M12 3.5 21.5 20h-19z"/><path d="M12 10l4 7H8z"/>',
  belt: '<circle cx="12" cy="5" r="2.6" fill="currentColor" stroke="none"/><path d="M6.5 21v-6.5a5 5 0 0 1 5-5h1a5 5 0 0 1 5 5V21"/><path d="M7.6 20 16.6 10.6"/>',
  engine: '<path d="M7 8h3V5.5M10 5.5H7.5M10 5.5h2.5M10 8h4l3 3v0h1.5V9.5H21V17h-2.5v-1.5H17V18h-6l-2-2H7zM7 12H4M4 9v6"/>',
  handbrake: '<circle cx="12" cy="12" r="6"/><path d="M10.4 15.2V8.8h2a1.9 1.9 0 0 1 0 3.9h-2"/><path d="M4.4 5.6a10 10 0 0 0 0 12.8M19.6 5.6a10 10 0 0 1 0 12.8"/>',
  camera: '<path d="M3 8h3.5L8 5.5h8L17.5 8H21v11H3z"/><circle cx="12" cy="13" r="3.4"/>',
  pause: '<path d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z" fill="currentColor" stroke="none"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  voice: '<path d="M4 5h16v11h-8l-4.5 4v-4H4z"/><path d="M8 9h8M8 12.2h5"/>',
  guide: '<path d="M6 14l6-5 6 5M6 19.5l6-5 6 5M6 8.5l6-5 6 5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
};

export const icon = (name) =>
  h('span.icon', { html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>` });

/** 1 балл, 2 балла, 5 баллов */
export function plural(n, one, few, many) {
  const tens = n % 100;
  const ones = n % 10;
  if (tens > 10 && tens < 20) return many;
  if (ones === 1) return one;
  return ones > 1 && ones < 5 ? few : many;
}

export const points = (n) => `${n} ${plural(n, 'балл', 'балла', 'баллов')}`;

export const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Обёртка, которая трогает страницу, только когда значение изменилось. */
export function lazy(apply) {
  let last;
  return (value) => {
    if (value === last) return;
    last = value;
    apply(value);
  };
}
