import { Injectable, inject, signal } from '@angular/core';
import { Participante } from '../models/participante.model';
import { SupabaseService } from '../supabase/supabase.service';
import { normalizarNombre } from '../../shared/utils/parse-nombres';

@Injectable({ providedIn: 'root' })
export class ParticipantesService {
  private readonly sb = inject(SupabaseService);

  private readonly _participantes = signal<Participante[]>([]);
  readonly participantes = this._participantes.asReadonly();

  async cargar(categoriaId: string): Promise<Participante[]> {
    const data = await this.listar(categoriaId);
    this._participantes.set(data);
    return data;
  }

  // Todos los participantes del sorteo (hoja de asignación), ordenados por número; los sin número al final.
  async cargarSorteo(sorteoId: string): Promise<Participante[]> {
    const data = await this.sb.run<Participante[]>(
      this.sb.client.from('participantes').select('*').eq('sorteo_id', sorteoId).order('numero', { nullsFirst: false }).order('nombre'),
    );
    this._participantes.set(data);
    return data;
  }

  // Sin tocar el signal compartido.
  async listar(categoriaId: string): Promise<Participante[]> {
    return this.sb.run<Participante[]>(
      this.sb.client.from('participantes').select('*').eq('categoria_id', categoriaId).order('orden').order('creado_en'),
    );
  }

  async crear(categoriaId: string, nombre: string, nota?: string | null): Promise<Participante> {
    const fila = await this.sb.run<Participante>(
      this.sb.client
        .from('participantes')
        .insert({ categoria_id: categoriaId, nombre: normalizarNombre(nombre), nota: nota?.trim() || null, orden: this._participantes().length })
        .select()
        .single(),
    );
    this._participantes.update((l) => [...l, fila]);
    return fila;
  }

  async actualizar(id: string, cambios: Partial<Pick<Participante, 'nombre' | 'nota' | 'activo'>>): Promise<void> {
    const limpio = { ...cambios, ...(cambios.nombre !== undefined ? { nombre: normalizarNombre(cambios.nombre) } : {}) };
    const fila = await this.sb.run<Participante>(this.sb.client.from('participantes').update(limpio).eq('id', id).select().single());
    this._participantes.update((l) => l.map((p) => (p.id === id ? fila : p)));
  }

  async alternarActivo(id: string, activo: boolean): Promise<void> {
    const previo = this._participantes();
    this._participantes.update((l) => l.map((p) => (p.id === id ? { ...p, activo } : p)));
    try {
      await this.sb.run(this.sb.client.from('participantes').update({ activo }).eq('id', id));
    } catch (e) {
      this._participantes.set(previo);
      throw e;
    }
  }

  async eliminar(id: string): Promise<void> {
    await this.sb.run(this.sb.client.from('participantes').delete().eq('id', id));
    this._participantes.update((l) => l.filter((p) => p.id !== id));
  }

  async reordenar(ids: string[]): Promise<void> {
    const previo = this._participantes();
    const mapa = new Map(previo.map((p) => [p.id, p]));
    this._participantes.set(ids.map((id, i) => ({ ...mapa.get(id)!, orden: i })));
    try {
      await Promise.all(ids.map((id, i) => this.sb.run(this.sb.client.from('participantes').update({ orden: i }).eq('id', id))));
    } catch (e) {
      this._participantes.set(previo);
      throw e;
    }
  }

  // Quita la marca "ya ganó": de uno, o de toda la categoría.
  async reiniciarYaGano(opciones: { id?: string; categoriaId?: string }): Promise<void> {
    let q = this.sb.client.from('participantes').update({ ya_gano: false });
    if (opciones.id) q = q.eq('id', opciones.id);
    else if (opciones.categoriaId) q = q.eq('categoria_id', opciones.categoriaId);
    else throw new Error('Falta indicar qué reiniciar.');
    await this.sb.run(q);
    this._participantes.update((l) =>
      l.map((p) => (opciones.id ? (p.id === opciones.id ? { ...p, ya_gano: false } : p) : { ...p, ya_gano: false })),
    );
  }

  // Activa / desactiva varios a la vez (acción masiva de la noche del evento).
  async alternarActivoVarios(ids: string[], activo: boolean): Promise<void> {
    if (!ids.length) return;
    const previo = this._participantes();
    const set = new Set(ids);
    this._participantes.update((l) => l.map((p) => (set.has(p.id) ? { ...p, activo } : p)));
    try {
      await this.sb.run(this.sb.client.from('participantes').update({ activo }).in('id', ids));
    } catch (e) {
      this._participantes.set(previo);
      throw e;
    }
  }

  // Inserta en una sola llamada los nombres YA revisados por el usuario (pantalla de revisión).
  // Vuelve a descartar los que ya existen por si la lista cambió mientras se revisaba.
  // Los números se asignan al insertar: consecutivos desde `desdeNumero` (el siguiente libre del sorteo).
  async importarNombres(categoriaId: string, nombres: string[], desdeNumero?: number): Promise<{ insertados: number; omitidos: number }> {
    const actuales = await this.listar(categoriaId);
    const vistos = new Set(actuales.map((p) => normalizarNombre(p.nombre).toLowerCase()));
    const nuevos: string[] = [];
    for (const crudo of nombres) {
      const n = normalizarNombre(crudo);
      if (n.length < 2 || vistos.has(n.toLowerCase())) continue;
      vistos.add(n.toLowerCase());
      nuevos.push(n);
    }
    if (!nuevos.length) return { insertados: 0, omitidos: nombres.length };
    const base = actuales.length;
    // sin `desdeNumero` el trigger de la base asigna el siguiente libre
    const filas = nuevos.map((nombre, i) => ({ categoria_id: categoriaId, nombre, orden: base + i, ...(desdeNumero ? { numero: desdeNumero + i } : {}) }));
    const insertados = await this.sb.run<Participante[]>(this.sb.client.from('participantes').insert(filas).select());
    this._participantes.update((l) => [...l, ...insertados]);
    return { insertados: insertados.length, omitidos: nombres.length - insertados.length };
  }
}
