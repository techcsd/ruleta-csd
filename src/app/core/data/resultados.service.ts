import { Injectable, inject } from '@angular/core';
import { ResultadoAdmin, ResultadoPublico } from '../models/resultado.model';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable({ providedIn: 'root' })
export class ResultadosService {
  private readonly sb = inject(SupabaseService);

  // Lista completa, incluye fue_preseleccionado (solo admin por RLS).
  async listarAdmin(sorteoId: string): Promise<ResultadoAdmin[]> {
    return this.sb.run<ResultadoAdmin[]>(
      this.sb.client.from('resultados').select('*').eq('sorteo_id', sorteoId).order('girado_en', { ascending: false }),
    );
  }

  // Último giro de una categoría (para el panel de control en vivo).
  async ultimoDeCategoria(categoriaId: string): Promise<Pick<ResultadoAdmin, 'id' | 'nombre_participante' | 'girado_en'> | null> {
    return this.sb.run(
      this.sb.client
        .from('resultados')
        .select('id,nombre_participante,girado_en')
        .eq('categoria_id', categoriaId)
        .order('girado_en', { ascending: false })
        .limit(1)
        .maybeSingle(),
    );
  }

  // Ganadores visibles al público (RPC; sin fue_preseleccionado).
  async resultadosPublicos(sorteoId: string): Promise<ResultadoPublico[]> {
    const data = await this.sb.run<ResultadoPublico[]>(this.sb.client.rpc('resultados_publicos', { p_sorteo_id: sorteoId }));
    return data ?? [];
  }
}
