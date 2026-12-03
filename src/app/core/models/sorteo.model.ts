export type EstadoSorteo = 'borrador' | 'activo' | 'finalizado';

export interface Sorteo {
  id: string;
  nombre: string;
  descripcion: string | null;
  estado: EstadoSorteo;
  permitir_repetidos: boolean;
  permitir_giro_publico: boolean;
  creado_en: string;
  actualizado_en: string;
}

export type SorteoNuevo = Pick<Sorteo, 'nombre'> &
  Partial<Pick<Sorteo, 'descripcion' | 'permitir_repetidos' | 'permitir_giro_publico'>>;
