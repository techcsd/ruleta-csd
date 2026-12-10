import { describe, expect, it } from 'vitest';
import { ICONOS_PREMIO } from '../ui/icono-premio/iconos';
import { adivinarIcono, resolverIcono } from './iconos';

describe('RD-13: adivinarIcono', () => {
  it('Airfryer en todas sus formas', () => {
    for (const n of ['Airfryer', 'AIR FRYER 5L', 'Freidora de aire']) expect(adivinarIcono(n)).toBe('airfryer');
  });

  it('bono / efectivo', () => {
    expect(adivinarIcono('Bono RD$3,000')).toBe('bono');
    expect(adivinarIcono('Premio en efectivo')).toBe('bono');
  });

  it('Smart TV es tv y Smartwatch es reloj (el caso que más fácil se rompe)', () => {
    expect(adivinarIcono('Smart TV 50"')).toBe('tv');
    expect(adivinarIcono('Televisor 43')).toBe('tv');
    expect(adivinarIcono('Smartwatch')).toBe('reloj');
    expect(adivinarIcono('Reloj inteligente')).toBe('reloj');
  });

  it('café: cafetera y café molido caen en cafetera', () => {
    expect(adivinarIcono('Cafetera')).toBe('cafetera');
    expect(adivinarIcono('Café molido')).toBe('cafetera');
  });

  it('ignora tildes, mayúsculas, signos y plurales', () => {
    expect(adivinarIcono('Teléfono')).toBe('celular');
    expect(adivinarIcono('AUDÍFONOS Bluetooth')).toBe('audifonos');
    expect(adivinarIcono('Licuadoras')).toBe('licuadora');
    expect(adivinarIcono('  juego de OLLAS!! ')).toBe('olla');
    expect(adivinarIcono('Sábanas')).toBe('hogar');
    expect(adivinarIcono('Juego de cama')).toBe('hogar');
    expect(adivinarIcono('Tarjeta de regalo Supermercado')).toBe('regalo-tarjeta');
  });

  it('lo que no coincide es el genérico: nunca vacío ni null (E5)', () => {
    expect(adivinarIcono('Cosa rarísima que no existe')).toBe('regalo');
    expect(adivinarIcono('')).toBe('regalo');
    expect(adivinarIcono(null as unknown as string)).toBe('regalo');
  });

  it('todo lo que devuelve existe en el set', () => {
    for (const n of ['Airfryer', 'Nevera', 'Estufa', 'Plancha', 'Bocina', 'Laptop', 'Bicicleta', 'Abanico', 'Microondas', 'xyz']) {
      expect(Object.keys(ICONOS_PREMIO)).toContain(adivinarIcono(n));
    }
  });
});

describe('RD-13: resolverIcono', () => {
  it('el guardado manda', () => {
    expect(resolverIcono('nevera', 'Airfryer')).toBe('nevera');
  });
  it('una clave muerta cae al adivinador', () => {
    expect(resolverIcono('inventado-xyz', 'Airfryer')).toBe('airfryer');
    expect(resolverIcono('constructor', 'Airfryer')).toBe('airfryer');
  });
  it('sin nada: genérico', () => {
    expect(resolverIcono(null, '')).toBe('regalo');
    expect(resolverIcono(undefined, '')).toBe('regalo');
  });
});
