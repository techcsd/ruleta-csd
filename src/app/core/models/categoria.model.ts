export interface Categoria {
  id: string;
  sorteo_id: string;
  nombre: string;
  // DEPRECADOS (ronda 2): los premios viven en `premios`. Se conservan en BD por compatibilidad.
  premio_descripcion: string | null;
  premio_valor: number | null;
  color: string;
  orden: number;
  activa: boolean;
}

export type CategoriaNueva = Pick<Categoria, 'sorteo_id' | 'nombre'> & Partial<Pick<Categoria, 'color' | 'orden' | 'activa'>>;
