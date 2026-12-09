import { Injectable, inject } from '@angular/core';
import { PremioLeido, sanearPremios } from '../../shared/utils/importar/premios-importar';
import { SupabaseService } from '../supabase/supabase.service';

// Lee un inventario / lista de premios (texto de un PDF o Word, o una foto) con un modelo de Claude.
// La clave vive como secreto de Supabase (Edge Function `leer-premios`): este código solo envía el contenido.
// Cada llamada cuesta dinero, por eso la función exige un administrador autenticado.
@Injectable({ providedIn: 'root' })
export class LectorPremiosService {
  private readonly sb = inject(SupabaseService).client;

  leerTexto(texto: string): Promise<PremioLeido[]> {
    return this.invocar({ texto });
  }

  leerImagen(imagenBase64: string, mime = 'image/jpeg'): Promise<PremioLeido[]> {
    return this.invocar({ imagen: imagenBase64, mime });
  }

  private async invocar(cuerpo: { texto?: string; imagen?: string; mime?: string }): Promise<PremioLeido[]> {
    const { data, error } = await this.sb.functions.invoke('leer-premios', { body: cuerpo });
    if (error) {
      const estado = (error as { context?: { status?: number } }).context?.status;
      if (estado === 401 || estado === 403) throw new Error('Para leer documentos tienes que iniciar sesión como administrador.');
      if (estado === 413) throw new Error('El documento es demasiado grande. Sube uno más corto o divídelo.');
      if (estado === 404) throw new Error('La lectura de documentos todavía no está desplegada en el servidor (Edge Function leer-premios).');
      throw new Error('No se pudo leer el documento en este momento. Inténtalo de nuevo o súbelo como Excel.');
    }
    return sanearPremios(data);
  }
}
