import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { Sorteo } from '../models/sorteo.model';
import { SupabaseService } from '../supabase/supabase.service';
import { INTERVALO_SONDEO_MS } from '../../shared/utils/refresco';
import { EstadoPublicoService } from './estado-publico.service';
import { GiroService } from './giro.service';
import { NumerosService } from './numeros.service';
import { RealtimeService } from './realtime.service';
import { ResultadosService } from './resultados.service';
import { RuletaSesion } from './ruleta-sesion.service';
import { SorteosService } from './sorteos.service';

const SORTEO = {
  id: 's1',
  nombre: 'Fiesta',
  estado: 'activo',
  giro_habilitado: false,
  auto_bloquear_tras_giro: false,
  permitir_repetidos: false,
  respaldo_premio_id: null,
  giro_solicitud: 0,
  giro_atendido: 0,
} as unknown as Sorteo;

const NUMEROS = [
  { id: 'a', numero: 1 },
  { id: 'b', numero: 2 },
];

function montar(opciones: { estado?: () => Promise<unknown>; activo?: () => Promise<Sorteo | null> } = {}) {
  const obtenerActivo = vi.fn(opciones.activo ?? (() => Promise.resolve(SORTEO)));
  const estadoPublico = vi.fn(
    opciones.estado ??
      (() => Promise.resolve({ sorteo: SORTEO, numeros: NUMEROS, conteos: { numeros: 2, unidades: 5 }, ganadores: [], premioRespaldo: null })),
  );
  const enJuego = vi.fn(() => Promise.resolve(NUMEROS));
  const conteos = vi.fn(() => Promise.resolve({ numeros: 2, unidades: 5 }));
  const resultadosPublicos = vi.fn(() => Promise.resolve([]));
  TestBed.configureTestingModule({
    providers: [
      RuletaSesion,
      { provide: AuthService, useValue: { inicializar: () => Promise.resolve() } },
      { provide: SorteosService, useValue: { obtenerActivo } },
      { provide: EstadoPublicoService, useValue: { estadoPublico } },
      { provide: NumerosService, useValue: { enJuego, respaldo: enJuego, conteos, premioRespaldo: () => Promise.resolve(null) } },
      { provide: ResultadosService, useValue: { resultadosPublicos } },
      { provide: GiroService, useValue: {} },
      { provide: RealtimeService, useValue: { suscribirCambios: () => ({ cerrar() {} }), suscribirGiros: () => ({ cerrar() {}, notificar() {} }) } },
      { provide: SupabaseService, useValue: { mensajeError: (e: unknown) => String(e) } },
    ],
  });
  return { s: TestBed.inject(RuletaSesion), obtenerActivo, estadoPublico, enJuego, conteos, resultadosPublicos };
}

describe('RuletaSesion (RD-04 / RD-08 / RD-09)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('RD-04: el arranque usa una sola llamada a estado_publico y no las tres de antes', async () => {
    const { s, estadoPublico, obtenerActivo, enJuego, conteos, resultadosPublicos } = montar();
    await s.iniciar();
    expect(estadoPublico).toHaveBeenCalledTimes(1);
    expect(obtenerActivo).not.toHaveBeenCalled();
    expect(enJuego).not.toHaveBeenCalled();
    expect(conteos).not.toHaveBeenCalled();
    expect(resultadosPublicos).not.toHaveBeenCalled();
    expect(s.sorteo()?.id).toBe('s1');
    expect(s.numeros()).toEqual(NUMEROS);
    expect(s.totalNumeros()).toBe(2);
    expect(s.totalUnidades()).toBe(5);
    expect(s.cargando()).toBe(false);
  });

  it('RD-04: si estado_publico falla, cae al camino viejo y deja el mismo estado', async () => {
    const bueno = montar();
    await bueno.s.iniciar();
    const esperado = { sorteo: bueno.s.sorteo()?.id, numeros: bueno.s.numeros(), n: bueno.s.totalNumeros(), u: bueno.s.totalUnidades(), err: bueno.s.errorCarga() };
    TestBed.resetTestingModule();

    const malo = montar({ estado: () => Promise.reject(new Error('function ruleta.estado_publico does not exist')) });
    await malo.s.iniciar();
    expect(malo.obtenerActivo).toHaveBeenCalled();
    expect(malo.enJuego).toHaveBeenCalled();
    expect(malo.conteos).toHaveBeenCalled();
    expect(malo.resultadosPublicos).toHaveBeenCalled();
    expect({ sorteo: malo.s.sorteo()?.id, numeros: malo.s.numeros(), n: malo.s.totalNumeros(), u: malo.s.totalUnidades(), err: malo.s.errorCarga() }).toEqual(esperado);
    expect(malo.s.errorCarga()).toBe('');
  });

  it('RD-08: el sondeo pide el sorteo una sola vez por ciclo', async () => {
    const { s, obtenerActivo } = montar();
    s.activarSolicitudesRemotas();
    await s.iniciar();
    obtenerActivo.mockClear();
    await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS);
    expect(obtenerActivo).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS);
    expect(obtenerActivo).toHaveBeenCalledTimes(2);
  });

  it('RD-08: con la tarjeta del ganador abierta el ciclo sigue atendiendo solicitudes pero no refresca', async () => {
    const pedido = { ...SORTEO, giro_solicitud: 1, giro_atendido: 0 } as Sorteo;
    const { s, obtenerActivo } = montar();
    s.activarSolicitudesRemotas();
    await s.iniciar();
    s.ganadorRevelado.set({} as never);
    obtenerActivo.mockClear();
    obtenerActivo.mockResolvedValue(pedido);
    await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS);
    expect(obtenerActivo).toHaveBeenCalledTimes(1);
    expect(s.solicitudGiro()).toBe(1);
  });

  it('RD-09: tres fallos seguidos ponen sinConexion; un éxito lo quita; reintenta a 800 ms y 2 s', async () => {
    const { s, obtenerActivo } = montar();
    await s.iniciar();
    obtenerActivo.mockClear();
    obtenerActivo.mockRejectedValue(new Error('Failed to fetch'));

    await vi.advanceTimersByTimeAsync(INTERVALO_SONDEO_MS); // fallo 1
    expect(obtenerActivo).toHaveBeenCalledTimes(1);
    expect(s.sinConexion()).toBe(false);
    await vi.advanceTimersByTimeAsync(800); // reintento → fallo 2
    expect(obtenerActivo).toHaveBeenCalledTimes(2);
    expect(s.sinConexion()).toBe(false);
    await vi.advanceTimersByTimeAsync(2000); // reintento → fallo 3
    expect(obtenerActivo).toHaveBeenCalledTimes(3);
    expect(s.sinConexion()).toBe(true);
    await vi.advanceTimersByTimeAsync(1500); // ya no hay más reintentos hasta el ciclo normal
    expect(obtenerActivo).toHaveBeenCalledTimes(3);

    obtenerActivo.mockResolvedValue(SORTEO);
    await s.refrescar();
    expect(s.sinConexion()).toBe(false);
  });
});
