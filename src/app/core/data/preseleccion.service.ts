// DEPRECATED (ronda 3): el amaño ahora es la asignación de números a categorías. girar_numero() no consulta la preselección.
import { Injectable, inject } from '@angular/core';
import { Preseleccion } from '../models/resultado.model';
import { SupabaseService } from '../supabase/supabase.service';

// Control del giro: quién gana el PRÓXIMO giro de un premio (solo admin por RLS).
// Cada premio tiene como mucho una preselección pendiente; las consumidas quedan de historial.
@Injectable({ providedIn: 'root' })
export class PreseleccionService {
  private readonly sb = inject(SupabaseService);

  // La pendiente si existe; si no, la última consumida (para mostrar "giro consumido").
  async obtener(premioId: string): Promise<Preseleccion | null> {
    const lista = await this.sb.run<Preseleccion[]>(
      this.sb.client
        .from('preseleccion')
        .select('id,categoria_id,premio_id,participante_id,consumido,creado_en')
        .eq('premio_id', premioId)
        .order('consumido', { ascending: true })
        .order('creado_en', { ascending: false })
        .limit(1),
    );
    return lista[0] ?? null;
  }

  // RPC atómica: reemplaza la pendiente anterior del premio.
  async fijar(premioId: string, participanteId: string): Promise<void> {
    await this.sb.run(this.sb.client.rpc('fijar_preseleccion', { p_premio_id: premioId, p_participante_id: participanteId }));
  }

  // Vuelve a aleatorio: borra la pendiente (las consumidas se conservan).
  async limpiar(premioId: string): Promise<void> {
    await this.sb.run(this.sb.client.from('preseleccion').delete().eq('premio_id', premioId).eq('consumido', false));
  }
}
