import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../auth/auth.service';
import { Sorteo } from '../models/sorteo.model';
import { SupabaseService } from '../supabase/supabase.service';
import { INTERVALO_SONDEO_MS } from '../../shared/utils/refresco';
import { EstadoPublicoService } from './estado-publico.service';
import { GiroService } from './giro.service';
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
  { id: 'a', etiqueta: 'ANA PEREZ' },
  { id: 'b', etiqueta: 'EL FLACO' },
];
const PREMIO1 = { premio_id: 'p1', descripcion: 'Airfryer', valor: 5000, icono: 'airfryer', unidad_indice: 1, cantidad: 2 };
const PREMIO2 = { premio_id: 'p2', descripcion: 'Licuadora', valor: 3000, icono: null, unidad_indice: 1, cantidad: 1 };
const ESTADO = { sorteo: SORTEO, premioActual: PREMIO1, elegibles: NUMEROS, relleno: [], ganadores: [], premioRespaldo: null };

function montar(opciones: { estado?: () => Promise<unknown>; activo?: () => Promise<Sorteo | null>; giro?: () => Promise<unknown> } = {}) {
  const obtenerActivo = vi.fn(opciones.activo ?? (() => Promise.resolve(SORTEO)));
  const estadoPublico = vi.fn(opciones.estado ?? (() => Promise.resolve(ESTADO)));
  const resultadosPublicos = vi.fn(() => Promise.resolve([]));
  const girarPremioActual = vi.fn(opciones.giro ?? (() => Promise.resolve(null)));
  TestBed.configureTestingModule({
    providers: [
      RuletaSesion,
      { provide: AuthService, useValue: { inicializar: () => Promise.resolve() } },
      { provide: SorteosService, useValue: { obtenerActivo } },
      { provide: EstadoPublicoService, useValue: { estadoPublico } },
      { provide: ResultadosService, useValue: { resultadosPublicos } },
      { provide: GiroService, useValue: { girarPremioActual } },
      { provide: RealtimeService, useValue: { suscribirCambios: () => ({ cerrar() {} }), suscribirGiros: () => ({ cerrar() {}, notificar() {} }) } },
      { provide: SupabaseService, useValue: { mensajeError: (e: unknown) => String(e) } },
    ],
  });
  return { s: TestBed.inject(RuletaSesion), obtenerActivo, estadoPublico, resultadosPublicos, girarPremioActual };
}

describe('RuletaSesion (RD-04 / RD-08 / RD-09)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('RD-04/RE-09: el arranque usa una sola llamada a estado_publico y carga premio actual + elegibles', async () => {
    const { s, estadoPublico, obtenerActivo, resultadosPublicos } = montar();
    await s.iniciar();
    expect(estadoPublico).toHaveBeenCalledTimes(1);
    expect(obtenerActivo).not.toHaveBeenCalled();
    expect(resultadosPublicos).not.toHaveBeenCalled();
    expect(s.sorteo()?.id).toBe('s1');
    expect(s.numeros()).toEqual(NUMEROS);
    expect(s.premioActual()?.descripcion).toBe('Airfryer');
    expect(s.cargando()).toBe(false);
  });

  it('RE-09: ya no hay camino de respaldo al estilo viejo: si estado_publico falla se muestra el error y no se llama a nada más', async () => {
    const malo = montar({ estado: () => Promise.reject(new Error('function ruleta.estado_publico does not exist')) });
    await malo.s.iniciar();
    expect(malo.obtenerActivo).not.toHaveBeenCalled();
    expect(malo.s.errorCarga()).toContain('estado_publico');
    expect(malo.s.cargando()).toBe(false);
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

  // --- RE-07 / RE-05: la regla de privacidad del giro con el motor invertido ---
  function conGiro(extra: { estadoDespues?: unknown } = {}) {
    const giro = {
      participante_id: 'a',
      nombre: 'ANA PEREZ',
      premio_id: 'p1',
      premio_descripcion: 'Airfryer',
      premio_valor: 5000,
      premio_cantidad_indice: 1,
      premio_cantidad: 2,
      restantes: 1,
      icono: 'airfryer',
      proximo_descripcion: 'Licuadora',
      proximo_icono: null,
    };
    const hab = { ...SORTEO, giro_habilitado: true } as Sorteo;
    let llamadas = 0;
    const m = montar({
      estado: () => Promise.resolve(llamadas++ === 0 ? { ...ESTADO, sorteo: hab } : (extra.estadoDespues ?? { ...ESTADO, sorteo: hab, premioActual: PREMIO2, elegibles: [NUMEROS[1]] })),
      giro: () => Promise.resolve(giro),
    });
    let soltar: (v: boolean) => void = () => undefined;
    const animacion = new Promise<boolean>((r) => (soltar = r));
    const tira = { girarHasta: vi.fn(() => animacion) } as never;
    return { ...m, tira, soltar, giro };
  }

  it('RE-07: tras girar() nada del ganador está en ningún signal hasta que la animación resuelve', async () => {
    const { s, tira, soltar, girarPremioActual } = conGiro();
    await s.iniciar();
    const girando = s.girar(tira);
    await vi.advanceTimersByTimeAsync(10);
    expect(girarPremioActual).toHaveBeenCalledTimes(1);
    // el servidor ya contestó, la tira sigue animando: nada del resultado es visible
    expect(s.ganadorRevelado()).toBeNull();
    expect(s.ganadores()).toEqual([]);
    expect(s.premioActual()?.descripcion).toBe('Airfryer');
    expect(s.numeros()).toEqual(NUMEROS);
    expect(s.errorGiro()).toBe('');
    expect(JSON.stringify([s.ganadorRevelado(), s.ganadores(), s.numeros(), s.premioActual()])).not.toContain('"nombre":"ANA PEREZ"');
    soltar(true);
    await girando;
    expect(s.ganadorRevelado()?.nombre).toBe('ANA PEREZ');
    expect(s.ganadores().some((g) => g.nombre_participante === 'ANA PEREZ')).toBe(true);
  });

  it('RE-05: la cabecera no cambia de premio mientras la tarjeta está abierta; sí al cerrarla', async () => {
    const { s, tira, soltar } = conGiro();
    await s.iniciar();
    soltar(true);
    await s.girar(tira);
    expect(s.ganadorRevelado()).not.toBeNull();
    expect(s.premioActual()?.descripcion).toBe('Airfryer'); // el giro ya terminó, pero la cabecera sigue
    expect(s.numeros()).toEqual(NUMEROS); // la tira tampoco se toca con la tarjeta abierta
    await s.descartarGanador();
    expect(s.ganadorRevelado()).toBeNull();
    expect(s.premioActual()?.descripcion).toBe('Licuadora');
    expect(s.numeros()).toEqual([NUMEROS[1]]);
  });

  it('RE-05: si no se puede recargar al cerrar la tarjeta, se anuncia el proximo_descripcion de la respuesta del giro', async () => {
    const { s, tira, soltar } = conGiro();
    await s.iniciar();
    const fallo = vi.spyOn(TestBed.inject(EstadoPublicoService), 'estadoPublico').mockRejectedValue(new Error('sin red'));
    soltar(true);
    await s.girar(tira);
    await s.descartarGanador();
    expect(fallo).toHaveBeenCalled();
    expect(s.premioActual()?.descripcion).toBe('Licuadora');
  });

  it('RE-07: puedeGirar exige ruleta habilitada, gente en la tira y un premio actual', async () => {
    const { s } = conGiro();
    await s.iniciar();
    expect(s.puedeGirar()).toBe(true);
    s.premioActual.set(null);
    expect(s.puedeGirar()).toBe(false);
    s.premioActual.set(PREMIO1);
    s.numeros.set([]);
    expect(s.puedeGirar()).toBe(false);
  });
});
