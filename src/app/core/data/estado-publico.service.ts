import { Injectable, inject } from '@angular/core';
import { SegmentoNumero } from '../models/participante.model';
import { PremioRespaldo } from '../models/premio.model';
import { ResultadoPublico } from '../models/resultado.model';
import { Sorteo } from '../models/sorteo.model';
import { SupabaseService } from '../supabase/supabase.service';

export interface EstadoPublico {
  sorteo: Sorteo | null;
  numeros: SegmentoNumero[];
  conteos: { numeros: number; unidades: number };
  ganadores: ResultadoPublico[];
  premioRespaldo: PremioRespaldo | null;
}

interface EstadoPublicoCrudo {
  sorteo: Sorteo | null;
  numeros?: { participante_id: string; numero: number }[];
  conteos?: { numeros: number; unidades: number };
  ganadores?: ResultadoPublico[];
  premio_respaldo?: PremioRespaldo | null;
}

// RD-04: sorteo + pozo + conteos + ganadores + premio de respaldo en UN solo viaje (ruleta.estado_publico).
// Solo números y los ganadores que ya van 8 s por detrás: igual que las tres llamadas que sustituye.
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
      numeros: (crudo.numeros ?? []).map((f) => ({ id: f.participante_id, numero: f.numero })),
      conteos: crudo.conteos ?? { numeros: 0, unidades: 0 },
      ganadores: crudo.ganadores ?? [],
      premioRespaldo: crudo.premio_respaldo ? { ...crudo.premio_respaldo, icono: crudo.premio_respaldo.icono ?? null } : null,
    };
  }
}
