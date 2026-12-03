import { Injectable, inject } from '@angular/core';
import { GanadorGiro } from '../models/resultado.model';
import { SupabaseService } from '../supabase/supabase.service';

export const MENSAJES_GIRO: Record<string, string> = {
  NO_AUTORIZADO: 'No tienes permiso para girar la ruleta. Inicia sesión como administrador.',
  CATEGORIA_INVALIDA: 'La categoría seleccionada no existe o está desactivada.',
  SORTEO_NO_ACTIVO: 'El sorteo no está activo.',
  SIN_PARTICIPANTES: 'No quedan participantes disponibles en esta categoría.',
};

// Traduce el error de PostgREST/Postgres a un mensaje en español.
export function mapearErrorGiro(error: { message?: string; code?: string } | null | undefined): string {
  const msg = error?.message ?? '';
  for (const codigo of Object.keys(MENSAJES_GIRO)) {
    if (msg.includes(codigo)) return MENSAJES_GIRO[codigo];
  }
  if (error?.code === '42501') return MENSAJES_GIRO['NO_AUTORIZADO'];
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Sin conexión. No se pudo girar la ruleta.';
  return 'No se pudo girar la ruleta. Intenta de nuevo.';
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

  // El ganador lo decide ruleta.girar() en PostgreSQL; aquí solo se recibe.
  async girar(categoriaId: string): Promise<GanadorGiro> {
    const { data, error } = await this.sb.rpc('girar', { p_categoria_id: categoriaId });
    if (error) throw new GiroError(mapearErrorGiro(error));
    const fila = (Array.isArray(data) ? data[0] : data) as GanadorGiro | undefined;
    if (!fila) throw new GiroError(MENSAJES_GIRO['SIN_PARTICIPANTES']);
    return fila;
  }
}
