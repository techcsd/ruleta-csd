export interface Premio {
  id: string;
  categoria_id: string;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  orden: number;
  activo: boolean;
  creado_en: string;
  // enlace de conveniencia al catálogo (el premio guarda su propia copia de nombre y valor)
  articulo_id: string | null;
  // clave del set de íconos; null = se adivina por el nombre (copia del artículo al enlazarlo)
  icono: string | null;
  // ronda 5b: premio premium = su ganador se elige con más probabilidad entre los preferenciales de la categoría
  premium: boolean;
}

// Premio que se sortea AHORA (ronda 5), tal como lo ve la pantalla pública: sin categoría (E20).
export interface PremioActual {
  premio_id: string;
  descripcion: string;
  valor: number | null;
  icono: string | null;
  unidad_indice: number;
  cantidad: number;
}

// Premio que se rifa en modo respaldo, tal como lo ve la pantalla pública (sin categoría).
export interface PremioRespaldo {
  premio_id: string;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  entregados: number;
  restantes: number;
  icono: string | null;
}

export type PremioNuevo = Pick<Premio, 'categoria_id' | 'descripcion'> & Partial<Pick<Premio, 'valor' | 'cantidad' | 'orden' | 'activo' | 'articulo_id' | 'icono' | 'premium'>>;

// Respuesta de ruleta.premios_disponibles(): cuántas unidades quedan de cada premio.
export interface PremioDisponible {
  premio_id: string;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  entregados: number;
  restantes: number;
  orden: number;
}
