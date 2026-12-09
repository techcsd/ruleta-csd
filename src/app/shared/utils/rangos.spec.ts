import { describe, expect, it } from 'vitest';
import { MAX_NUMEROS_RANGO, listarNumeros, parsearRangos } from './rangos';

describe('parsearRangos', () => {
  it('expande números sueltos y rangos', () => {
    expect(parsearRangos('1-5, 9, 11-12')).toEqual({ numeros: [1, 2, 3, 4, 5, 9, 11, 12], error: null });
  });

  it('acepta espacios, comas y punto y coma como separadores', () => {
    expect(parsearRangos('3 1;2,  7').numeros).toEqual([1, 2, 3, 7]);
    expect(parsearRangos('1,,2;;;3').numeros).toEqual([1, 2, 3]);
  });

  it('acepta guion normal, medio y largo, con o sin espacios alrededor', () => {
    expect(parsearRangos('1-3').numeros).toEqual([1, 2, 3]);
    expect(parsearRangos('1–3').numeros).toEqual([1, 2, 3]);
    expect(parsearRangos('1 - 3').numeros).toEqual([1, 2, 3]);
    expect(parsearRangos('4 — 5').numeros).toEqual([4, 5]);
  });

  it('quita repetidos y ordena', () => {
    expect(parsearRangos('10, 2-4, 3, 10, 1').numeros).toEqual([1, 2, 3, 4, 10]);
  });

  it('un rango de un solo número es válido', () => {
    expect(parsearRangos('5-5').numeros).toEqual([5]);
  });

  it('rechaza rangos al revés con un mensaje claro', () => {
    const r = parsearRangos('20-1');
    expect(r.numeros).toEqual([]);
    expect(r.error).toContain('20-1');
    expect(r.error).toContain('al revés');
  });

  it('rechaza texto vacío, basura y el cero', () => {
    expect(parsearRangos('').error).toBeTruthy();
    expect(parsearRangos('  ,; ').error).toBeTruthy();
    expect(parsearRangos('1-5, abc').error).toContain('abc');
    expect(parsearRangos('0-3').error).toContain('empiezan en 1');
    expect(parsearRangos('1-2-3').error).toBeTruthy();
  });

  it('limita a 1000 números (incluso con un rango gigante, sin colgarse)', () => {
    expect(parsearRangos(`1-${MAX_NUMEROS_RANGO}`).numeros).toHaveLength(MAX_NUMEROS_RANGO);
    expect(parsearRangos(`1-${MAX_NUMEROS_RANGO + 1}`).error).toContain('1000');
    expect(parsearRangos('1-999999999').error).toContain('1000');
    // sumando varios rangos
    expect(parsearRangos('1-600, 601-1200').error).toContain('1000');
  });
});

describe('listarNumeros', () => {
  it('lista completos si son pocos y resume si son muchos', () => {
    expect(listarNumeros([102, 103, 104])).toBe('102, 103, 104');
    expect(listarNumeros([1, 2, 3, 4], 2)).toBe('1, 2 y 2 más');
  });
});
