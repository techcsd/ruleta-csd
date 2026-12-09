export type EstadoSorteo = 'borrador' | 'activo' | 'finalizado';

export interface Sorteo {
  id: string;
  nombre: string;
  descripcion: string | null;
  estado: EstadoSorteo;
  permitir_repetidos: boolean;
  // DEPRECADO (ronda 2): sustituido por `giro_habilitado`.
  permitir_giro_publico: boolean;
  giro_habilitado: boolean;
  auto_bloquear_tras_giro: boolean;
  // ronda 3: si no es null el sorteo está en modo respaldo (se rifa ESE premio entre los presentes)
  respaldo_premio_id: string | null;
  creado_en: string;
  actualizado_en: string;
}

export type SorteoNuevo = Pick<Sorteo, 'nombre'> & Partial<Pick<Sorteo, 'descripcion' | 'permitir_repetidos' | 'auto_bloquear_tras_giro'>>;

export type CampoInterruptor = 'permitir_repetidos' | 'giro_habilitado' | 'auto_bloquear_tras_giro';
