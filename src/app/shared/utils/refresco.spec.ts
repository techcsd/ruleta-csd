import { describe, expect, it } from 'vitest';
import { Sorteo } from '../../core/models/sorteo.model';
import { decidirRefresco, firmaGanadores, mismaLista, sorteoCambio } from './refresco';

const sorteo = (id: string, extra: Partial<Sorteo> = {}): Sorteo => ({
  id,
  nombre: 'S',
  descripcion: null,
  estado: 'activo',
  permitir_repetidos: false,
  permitir_giro_publico: false,
  giro_habilitado: false,
  auto_bloquear_tras_giro: true,
  respaldo_premio_id: null,
  giro_solicitud: 0,
  giro_atendido: 0,
  giro_solicitado_en: null,
  creado_en: '',
  actualizado_en: '',
  ...extra,
});

describe('sondeo de la vista pública', () => {
  it('sin sorteo activo antes y después: no hay nada que hacer (pero el sondeo SIGUE corriendo)', () => {
    expect(decidirRefresco(null, null, false)).toBe('nada');
  });

  it('Bug A: aparece un sorteo activo cuando no había ninguno → recarga completa', () => {
    expect(decidirRefresco(null, sorteo('s1'), false)).toBe('recarga-total');
  });

  it('el sorteo activo desaparece o cambia por otro → recarga completa', () => {
    expect(decidirRefresco(sorteo('s1'), null, false)).toBe('recarga-total');
    expect(decidirRefresco(sorteo('s1'), sorteo('s2'), false)).toBe('recarga-total');
  });

  it('Bug B: mismo sorteo con otro valor del habilitador → actualización ligera', () => {
    expect(decidirRefresco(sorteo('s1'), sorteo('s1', { giro_habilitado: true }), false)).toBe('actualizar');
  });

  it('tras un error de carga siempre se reintenta todo (recuperación tras cortar la red)', () => {
    expect(decidirRefresco(null, null, true)).toBe('recarga-total');
    expect(decidirRefresco(sorteo('s1'), sorteo('s1'), true)).toBe('recarga-total');
  });

  it('solo se considera cambio lo que ve el público', () => {
    expect(sorteoCambio(sorteo('s1'), sorteo('s1'))).toBe(false);
    expect(sorteoCambio(sorteo('s1'), sorteo('s1', { giro_habilitado: true }))).toBe(true);
    expect(sorteoCambio(sorteo('s1'), sorteo('s1', { actualizado_en: 'otro' }))).toBe(false);
    expect(sorteoCambio(null, sorteo('s1'))).toBe(true);
    expect(sorteoCambio(null, null)).toBe(false);
  });
});

describe('mismaLista', () => {
  const a = [{ id: '1', nombre: 'Ana' }, { id: '2', nombre: 'Luis' }];
  it('detecta igualdad exacta (no se reinicia la rueda sin motivo)', () => {
    expect(mismaLista(a, [...a])).toBe(true);
  });
  it('detecta cambios de contenido, orden o tamaño', () => {
    expect(mismaLista(a, [a[1], a[0]])).toBe(false);
    expect(mismaLista(a, [a[0]])).toBe(false);
    expect(mismaLista(a, [a[0], { id: '2', nombre: 'Luisa' }])).toBe(false);
  });
});

describe('ronda 3: modo respaldo y huella de ganadores', () => {
  it('armar o desarmar el modo respaldo cuenta como cambio visible', () => {
    expect(sorteoCambio(sorteo('s1'), sorteo('s1', { respaldo_premio_id: 'p1' }))).toBe(true);
    expect(sorteoCambio(sorteo('s1', { respaldo_premio_id: 'p1' }), sorteo('s1', { respaldo_premio_id: 'p1' }))).toBe(false);
  });

  it('firmaGanadores cambia con un ganador nuevo o al anularse el más reciente, aunque la longitud sea la misma', () => {
    const f = (premio_id: string, girado_en: string) => ({ premio_id, premio_cantidad_indice: 1, girado_en });
    const a = [f('p1', '2026-12-09T20:00:00Z')];
    expect(firmaGanadores(a)).toBe(firmaGanadores([...a]));
    expect(firmaGanadores([f('p2', '2026-12-09T20:05:00Z'), ...a])).not.toBe(firmaGanadores(a));
    // con el límite de 100 filas la longitud no cambia, pero entra uno nuevo y sale el más antiguo
    expect(firmaGanadores([f('p3', '2026-12-09T21:00:00Z')])).not.toBe(firmaGanadores(a));
    expect(firmaGanadores([])).toBe('0|');
  });
});
