import { Injectable } from '@angular/core';
import { supabase } from './supabase.client';

interface PgError {
  message?: string;
  code?: string;
  details?: string;
}

@Injectable({ providedIn: 'root' })
export class SupabaseService {
  readonly client = supabase;

  // Desenvuelve { data, error } y lanza un Error con mensaje en español.
  async run<T>(consulta: PromiseLike<{ data: T | null; error: PgError | null }>): Promise<T> {
    const { data, error } = await consulta;
    if (error) throw new Error(this.mensajeError(error));
    return data as T;
  }

  mensajeError(e: unknown): string {
    const err = (e ?? {}) as PgError;
    const msg = err.message ?? '';
    if (err.code === '23505') return 'Ya existe un registro con ese valor.';
    if (err.code === '23503') return 'No se puede completar: hay datos relacionados.';
    if (err.code === '42501' || /row-level security|permission denied/i.test(msg)) {
      return 'No tienes permiso para realizar esta acción.';
    }
    if (/Failed to fetch|NetworkError|network/i.test(msg)) {
      return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
    }
    return msg || 'Ocurrió un error inesperado.';
  }
}
