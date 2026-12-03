export interface Participante {
  id: string;
  categoria_id: string;
  nombre: string;
  nota: string | null;
  activo: boolean;
  ya_gano: boolean;
  orden: number;
  creado_en: string;
}

// Lo mínimo que necesita la rueda para dibujar un segmento.
export interface SegmentoRuleta {
  id: string;
  nombre: string;
}

export interface ResultadoParseo {
  nuevos: string[];
  duplicados: string[];
}
