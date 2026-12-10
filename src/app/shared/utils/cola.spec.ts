import { describe, expect, it } from 'vitest';
import { UnidadCola, conPrioridad, mezclar, moverA, moverUno, premiosEnOrden, seSaltara, unidadActual, unidadesPendientes, unidadesSaltadas } from './cola';

const u = (posicion: number, premio_id: string, unidad_indice: number, extra: Partial<UnidadCola> = {}): UnidadCola => ({
  posicion, premio_id, categoria_id: 'c-' + premio_id, descripcion: premio_id.toUpperCase(), valor: null, icono: null,
  cantidad: 2, unidad_indice, entregado: false, elegibles: 3, ...extra,
});

describe('cola (RE-04 / RE-10)', () => {
  const cola = [
    u(1, 'a', 1, { entregado: true }),
    u(2, 'a', 2, { elegibles: 0 }),
    u(3, 'b', 1, { elegibles: 0 }),
    u(4, 'b', 2, { elegibles: 0 }),
    u(5, 'c', 1),
    u(6, 'c', 2),
  ];

  it('RE-10: la unidad actual salta lo entregado y lo que no tiene elegibles', () => {
    expect(unidadActual(cola)?.premio_id).toBe('c');
    expect(unidadActual(cola)?.unidad_indice).toBe(1);
    expect(unidadActual(cola.map((x) => ({ ...x, entregado: true })))).toBeNull();
    expect(unidadActual([])).toBeNull();
  });

  it('RE-10: cuenta las unidades que se saltarán y las pendientes', () => {
    expect(cola.filter(seSaltara).map((x) => x.posicion)).toEqual([2, 3, 4]);
    expect(unidadesSaltadas(cola)).toBe(3);
    expect(unidadesPendientes(cola)).toBe(5);
  });

  it('agrupa unidades en premios, en el orden de la cola, con entregadas y pendientes', () => {
    const p = premiosEnOrden(cola);
    expect(p.map((x) => x.premio_id)).toEqual(['a', 'b', 'c']);
    expect(p[0]).toMatchObject({ entregadas: 1, pendientes: 1 });
    expect(p[2]).toMatchObject({ entregadas: 0, pendientes: 2, elegibles: 3 });
  });

  it('«Sortear este ahora»: el premio elegido va a la cabeza y los demás conservan su orden', () => {
    expect(conPrioridad(['a', 'b', 'c', 'd'], 'c')).toEqual(['c', 'a', 'b', 'd']);
    expect(conPrioridad(['a', 'b'], 'a')).toEqual(['a', 'b']);
    expect(conPrioridad(['a', 'b'], 'zzz')).toEqual(['a', 'b']);
  });

  it('mover: flechas y arrastrar; los bordes no hacen nada y no mutan el original', () => {
    const l = ['a', 'b', 'c'];
    expect(moverUno(l, 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moverUno(l, 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moverUno(l, 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moverUno(l, 2, 1)).toEqual(['a', 'b', 'c']);
    expect(moverA(l, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(moverA(l, 2, 0)).toEqual(['c', 'a', 'b']);
    expect(moverA(l, 1, 1)).toEqual(l);
    expect(l).toEqual(['a', 'b', 'c']);
  });

  it('mezclar: es una permutación (nada se pierde ni se duplica) y respeta el generador', () => {
    const l = Array.from({ length: 20 }, (_, i) => i);
    const m = mezclar(l, () => 0.3);
    expect([...m].sort((a, b) => a - b)).toEqual(l);
    expect(mezclar(l, () => 0.3)).toEqual(m);
    expect(mezclar([], Math.random)).toEqual([]);
  });
});
