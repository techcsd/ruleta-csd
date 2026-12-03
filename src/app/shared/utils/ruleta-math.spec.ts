import { describe, expect, it } from 'vitest';
import {
  DESFASE_MAX,
  DURACION_MAX_MS,
  DURACION_MIN_MS,
  EASING_GIRO,
  VUELTAS_MAX,
  VUELTAS_MIN,
  calcularAnguloFinal,
  cubicBezier,
  indiceBajoPuntero,
  mod360,
  modoEtiquetas,
  sortearParametros,
} from './ruleta-math';

describe('calcularAnguloFinal', () => {
  it('deja el puntero dentro del segmento ganador para cualquier tamaño, inicio y desfase', () => {
    for (const total of [1, 2, 3, 7, 12, 13, 24, 25, 40]) {
      for (let indice = 0; indice < total; indice++) {
        for (const actual of [0, 37.5, 359.9, 1234.5]) {
          for (const desfase of [-DESFASE_MAX, -0.2, 0, 0.2, DESFASE_MAX]) {
            const final = calcularAnguloFinal({ actual, indice, total, vueltas: 6, desfase });
            expect(indiceBajoPuntero(final, total)).toBe(indice);
          }
        }
      }
    }
  });

  it('nunca para en el centro exacto cuando hay desfase y queda dentro de ±35% del semi-ancho', () => {
    const total = 10;
    const a = 360 / total;
    const final = calcularAnguloFinal({ actual: 0, indice: 3, total, vueltas: 5, desfase: 0.3 });
    const theta = mod360(-final); // punto de la rueda bajo el puntero
    const centro = 3.5 * a;
    expect(theta).not.toBeCloseTo(centro, 5);
    expect(Math.abs(theta - centro)).toBeLessThanOrEqual(DESFASE_MAX * (a / 2) + 1e-9);
  });

  it('gira al menos `vueltas` vueltas completas', () => {
    const final = calcularAnguloFinal({ actual: 100, indice: 0, total: 8, vueltas: 5, desfase: 0 });
    expect(final - 100).toBeGreaterThanOrEqual(5 * 360);
    expect(final - 100).toBeLessThan(6 * 360);
  });
});

describe('sortearParametros', () => {
  it('respeta los rangos de vueltas, desfase y duración', () => {
    for (let i = 0; i < 500; i++) {
      const p = sortearParametros();
      expect(p.vueltas).toBeGreaterThanOrEqual(VUELTAS_MIN);
      expect(p.vueltas).toBeLessThanOrEqual(VUELTAS_MAX);
      expect(Math.abs(p.desfase)).toBeLessThanOrEqual(DESFASE_MAX);
      expect(p.duracionMs).toBeGreaterThanOrEqual(DURACION_MIN_MS);
      expect(p.duracionMs).toBeLessThanOrEqual(DURACION_MAX_MS);
    }
  });

  it('con rnd=0 y rnd≈1 toca los extremos', () => {
    expect(sortearParametros(() => 0)).toEqual({ vueltas: VUELTAS_MIN, desfase: -DESFASE_MAX, duracionMs: DURACION_MIN_MS });
    const alto = sortearParametros(() => 0.999999);
    expect(alto.vueltas).toBe(VUELTAS_MAX);
  });
});

describe('cubicBezier', () => {
  const f = cubicBezier(...EASING_GIRO);
  it('va de 0 a 1 y es monótona', () => {
    expect(f(0)).toBe(0);
    expect(f(1)).toBe(1);
    let previo = 0;
    for (let t = 0.01; t <= 1; t += 0.01) {
      const v = f(t);
      expect(v).toBeGreaterThanOrEqual(previo - 1e-9);
      previo = v;
    }
  });
  it('tiene cola larga: a mitad de tiempo ya casi llegó', () => {
    expect(f(0.5)).toBeGreaterThan(0.85);
  });
});

describe('modoEtiquetas', () => {
  it('aplica los umbrales de legibilidad', () => {
    expect(modoEtiquetas(12)).toBe('completo');
    expect(modoEtiquetas(13)).toBe('reducido');
    expect(modoEtiquetas(24)).toBe('reducido');
    expect(modoEtiquetas(25)).toBe('ninguno');
  });
});
