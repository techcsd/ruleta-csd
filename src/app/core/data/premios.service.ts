import { Injectable, inject, signal } from '@angular/core';
import { Premio, PremioDisponible, PremioNuevo } from '../models/premio.model';
import { SupabaseService } from '../supabase/supabase.service';
import { mapearErrorGiro } from './giro.service';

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

  // Cambia el premio de categoría (RPC mover_premio). La base se niega si ya entregó unidades (E8): el guardia está allí,
  // no en el botón. Los códigos de error llegan en español vía mapearErrorGiro.
  async mover(premioId: string, categoriaId: string): Promise<void> {
    await this.rpc('mover_premio', { p_premio_id: premioId, p_categoria_id: categoriaId });
    this._premios.update((l) => l.map((p) => (p.id === premioId ? { ...p, categoria_id: categoriaId } : p)));
  }

  async eliminar(id: string): Promise<void> {
    await this.rpc('borrar_premio', { p_premio_id: id });
    this._premios.update((l) => l.filter((p) => p.id !== id));
  }

  // En bloque: borra los limpios y devuelve el nombre de los que se quedaron (con unidades entregadas).
  async eliminarVarios(ids: string[]): Promise<{ borrados: number; omitidos: number; omitidosNombres: string[] }> {
    if (!ids.length) return { borrados: 0, omitidos: 0, omitidosNombres: [] };
    const filas = (await this.rpc<{ borrados: number; omitidos: number; omitidos_nombres: string[] | null }[]>('borrar_premios', { p_ids: ids })) ?? [];
    const r = filas[0] ?? { borrados: 0, omitidos: 0, omitidos_nombres: [] };
    return { borrados: r.borrados, omitidos: r.omitidos, omitidosNombres: r.omitidos_nombres ?? [] };
  }

  private async rpc<T = unknown>(nombre: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.client.rpc(nombre, args);
    if (error) {
      const m = mapearErrorGiro(error);
      throw new Error(m.startsWith('No se pudo girar') ? this.sb.mensajeError(error) : m);
    }
    return data as T;
  }

  async actualizar(id: string, cambios: Partial<Pick<Premio, 'descripcion' | 'valor' | 'cantidad' | 'orden' | 'activo' | 'articulo_id' | 'icono' | 'premium'>>): Promise<void> {
    const fila = await this.sb.run<Premio>(this.sb.client.from('premios').update(cambios).eq('id', id).select().single());
    this._premios.update((l) => l.map((p) => (p.id === id ? fila : p)));
  }
}
