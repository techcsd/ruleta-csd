import { Injectable, inject, signal } from '@angular/core';
import { Articulo } from '../models/stock.model';
import { SupabaseService } from '../supabase/supabase.service';
import { AuthService } from '../auth/auth.service';

// Catálogo global de artículos (solo admin). Elegir uno COPIA su nombre y valor al premio:
// editar el catálogo después nunca reescribe un premio ni el resultado de un sorteo pasado.
@Injectable({ providedIn: 'root' })
export class ArticulosService {
  private readonly sb = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  private readonly _articulos = signal<Articulo[]>([]);
  readonly articulos = this._articulos.asReadonly();

  async cargar(): Promise<Articulo[]> {
    const data = await this.sb.run<Articulo[]>(this.sb.client.from('articulos').select('*').eq('activo', true).order('nombre'));
    this._articulos.set(data ?? []);
    return data ?? [];
  }

  // Catálogo completo (con los desactivados) para la pestaña "Catálogo" de Premios.
  async cargarTodos(): Promise<Articulo[]> {
    const data = await this.sb.run<Articulo[]>(this.sb.client.from('articulos').select('*').order('nombre'));
    return data ?? [];
  }

  // Cuántos premios usan cada artículo (premios.articulo_id).
  async usos(): Promise<Map<string, number>> {
    const filas = await this.sb.run<{ articulo_id: string | null }[]>(this.sb.client.from('premios').select('articulo_id').not('articulo_id', 'is', null));
    const m = new Map<string, number>();
    for (const f of filas ?? []) if (f.articulo_id) m.set(f.articulo_id, (m.get(f.articulo_id) ?? 0) + 1);
    return m;
  }

  // Editar el catálogo NO reescribe los premios ya creados (cada premio guarda su propia copia).
  async actualizar(id: string, cambios: Partial<Pick<Articulo, 'nombre' | 'valor_sugerido' | 'nota' | 'activo' | 'icono'>>): Promise<Articulo> {
    const limpio = { ...cambios, ...(cambios.nombre !== undefined ? { nombre: cambios.nombre.trim() } : {}) };
    const fila = await this.sb.run<Articulo>(this.sb.client.from('articulos').update(limpio).eq('id', id).select().single());
    this._articulos.update((l) => (fila.activo ? l.map((a) => (a.id === id ? fila : a)) : l.filter((a) => a.id !== id)));
    return fila;
  }

  // Si algún premio lo usa NO se borra: la base lo desactiva (sin error). Devuelve qué pasó.
  async eliminar(id: string): Promise<'borrado' | 'desactivado'> {
    await this.sb.run(this.sb.client.rpc('borrar_articulo', { p_id: id }));
    this._articulos.update((l) => l.filter((a) => a.id !== id));
    const resto = await this.sb.run<{ id: string; activo: boolean }[]>(this.sb.client.from('articulos').select('id,activo').eq('id', id));
    return resto?.length ? 'desactivado' : 'borrado';
  }

  async crear(nombre: string, valorSugerido: number | null, icono: string | null = null): Promise<Articulo> {
    const fila = await this.sb.run<Articulo>(
      this.sb.client
        .from('articulos')
        .insert({ nombre: nombre.trim(), valor_sugerido: valorSugerido, ...(icono ? { icono } : {}), creado_por: this.auth.user()?.id ?? null })
        .select()
        .single(),
    );
    this._articulos.update((l) => [...l, fila].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')));
    return fila;
  }

  // Busca por nombre exacto (sin distinguir mayúsculas).
  buscar(nombre: string): Articulo | null {
    const k = nombre.trim().toLowerCase();
    return k ? (this._articulos().find((a) => a.nombre.toLowerCase() === k) ?? null) : null;
  }
}
