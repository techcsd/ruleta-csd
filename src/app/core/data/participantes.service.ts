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

  // Todos los del sorteo sin tocar el signal compartido (vista de solo lectura en Categorías).
  async listarSorteo(sorteoId: string): Promise<Participante[]> {
    return this.sb.run<Participante[]>(
      this.sb.client.from('participantes').select('*').eq('sorteo_id', sorteoId).order('numero', { nullsFirst: false }).order('nombre'),
    );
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

  // Borrado en bloque (RPC borrar_participantes): los que ya tienen un resultado vigente NO se borran (E10) y vuelven en
  // `omitidosNumeros` para que la pantalla diga cuáles y por qué. El resto del lote sí se borra.
  async eliminarVarios(ids: string[]): Promise<{ borrados: number; omitidos: number; omitidosNumeros: number[]; omitidosNombres: string[] }> {
    if (!ids.length) return { borrados: 0, omitidos: 0, omitidosNumeros: [], omitidosNombres: [] };
    const filas = await this.sb.run<{ borrados: number; omitidos: number; omitidos_numeros: number[] | null }[]>(
      this.sb.client.rpc('borrar_participantes', { p_ids: ids }),
    );
    const r = filas?.[0] ?? { borrados: 0, omitidos: 0, omitidos_numeros: [] };
    // fuera de la lista local solo los que de verdad se borraron: los omitidos siguen en la hoja
    const omitidos = new Set(this._participantes().filter((p) => ids.includes(p.id) && p.numero !== null && (r.omitidos_numeros ?? []).includes(p.numero)).map((p) => p.id));
    if (r.borrados > 0) this._participantes.update((l) => l.filter((p) => !ids.includes(p.id) || omitidos.has(p.id)));
    // ronda 5: la pantalla nombra a las personas, no a los números
    const omitidosNombres = this._participantes().filter((p) => omitidos.has(p.id)).map((p) => p.nombre);
    return { borrados: r.borrados, omitidos: r.omitidos, omitidosNumeros: r.omitidos_numeros ?? [], omitidosNombres };
  }

  // Marca / desmarca como "de prueba" (RPC marcar_prueba): fuera del sorteo, pero sigue en la hoja. No toca presente ni ya_gano.
  async marcarPrueba(ids: string[], esPrueba: boolean): Promise<number> {
    if (!ids.length) return 0;
    const previo = this._participantes();
    const set = new Set(ids);
    this._participantes.update((l) => l.map((p) => (set.has(p.id) ? { ...p, es_prueba: esPrueba } : p)));
    try {
      return Number((await this.sb.run<number>(this.sb.client.rpc('marcar_prueba', { p_ids: ids, p_es_prueba: esPrueba }))) ?? 0);
    } catch (e) {
      this._participantes.set(previo);
      throw e;
    }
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

  // Marca / desmarca como PREFERENCIAL (pesa más al sortear un premio premium). En una consulta, con rollback optimista.
  async marcarPreferencial(ids: string[], preferencial: boolean): Promise<void> {
    if (!ids.length) return;
    const previo = this._participantes();
    const set = new Set(ids);
    this._participantes.update((l) => l.map((p) => (set.has(p.id) ? { ...p, preferencial } : p)));
    try {
      await this.sb.run(this.sb.client.from('participantes').update({ preferencial }).in('id', ids));
    } catch (e) {
      this._participantes.set(previo);
      throw e;
    }
  }

  // RE-02: mueve a varios a otra categoría en UNA consulta (con rollback optimista, igual que alternarActivoVarios).
  // La base fija sorteo_id con el trigger; si alguien ya tiene ese nombre en la categoría de destino, nada se mueve.
  async moverACategoria(ids: string[], categoriaId: string): Promise<void> {
    if (!ids.length) return;
    const previo = this._participantes();
    const set = new Set(ids);
    this._participantes.update((l) => l.map((p) => (set.has(p.id) ? { ...p, categoria_id: categoriaId } : p)));
    try {
      await this.sb.run(this.sb.client.from('participantes').update({ categoria_id: categoriaId }).in('id', ids));
    } catch (e) {
      this._participantes.set(previo);
      const m = String((e as Error).message ?? '');
      if (/duplicate|unique|ux_participantes/i.test(m)) throw new Error('Alguien de los que mueves ya tiene su mismo nombre en la categoría de destino. No se movió a nadie.');
      throw e;
    }
  }

  // Inserta en una sola llamada los nombres YA revisados por el usuario (pantalla de revisión).
  // Vuelve a descartar los que ya existen por si la lista cambió mientras se revisaba.
  // Los números se asignan al insertar: consecutivos desde `desdeNumero` (el siguiente libre del sorteo).
  async importarNombres(categoriaId: string, nombres: string[], desdeNumero?: number, esPrueba = false): Promise<{ insertados: number; omitidos: number }> {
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
    const filas = nuevos.map((nombre, i) => ({ categoria_id: categoriaId, nombre, orden: base + i, ...(desdeNumero ? { numero: desdeNumero + i } : {}), ...(esPrueba ? { es_prueba: true } : {}) }));
    const insertados = await this.sb.run<Participante[]>(this.sb.client.from('participantes').insert(filas).select());
    this._participantes.update((l) => [...l, ...insertados]);
    return { insertados: insertados.length, omitidos: nombres.length - insertados.length };
  }
}
