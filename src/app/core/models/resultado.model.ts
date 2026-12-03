// Fila completa (solo admin).
export interface ResultadoAdmin {
  id: string;
  sorteo_id: string;
  categoria_id: string;
  participante_id: string | null;
  nombre_participante: string;
  categoria_nombre: string;
  premio_descripcion: string;
  premio_valor: number | null;
  fue_preseleccionado: boolean;
  girado_por: string | null;
  girado_en: string;
}

// Lo que ve el público (ruleta.resultados_publicos).
export interface ResultadoPublico {
  nombre_participante: string;
  categoria_nombre: string;
  premio_descripcion: string;
  premio_valor: number | null;
  girado_en: string;
}

// Respuesta de ruleta.girar().
export interface GanadorGiro {
  participante_id: string;
  nombre: string;
  categoria_nombre: string;
  premio_descripcion: string;
  premio_valor: number | null;
}

export interface Preseleccion {
  id: string;
  categoria_id: string;
  participante_id: string;
  consumido: boolean;
  creado_en: string;
}
