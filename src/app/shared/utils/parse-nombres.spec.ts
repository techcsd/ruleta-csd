import { describe, expect, it } from 'vitest';
import { parseNombres } from './parse-nombres';

describe('parseNombres', () => {
  it('separa por líneas, comas y punto y coma', () => {
    const r = parseNombres('Ana\nBeto, Carla;Dani\r\nElena');
    expect(r.nuevos).toEqual(['Ana', 'Beto', 'Carla', 'Dani', 'Elena']);
    expect(r.duplicados).toEqual([]);
  });

  it('recorta, colapsa espacios e ignora vacíos', () => {
    const r = parseNombres('  María   Pérez  \n\n   \n;; ,Juan ');
    expect(r.nuevos).toEqual(['María Pérez', 'Juan']);
  });

  it('deduplica sin distinguir mayúsculas dentro del texto pegado', () => {
    const r = parseNombres('Ana\nANA\nana\nBeto');
    expect(r.nuevos).toEqual(['Ana', 'Beto']);
    expect(r.duplicados).toEqual(['ANA', 'ana']);
  });

  it('omite los que ya existen (case-insensitive)', () => {
    const r = parseNombres('Ana\nCarla\nNuevo', ['ana', 'CARLA']);
    expect(r.nuevos).toEqual(['Nuevo']);
    expect(r.duplicados).toEqual(['Ana', 'Carla']);
  });

  it('devuelve vacío con texto vacío', () => {
    expect(parseNombres('  \n ,; ')).toEqual({ nuevos: [], duplicados: [] });
  });
});
