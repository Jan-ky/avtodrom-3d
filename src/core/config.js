import { DEG } from './geom.js';

/** Машина категории B. Точка отсчёта — середина задней оси. */
export const CAR = {
  length: 4.4,
  width: 1.76,
  wheelbase: 2.6,
  rearOverhang: 0.92,
  frontOverhang: 0.88,
  track: 1.5,
  wheelRadius: 0.31,
  tireWidth: 0.2,
  maxSteer: 35 * DEG,
  steerRate: 52 * DEG, // скорость поворота колёс усилителем руля, рад/с
  steeringRatio: 15, // оборот руля к повороту колёс
};

/** От задней оси до переднего бампера. */
export const NOSE = CAR.wheelbase + CAR.frontOverhang;

/** Нормативы из Правил приёма экзаменов (приказ МВД РК № 862, приложение 3). */
export const RULES = {
  failAt: 100, // «не сдал» — больше 99 баллов
  speedLimit: 20, // км/ч
  overspeedEvery: 5, // с
  startWarn: 20,
  startFail: 30,
  signalOffWithin: 10, // м после линии «Старт»
  hold: 3, // с, не раньше
  holdMax: 30, // с, не позже
  rollback: 0.2, // м
  manoeuvreTime: 120, // с
  crossingWarn: 20,
  crossingFail: 30,
  emergencyStop: 2,
  emergencyHazard: 3,
  /** Общее время в Правилах своё у каждого автодрома. Здесь — 12 минут. */
  totalTime: 12 * 60,
};
