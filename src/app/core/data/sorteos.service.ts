import { Injectable, computed, inject, signal } from '@angular/core';
import { Sorteo, SorteoNuevo } from '../models/sorteo.model';
import { AuthService } from '../auth/auth.service';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable({ providedIn: 'root' })
export class SorteosService {
  private readonly sb = inject(SupabaseService);
  private readonly auth = inject(AuthService);

  private readonly _sorteos = signal<Sorteo[]>([]);
  private readonly _cargando = signal(false);
  readonly sorteos = this._sorteos.asReadonly();
  readonly cargando = this._cargando.asReadonly();
  readonly activo = computed(() => this._sorteos().find((s) => s.estado === 'activo') ?? null);

  // Lista (admin ve todos; el público solo ve el activo por RLS).
  async cargar(): Promise<void> {
    this._cargando.set(true);
    try {
      const data = await this.sb.run<Sorteo[]>(
        this.sb.client.from('sorteos').select('*').order('creado_en', { ascending: false }),
      );
      this._sorteos.set(data);
    } finally {
      this._cargando.set(false);
    }
  }

  // Sorteo activo para la vista pública (devuelve null si no hay).
  async obtenerActivo(): Promise<Sorteo | null> {
    const data = await this.sb.run<Sorteo | null>(
      this.sb.client.from('sorteos').select('*').eq('estado', 'activo').maybeSingle(),
    );
    return data;
  }

  async crear(nuevo: SorteoNuevo): Promise<Sorteo> {
    const fila = await this.sb.run<Sorteo>(
      this.sb.client
        .from('sorteos')
        .insert({ ...nuevo, creado_por: this.auth.user()?.id ?? null })
        .select()
        .single(),
    );
    this._sorteos.update((l) => [fila, ...l]);
    return fila;
  }

  async actualizar(id: string, cambios: Partial<Pick<Sorteo, 'nombre' | 'descripcion'>>): Promise<void> {
    const fila = await this.sb.run<Sorteo>(this.sb.client.from('sorteos').update(cambios).eq('id', id).select().single());
    this.reemplazar(fila);
  }

  // Cambia permitir_repetidos / permitir_giro_publico con UI optimista.
  async alternar(id: string, campo: 'permitir_repetidos' | 'permitir_giro_publico', valor: boolean): Promise<void> {
    const previo = this._sorteos().find((s) => s.id === id);
    this._sorteos.update((l) => l.map((s) => (s.id === id ? { ...s, [campo]: valor } : s)));
    try {
      await this.sb.run(this.sb.client.from('sorteos').update({ [campo]: valor }).eq('id', id));
    } catch (e) {
      if (previo) this.reemplazar(previo);
      throw e;
    }
  }

  // Atómico en BD: finaliza cualquier otro activo y activa este.
  async activar(id: string): Promise<void> {
    await this.sb.run(this.sb.client.rpc('activar_sorteo', { p_id: id }));
    await this.cargar();
  }

  async finalizar(id: string): Promise<void> {
    await this.sb.run(this.sb.client.rpc('finalizar_sorteo', { p_id: id }));
    await this.cargar();
  }

  // Solo se pueden eliminar sorteos en borrador.
  async eliminar(id: string): Promise<void> {
    const s = this._sorteos().find((x) => x.id === id);
    if (s && s.estado !== 'borrador') throw new Error('Solo se pueden eliminar sorteos en borrador.');
    await this.sb.run(this.sb.client.from('sorteos').delete().eq('id', id));
    this._sorteos.update((l) => l.filter((x) => x.id !== id));
  }

  private reemplazar(fila: Sorteo): void {
    this._sorteos.update((l) => l.map((s) => (s.id === fila.id ? fila : s)));
  }
}
