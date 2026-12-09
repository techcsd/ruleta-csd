import { Injectable, inject, signal } from '@angular/core';
import { Premio, PremioDisponible, PremioNuevo } from '../models/premio.model';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable({ providedIn: 'root' })
export class PremiosService {
  private readonly sb = inject(SupabaseService);

  // Premios de las categorías del sorteo en administración (pantalla de categorías).
  private readonly _premios = signal<Premio[]>([]);
  readonly premios = this._premios.asReadonly();

  async cargarDeSorteo(categoriaIds: string[]): Promise<Premio[]> {
    const data = categoriaIds.length ? await this.listarDeCategorias(categoriaIds) : [];
    this._premios.set(data);
    return data;
  }

  async listarDeCategorias(categoriaIds: string[]): Promise<Premio[]> {
    return this.sb.run<Premio[]>(
      this.sb.client.from('premios').select('*').in('categoria_id', categoriaIds).order('orden').order('creado_en'),
    );
  }

  // Cuántas unidades quedan de cada premio activo (RPC; sirve también al público).
  async disponibles(categoriaId: string): Promise<PremioDisponible[]> {
    const data = await this.sb.run<PremioDisponible[]>(this.sb.client.rpc('premios_disponibles', { p_categoria_id: categoriaId }));
    return (data ?? []).map((p) => ({ ...p, valor: p.valor === null ? null : Number(p.valor) }));
  }

  async crear(nuevo: PremioNuevo): Promise<Premio> {
    const fila = await this.sb.run<Premio>(this.sb.client.from('premios').insert(nuevo).select().single());
    this._premios.update((l) => [...l, fila]);
    return fila;
  }

  async actualizar(id: string, cambios: Partial<Pick<Premio, 'descripcion' | 'valor' | 'cantidad' | 'orden' | 'activo' | 'articulo_id'>>): Promise<void> {
    const fila = await this.sb.run<Premio>(this.sb.client.from('premios').update(cambios).eq('id', id).select().single());
    this._premios.update((l) => l.map((p) => (p.id === id ? fila : p)));
  }
}
