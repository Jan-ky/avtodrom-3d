// План автодрома: дороги, разметка, упражнения, препятствия, маршрут.
// Один и тот же план читают и проверка экзамена, и 3D-сцена, поэтому линия на асфальте
// всегда там же, где её «чувствует» автодром.

import { CAR, NOSE } from './config.js';
import { box, clamp, DEG, fillet, Path, pathFrom, pointInPolygon } from './geom.js';

export const EAST = 0;
export const NORTH = 90 * DEG;
export const WEST = 180 * DEG;
export const SOUTH = -90 * DEG;

/** Оси дорог. Главные дороги 7 м (полосы по 3,5 м), внутренние — 6 м (полосы по 3 м). */
export const ROAD = {
  west: -88,
  midX: 0,
  east: 70,
  south: -55,
  midY: 0,
  north: 55,
  innerX: -31,
  innerY: 30,
  half: 3.5,
  innerHalf: 3,
};
const { west: W, east: E, south: S, north: N, innerX: IX, innerY: IY, half: H, innerHalf: IH } = ROAD;
const LANE = H / 2;
const ILANE = IH / 2;

// ---------------------------------------------------------------- острова (газон внутри дорог)

const p = (x, y, r = 0) => ({ x, y, r });

/** Карман «Разворот и парковка»: коридор и место для заезда задним ходом. */
export const TURN = { left: -71, right: -64, end: -30, bayTop: -14, bayBottom: -17.2, bayEnd: -57.5, fixFrom: -60.1, fixTo: -59.8 };
/** Карман параллельной парковки. */
export const PARK = { from: -54, to: -46.5, depth: -6.1, fixOuter: -5.95, fixInner: -5.25 };

/** Углы островов против часовой стрелки, r — радиус закругления бордюра. */
export const ISLANDS = [
  { id: 'ne', corners: [p(H, H, 6), p(E - H, H, 5), p(E - H, N - H, 5.5), p(H, N - H, 5)] },
  { id: 'se', corners: [p(H, S + H, 5), p(E - H, S + H, 5.5), p(E - H, -H, 5), p(H, -H, 6)] },
  {
    id: 'sw',
    corners: [
      p(W + H, S + H, 5.5), p(-H, S + H, 5), p(-H, -H, 6),
      p(PARK.to, -H), p(PARK.to, PARK.depth), p(PARK.from, PARK.depth), p(PARK.from, -H),
      p(TURN.right, -H, 5), p(TURN.right, TURN.bayTop), p(TURN.bayEnd, TURN.bayTop), p(TURN.bayEnd, TURN.bayBottom),
      p(TURN.right, TURN.bayBottom), p(TURN.right, TURN.end), p(TURN.left, TURN.end), p(TURN.left, -H, 5),
      p(W + H, -H, 5),
    ],
  },
  { id: 'nw1', corners: [p(IX + IH, H, 5), p(-H, H, 6), p(-H, IY - IH, 5), p(IX + IH, IY - IH, 5)] },
  { id: 'nw2', corners: [p(W + H, H, 5), p(IX - IH, H, 5), p(IX - IH, IY - IH, 5), p(W + H, IY - IH, 5)] },
  { id: 'nw3', corners: [p(IX + IH, IY + IH, 5), p(-H, IY + IH, 5), p(-H, N - H, 5), p(IX + IH, N - H, 5)] },
  { id: 'nw4', corners: [p(W + H, IY + IH, 5), p(IX - IH, IY + IH, 5), p(IX - IH, N - H, 5), p(W + H, N - H, 5.5)] },
].map((island) => ({ ...island, poly: fillet(island.corners, { closed: true }) }));

/** Внешний край дороги. */
export const OUTER = {
  corners: [p(W - H, S - H, 12.5), p(E + H, S - H, 12.5), p(E + H, N + H, 12.5), p(W - H, N + H, 12.5)],
};
OUTER.poly = fillet(OUTER.corners, { closed: true });

/** Забор вокруг площадки. */
export const FENCE = { west: -104, east: 106, south: -74, north: 74 };

for (const shape of [...ISLANDS, OUTER]) {
  const xs = shape.poly.map((q) => q.x);
  const ys = shape.poly.map((q) => q.y);
  shape.bounds = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

const inBounds = (q, b) => q.x > b.x0 && q.x < b.x1 && q.y > b.y0 && q.y < b.y1;

/** Стоит ли точка на асфальте (не на газоне и не за внешним бордюром). */
export function onRoad(q) {
  if (!inBounds(q, OUTER.bounds) || !pointInPolygon(q, OUTER.poly)) return false;
  for (const island of ISLANDS) if (inBounds(q, island.bounds) && pointInPolygon(q, island.poly)) return false;
  return true;
}

/** Стоит ли точка на твёрдом покрытии: на дороге, на стоянке у здания или на заезде к ней. */
export const onPavement = (q) => inBounds(q, LOT) || inBounds(q, LOT.entry) || onRoad(q);

/** Сдвиг контура наружу (d > 0) или внутрь: нужен для краевых линий и бордюров. */
export function offsetCorners(corners, d) {
  const n = corners.length;
  return corners.map((q, i) => {
    const a = corners[(i - 1 + n) % n];
    const b = corners[(i + 1) % n];
    const la = Math.hypot(q.x - a.x, q.y - a.y);
    const lb = Math.hypot(b.x - q.x, b.y - q.y);
    const ux = (q.x - a.x) / la;
    const uy = (q.y - a.y) / la;
    const vx = (b.x - q.x) / lb;
    const vy = (b.y - q.y) / lb;
    const turn = ux * vy - uy * vx; // контур против часовой: > 0 — выпуклый угол
    // стороны перпендикулярны, поэтому сдвигаем вдоль обеих нормалей
    return { x: q.x + (uy + vy) * d, y: q.y - (ux + vx) * d, r: q.r ? Math.max(0, q.r + Math.sign(turn) * d) : 0 };
  });
}

// ---------------------------------------------------------------- эстакада

/** Едем на запад: подъём от base до top, площадка, спуск. Уклон 12 % (Правила: 8–16 %). */
export const HILL = {
  base: 50, top: 39, topEnd: 33, end: 22, slope: 0.12, y0: S - H, y1: S + H,
  fixFrom: 49, fixTo: 48.7, // линия фиксации, 0,3 м, в метре от начала подъёма
  stopFrom: 40.4, stopTo: 40, // линия «Стоп», 0,4 м, за метр до конца подъёма
  barrier: 0.4,
};
HILL.height = (HILL.base - HILL.top) * HILL.slope;

export function hillHeight(x) {
  // перелом уклона скруглён: на ±1,2 м уклон меняется плавно
  const w = 1.2;
  const ramp = (d) => (d <= -w ? 0 : d >= w ? d : ((d + w) * (d + w)) / (4 * w));
  const up = ramp(HILL.base - x) - ramp(HILL.top - x);
  const down = ramp(HILL.topEnd - x) - ramp(HILL.end - x);
  return (up - down) * HILL.slope;
}

export const CURB = 0.12;

export const onHill = (x, y) => x > HILL.end - 2 && x < HILL.base + 2 && y >= HILL.y0 && y <= HILL.y1;

export function groundHeight(x, y) {
  if (onHill(x, y)) return hillHeight(x);
  return onRoad({ x, y }) ? 0 : CURB;
}

// ---------------------------------------------------------------- перекрёсток, переход, переезд

/** Регулируемый перекрёсток: расстояния от центра. */
export const CROSS = { zebraFrom: 14, zebraTo: 17, stop: 18, stopTo: 18.4, light: 12.6 };
/** Железнодорожный переезд. «Стоп» — 0,4 м, не ближе 2 м к переезду. */
export const RAIL = { x: 26, half: 1.6, stop: 22, stopTo: 22.4, from: 12, to: FENCE.north };
export const START_LINE = { y: 18, carNose: 20 };
export const FINISH = { line: 37, boxFrom: 34.2, boxTo: 27, tooFar: 23 };
export const ALARM = { from: 36, to: 44 };

/** Поперечная линия дороги для машины, едущей в сторону angle. */
const gate = (x, y, angle, half) => ({
  a: { x: x + Math.sin(angle) * half, y: y - Math.cos(angle) * half },
  b: { x: x - Math.sin(angle) * half, y: y + Math.cos(angle) * half },
  x, y, angle,
});

export const GATES = {
  startLine: gate(E, START_LINE.y, SOUTH, H),
  hillIn: gate(54, S, WEST, H),
  hillStop: gate(HILL.stopFrom, S, WEST, H),
  hillOut: gate(20.5, S, WEST, H),
  crossIn3: gate(0, -28, NORTH, H),
  crossStop3: gate(0, -CROSS.stopTo, NORTH, H),
  zebra3: gate(-CROSS.zebraFrom, 0, WEST, H),
  crossOut3: gate(-CROSS.zebraTo - 2.4, 0, WEST, H),
  turnsIn: gate(-20.5, 0, WEST, H),
  turnsOut: gate(W, 15, SOUTH, H),
  bayIn: gate((TURN.left + TURN.right) / 2, -9.5, SOUTH, 3.5),
  bayOut: gate((TURN.left + TURN.right) / 2, -9.5, NORTH, 3.5),
  parkIn: gate(-58.3, 0, EAST, H),
  parkOut: gate(-42.5, 0, EAST, H),
  crossIn7: gate(-28, 0, EAST, H),
  crossStop7: gate(-CROSS.stopTo, 0, EAST, H),
  crossOut7: gate(0, CROSS.zebraTo + 0.4, NORTH, H),
  railIn: gate(13, N, EAST, H),
  railStop: gate(RAIL.stop, N, EAST, H),
  railOut: gate(RAIL.x + RAIL.half + 2.4, N, EAST, H),
  alarmIn: gate(32, N, EAST, H),
  alarmOut: gate(57, N, EAST, H),
  finishIn: gate(E, 48, SOUTH, H),
  finishLine: gate(E, FINISH.line, SOUTH, H),
};

/**
 * Въезды на перекрёсток. По точке x, y (линия «Стоп» своей полосы) светофор узнаёт машину,
 * по line экзамен видит проезд на красный: она во всю дорогу, чтобы красный не объезжали по встречной.
 */
export const APPROACHES = [
  { dir: 'ns', angle: NORTH, x: LANE, y: -CROSS.stopTo, line: gate(0, -CROSS.stopTo, NORTH, H) },
  { dir: 'ns', angle: SOUTH, x: -LANE, y: CROSS.stopTo, line: gate(0, CROSS.stopTo, SOUTH, H) },
  { dir: 'ew', angle: EAST, x: -CROSS.stopTo, y: -LANE, line: gate(-CROSS.stopTo, 0, EAST, H) },
  { dir: 'ew', angle: WEST, x: CROSS.stopTo, y: LANE, line: gate(CROSS.stopTo, 0, WEST, H) },
];

// ---------------------------------------------------------------- контрольные линии (жёлтые)

const LINE = 0.1; // ширина линии 1.4
const EDGE = 0.15; // краевая линия лежит в 15 см от бордюра
const yellow = (pts) => fillet(pts);

/** Наезд колесом на эти линии — штраф. Рисуются они же. */
export const CONTROL = {
  4: [
    // правый край: Средняя → внутренняя улица → за первым поворотом
    yellow([p(-20.5, H - EDGE), p(IX + IH - EDGE, H - EDGE, 5 + EDGE), p(IX + IH - EDGE, IY - IH - 5)]),
    // осевая внутренней улицы, север–юг
    yellow([p(IX, 8.5), p(IX, 22)]),
    // дальний край второго перекрёстка и улицы запад–восток
    yellow([p(IX - IH - 5, IY + IH - EDGE), p(W + H + 5, IY + IH - EDGE)]),
    yellow([p(IX - IH - 5, IY), p(W + H + 5, IY)]),
    // правый край и осевая после третьего поворота
    yellow([p(W - H + EDGE, IY + 8), p(W - H + EDGE, 15)]),
    yellow([p(W, 22), p(W, 15)]),
  ],
  5: [
    yellow([
      p(TURN.left + EDGE, -9.5), p(TURN.left + EDGE, TURN.end + EDGE), p(TURN.right - EDGE, TURN.end + EDGE),
      p(TURN.right - EDGE, TURN.bayBottom + EDGE), p(TURN.bayEnd - EDGE, TURN.bayBottom + EDGE),
      p(TURN.bayEnd - EDGE, TURN.bayTop - EDGE), p(TURN.right - EDGE, TURN.bayTop - EDGE), p(TURN.right - EDGE, -9.5),
    ]),
  ],
  6: [
    yellow([
      p(-58.3, -H + EDGE), p(PARK.from + EDGE, -H + EDGE), p(PARK.from + EDGE, PARK.depth + 0.08),
      p(PARK.to - EDGE, PARK.depth + 0.08), p(PARK.to - EDGE, -H + EDGE), p(-42.5, -H + EDGE),
    ]),
    yellow([p(-58.3, 0), p(-42.5, 0)]),
  ],
};

/** Ближе этого центр колеса к линии — колесо на линии. */
export const CONTROL_TOUCH = LINE / 2 + CAR.tireWidth / 2 - 0.02;

// ---------------------------------------------------------------- разметка для рисования

const WHITE = 'white';
const YELLOW = 'yellow';
const line = (color, width, pts, dash) => ({ color, width, pts, dash });

export function buildMarkings() {
  const lines = [];
  // краевые линии 1.2 вдоль всех бордюров
  for (const island of ISLANDS) {
    const pts = fillet(offsetCorners(island.corners, EDGE), { closed: true });
    lines.push(line(WHITE, 0.1, [...pts, pts[0]]));
  }
  const outer = fillet(offsetCorners(OUTER.corners, -EDGE), { closed: true });
  lines.push(line(WHITE, 0.1, [...outer, outer[0]]));

  // осевые: сплошная у перекрёстков, прерывистая между ними
  const axis = (ax, ay, bx, by, solidA = 8, solidB = 8) => {
    const len = Math.hypot(bx - ax, by - ay);
    const at = (d) => p(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len);
    if (len <= solidA + solidB + 3) return lines.push(line(WHITE, 0.1, [at(0), at(len)]));
    if (solidA) lines.push(line(WHITE, 0.1, [at(0), at(solidA)]));
    lines.push(line(WHITE, 0.1, [at(solidA), at(len - solidB)], [1.5, 1.5]));
    if (solidB) lines.push(line(WHITE, 0.1, [at(len - solidB), at(len)]));
  };
  const j = H + 5; // конец закругления бордюра на примыканиях
  const ring = 9; // радиус осевой на углах кольца
  const arc = (cx, cy, from) => lines.push(line(WHITE, 0.1, fillet([
    p(cx + Math.cos(from) * ring, cy + Math.sin(from) * ring),
    p(cx + Math.cos(from) * ring - Math.sin(from) * ring, cy + Math.sin(from) * ring + Math.cos(from) * ring, ring),
    p(cx - Math.sin(from) * ring, cy + Math.cos(from) * ring),
  ])));
  arc(E - ring, S + ring, SOUTH);
  arc(E - ring, N - ring, EAST);
  arc(W + ring, N - ring, NORTH);
  arc(W + ring, S + ring, WEST);
  axis(E, S + ring, E, -j, 0);
  axis(E, j, E, START_LINE.y, 9.5, 0);
  lines.push(line(WHITE, 0.1, [p(E, START_LINE.y), p(E, FINISH.line + 8)]));
  axis(E, FINISH.line + 8, E, N - ring, 0, 0);
  axis(E - ring, S, HILL.base + 4, S, 0, 0);
  axis(HILL.end - 2, S, j, S, 0);
  axis(-j, S, W + ring, S, 8, 0);
  axis(W, S + ring, W, -j, 0);
  axis(W, j, W, 15, 6.5, 0);
  axis(W, IY + 8, W, N - ring, 6, 0);
  axis(W + ring, N, IX - 8, N, 0);
  axis(IX + 8, N, -j, N);
  axis(j, N, RAIL.stop, N, 13.5, 0);
  axis(RAIL.x + RAIL.half, N, E - ring, N, 6, 0);
  axis(IX, IY + 8, IX, N - j);
  axis(IX + 8, IY, -j, IY);
  axis(0, S + j, 0, -CROSS.stop, 8, 18);
  axis(0, CROSS.stop, 0, IY - 8, 4);
  axis(0, IY + 8, 0, N - j);
  axis(CROSS.stop, 0, E - j, 0, 14);
  axis(-CROSS.stop, 0, IX + 8, 0, 5);
  axis(IX - 8, 0, -42.5, 0, 4, 0);
  axis(-58.3, 0, W + j, 0, 4);

  for (const list of Object.values(CONTROL)) for (const pts of list) lines.push(line(YELLOW, LINE, pts));

  // начало и конец упражнений: жёлтая прерывистая, 0,10 м, штрих 0,15, разрыв 0,10
  for (const [name, half] of [['hillIn', 1], ['turnsIn', 1], ['turnsOut', 1], ['bayIn', 2], ['parkIn', 1], ['parkOut', 1], ['alarmIn', 1]]) {
    const g = GATES[name];
    // half = 1 — только своя (правая) полоса
    lines.push(line(YELLOW, LINE, [half === 2 ? g.b : { x: g.x, y: g.y }, g.a], [0.15, 0.1]));
  }

  // широкие поперечные: «Старт», «Финиш», «Стоп», линии фиксации
  const bar = (x0, y0, x1, y1, color = WHITE) => ({ color, x0, y0, x1, y1 });
  const e = 0.25; // отступ от краевой линии
  const bars = [
    bar(E - H + e, START_LINE.y - 0.4, E - 0.05, START_LINE.y),
    bar(E - H + e, FINISH.line - 0.4, E - 0.05, FINISH.line),
    bar(HILL.fixTo, S + 0.05, HILL.fixFrom, S + H - e),
    bar(HILL.stopTo, S + 0.05, HILL.stopFrom, S + H - e),
    bar(0.05, -CROSS.stopTo, H - e, -CROSS.stop),
    bar(-H + e, CROSS.stop, -0.05, CROSS.stopTo),
    bar(-CROSS.stopTo, -H + e, -CROSS.stop, -0.05),
    bar(CROSS.stop, 0.05, CROSS.stopTo, H - e),
    bar(RAIL.stop, N - H + e, RAIL.stopTo, N - 0.05),
    bar(TURN.fixFrom, TURN.bayBottom + e, TURN.fixTo, TURN.bayTop - e),
    bar(PARK.from + e, PARK.fixOuter, PARK.to - e, PARK.fixInner),
  ];
  // «зебры» на всех сторонах перекрёстка: полосы 0,4 м через 0,6 м
  for (let i = 0; i < 7; i++) {
    const u = -H + 0.35 + i;
    for (const s of [1, -1]) {
      const a = Math.min(s * CROSS.zebraFrom, s * CROSS.zebraTo);
      const b = Math.max(s * CROSS.zebraFrom, s * CROSS.zebraTo);
      bars.push(bar(u, a, u + 0.4, b), bar(a, u, b, u + 0.4));
    }
  }
  // место стоянки после финиша
  for (const [a, b] of [[FINISH.boxFrom, FINISH.boxFrom - 0.1], [FINISH.boxTo + 0.1, FINISH.boxTo]]) bars.push(bar(E - H + 0.5, b, E - 0.5, a));
  for (const x of [E - H + 0.5, E - 0.6]) bars.push(bar(x, FINISH.boxTo, x + 0.1, FINISH.boxFrom));

  // надписи на асфальте: читаются по ходу движения
  const texts = [
    { text: 'СТАРТ', x: E - LANE, y: START_LINE.y + 1.5, angle: SOUTH, size: 1 },
    { text: 'ФИНИШ', x: E - LANE, y: FINISH.line + 1.5, angle: SOUTH, size: 1 },
    { text: 'СТОП', x: HILL.stopFrom + 1.5, y: S + LANE, angle: WEST, size: 1, onHill: true },
    { text: 'СТОП', x: LANE, y: -CROSS.stopTo - 1.5, angle: NORTH, size: 1 },
    { text: 'СТОП', x: -CROSS.stopTo - 1.5, y: -LANE, angle: EAST, size: 1 },
    { text: 'СТОП', x: RAIL.stop - 1.5, y: N - LANE, angle: EAST, size: 1 },
    { text: 'P', x: E - LANE, y: (FINISH.boxFrom + FINISH.boxTo) / 2, angle: SOUTH, size: 1.8 },
    { text: '2', x: 56.5, y: S + LANE, angle: WEST, size: 1.7, circle: true },
    { text: '3', x: LANE, y: -30.5, angle: NORTH, size: 1.7, circle: true },
    { text: '4', x: -22.6, y: LANE, angle: WEST, size: 1.7, circle: true },
    { text: '5', x: -68.6, y: -6.4, angle: SOUTH, size: 1.7, circle: true },
    { text: '6', x: -60.6, y: -LANE, angle: EAST, size: 1.7, circle: true },
    { text: '7', x: -30.5, y: -LANE, angle: EAST, size: 1.7, circle: true },
    { text: '8', x: 11, y: N - LANE, angle: EAST, size: 1.7, circle: true },
    { text: '9', x: 34, y: N - LANE, angle: EAST, size: 1.7, circle: true },
  ];
  // стрелки по полосам перед перекрёстком
  const arrows = [
    { kind: 'left', x: LANE, y: -24.5, angle: NORTH },
    { kind: 'left', x: -24.5, y: -LANE, angle: EAST },
  ];
  return { lines, bars, texts, arrows };
}

// ---------------------------------------------------------------- знаки

/** Знак справа от полосы: along — точка на оси дороги, half — полуширина, angle — куда едет машина. */
function roadside(x, y, angle, half, type, extra = {}) {
  const off = half + 1.15;
  return { type, x: x + Math.sin(angle) * off, y: y - Math.cos(angle) * off, angle, ...extra };
}

export const SIGNS = [
  roadside(E, 25.6, SOUTH, H, 'board', { n: 1 }),
  roadside(E, 12, SOUTH, H, 'speed20'),
  roadside(56.4, S, WEST, H, 'board', { n: 2 }),
  roadside(53, S, WEST, H, 'climb'),
  roadside(36, S, WEST, H, 'descent', { lift: 1.2 }),
  roadside(0, -31.5, NORTH, H, 'board', { n: 3 }),
  roadside(0, -25, NORTH, H, 'left'),
  roadside(-CROSS.zebraFrom + 0.7, 0, WEST, H, 'crossing'),
  roadside(CROSS.zebraFrom - 0.7, 0, EAST, H, 'crossing'),
  roadside(0, CROSS.zebraFrom - 0.7, NORTH, H, 'crossing'),
  roadside(0, -CROSS.zebraFrom + 0.7, SOUTH, H, 'crossing'),
  roadside(-19.4, 0, WEST, H, 'board', { n: 4 }),
  roadside(-22, 0, WEST, H, 'right'),
  roadside(IX, 17, NORTH, IH, 'left'),
  roadside(IX, 21, NORTH, IH, 'yield'),
  roadside(-74, IY, WEST, IH, 'left'),
  roadside(-78, IY, WEST, IH, 'yield'),
  roadside(W, 10.5, SOUTH, H, 'left'),
  roadside(-79.5, 0, EAST, H, 'board', { n: 5 }),
  roadside(-56.6, 0, EAST, H, 'board', { n: 6 }),
  roadside(-44.6, 0, EAST, H, 'parking'),
  roadside(-32.5, 0, EAST, H, 'board', { n: 7 }),
  roadside(-25, 0, EAST, H, 'left'),
  roadside(0, 43, NORTH, H, 'right'),
  roadside(11.5, N, EAST, H, 'board', { n: 8 }),
  roadside(17, N, EAST, H, 'railAhead'),
  roadside(RAIL.stop - 0.4, N, EAST, H, 'stop'),
  roadside(RAIL.stop + 1.1, N, EAST, H, 'railCross'),
  roadside(33.5, N, EAST, H, 'board', { n: 9 }),
  roadside(E, 47, SOUTH, H, 'board', { n: 10 }),
  roadside(E, 43, SOUTH, H, 'parking'),
];

/** Светофоры: справа за «зеброй», лицом к подъезжающим. */
export const LIGHT_POSTS = [
  { dir: 'ns', x: H + 1, y: -CROSS.light, angle: NORTH },
  { dir: 'ns', x: -H - 1, y: CROSS.light, angle: SOUTH },
  { dir: 'ew', x: -CROSS.light, y: -H - 1, angle: EAST },
  { dir: 'ew', x: CROSS.light, y: H + 1, angle: WEST },
];

/** Стартовый светофор над полосой. */
export const START_LIGHT = { x: E - H - 0.9, y: START_LINE.y - 1.2, angle: SOUTH };

// ---------------------------------------------------------------- предметы на площадке

/** Здание экзаменационного центра, с восточной стороны, лицом к старту. */
export const BUILDING = { x: 90, y: 26, w: 14, l: 34 };
export const WAGON = { x: RAIL.x, y: 23.5, w: 3, l: 14 };

/** Стоянка южнее здания: x и y — углы площадки, entry — заезд с дороги, cars — середины припаркованных машин. */
export const LOT = {
  x0: 79, x1: 99, y0: -9, y1: 5,
  entry: { x0: E + H, x1: 79.1, y0: 0.6, y1: 4.8 },
  cars: [
    { x: 81.6, y: -3.4, angle: NORTH, color: '#7c1f23' },
    { x: 84.6, y: -3.6, angle: SOUTH, color: '#d9dbdc' },
    { x: 90.6, y: -3.3, angle: NORTH, color: '#2f4a63' },
    { x: 93.6, y: -3.7, angle: NORTH, color: '#1d1f21' },
    { x: 96.6, y: -3.4, angle: SOUTH, color: '#8d9296' },
  ],
};

export const CONES = [
  // углы карманов: конусы за бордюром, задеть их можно только кузовом
  { x: TURN.bayEnd + 0.45, y: TURN.bayTop + 0.45 }, { x: TURN.bayEnd + 0.45, y: TURN.bayBottom - 0.45 },
  { x: TURN.right + 0.5, y: TURN.bayTop + 0.5 }, { x: TURN.right + 0.5, y: TURN.bayBottom - 0.5 },
  { x: TURN.left - 0.5, y: TURN.end - 0.5 }, { x: TURN.right + 0.5, y: TURN.end - 0.5 },
  { x: PARK.from - 0.45, y: PARK.depth - 0.4 }, { x: PARK.to + 0.45, y: PARK.depth - 0.4 },
  { x: PARK.from - 0.5, y: -H - 0.5 }, { x: PARK.to + 0.5, y: -H - 0.5 },
];

const lampsAlong = (x0, y0, x1, y1, n, angle) =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y: y0 + ((y1 - y0) * i) / (n - 1), angle }));

/** Фонари за внешним бордюром, лицом к дороге. */
export const LAMPS = [
  ...lampsAlong(-72, N + H + 1.4, 54, N + H + 1.4, 5, SOUTH),
  ...lampsAlong(-72, S - H - 1.4, 54, S - H - 1.4, 5, NORTH),
  ...lampsAlong(W - H - 1.4, -34, W - H - 1.4, 40, 3, EAST),
  ...lampsAlong(E + H + 1.4, -34, E + H + 1.4, 44, 4, WEST),
];

// Деревья: ряды пирамидальных тополей по краям и группы на газонах
const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

export const TREES = (() => {
  const rnd = seeded(862);
  const out = [];
  const row = (x0, y0, x1, y1, n, kind) => {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      out.push({ kind, x: x0 + (x1 - x0) * t + (rnd() - 0.5) * 0.9, y: y0 + (y1 - y0) * t + (rnd() - 0.5) * 0.9, size: 0.82 + rnd() * 0.36, turn: rnd() * Math.PI });
    }
  };
  // на севере тополя только по краям: буквы на холме должны быть видны со всей площадки
  row(-98, FENCE.north - 3.5, -68, FENCE.north - 3.5, 7, 'poplar');
  row(88, FENCE.north - 3.5, 100, FENCE.north - 3.5, 3, 'poplar');
  row(FENCE.west + 3.5, -66, FENCE.west + 3.5, 66, 24, 'poplar');
  row(-98, FENCE.south + 3.5, 98, FENCE.south + 3.5, 34, 'poplar');
  row(FENCE.east - 3.5, -66, FENCE.east - 3.5, 2, 13, 'poplar');
  row(FENCE.east - 3.5, 50, FENCE.east - 3.5, 66, 4, 'poplar');
  // круглые деревья на островах, не ближе 4 м к дороге
  const spots = [
    [16, 14], [20, 40], [44, 14], [52, 24], [42, 40], [58, 12], [34, 46], [14, 28],
    [15, -14], [28, -13], [44, -16], [58, -12], [58, -30], [34, -30], [16, -30], [26, -42], [46, -42], [60, -43],
    [-16, -16], [-28, -14], [-40, -16], [-12, -30], [-30, -32], [-48, -30], [-14, -45], [-34, -45], [-54, -44], [-74, -44], [-78, -14], [-78, -30],
    [-20, 13], [-22, 21], [-42, 12], [-56, 10], [-70, 14], [-48, 20], [-64, 20], [-78, 20],
    [-12, 40], [-22, 45], [-42, 41], [-54, 46], [-66, 41], [-77, 46],
  ];
  for (const [x, y] of spots) {
    out.push({ kind: 'round', x: x + (rnd() - 0.5) * 2, y: y + (rnd() - 0.5) * 2, size: 0.8 + rnd() * 0.5, turn: rnd() * Math.PI });
  }
  return out;
})();

/** Неподвижные препятствия для столкновений. */
export const OBSTACLES = [
  { ...box((HILL.base + HILL.end) / 2, HILL.y0 - HILL.barrier / 2, (HILL.base - HILL.end) / 2, HILL.barrier / 2), name: 'barrier' },
  { ...box((HILL.base + HILL.end) / 2, HILL.y1 + HILL.barrier / 2, (HILL.base - HILL.end) / 2, HILL.barrier / 2), name: 'barrier' },
  { ...box(BUILDING.x, BUILDING.y, BUILDING.w / 2, BUILDING.l / 2), name: 'building' },
  { ...box(WAGON.x, WAGON.y, WAGON.w / 2, WAGON.l / 2), name: 'wagon' },
  ...LOT.cars.map((c) => ({ ...box(c.x, c.y, CAR.width / 2, CAR.length / 2), name: 'car' })),
  { ...box(RAIL.x, RAIL.from - 0.4, 1.4, 0.5), name: 'buffer' },
  { ...box(0, FENCE.north, 120, 0.3), name: 'fence' },
  { ...box(0, FENCE.south, 120, 0.3), name: 'fence' },
  { ...box(FENCE.west, 0, 0.3, 90), name: 'fence' },
  { ...box(FENCE.east, 0, 0.3, 90), name: 'fence' },
  ...SIGNS.map((s) => ({ kind: 'circle', x: s.x, y: s.y, r: 0.06, name: 'sign' })),
  ...LIGHT_POSTS.map((s) => ({ kind: 'circle', x: s.x, y: s.y, r: 0.1, name: 'light' })),
  { kind: 'circle', x: START_LIGHT.x, y: START_LIGHT.y, r: 0.1, name: 'light' },
  ...LAMPS.map((s) => ({ kind: 'circle', x: s.x, y: s.y, r: 0.12, name: 'lamp' })),
  ...TREES.map((t) => ({ kind: 'circle', x: t.x, y: t.y, r: 0.22 * t.size, name: 'tree' })),
];

// ---------------------------------------------------------------- маршрут

const FWD = 'D';
const REV = 'R';
const road = (pts) => new Path(fillet(pts, { step: 0.5, arcStep: 3 * DEG }));
const front = (v, dir) => v - dir * NOSE; // где задняя ось, когда бампер в точке v

/** Заезд задним ходом в карман упражнения 5: радиус и точка, откуда начинать. */
const bayY = (TURN.bayTop + TURN.bayBottom) / 2;
const backR = 4.7;
const backX = -68.7;
const backY = bayY - backR;
const parkedX = -59.2;

/** Параллельная парковка: две дуги навстречу. */
const slotX = PARK.from + 0.45 + CAR.rearOverhang; // задняя ось на месте
const slotY = (PARK.fixOuter + PARK.fixInner) / 2 + CAR.track / 2;
const inR = 4.7;
const inTurn = Math.acos(1 - (-LANE - slotY) / (2 * inR));
const besideX = slotX + 2 * inR * Math.sin(inTurn);
const outR = 5;
const outTurn = Math.acos(1 - (-LANE - slotY) / (2 * outR));
const outX = slotX + 2 * outR * Math.sin(outTurn);

/**
 * Участки маршрута для задней оси. hold — зачем остановка в конце участка.
 * По ним едет автопилот и рисуются стрелки подсказки.
 */
export const LEGS = [
  { id: 'start', ex: 1, gear: FWD, hold: 'hill', path: road([p(E - LANE, START_LINE.carNose + NOSE), p(E - LANE, S + LANE, 7.25), p(front(HILL.stopFrom + 0.9, -1), S + LANE)]) },
  { id: 'toCross', ex: 2, gear: FWD, hold: 'zebra', path: road([p(front(HILL.stopFrom + 0.9, -1), S + LANE), p(LANE, S + LANE, 6.75), p(LANE, LANE, 11), p(front(-CROSS.zebraFrom + 0.8, -1), LANE)]) },
  {
    id: 'turns', ex: 4, gear: FWD, hold: 'cusp',
    path: road([
      p(front(-CROSS.zebraFrom + 0.8, -1), LANE), p(IX + ILANE, LANE, 6.6), p(IX + ILANE, IY + ILANE, 8.5), p(W - LANE, IY + ILANE, 9),
      p(W - LANE, -LANE, 9), p(backX, -LANE, 6.5), p(backX, backY),
    ]),
  },
  { id: 'bayIn', ex: 5, gear: REV, hold: 'cusp', path: new Path(pathFrom(backX, backY, NORTH, [{ r: backR, turn: -90 * DEG }, { line: parkedX - (backX + backR) }])) },
  { id: 'bayOut', ex: 5, gear: FWD, hold: 'cusp', path: road([p(parkedX, bayY), p(-68, bayY, 5), p(-68, -LANE, 6), p(besideX, -LANE)]) },
  { id: 'parkIn1', ex: 6, gear: REV, hold: 'cusp', path: new Path(pathFrom(besideX, -LANE, WEST, [{ r: inR, turn: inTurn }])) },
  {
    id: 'parkIn2', ex: 6, gear: REV, hold: 'cusp',
    path: new Path(pathFrom((besideX + slotX) / 2, (-LANE + slotY) / 2, WEST + inTurn, [{ r: inR, turn: -inTurn }])),
  },
  {
    id: 'parkOut', ex: 6, gear: FWD, hold: 'rail',
    path: new Path([
      ...pathFrom(slotX, slotY, EAST, [{ r: outR, turn: outTurn }, { r: outR, turn: -outTurn }]),
      ...road([p(outX + 0.3, -LANE), p(LANE, -LANE, 11), p(LANE, N - LANE, 6.75), p(front(RAIL.stop - 0.8, 1), N - LANE)]).pts,
    ]),
  },
  { id: 'toFinish', ex: 8, gear: FWD, hold: 'finish', path: road([p(front(RAIL.stop - 0.8, 1), N - LANE), p(E - LANE, N - LANE, 7.25), p(E - LANE, front(FINISH.boxTo + 1.4, -1))]) },
];

/** Откуда начинать каждое упражнение в тренировке: участок маршрута и расстояние по нему. */
const on = (id, s) => {
  const index = LEGS.findIndex((l) => l.id === id);
  const leg = LEGS[index];
  const q = leg.path.at(s);
  return { leg: index, s, x: q.x, y: q.y, angle: q.angle };
};
const nearest = (id, x, y) => on(id, LEGS.find((l) => l.id === id).path.project({ x, y }).s);

export const SPAWNS = {
  1: on('start', 0),
  2: nearest('start', 60, S + LANE),
  3: nearest('toCross', LANE, -38),
  4: nearest('turns', -11.5, LANE),
  5: nearest('turns', -80.5, -LANE),
  6: nearest('bayOut', -61.95, -LANE),
  7: nearest('parkOut', -36.5, -LANE),
  8: nearest('parkOut', LANE, 40),
  9: nearest('toFinish', 24.5, N - LANE),
  10: nearest('toFinish', 60, N - LANE),
};

export const EXERCISES = [
  { n: 1, title: 'Старт', short: 'Старт' },
  { n: 2, title: 'Крутой подъём и спуск', short: 'Подъём' },
  { n: 3, title: 'Пешеходный переход', short: 'Переход' },
  { n: 4, title: 'Повороты на перекрёстках', short: 'Повороты' },
  { n: 5, title: 'Разворот и парковка', short: 'Разворот' },
  { n: 6, title: 'Параллельная парковка', short: 'Парковка' },
  { n: 7, title: 'Регулируемый перекрёсток', short: 'Светофор' },
  { n: 8, title: 'Железнодорожный переезд', short: 'Переезд' },
  { n: 9, title: 'Аварийная остановка', short: 'Аварийная' },
  { n: 10, title: 'Финиш', short: 'Финиш' },
];

export const clampToSite = (x, y) => ({ x: clamp(x, FENCE.west, FENCE.east), y: clamp(y, FENCE.south, FENCE.north) });
