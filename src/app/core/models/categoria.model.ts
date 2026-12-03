export interface Categoria {
  id: string;
  sorteo_id: string;
  nombre: string;
  premio_descripcion: string;
  premio_valor: number | null;
  color: string;
  orden: number;
  activa: boolean;
}

export type CategoriaNueva = Pick<Categoria, 'sorteo_id' | 'nombre' | 'premio_descripcion'> &
  Partial<Pick<Categoria, 'premio_valor' | 'color' | 'orden' | 'activa'>>;
