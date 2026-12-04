export interface Premio {
  id: string;
  categoria_id: string;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  orden: number;
  activo: boolean;
  creado_en: string;
}

export type PremioNuevo = Pick<Premio, 'categoria_id' | 'descripcion'> & Partial<Pick<Premio, 'valor' | 'cantidad' | 'orden' | 'activo'>>;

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
