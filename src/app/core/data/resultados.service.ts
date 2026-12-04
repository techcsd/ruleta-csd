import { Injectable, inject } from '@angular/core';
import { ResultadoAdmin, ResultadoPublico } from '../models/resultado.model';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable({ providedIn: 'root' })
export class ResultadosService {
  private readonly sb = inject(SupabaseService);

  // Lista completa, incluye fue_preseleccionado (solo admin por RLS).
  async listarAdmin(sorteoId: string, incluirAnulados = false): Promise<ResultadoAdmin[]> {
    let q = this.sb.client.from('resultados').select('*').eq('sorteo_id', sorteoId);
    if (!incluirAnulados) q = q.eq('anulado', false);
    return this.sb.run<ResultadoAdmin[]>(q.order('girado_en', { ascending: false }));
  }

  // Último giro vigente de un premio (para el panel de control en vivo).
  async ultimoDePremio(premioId: string): Promise<Pick<ResultadoAdmin, 'id' | 'nombre_participante' | 'girado_en'> | null> {
    return this.sb.run(
      this.sb.client
        .from('resultados')
        .select('id,nombre_participante,girado_en')
        .eq('premio_id', premioId)
        .eq('anulado', false)
        .order('girado_en', { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
  }

  // Cuántos resultados vigentes (no anulados) tiene un sorteo.
  async contarVigentes(sorteoId: string): Promise<number> {
    const { count, error } = await this.sb.client
      .from('resultados')
      .select('id', { count: 'exact', head: true })
      .eq('sorteo_id', sorteoId)
      .eq('anulado', false);
    if (error) throw new Error(this.sb.mensajeError(error));
    return count ?? 0;
  }

  // Ganadores visibles al público (RPC; sin fue_preseleccionado ni anulados).
  async resultadosPublicos(sorteoId: string): Promise<ResultadoPublico[]> {
    const data = await this.sb.run<ResultadoPublico[]>(this.sb.client.rpc('resultados_publicos', { p_sorteo_id: sorteoId }));
    return data ?? [];
  }
}
