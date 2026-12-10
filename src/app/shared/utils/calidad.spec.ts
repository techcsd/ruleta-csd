import { describe, expect, it } from 'vitest';
import { PersonaCalidad, analizarCalidad, compararListas } from './calidad';

const P = (numero: number, nombre: string): PersonaCalidad => ({ id: `id${numero}`, numero, nombre });

describe('analizarCalidad', () => {
  it('detecta las personas repetidas de la lista real', () => {
    const l = [
      P(1, 'IVAN LAPAIX FAMILIA'),
      P(2, 'IVAN LAPAIX'),
      P(3, 'EMMANUEL ENRIQUE PERALTA SANABRIA'),
      P(4, 'ENMANUEL PERALTA'),
      P(5, 'EDWARD MOTA CADET'),
      P(6, 'EDUAR MOTA'),
      P(7, 'JOHNERIS SEVERINO DE LOS SANTOS-HERRERO'),
      P(8, 'JOHNEIS SEVERINO'),
      P(9, 'WAGNER ELIEZER DE LOS SANTOS ALCANTARA'),
      P(10, 'WAGNER DE LOS SANTOS'),
    ];
    const dup = analizarCalidad(l).filter((h) => h.tipo !== 'acompanante' && h.tipo !== 'incompleto');
    const pares = dup.map((h) => [...h.numeros].sort((a, b) => a - b).join('-')).sort();
    expect(pares).toEqual(['1-2', '3-4', '5-6', '7-8', '9-10']);
  });

  it('no confunde un acompañante con su titular ni a dos personas distintas', () => {
    const l = [P(1, 'KENYI'), P(2, 'ESPOSA DE KENYI'), P(3, 'ELENA'), P(4, 'ELENA PEREZ'), P(5, 'JUAN PEREZ'), P(6, 'MARIA PEREZ')];
    const h = analizarCalidad(l);
    expect(h.some((x) => x.tipo === 'duplicado' || x.tipo === 'parecido' || x.tipo === 'error_escritura')).toBe(false);
    expect(h.filter((x) => x.tipo === 'acompanante').map((x) => x.numeros[0])).toEqual([2]);
    expect(h.filter((x) => x.tipo === 'incompleto').map((x) => x.numeros[0]).sort()).toEqual([1, 3]);
  });

  it('marca el mismo nombre repetido', () => {
    const h = analizarCalidad([P(1, 'Ana Gómez'), P(2, 'ANA GOMEZ')]);
    expect(h[0].tipo).toBe('duplicado');
  });
});

describe('compararListas', () => {
  it('encuentra lo que falta y lo que sobra', () => {
    const r = compararListas(['Ana Gómez', 'Luis Pérez', 'Ramón Díaz'], [P(1, 'ANA GOMEZ'), P(2, 'Luis Perez'), P(3, 'Otro Nombre')]);
    expect(r.faltan).toEqual(['Ramón Díaz']);
    expect(r.sobran.map((p) => p.numero)).toEqual([3]);
  });
});
