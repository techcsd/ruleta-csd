import { Injectable, inject, signal } from '@angular/core';
import { Categoria, CategoriaNueva } from '../models/categoria.model';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable({ providedIn: 'root' })
export class CategoriasService {
  private readonly sb = inject(SupabaseService);

  private readonly _categorias = signal<Categoria[]>([]);
  readonly categorias = this._categorias.asReadonly();

  async cargar(sorteoId: string): Promise<Categoria[]> {
    const data = await this.listar(sorteoId);
    this._categorias.set(data);
    return data;
  }

  // Sin tocar el signal compartido (la vista pública lo usa directo).
  async listar(sorteoId: string): Promise<Categoria[]> {
    return this.sb.run<Categoria[]>(
      this.sb.client.from('categorias').select('*').eq('sorteo_id', sorteoId).order('orden').order('nombre'),
    );
  }

  async crear(nueva: CategoriaNueva): Promise<Categoria> {
    const orden = nueva.orden ?? this._categorias().length;
    const fila = await this.sb.run<Categoria>(this.sb.client.from('categorias').insert({ ...nueva, orden }).select().single());
    this._categorias.update((l) => [...l, fila]);
    return fila;
  }

  async actualizar(id: string, cambios: Partial<Omit<Categoria, 'id' | 'sorteo_id'>>): Promise<void> {
    const fila = await this.sb.run<Categoria>(this.sb.client.from('categorias').update(cambios).eq('id', id).select().single());
    this._categorias.update((l) => l.map((c) => (c.id === id ? fila : c)));
  }

  async eliminar(id: string): Promise<void> {
    await this.sb.run(this.sb.client.from('categorias').delete().eq('id', id));
    this._categorias.update((l) => l.filter((c) => c.id !== id));
  }

  // Reordena según el arreglo de ids (UI optimista).
  async reordenar(ids: string[]): Promise<void> {
    const previo = this._categorias();
    const mapa = new Map(previo.map((c) => [c.id, c]));
    this._categorias.set(ids.map((id, i) => ({ ...mapa.get(id)!, orden: i })));
    try {
      await Promise.all(ids.map((id, i) => this.sb.run(this.sb.client.from('categorias').update({ orden: i }).eq('id', id))));
    } catch (e) {
      this._categorias.set(previo);
      throw e;
    }
  }
}
