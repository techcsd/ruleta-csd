import { Injectable, inject } from '@angular/core';
import { SegmentoNumero } from '../models/participante.model';
import { PremioRespaldo } from '../models/premio.model';
import { SupabaseService } from '../supabase/supabase.service';
import { mapearErrorGiro } from './giro.service';
import { PremiosService } from './premios.service';

export interface ConteosPublicos {
  numeros: number;
  unidades: number;
}

interface FilaNumero {
  participante_id: string;
  numero: number;
}

// Lo que ve la pantalla pública (solo números) y las RPC de administración de números.
// PRIVACIDAD: las funciones públicas devuelven números y totales; ni nombres ni categorías.
@Injectable({ providedIn: 'root' })
export class NumerosService {
  private readonly sb = inject(SupabaseService);
  private readonly premiosSvc = inject(PremiosService);

  private aSegmentos(filas: FilaNumero[] | null): SegmentoNumero[] {
    return (filas ?? []).map((f) => ({ id: f.participante_id, etiqueta: String(f.numero), numero: f.numero }));
  }

  // Pozo del sorteo normal.
  async enJuego(sorteoId: string): Promise<SegmentoNumero[]> {
    return this.aSegmentos(await this.sb.run<FilaNumero[]>(this.sb.client.rpc('numeros_en_juego', { p_sorteo_id: sorteoId })));
  }

  // Pozo de la rifa de respaldo (presentes, sin mirar categoría ni ya_gano).
  async respaldo(sorteoId: string): Promise<SegmentoNumero[]> {
    return this.aSegmentos(await this.sb.run<FilaNumero[]>(this.sb.client.rpc('numeros_respaldo', { p_sorteo_id: sorteoId })));
  }

  // Totales para los contadores ("Quedan 37 de 104 números", "42 de 104 entregados").
  async conteos(sorteoId: string): Promise<ConteosPublicos> {
    const filas = await this.sb.run<ConteosPublicos[]>(this.sb.client.rpc('conteos_publicos', { p_sorteo_id: sorteoId }));
    return filas?.[0] ?? { numeros: 0, unidades: 0 };
  }

  // Premio que se rifa en modo respaldo: descripción, valor y unidades que quedan (sin categoría).
  async premioRespaldo(premioId: string): Promise<PremioRespaldo | null> {
    const fila = await this.sb.run<{ id: string; categoria_id: string; descripcion: string; valor: number | null; cantidad: number; icono: string | null } | null>(
      this.sb.client.from('premios').select('id,categoria_id,descripcion,valor,cantidad,icono').eq('id', premioId).maybeSingle(),
    );
    if (!fila) return null;
    const disp = (await this.premiosSvc.disponibles(fila.categoria_id)).find((p) => p.premio_id === premioId);
    return {
      premio_id: fila.id,
      descripcion: fila.descripcion,
      valor: fila.valor,
      cantidad: fila.cantidad,
      entregados: disp?.entregados ?? 0,
      restantes: disp?.restantes ?? fila.cantidad,
      icono: fila.icono ?? null,
    };
  }

  // ---- administración (solo admin) ----

  // Ids de las categorías (activas) que aún tienen algún premio con unidades por entregar.
  // Una categoría que no esté aquí deja sus números fuera de la tira (RC13): se ve en la hoja antes del evento.
  async categoriasConPremios(sorteoId: string, categorias: { id: string; activa: boolean }[]): Promise<Set<string>> {
    return (await this.categoriasConPremiosYVigentes(sorteoId, categorias)).con;
  }

  // Lo mismo, y además cuántos resultados vigentes (no anulados) tiene el sorteo. Una sola consulta a `resultados`
  // (antes categoriasConPremios y contarVigentes consultaban la misma tabla a la vez): se traen TODAS las filas vigentes
  // (con o sin premio_id) y el conteo es su largo; solo las que tienen premio cuentan como unidades entregadas.
  async categoriasConPremiosYVigentes(
    sorteoId: string,
    categorias: { id: string; activa: boolean }[],
  ): Promise<{ con: Set<string>; vigentes: number }> {
    const activas = categorias.filter((c) => c.activa).map((c) => c.id);
    const [premios, entregados] = await Promise.all([
      activas.length
        ? this.sb.run<{ id: string; categoria_id: string; cantidad: number }[]>(
            this.sb.client.from('premios').select('id,categoria_id,cantidad').in('categoria_id', activas).eq('activo', true),
          )
        : Promise.resolve([] as { id: string; categoria_id: string; cantidad: number }[]),
      this.sb.run<{ premio_id: string | null }[]>(this.sb.client.from('resultados').select('premio_id').eq('sorteo_id', sorteoId).eq('anulado', false)),
    ]);
    const usados = new Map<string, number>();
    for (const r of entregados ?? []) if (r.premio_id) usados.set(r.premio_id, (usados.get(r.premio_id) ?? 0) + 1);
    const con = new Set<string>();
    for (const p of premios ?? []) if (p.cantidad > (usados.get(p.id) ?? 0)) con.add(p.categoria_id);
    return { con, vigentes: (entregados ?? []).length };
  }

  private async rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.sb.client.rpc(nombre, args);
    if (error) throw new Error(this.mensaje(error));
    return data as T;
  }

  // Códigos conocidos (NUMERO_DUPLICADO, SORTEO_CON_RESULTADOS…) en español; si no, el mensaje genérico.
  private mensaje(error: { message?: string; code?: string }): string {
    const m = mapearErrorGiro(error);
    return m.startsWith('No se pudo girar') ? this.sb.mensajeError(error) : m;
  }

  renumerar(sorteoId: string, desde = 1): Promise<number> {
    return this.rpc<number>('renumerar_sorteo', { p_sorteo_id: sorteoId, p_desde: desde });
  }

  moverNumeros(sorteoId: string, numeros: number[], categoriaId: string): Promise<number> {
    return this.rpc<number>('mover_numeros', { p_sorteo_id: sorteoId, p_numeros: numeros, p_categoria_id: categoriaId });
  }

  async asignarNumero(participanteId: string, numero: number | null): Promise<void> {
    await this.rpc<void>('asignar_numero', { p_participante_id: participanteId, p_numero: numero });
  }
}
