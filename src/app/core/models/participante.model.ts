export interface Participante {
  id: string;
  categoria_id: string;
  nombre: string;
  nota: string | null;
  activo: boolean;
  ya_gano: boolean;
  orden: number;
  creado_en: string;
  // ronda 3: el participante ES un número dentro del sorteo
  numero: number | null;
  sorteo_id: string;
  // ronda 4: número de prueba (fuera del sorteo; sigue en la hoja)
  es_prueba: boolean;
  // ronda 5b: preferencial = pesa más al sortear un premio premium (solo admin; nunca sale por una función pública)
  preferencial: boolean;
}

// Lo mínimo que necesita la rueda para dibujar un segmento.
export interface SegmentoRuleta {
  id: string;
  nombre: string;
}

// Lo que dibuja la tira (ronda 5: nombres, no números). El nombre del ELEGIBLE es público a propósito
// (estado_publico v2 solo devuelve los del premio que se sortea ahora); el nombre del GANADOR sigue siendo secreto
// hasta que termina la animación, porque la tira solo recibe su id.
// `numero` quedó DEPRECADO (ronda 5): no se rellena ni se pinta; lo que se pinta es `etiqueta`. El nombre de la
// interfaz y del componente (tira-numeros) NO se cambia a propósito (E15): renombrar archivos no aporta nada.
export interface SegmentoNumero {
  id: string;
  etiqueta: string;
  /** @deprecated ronda 5: usar `etiqueta` */
  numero?: number;
}

export interface ResultadoParseo {
  nuevos: string[];
  duplicados: string[];
}
