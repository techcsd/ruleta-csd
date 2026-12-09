import { describe, expect, it } from 'vitest';
import { MENSAJES_GIRO, mapearErrorGiro } from './giro.service';

describe('mapearErrorGiro', () => {
  it('traduce cada código conocido al español', () => {
    for (const codigo of ['GIRO_BLOQUEADO', 'PREMIO_AGOTADO', 'PREMIO_INVALIDO', 'NO_AUTORIZADO', 'CATEGORIA_INVALIDA', 'SORTEO_NO_ACTIVO', 'SIN_PARTICIPANTES', 'NUMERO_DUPLICADO', 'SORTEO_CON_RESULTADOS', 'SIN_NUMEROS_EN_JUEGO', 'MODO_RESPALDO_ACTIVO', 'RESPALDO_NO_ARMADO', 'NOMBRE_DUPLICADO', 'RESULTADO_YA_ANULADO']) {
      expect(mapearErrorGiro({ message: codigo })).toBe(MENSAJES_GIRO[codigo]);
    }
  });

  it('reconoce el código dentro de un mensaje más largo', () => {
    expect(mapearErrorGiro({ message: 'P0001: SIN_PARTICIPANTES' })).toBe(MENSAJES_GIRO['SIN_PARTICIPANTES']);
  });

  it('el SQLSTATE 42501 equivale a NO_AUTORIZADO', () => {
    expect(mapearErrorGiro({ code: '42501', message: 'permission denied' })).toBe(MENSAJES_GIRO['NO_AUTORIZADO']);
  });

  it('errores de red y desconocidos tienen mensaje genérico', () => {
    expect(mapearErrorGiro({ message: 'TypeError: Failed to fetch' })).toContain('conexión');
    expect(mapearErrorGiro({ message: 'algo raro' })).toContain('No se pudo girar');
    expect(mapearErrorGiro(null)).toContain('No se pudo girar');
  });

  it('los mensajes no filtran información de preselección', () => {
    for (const m of Object.values(MENSAJES_GIRO)) expect(m.toLowerCase()).not.toMatch(/preselec|truc|rig/);
  });
});
