import { describe, expect, it } from 'vitest';
import { coincideBusqueda, contarNumeros, estadoNumero, listaDeNumeros, mensajeEliminar, mensajeMover, rangoNuevo, siguienteNumero } from './numeros';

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
  it('precedencia: ausente > ya ganó > categoría sin premios (RE-01: el número ya no cuenta)', () => {
    expect(estadoNumero(p({ numero: null }), false, CON)).toBe('en-juego');
    expect(estadoNumero(p({ activo: false, ya_gano: true, categoria_id: 'x' }), false, CON)).toBe('ausente');
    expect(estadoNumero(p({ ya_gano: true, categoria_id: 'x' }), false, CON)).toBe('ya-gano');
    expect(estadoNumero(p({ categoria_id: 'x' }), false, CON)).toBe('sin-premios');
  });
  it('con repetidos permitidos haber ganado no excluye', () => {
    expect(estadoNumero(p({ ya_gano: true }), true, CON)).toBe('en-juego');
  });
});

describe('contarNumeros', () => {
  it('cuenta participantes, presentes, en juego y ya ganaron (RE-01: no depende del número)', () => {
    const lista = [p(), p({ numero: 2, activo: false }), p({ numero: 3, ya_gano: true }), p({ numero: 4, categoria_id: 'x' }), p({ numero: null })];
    expect(contarNumeros(lista, false, CON)).toEqual({ numeros: 5, presentes: 4, enJuego: 2, yaGanaron: 1, pruebas: 0 });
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

describe('RD-10 / RE-01: mensaje de confirmación del borrado masivo (por nombre)', () => {
  it('con pocos nombra a todos', () => {
    expect(mensajeEliminar(['ANA', 'EL FLACO'])).toBe('Se eliminarán 2 participantes: ANA, EL FLACO. Esta acción no se puede deshacer.');
    expect(mensajeEliminar(['IVAN LAPAIX'])).toBe('Se eliminará 1 participante: IVAN LAPAIX. Esta acción no se puede deshacer.');
  });
  it('con muchos lista 8 y dice "…y N más"', () => {
    const veinte = Array.from({ length: 20 }, (_, i) => `P${i + 1}`);
    expect(mensajeEliminar(veinte)).toContain('P8 …y 12 más');
    expect(mensajeEliminar(veinte)).not.toContain('P9,');
  });
  it('listaDeNumeros sigue disponible para el importador', () => {
    expect(listaDeNumeros([3, 1, 2])).toBe('1, 2, 3');
  });
});

describe('RE-02: mensaje de «Mover a categoría»', () => {
  it('dice cuántos se mueven y a dónde', () => {
    expect(mensajeMover(1, 'Oro', 0)).toBe('Se moverá 1 participante a la categoría «Oro».');
    expect(mensajeMover(40, 'Plata', 0)).toBe('Se moverán 40 participantes a la categoría «Plata».');
  });
  it('avisa de quien ya ganó: su resultado no cambia', () => {
    expect(mensajeMover(5, 'Oro', 2)).toContain('2 ya ganaron');
    expect(mensajeMover(5, 'Oro', 1)).toContain('1 ya ganó');
    expect(mensajeMover(5, 'Oro', 1)).toContain('su resultado no cambia');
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
  it('RE-01: ya no se busca por número', () => {
    expect(coincideBusqueda(p({ numero: 96 }), '96')).toBe(false);
    expect(coincideBusqueda(p({ numero: 96, nombre: 'Equipo 96' }), '96')).toBe(true); // solo por nombre
  });
  it('consulta vacía coincide con todo', () => {
    expect(coincideBusqueda(p(), '  ')).toBe(true);
  });
});
