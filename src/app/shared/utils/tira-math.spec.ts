import { describe, expect, it } from 'vitest';
import { completarPozo } from './tira-math';

const f = (id: string) => ({ id, etiqueta: id.toUpperCase() });

describe('completarPozo', () => {
  it('con una sola carta completa con relleno hasta el mínimo, sin repetir ni pisar al elegible', () => {
    const r = completarPozo([f('a')], ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map(f), 5);
    expect(r.length).toBe(5);
    expect(r[0].id).toBe('a');
    expect(new Set(r.map((s) => s.id)).size).toBe(5);
  });
  it('no toca un pozo ya suficiente ni uno vacío', () => {
    const real = ['a', 'b', 'c'].map(f);
    expect(completarPozo(real, [f('z')], 3)).toBe(real);
    expect(completarPozo([], [f('z')], 3)).toEqual([]);
  });
});
