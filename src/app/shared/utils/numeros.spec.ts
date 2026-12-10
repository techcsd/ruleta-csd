import { describe, expect, it } from 'vitest';
import { coincideBusqueda, contarNumeros, estadoNumero, listaDeNumeros, mensajeEliminar, rangoNuevo, siguienteNumero } from './numeros';

const p = (o: Partial<{ numero: number | null; activo: boolean; ya_gano: boolean; categoria_id: string; nombre: string; es_prueba: boolean }> = {}) => ({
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
    expect(contarNumeros(lista, false, CON)).toEqual({ numeros: 4, presentes: 3, enJuego: 1, yaGanaron: 1, pruebas: 0 });
  });
  it('RD-11: los de prueba cuentan como número pero no en presentes, en juego ni ya ganaron', () => {
    const lista = [p(), p({ numero: 2, es_prueba: true }), p({ numero: 3, es_prueba: true, ya_gano: true })];
    expect(contarNumeros(lista, false, CON)).toEqual({ numeros: 3, presentes: 1, enJuego: 1, yaGanaron: 0, pruebas: 2 });
  });
});

describe('RD-11: estado de prueba', () => {
  it('va por encima de ya ganó, ausente, sin número y sin premios', () => {
    expect(estadoNumero(p({ es_prueba: true }), false, CON)).toBe('prueba');
    expect(estadoNumero(p({ es_prueba: true, ya_gano: true }), false, CON)).toBe('prueba');
    expect(estadoNumero(p({ es_prueba: true, activo: false }), false, CON)).toBe('prueba');
    expect(estadoNumero(p({ es_prueba: true, numero: null }), false, CON)).toBe('prueba');
    expect(estadoNumero(p({ es_prueba: true, categoria_id: 'x' }), false, CON)).toBe('prueba');
    expect(estadoNumero(p({ es_prueba: false }), false, CON)).toBe('en-juego');
  });
});

describe('RD-10: mensaje de confirmación del borrado masivo', () => {
  it('con pocos números los nombra todos', () => {
    expect(mensajeEliminar([22, 4, 5, 9, 12, 18, 21])).toBe('Se eliminarán 7 números: 4, 5, 9, 12, 18, 21, 22. Esta acción no se puede deshacer.');
    expect(mensajeEliminar([7])).toBe('Se eliminará 1 número: 7. Esta acción no se puede deshacer.');
  });
  it('con 20 números lista 15 y dice "…y 5 más"', () => {
    const veinte = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(listaDeNumeros(veinte)).toBe('1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15 …y 5 más');
    expect(mensajeEliminar(veinte)).toContain('…y 5 más');
    expect(listaDeNumeros(veinte.slice(0, 15))).not.toContain('más');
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
