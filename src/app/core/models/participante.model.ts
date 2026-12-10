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
}

// Lo mínimo que necesita la rueda para dibujar un segmento.
export interface SegmentoRuleta {
  id: string;
  nombre: string;
}

// Lo que dibuja la tira de números (ronda 3): solo el número, nunca el nombre.
export interface SegmentoNumero {
  id: string;
  numero: number;
}

export interface ResultadoParseo {
  nuevos: string[];
  duplicados: string[];
}
