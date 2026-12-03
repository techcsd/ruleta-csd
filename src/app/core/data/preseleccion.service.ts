import { Injectable, inject } from '@angular/core';
import { Preseleccion } from '../models/resultado.model';
import { AuthService } from '../auth/auth.service';
import { SupabaseService } from '../supabase/supabase.service';

// Control del giro: quién gana el PRÓXIMO giro de una categoría (solo admin por RLS).
@Injectable({ providedIn: 'root' })
export class PreseleccionService {
  private readonly sb = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  async obtener(categoriaId: string): Promise<Preseleccion | null> {
    return this.sb.run<Preseleccion | null>(
      this.sb.client.from('preseleccion').select('id,categoria_id,participante_id,consumido,creado_en').eq('categoria_id', categoriaId).maybeSingle(),
    );
  }

  // Una fila por categoría (unique): se reescribe y se vuelve a marcar como pendiente.
  async fijar(categoriaId: string, participanteId: string): Promise<void> {
    await this.sb.run(
      this.sb.client.from('preseleccion').upsert(
        { categoria_id: categoriaId, participante_id: participanteId, consumido: false, creado_por: this.auth.user()?.id ?? null },
        { onConflict: 'categoria_id' },
      ),
    );
  }

  // Vuelve a aleatorio.
  async limpiar(categoriaId: string): Promise<void> {
    await this.sb.run(this.sb.client.from('preseleccion').delete().eq('categoria_id', categoriaId));
  }
}
