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
}

// Premio que se rifa en modo respaldo, tal como lo ve la pantalla pública (sin categoría).
export interface PremioRespaldo {
  premio_id: string;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  entregados: number;
  restantes: number;
}

export type PremioNuevo = Pick<Premio, 'categoria_id' | 'descripcion'> & Partial<Pick<Premio, 'valor' | 'cantidad' | 'orden' | 'activo' | 'articulo_id'>>;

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
