import { Injectable, inject } from '@angular/core';
import { UnidadCola } from '../../shared/utils/cola';
import { SupabaseService } from '../supabase/supabase.service';
import { mapearErrorGiro } from './giro.service';

// La cola de premios del sorteo (ronda 5). La calcula la base de datos; solo la ve un admin (lleva categoria_id).
// TODO: si algún día hay muchos sorteos simultáneos, paginar; hoy son decenas de unidades.
@Injectable({ providedIn: 'root' })
export class ColaService {
  private readonly sb = inject(SupabaseService);

  async cola(sorteoId: string): Promise<UnidadCola[]> {
    const filas = await this.sb.run<UnidadCola[]>(this.sb.client.rpc('cola_premios', { p_sorteo_id: sorteoId }));
    return (filas ?? []).map((f) => ({ ...f, valor: f.valor === null ? null : Number(f.valor) }));
  }

  // Guarda el orden global: los ids de premio en el orden deseado (el primero sale primero).
  async fijarOrden(ids: string[]): Promise<void> {
    const { error } = await this.sb.client.rpc('fijar_orden_cola', { p_ids: ids });
    if (error) {
      const m = mapearErrorGiro(error);
      throw new Error(m.startsWith('No se pudo girar') ? this.sb.mensajeError(error) : m);
    }
  }
}
