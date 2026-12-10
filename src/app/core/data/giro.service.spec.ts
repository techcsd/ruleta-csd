import { describe, expect, it } from 'vitest';
import { MENSAJES_GIRO, mapearErrorGiro, normalizarGiro } from './giro.service';

describe('mapearErrorGiro', () => {
  it('traduce cada código conocido al español', () => {
    for (const codigo of ['GIRO_BLOQUEADO', 'PREMIO_AGOTADO', 'PREMIO_INVALIDO', 'NO_AUTORIZADO', 'CATEGORIA_INVALIDA', 'SORTEO_NO_ACTIVO', 'SIN_PARTICIPANTES', 'NUMERO_DUPLICADO', 'SORTEO_CON_RESULTADOS', 'SIN_NUMEROS_EN_JUEGO', 'MODO_RESPALDO_ACTIVO', 'RESPALDO_NO_ARMADO', 'NOMBRE_DUPLICADO', 'RESULTADO_YA_ANULADO', 'SIN_PREMIOS_EN_COLA', 'SIN_PARTICIPANTES_ELEGIBLES']) {
      expect(mapearErrorGiro({ message: codigo })).toBe(MENSAJES_GIRO[codigo]);
    }
  });

  it('reconoce el código dentro de un mensaje más largo', () => {
    expect(mapearErrorGiro({ message: 'P0001: SIN_PARTICIPANTES' })).toBe(MENSAJES_GIRO['SIN_PARTICIPANTES']);
  });

  it('RE-07: SIN_PARTICIPANTES_ELEGIBLES no se confunde con SIN_PARTICIPANTES', () => {
    expect(mapearErrorGiro({ message: 'SIN_PARTICIPANTES_ELEGIBLES' })).toContain('rifa de respaldo');
    expect(mapearErrorGiro({ message: 'SIN_PREMIOS_EN_COLA' })).toBe('No quedan premios por sortear.');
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

describe('normalizarGiro', () => {
  const base = { participante_id: 'p', nombre: 'ANA', premio_id: 'x', premio_descripcion: 'TV', premio_valor: null, premio_cantidad_indice: 1, premio_cantidad: 1, restantes: 0 };
  it('unifica premio_icono (motor nuevo) e icono (respaldo) en `icono`', () => {
    expect(normalizarGiro({ ...base, premio_icono: 'tv' }).icono).toBe('tv');
    expect(normalizarGiro({ ...base, icono: 'olla' }).icono).toBe('olla');
    expect(normalizarGiro(base).icono).toBeNull();
    expect('premio_icono' in normalizarGiro({ ...base, premio_icono: 'tv' })).toBe(false);
  });
});
