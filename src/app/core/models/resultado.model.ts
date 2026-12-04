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
  premio_id: string | null;
  premio_cantidad_indice: number | null;
  fue_preseleccionado: boolean;
  anulado: boolean;
  anulado_en: string | null;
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
  premio_id: string | null;
  premio_cantidad_indice: number | null;
  premio_cantidad: number | null;
}

// Respuesta de ruleta.girar_premio().
export interface GanadorGiro {
  participante_id: string;
  nombre: string;
  categoria_nombre: string;
  premio_id: string;
  premio_descripcion: string;
  premio_valor: number | null;
  premio_cantidad_indice: number;
  premio_cantidad: number;
  restantes: number;
}

export interface Preseleccion {
  id: string;
  categoria_id: string;
  premio_id: string | null;
  participante_id: string;
  consumido: boolean;
  creado_en: string;
}
