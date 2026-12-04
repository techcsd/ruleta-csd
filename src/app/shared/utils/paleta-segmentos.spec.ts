import { describe, expect, it } from 'vitest';
import {
  CONTRASTE_TEXTO_MIN,
  DIST_MATIZ_MIN,
  MATICES,
  RAZON_LUMINANCIA_MIN,
  coloresSegmentos,
  contrasteConBlanco,
  generarPaleta,
  maticesCompatibles,
  razonContraste,
} from './paleta-segmentos';

const dist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

describe('paleta multi-tono de la ruleta', () => {
  it('usa al menos 10 matices base', () => {
    expect(new Set(MATICES).size).toBeGreaterThanOrEqual(10);
  });

  it('con 6 participantes no son seis tonos del mismo color', () => {
    const p = generarPaleta(6, 0);
    expect(new Set(p.map((c) => c.matiz)).size).toBe(6);
  });

  it('ningún segmento contiguo (incluido el último con el primero) se parece en matiz ni en luminancia', () => {
    for (let semilla = 0; semilla < MATICES.length; semilla++) {
      for (let n = 2; n <= 60; n++) {
        const p = generarPaleta(n, semilla);
        for (let i = 0; i < n; i++) {
          const a = p[i];
          const b = p[(i + 1) % n];
          if (n === 2 && i === 1) continue; // con 2 segmentos el par ya se comprobó
          expect(dist(a.matiz, b.matiz), `n=${n} semilla=${semilla} i=${i}`).toBeGreaterThanOrEqual(DIST_MATIZ_MIN);
          expect(razonContraste(a.luminancia, b.luminancia), `lum n=${n} semilla=${semilla} i=${i}`).toBeGreaterThanOrEqual(RAZON_LUMINANCIA_MIN);
        }
      }
    }
  });

  it('nunca pone un rojo/naranja junto a un verde', () => {
    const rojizo = (h: number) => h >= 330 || h <= 40;
    const verdoso = (h: number) => h >= 70 && h <= 170;
    for (let n = 2; n <= 40; n++) {
      const p = generarPaleta(n, 3);
      for (let i = 0; i < n; i++) {
        const a = p[i].matiz;
        const b = p[(i + 1) % n].matiz;
        expect((rojizo(a) && verdoso(b)) || (verdoso(a) && rojizo(b))).toBe(false);
      }
    }
  });

  it('todos los colores superan el contraste mínimo con el texto blanco', () => {
    for (let n = 1; n <= 40; n++) {
      for (const hex of coloresSegmentos(n, n % 5)) {
        expect(contrasteConBlanco(hex), hex).toBeGreaterThanOrEqual(CONTRASTE_TEXTO_MIN);
      }
    }
  });

  it('devuelve exactamente n colores hexadecimales válidos', () => {
    expect(coloresSegmentos(0)).toEqual([]);
    for (const n of [1, 2, 7, 25]) {
      const c = coloresSegmentos(n);
      expect(c).toHaveLength(n);
      for (const x of c) expect(x).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('la semilla cambia la combinación (cada categoría se ve distinta)', () => {
    expect(coloresSegmentos(6, 0)).not.toEqual(coloresSegmentos(6, 4));
  });

  it('maticesCompatibles exige distancia mínima y evita rojo-verde', () => {
    expect(maticesCompatibles(215, 220)).toBe(false);
    expect(maticesCompatibles(5, 145)).toBe(false);
    expect(maticesCompatibles(215, 28)).toBe(true);
  });
});
