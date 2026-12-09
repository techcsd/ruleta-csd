import { describe, expect, it } from 'vitest';
import { coincideBusqueda, contarNumeros, estadoNumero, rangoNuevo, siguienteNumero } from './numeros';

const p = (o: Partial<{ numero: number | null; activo: boolean; ya_gano: boolean; categoria_id: string; nombre: string }> = {}) => ({
  numero: 1,
  activo: true,
  ya_gano: false,
  categoria_id: 'oro',
  nombre: 'Ana',
  ...o,
});
const CON = new Set(['oro', 'plata']);

describe('estadoNumero', () => {
  it('en juego cuando está presente, no ha ganado y su categoría tiene premios', () => {
    expect(estadoNumero(p(), false, CON)).toBe('en-juego');
  });
  it('precedencia: sin número > ausente > ya ganó > categoría sin premios', () => {
    expect(estadoNumero(p({ numero: null, activo: false, ya_gano: true, categoria_id: 'x' }), false, CON)).toBe('sin-numero');
    expect(estadoNumero(p({ activo: false, ya_gano: true, categoria_id: 'x' }), false, CON)).toBe('ausente');
    expect(estadoNumero(p({ ya_gano: true, categoria_id: 'x' }), false, CON)).toBe('ya-gano');
    expect(estadoNumero(p({ categoria_id: 'x' }), false, CON)).toBe('sin-premios');
  });
  it('con repetidos permitidos haber ganado no excluye', () => {
    expect(estadoNumero(p({ ya_gano: true }), true, CON)).toBe('en-juego');
  });
});

describe('contarNumeros', () => {
  it('cuenta números, presentes, en juego y ya ganaron (ignora los sin número)', () => {
    const lista = [p(), p({ numero: 2, activo: false }), p({ numero: 3, ya_gano: true }), p({ numero: 4, categoria_id: 'x' }), p({ numero: null })];
    expect(contarNumeros(lista, false, CON)).toEqual({ numeros: 4, presentes: 3, enJuego: 1, yaGanaron: 1 });
  });
});

describe('siguienteNumero / rangoNuevo', () => {
  it('continúa desde el mayor existente', () => {
    expect(siguienteNumero([])).toBe(1);
    expect(siguienteNumero([{ numero: 3 }, { numero: null }, { numero: 70 }])).toBe(71);
    expect(rangoNuevo(71, 34)).toEqual({ desde: 71, hasta: 104 });
    expect(rangoNuevo(71, 0)).toBeNull();
  });
});

describe('coincideBusqueda', () => {
  it('busca por nombre sin acentos ni mayúsculas', () => {
    expect(coincideBusqueda(p({ nombre: 'Juan Pérez' }), 'perez')).toBe(true);
    expect(coincideBusqueda(p({ nombre: 'Juan Pérez' }), 'MARIA')).toBe(false);
  });
  it('busca por número (con o sin #)', () => {
    expect(coincideBusqueda(p({ numero: 96 }), '96')).toBe(true);
    expect(coincideBusqueda(p({ numero: 96 }), '#9')).toBe(true);
    expect(coincideBusqueda(p({ numero: 96 }), '69')).toBe(false);
  });
  it('consulta vacía coincide con todo', () => {
    expect(coincideBusqueda(p(), '  ')).toBe(true);
  });
});
