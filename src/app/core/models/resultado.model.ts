// Fila completa (solo admin).
export interface ResultadoAdmin {
  id: string;
  sorteo_id: string;
  categoria_id: string;
  participante_id: string | null;
  numero_participante: number | null;
  nombre_participante: string;
  categoria_nombre: string;
  premio_descripcion: string;
  premio_valor: number | null;
  premio_id: string | null;
  premio_cantidad_indice: number | null;
  fue_preseleccionado: boolean;
  es_respaldo: boolean;
  anulado: boolean;
  anulado_motivo: 'reinicio' | 'ausente' | null;
  anulado_en: string | null;
  girado_por: string | null;
  girado_en: string;
}

// Lo que ve el público (ruleta.resultados_publicos).
// Sin categoría (RC9): ninguna superficie pública la conoce.
export interface ResultadoPublico {
  // ronda 5: la interfaz ya no lo usa; estado_publico v2 ya no lo envía
  numero_participante?: number | null;
  nombre_participante: string;
  premio_descripcion: string;
  premio_valor: number | null;
  girado_en: string;
  premio_id: string | null;
  premio_cantidad_indice: number | null;
  premio_cantidad: number | null;
  es_respaldo: boolean;
  // clave del set de íconos (copia del premio); null = se adivina por el nombre
  icono: string | null;
}

// Respuesta de ruleta.girar_numero() / ruleta.rifa_respaldo().
export interface GanadorGiro {
  participante_id: string;
  /** @deprecated ronda 5: ya no se muestra (solo lo trae rifa_respaldo) */
  numero?: number | null;
  nombre: string;
  premio_id: string;
  premio_descripcion: string;
  premio_valor: number | null;
  premio_cantidad_indice: number;
  premio_cantidad: number;
  restantes: number;
  // viaja DENTRO de la respuesta del giro (nunca en una consulta aparte): ver E7
  icono: string | null;
  // ronda 5: el premio que toca DESPUÉS de este giro (null si no queda ninguno o en la rifa de respaldo)
  proximo_descripcion?: string | null;
  proximo_icono?: string | null;
}

export interface Preseleccion {
  id: string;
  categoria_id: string;
  premio_id: string | null;
  participante_id: string;
  consumido: boolean;
  creado_en: string;
}
