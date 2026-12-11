import { Injectable, inject } from '@angular/core';
import { SegmentoNumero } from '../models/participante.model';
import { PremioActual, PremioRespaldo } from '../models/premio.model';
import { ResultadoPublico } from '../models/resultado.model';
import { Sorteo } from '../models/sorteo.model';
import { SupabaseService } from '../supabase/supabase.service';

export interface EstadoPublico {
  sorteo: Sorteo | null;
  // el premio que se sortea ahora (null: no queda ninguno, o modo respaldo)
  premioActual: PremioActual | null;
  // quién puede ganarlo: nombres barajados (etiqueta = nombre). En respaldo, todos los presentes.
  elegibles: SegmentoNumero[];
  // nombres de relleno para que la tira no se vea con una sola carta (solo vienen cuando quedan pocos elegibles)
  relleno: SegmentoNumero[];
  ganadores: ResultadoPublico[];
  premioRespaldo: PremioRespaldo | null;
}

interface EstadoPublicoCrudo {
  sorteo: Sorteo | null;
  premio_actual?: PremioActual | null;
  elegibles?: { participante_id: string; nombre: string }[];
  relleno?: { participante_id: string; nombre: string }[];
  ganadores?: ResultadoPublico[];
  premio_respaldo?: PremioRespaldo | null;
}

// Sorteo + premio actual + elegibles + ganadores + premio de respaldo en UN solo viaje (ruleta.estado_publico v2, ronda 5).
// OJO: desde la ronda 5 SÍ trae NOMBRES, pero solo los de quien puede ganar el premio de ahora, y nunca categorías,
// números ni notas. El ganador del giro sigue sin viajar por aquí: lo decide girar_premio_actual.
@Injectable({ providedIn: 'root' })
export class EstadoPublicoService {
  private readonly sb = inject(SupabaseService);

  // Sin id usa el sorteo activo. Si no hay ninguno devuelve `sorteo: null`.
  async estadoPublico(sorteoId?: string): Promise<EstadoPublico> {
    const crudo = await this.sb.run<EstadoPublicoCrudo | null>(
      this.sb.client.rpc('estado_publico', sorteoId ? { p_sorteo_id: sorteoId } : {}),
    );
    if (!crudo || typeof crudo !== 'object' || !('sorteo' in crudo)) throw new Error('Respuesta inesperada de estado_publico');
    return {
      sorteo: crudo.sorteo ?? null,
      premioActual: crudo.premio_actual ? { ...crudo.premio_actual, icono: crudo.premio_actual.icono ?? null } : null,
      elegibles: (crudo.elegibles ?? []).map((f) => ({ id: f.participante_id, etiqueta: f.nombre })),
      relleno: (crudo.relleno ?? []).map((f) => ({ id: f.participante_id, etiqueta: f.nombre })),
      ganadores: crudo.ganadores ?? [],
      premioRespaldo: crudo.premio_respaldo ? { ...crudo.premio_respaldo, icono: crudo.premio_respaldo.icono ?? null } : null,
    };
  }
}
