import { Injectable, inject } from '@angular/core';
import { HallazgoCalidad, PersonaCalidad, TipoHallazgo } from '../../shared/utils/calidad';
import { SupabaseService } from '../supabase/supabase.service';

export interface AnalisisIa {
  resumen: string;
  hallazgos: HallazgoCalidad[];
}

type Modo = 'revision' | 'importacion' | 'comparar';

interface RespuestaIa {
  resumen?: string;
  hallazgos?: { tipo: TipoHallazgo; severidad: 'alta' | 'media' | 'baja'; numeros: number[]; nombres: string[]; motivo: string; sugerencia: string }[];
}

// Análisis con IA (Edge Function `analizar-participantes`). La IA SOLO sugiere: nunca cambia datos.
// La clave del modelo vive como secreto de Supabase; aquí solo se envían los nombres.
@Injectable({ providedIn: 'root' })
export class AnalisisIaService {
  private readonly sb = inject(SupabaseService).client;

  private static persona = (p: PersonaCalidad) => ({ n: p.numero, nombre: p.nombre, ...(p.categoria ? { cat: p.categoria } : {}) });

  // Lista de la plataforma: busca repetidos, errores, acompañantes…
  revisar(participantes: PersonaCalidad[], pistas: HallazgoCalidad[]): Promise<AnalisisIa> {
    return this.llamar('revision', { participantes: participantes.map(AnalisisIaService.persona), pistas: pistas.filter((h) => h.origen === 'auto' && h.severidad === 'alta').map((h) => ({ numeros: h.numeros, nombres: h.nombres })) });
  }

  // Antes de importar: nombres nuevos contra los que ya hay.
  revisarImportacion(nuevos: string[], existentes: PersonaCalidad[]): Promise<AnalisisIa> {
    return this.llamar('importacion', { nuevos, participantes: existentes.map(AnalisisIaService.persona) });
  }

  // Después de importar: el documento original contra lo que tiene la plataforma.
  compararConDocumento(documento: string[], plataforma: PersonaCalidad[], pistas: { faltan: string[]; sobran: string[] }): Promise<AnalisisIa> {
    return this.llamar('comparar', { documento, participantes: plataforma.map(AnalisisIaService.persona), pistas: [pistas] });
  }

  private async llamar(modo: Modo, cuerpo: Record<string, unknown>): Promise<AnalisisIa> {
    const { data, error } = await this.sb.functions.invoke('analizar-participantes', { body: { modo, ...cuerpo } });
    if (error) {
      const estado = (error as { context?: { status?: number } }).context?.status;
      if (estado === 401 || estado === 403) throw new Error('Para usar la IA tienes que iniciar sesión como administrador.');
      if (estado === 404) throw new Error('El análisis con IA todavía no está desplegado en el servidor (Edge Function analizar-participantes).');
      if (estado === 500) throw new Error('La IA no está configurada en el servidor (falta la clave ANTHROPIC_API_KEY).');
      if (estado === 502) throw new Error('El servicio de IA no respondió. Inténtalo de nuevo en un momento.');
      throw new Error('No se pudo analizar con IA en este momento. Inténtalo de nuevo.');
    }
    const r = (data ?? {}) as RespuestaIa;
    const hallazgos = (r.hallazgos ?? []).map<HallazgoCalidad>((h, i) => ({
      clave: `ia:${h.tipo}:${[...h.numeros].sort((a, b) => a - b).join(',')}:${h.nombres.join('|').toLowerCase()}:${i}`.slice(0, 200),
      tipo: h.tipo,
      severidad: h.severidad,
      numeros: h.numeros,
      nombres: h.nombres,
      motivo: h.motivo,
      sugerencia: h.sugerencia,
      origen: 'ia',
    }));
    return { resumen: r.resumen ?? '', hallazgos };
  }
}
