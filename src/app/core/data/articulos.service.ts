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

  async crear(nombre: string, valorSugerido: number | null): Promise<Articulo> {
    const fila = await this.sb.run<Articulo>(
      this.sb.client
        .from('articulos')
        .insert({ nombre: nombre.trim(), valor_sugerido: valorSugerido, creado_por: this.auth.user()?.id ?? null })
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
