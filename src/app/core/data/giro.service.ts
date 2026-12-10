import { Injectable, inject } from '@angular/core';
import { GanadorGiro } from '../models/resultado.model';
import { SupabaseService } from '../supabase/supabase.service';

export const MENSAJES_GIRO: Record<string, string> = {
  GIRO_BLOQUEADO: 'La ruleta está bloqueada. Pide que la habiliten para girar.',
  PREMIO_AGOTADO: 'Ya se entregaron todas las unidades de este premio.',
  PREMIO_INVALIDO: 'El premio seleccionado no existe o está desactivado.',
  NO_AUTORIZADO: 'No tienes permiso para realizar esta acción.',
  CATEGORIA_INVALIDA: 'La categoría seleccionada no existe o no pertenece a este sorteo.',
  SORTEO_NO_ACTIVO: 'El sorteo no está activo.',
  SIN_PARTICIPANTES: 'No quedan participantes disponibles en esta categoría.',
  // ronda 3
  SIN_NUMEROS_EN_JUEGO: 'No quedan números en juego.',
  // ronda 5
  SIN_PREMIOS_EN_COLA: 'No quedan premios por sortear.',
  SIN_PARTICIPANTES_ELEGIBLES: 'No queda nadie que pueda ganar este premio. Pasa al siguiente o úsalo en la rifa de respaldo.',
  NUMERO_DUPLICADO: 'Ese número ya lo tiene otra persona en este sorteo.',
  NUMERO_INVALIDO: 'El número debe ser un entero mayor que cero.',
  NOMBRE_DUPLICADO: 'Ya hay alguien con ese nombre en la categoría de destino.',
  PARTICIPANTE_INVALIDO: 'El participante no existe.',
  SORTEO_CON_RESULTADOS: 'El sorteo ya tiene resultados: no se puede renumerar en pleno evento.',
  MODO_RESPALDO_ACTIVO: 'La rifa de respaldo está activa. Sal del modo respaldo para volver al sorteo normal.',
  RESPALDO_NO_ARMADO: 'Ese premio no está armado para la rifa de respaldo.',
  RESULTADO_YA_ANULADO: 'Ese resultado ya estaba anulado.',
  RESULTADO_NO_ENCONTRADO: 'No se encontró ese resultado.',
  SORTEO_NO_ENCONTRADO: 'No se encontró el sorteo.',
  // ronda 4
  PREMIO_CON_RESULTADOS: 'Este premio ya entregó unidades: no se puede mover ni borrar. Desactívalo si no quieres que siga saliendo.',
  CATEGORIA_OTRO_SORTEO: 'Esa categoría es de otro sorteo.',
  CATEGORIA_IGUAL: 'El premio ya está en esa categoría.',
};

// Traduce el error de PostgREST/Postgres a un mensaje en español.
export function mapearErrorGiro(error: { message?: string; code?: string } | null | undefined): string {
  const msg = error?.message ?? '';
  // el código más largo primero: SIN_PARTICIPANTES_ELEGIBLES contiene a SIN_PARTICIPANTES
  for (const codigo of Object.keys(MENSAJES_GIRO).sort((a, b) => b.length - a.length)) {
    if (msg.includes(codigo)) return MENSAJES_GIRO[codigo];
  }
  if (error?.code === '42501') return MENSAJES_GIRO['NO_AUTORIZADO'];
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sin conexión. No se pudo girar la ruleta.';
  return 'No se pudo girar la ruleta (falló la conexión o el servidor). Pide el giro otra vez.';
}

export class GiroError extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'GiroError';
  }
}

@Injectable({ providedIn: 'root' })
export class GiroService {
  private readonly sb = inject(SupabaseService).client;

  // Ronda 5: el ganador lo decide ruleta.girar_premio_actual() en PostgreSQL (premio de la cola → participante de su
  // categoría); aquí solo se recibe.
  async girarPremioActual(sorteoId: string): Promise<GanadorGiro> {
    return this.recibir(await this.sb.rpc('girar_premio_actual', { p_sorteo_id: sorteoId }));
  }

  // Rifa de respaldo: el premio viene dado y el ganador sale de los presentes (ruleta.rifa_respaldo).
  async rifaRespaldo(sorteoId: string, premioId: string): Promise<GanadorGiro> {
    return this.recibir(await this.sb.rpc('rifa_respaldo', { p_sorteo_id: sorteoId, p_premio_id: premioId }));
  }

  // Giro remoto (ordenado desde el móvil): la función espera la petición del admin, la reclama y gira en un solo viaje.
  // Devuelve null si nadie lo pidió o ya lo atendió otra presentación.
  async girarRemoto(sorteoId: string): Promise<GanadorGiro | null> {
    const res = await this.sb.rpc('girar_remoto', { p_sorteo_id: sorteoId });
    if (res.error) throw new GiroError(mapearErrorGiro(res.error));
    const fila = (Array.isArray(res.data) ? res.data[0] : res.data) as FilaGiro | undefined;
    return fila ? normalizarGiro(fila) : null;
  }

  private recibir(res: { data: unknown; error: { message?: string; code?: string } | null }): GanadorGiro {
    if (res.error) throw new GiroError(mapearErrorGiro(res.error));
    const fila = (Array.isArray(res.data) ? res.data[0] : res.data) as FilaGiro | undefined;
    if (!fila) throw new GiroError(MENSAJES_GIRO['SIN_PREMIOS_EN_COLA']);
    return normalizarGiro(fila);
  }
}

// girar_premio_actual / girar_remoto devuelven `premio_icono`; rifa_respaldo devuelve `icono`. Se unifica aquí.
type FilaGiro = Omit<GanadorGiro, 'icono'> & { icono?: string | null; premio_icono?: string | null };
export function normalizarGiro(f: FilaGiro): GanadorGiro {
  const { premio_icono, icono, ...resto } = f;
  return { ...resto, icono: premio_icono ?? icono ?? null };
}
