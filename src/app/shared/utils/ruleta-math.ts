// Matemática pura de la ruleta (sin DOM), para poder probarla.
//
// Convención: el ángulo se mide en grados, en sentido horario, desde las 12 en punto.
// El segmento i ocupa [i*a, (i+1)*a] con a = 360/total cuando la rueda está sin girar.
// El puntero está fijo arriba. Con la rueda girada R grados (horario), bajo el puntero
// queda el punto de la rueda situado en θ = (-R) mod 360.

export const EASING_GIRO = [0.17, 0.67, 0.12, 1] as const;
export const VUELTAS_MIN = 5;
export const VUELTAS_MAX = 8;
export const DURACION_MIN_MS = 5500;
export const DURACION_MAX_MS = 7500;
export const DESFASE_MAX = 0.35; // fracción del semi-ancho del segmento
export const DURACION_REDUCIDA_MS = 1500;

export const mod360 = (a: number): number => ((a % 360) + 360) % 360;

export interface ParametrosGiro {
  vueltas: number; // vueltas completas extra (5..8)
  desfase: number; // -0.35..0.35 del semi-ancho del segmento
  duracionMs: number; // 5500..7500
}

// Parámetros aleatorios de un giro: se sortean igual para cualquier ganador.
export function sortearParametros(rnd: () => number = Math.random): ParametrosGiro {
  return {
    vueltas: VUELTAS_MIN + Math.floor(rnd() * (VUELTAS_MAX - VUELTAS_MIN + 1)),
    desfase: (rnd() * 2 - 1) * DESFASE_MAX,
    duracionMs: DURACION_MIN_MS + rnd() * (DURACION_MAX_MS - DURACION_MIN_MS),
  };
}

export interface EntradaAngulo {
  actual: number; // rotación acumulada actual (grados)
  indice: number; // segmento ganador
  total: number; // nº de segmentos
  vueltas: number;
  desfase: number; // fracción -0.35..0.35 del semi-ancho
}

// Rotación acumulada final para que el puntero quede dentro del segmento `indice`.
export function calcularAnguloFinal({ actual, indice, total, vueltas, desfase }: EntradaAngulo): number {
  const a = 360 / total;
  const objetivo = (indice + 0.5) * a + desfase * (a / 2); // θ deseado bajo el puntero
  const delta = mod360(-objetivo - actual); // avance hasta alinear (0..360)
  return actual + vueltas * 360 + delta;
}

// Segmento que está bajo el puntero para una rotación dada.
export function indiceBajoPuntero(rotacion: number, total: number): number {
  return Math.floor(mod360(-rotacion) / (360 / total)) % total;
}

// Bézier cúbica estilo CSS: devuelve f(t) -> progreso, con t en [0,1].
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-6) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (lo < hi) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (x > v) lo = t;
      else hi = t;
      t = (hi + lo) / 2;
      if (hi - lo < 1e-7) break;
    }
    return sy(t);
  };
}

export type ModoEtiquetas = 'completo' | 'reducido' | 'ninguno';

// >24: sin texto; 13..24: texto reducido/truncado; <13: nombres completos.
export function modoEtiquetas(total: number): ModoEtiquetas {
  if (total > 24) return 'ninguno';
  if (total >= 13) return 'reducido';
  return 'completo';
}

export const X_ETIQUETA = 94;

// Texto radial legible: el texto va del centro al borde, así que en la mitad izquierda de la rueda
// (ángulo medio entre 180° y 360° desde las 12 en punto) quedaría boca abajo. Ahí se gira 180° y se
// invierte el ancla para que el nombre se lea derecho y siga dentro de su segmento.
export function etiquetaGeometria(anguloMedio: number): { giroEtiqueta: string; etiquetaX: number; ancla: 'start' | 'end' } {
  return anguloMedio > 180
    ? { giroEtiqueta: `rotate(${anguloMedio - 90 + 180})`, etiquetaX: -X_ETIQUETA, ancla: 'start' }
    : { giroEtiqueta: `rotate(${anguloMedio - 90})`, etiquetaX: X_ETIQUETA, ancla: 'end' };
}
