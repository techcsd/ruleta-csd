import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../supabase/supabase.service';

export const MENSAJE_SIN_NOMBRES = 'No se pudieron leer nombres de esta imagen.';

// Lee una foto de un listado con un modelo de visión. La clave del modelo vive como secreto de Supabase
// (Edge Function `leer-listado`): este código solo envía la imagen. Cada llamada cuesta dinero, por eso
// la función exige un administrador autenticado.
@Injectable({ providedIn: 'root' })
export class LectorListadoService {
  private readonly sb = inject(SupabaseService).client;

  async leer(imagenBase64: string, mime: string): Promise<string[]> {
    const { data, error } = await this.sb.functions.invoke('leer-listado', { body: { imagen: imagenBase64, mime } });
    if (error) {
      const estado = (error as { context?: { status?: number } }).context?.status;
      if (estado === 401 || estado === 403) throw new Error('Para leer fotos tienes que iniciar sesión como administrador.');
      if (estado === 413) throw new Error('La imagen es demasiado grande. Usa una foto más pequeña.');
      if (estado === 404) throw new Error('La lectura de fotos todavía no está desplegada en el servidor (Edge Function leer-listado).');
      throw new Error('No se pudo leer la imagen en este momento. Inténtalo de nuevo o pega los nombres.');
    }
    const lista = Array.isArray(data) ? data : [];
    return lista.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim());
  }
}
